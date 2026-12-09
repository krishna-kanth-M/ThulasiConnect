"""Live In-Memory Speech Transcription WebSocket & Local Ollama AI Extraction endpoints.

CRITICAL PRIVACY ARCHITECTURE:
- Audio bytes received over WebSocket remain strictly in an ephemeral RAM bytearray.
- Processed via configured provider interface (Faster-Whisper CPU INT8 local engine or future IndiaSpeaksAI).
- Ephemeral PCM buffer is cleared immediately after each chunk and on disconnect/stop.
- ZERO audio files and ZERO audio blobs are stored anywhere in the platform.
"""

import asyncio
import contextlib
import json
from typing import Any

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Request,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.database import SessionLocal, get_db
from app.core.rbac import (
    ROLE_OWNER,
    AuthContext,
    authenticate_token,
    require_permissions,
)
from app.models.operations import Call, CallTranscript, TranscriptSegment
from app.schemas.operations import (
    AIExtractRequestIn,
    AIExtractResponseOut,
    SegmentTranslateIn,
    SegmentTranslateOut,
)
from app.services.ai_extraction_service import (
    check_ollama_health,
    extract_call_requirements,
)
from app.services.transcription.languages import (
    get_supported_language_codes,
    needs_english_translation,
)
from app.services.transcription.sarvam_client import (
    SarvamProvider,
    SarvamRealtimeSession,
    sanitize_secret,
    validate_pcm_bytes,
)
from app.services.transcription.sarvam_translation_service import (
    LiveTranslationCoordinator,
    sarvam_translation_service,
)
from app.services.transcription_service import (
    TranscriptionProviderError,
    TranscriptNormalizer,
    transcription_service,
)

router = APIRouter(tags=["Transcription & AI"])

# 4 seconds of 16 kHz mono int16 PCM = 4 * 16000 * 2 = 128,000 bytes (~125 KB in RAM)
CHUNK_THRESHOLD_BYTES = 16000 * 2 * 4
MAX_BUFFER_BYTES = 16000 * 2 * 12  # hard cap: never retain > 12s in memory


@router.get("/api/transcription/status")
async def get_transcription_and_ai_status(
    ctx: AuthContext = Depends(require_permissions("live_call:use")),
) -> dict[str, Any]:
    if ROLE_OWNER in ctx.roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Owners cannot access live microphone or transcription controls.",
        )
    stt = transcription_service.get_status()
    local_llm = await asyncio.to_thread(check_ollama_health)
    return {
        "speech_to_text": stt,
        "local_llm": local_llm,
        "supported_languages": get_supported_language_codes(include_auto=True),
        "translation": {
            "provider": "sarvam",
            "model": "mayura:v1",
            "target_language": "en-IN",
            "configured": bool(stt.get("providers", {}).get("sarvam", {}).get("configured")),
        },
        "privacy_mode": {
            "audio_recording_storage": False,
            "audio_playback_available": False,
            "processing_mode": "in_memory_ephemeral_only",
            "external_stt_configured": bool(stt.get("is_external_api") and stt.get("configured")),
        },
    }


@router.post("/api/transcription/extract", response_model=AIExtractResponseOut)
async def extract_requirements_from_transcript(
    payload: AIExtractRequestIn,
    ctx: AuthContext = Depends(require_permissions("live_call:use", "calls:create", "requests:create")),
) -> AIExtractResponseOut:
    """Run local Ollama Qwen 2.5 1.5B on transcript text ONLY (never audio)."""
    if ROLE_OWNER in ctx.roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Owners cannot invoke live extraction workflows.",
        )
    result = await asyncio.to_thread(
        extract_call_requirements,
        payload.transcript_text,
        payload.language_hint,
    )
    return AIExtractResponseOut(**result)


@router.post("/api/transcription/translate", response_model=SegmentTranslateOut)
async def translate_transcript_segment(
    payload: SegmentTranslateIn,
    request: Request,
    ctx: AuthContext = Depends(require_permissions("live_call:use", "calls:update_own", "calls:update_branch")),
    db: Session = Depends(get_db),
) -> SegmentTranslateOut:
    """Retry or regenerate English translation for a finalized segment without altering original text."""
    if ROLE_OWNER in ctx.roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Owners cannot invoke live transcription or segment translation controls.",
        )

    segment: TranscriptSegment | None = None
    call: Call | None = None
    if payload.segment_id is not None:
        segment = db.scalars(
            select(TranscriptSegment).where(TranscriptSegment.id == payload.segment_id)
        ).first()
        if not segment:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transcript segment not found.")
        transcript = db.scalars(
            select(CallTranscript).where(CallTranscript.id == segment.transcript_id)
        ).first()
        if not transcript:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parent transcript not found.")
        call = db.get(Call, transcript.call_id)
        if not call:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parent call not found.")
        if payload.call_id is not None and payload.call_id != call.id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Transcript segment does not belong to the specified call.",
            )
    elif payload.call_id is not None:
        call = db.get(Call, payload.call_id)
        if not call:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Call not found.")

    if call is not None:
        if not ctx.can_access_branch(call.branch_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Call belongs to an unauthorized branch.",
            )
        if ctx.scope_level == "self" and call.employee_id != ctx.employee_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You may only translate segments belonging to your own calls.",
            )

    source_text = payload.text.strip()
    if segment is not None:
        current_saved_text = segment.text.strip()
        if payload.expected_source_text is not None and payload.expected_source_text.strip() != current_saved_text:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Transcript segment changed since loading; refresh before regenerating translation.",
            )
        if source_text != current_saved_text:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Submitted text does not match saved original transcript segment; save edits first.",
            )
        source_text = current_saved_text

    res = await sarvam_translation_service.translate_to_english(
        source_text,
        source_language=payload.source_language or (segment.language if segment else None),
    )

    if segment is not None and call is not None:
        segment.translated_text_en = res.translated_text_en
        segment.translation_status = res.translation_status
        segment.translation_model = res.translation_model
        segment.translation_error = res.translation_error
        segment.translation_updated_at = res.translation_updated_at
        write_audit_log(
            db,
            action="call.segment_translated",
            entity_type="transcript_segment",
            entity_id=segment.id,
            actor_user_id=ctx.user.id,
            actor_email=ctx.user.email,
            details={
                "call_id": call.id,
                "segment_id": segment.id,
                "translation_status": res.translation_status,
                "translation_model": res.translation_model,
            },
            ip_address=request.client.host if request.client else None,
        )
        db.commit()

    return SegmentTranslateOut(
        translated_text_en=res.translated_text_en,
        translation_status=res.translation_status,  # type: ignore[arg-type]
        translation_model=res.translation_model,
        detected_source_language=res.detected_source_language,
        translation_error=res.translation_error,
        translation_updated_at=res.translation_updated_at,
        latency_ms=res.latency_ms,
        segment_id=segment.id if segment else payload.segment_id,
    )


@router.websocket("/api/ws/transcription/live")
async def websocket_live_transcription(websocket: WebSocket) -> None:
    """Authorized browser-microphone live transcription over WebSocket (in-memory only).

    Security Protocol (First-Frame Authentication):
    - URL query `token` parameters are strictly rejected (WS 1008 Policy Violation).
    - Client connects without `?token=` and immediately sends a JSON auth frame:
      `{"type": "auth", "token": "<JWT>", "language": "auto", "sample_rate": 16000}`
    - Client sends binary frames of 16-bit signed little-endian mono PCM audio.
    - Client may send JSON text control frames:
      - `{"type": "config", "language": "ta", "speaker_label": "Speaker 1"}`
      - `{"type": "flush"}` (process remaining in-memory buffer immediately)
      - `{"type": "stop"}` (flush remaining buffer, discard memory, close cleanly)
    - Server sends JSON frames:
      - `{"type": "ready", ...}`
      - `{"type": "status", "state": "processing"|"listening", ...}`
      - `{"type": "segments", "segments": [...], "detected_language": ..., "processing_seconds": ...}`
      - `{"type": "stopped", "audio_retained": false}`
    """
    if websocket.query_params.get("token"):
        await websocket.close(
            code=status.WS_1008_POLICY_VIOLATION,
            reason="JWT tokens must not be passed in URL query parameters; use first-frame auth.",
        )
        return

    language = websocket.query_params.get("language", "auto")
    sample_rate = int(websocket.query_params.get("sample_rate", "16000") or "16000")
    speaker_label = websocket.query_params.get("speaker_label", "Unknown speaker")

    await websocket.accept()

    try:
        raw_auth = await asyncio.wait_for(websocket.receive(), timeout=5.0)
    except (TimeoutError, WebSocketDisconnect):
        try:
            await websocket.send_json(
                {"type": "error", "code": "AUTH_TIMEOUT", "message": "Authentication handshake timed out."}
            )
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Authentication handshake required.")
        except Exception:
            pass
        return

    if raw_auth.get("type") == "websocket.disconnect" or raw_auth.get("text") is None:
        try:
            await websocket.send_json(
                {
                    "type": "error",
                    "code": "AUTH_REQUIRED",
                    "message": "First WebSocket frame must be a JSON auth message.",
                }
            )
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="First-frame JSON auth required.")
        except Exception:
            pass
        return

    try:
        auth_msg = json.loads(raw_auth["text"])
    except json.JSONDecodeError:
        await websocket.send_json({"type": "error", "code": "AUTH_INVALID", "message": "Malformed JSON auth frame."})
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Malformed JSON auth frame.")
        return

    if not isinstance(auth_msg, dict) or auth_msg.get("type") != "auth" or not auth_msg.get("token"):
        await websocket.send_json(
            {"type": "error", "code": "AUTH_REQUIRED", "message": "First frame must have type='auth' and token."}
        )
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Missing first-frame auth token.")
        return

    token = str(auth_msg["token"])
    if auth_msg.get("language"):
        language = str(auth_msg["language"])
    if auth_msg.get("sample_rate"):
        sample_rate = int(auth_msg["sample_rate"])
    if auth_msg.get("speaker_label"):
        speaker_label = str(auth_msg["speaker_label"])

    db = SessionLocal()
    try:
        ctx = authenticate_token(db, token)
        if ROLE_OWNER in ctx.roles or not ctx.has_permission("live_call:use"):
            await websocket.send_json(
                {
                    "type": "error",
                    "code": "FORBIDDEN",
                    "message": "Insufficient permission or owner restriction for live transcription.",
                }
            )
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Live transcription access forbidden.")
            return
    except HTTPException as exc:
        err_code = "FORBIDDEN" if exc.status_code == status.HTTP_403_FORBIDDEN else "AUTH_FAILED"
        await websocket.send_json({"type": "error", "code": err_code, "message": exc.detail})
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason=str(exc.detail)[:120])
        return
    finally:
        db.close()
    pcm_buffer = bytearray()
    elapsed_seconds = 0.0
    segment_counter = 0
    send_lock = asyncio.Lock()

    async def _ws_send(payload_data: dict[str, Any]) -> None:
        async with send_lock:
            await websocket.send_json(payload_data)

    translation_coordinator = LiveTranslationCoordinator(
        translation_service=sarvam_translation_service,
        emit_event=_ws_send,
    )

    async def _ws_send_and_schedule_translation(payload_data: dict[str, Any]) -> None:
        if payload_data.get("type") == "segments" and isinstance(payload_data.get("segments"), list):
            pending_jobs: list[tuple[int, str, str | None]] = []
            for seg in payload_data["segments"]:
                if not isinstance(seg, dict):
                    continue
                seg_text = str(seg.get("text") or "").strip()
                seg_lang = seg.get("language") or payload_data.get("detected_language")
                seq_idx = seg.get("sequence_index")
                if seg_text and isinstance(seq_idx, int) and needs_english_translation(seg_text, seg_lang):
                    seg.setdefault("translation_status", "pending")
                    pending_jobs.append((seq_idx, seg_text, seg_lang))
                else:
                    seg.setdefault("translation_status", "completed")
            await _ws_send(payload_data)
            for seq_idx, seg_text, seg_lang in pending_jobs:
                translation_coordinator.schedule_segment(
                    sequence_index=seq_idx,
                    text=seg_text,
                    source_language=seg_lang,
                )
            return
        await _ws_send(payload_data)

    stt_status = transcription_service.get_status()
    active_provider_id = str(stt_status.get("active_provider") or "faster_whisper")
    sarvam_session: SarvamRealtimeSession | None = None
    provider_override: str | None = None
    fallback_startup_warning: dict[str, Any] | None = None

    if active_provider_id == "sarvam":
        try:
            sarvam_provider = transcription_service.get_provider("sarvam")
            if not isinstance(sarvam_provider, SarvamProvider):
                raise TranscriptionProviderError(
                    provider="sarvam",
                    code="UNKNOWN_PROVIDER",
                    message="Sarvam provider adapter is not registered.",
                    recoverable=False,
                )
            sarvam_session = sarvam_provider.create_realtime_session(
                language=language,
                sample_rate=sample_rate,
                speaker_label=speaker_label,
                on_event=_ws_send_and_schedule_translation,
            )
            await sarvam_session.start()
        except TranscriptionProviderError as exc:
            if sarvam_session is not None:
                await sarvam_session.close()
                sarvam_session = None

            fallback_enabled = bool(stt_status.get("fallback_enabled", False))
            if fallback_enabled and stt_status.get("fallback_provider") == "faster_whisper":
                provider_override = "faster_whisper"
                fallback_startup_warning = {
                    "type": "provider_warning",
                    "primary_provider": "sarvam",
                    "active_provider": "faster_whisper",
                    "reason": exc.message,
                    "message": (
                        f"Primary STT provider 'sarvam' unavailable ({exc.message}); "
                        "explicitly falling back to 'faster_whisper'."
                    ),
                }
            else:
                await _ws_send(
                    {
                        "type": "error",
                        "code": exc.code,
                        "provider": "sarvam",
                        "message": exc.message,
                    }
                )
                await _ws_send({"type": "status", "state": "error"})
                with contextlib.suppress(Exception):
                    await websocket.close(code=status.WS_1011_INTERNAL_ERROR)
                return

    if sarvam_session is not None:
        await _ws_send(
            {
                "type": "ready",
                "message": "Authorized Sarvam Saaras v4 Realtime session active. Audio is never saved.",
                "audio_retained": False,
                "provider": "sarvam",
                "provider_name": stt_status.get("display_name"),
                "configured": True,
                "supports_streaming": True,
                "fallback_enabled": stt_status.get("fallback_enabled", False),
                "fallback_provider": stt_status.get("fallback_provider"),
                "model": stt_status.get("model_identifier"),
                "model_used": stt_status.get("model_identifier"),
                "request_id": sarvam_session.request_id,
                "language": language,
                "speaker_label": speaker_label,
            }
        )
        try:
            while True:
                message = await websocket.receive()
                if message["type"] == "websocket.disconnect":
                    break

                if message.get("bytes") is not None:
                    raw_frame = message["bytes"]
                    try:
                        validate_pcm_bytes(raw_frame, expected_sample_rate=sample_rate)
                    except TranscriptionProviderError as pcm_err:
                        await _ws_send(
                            {
                                "type": "error",
                                "code": pcm_err.code,
                                "provider": "sarvam",
                                "message": pcm_err.message,
                            }
                        )
                        continue
                    await sarvam_session.send_pcm_bytes(raw_frame)

                elif message.get("text") is not None:
                    try:
                        cmd = json.loads(message["text"])
                    except json.JSONDecodeError:
                        await _ws_send({"type": "error", "message": "Malformed JSON control message."})
                        continue

                    cmd_type = cmd.get("type")
                    if cmd_type == "config":
                        if cmd.get("language"):
                            language = str(cmd["language"])
                        if cmd.get("speaker_label"):
                            speaker_label = str(cmd["speaker_label"])
                        await sarvam_session.update_config(
                            language=cmd.get("language"),
                            speaker_label=cmd.get("speaker_label"),
                        )
                        await _ws_send(
                            {
                                "type": "config_updated",
                                "language": language,
                                "speaker_label": speaker_label,
                                "sample_rate": sample_rate,
                            }
                        )
                    elif cmd_type == "flush":
                        await sarvam_session.flush()
                    elif cmd_type == "retry_translation":
                        seq_idx = cmd.get("sequence_index")
                        retry_text = str(cmd.get("text") or "").strip()
                        if isinstance(seq_idx, int) and retry_text:
                            translation_coordinator.schedule_segment(
                                sequence_index=seq_idx,
                                text=retry_text,
                                source_language=cmd.get("language") or language,
                                force=True,
                            )
                    elif cmd_type == "stop":
                        await sarvam_session.finish()
                        await translation_coordinator.drain(timeout_seconds=3.0)
                        await _ws_send({"type": "stopped", "audio_retained": False})
                        break
        except WebSocketDisconnect:
            pass
        except Exception as exc:
            with contextlib.suppress(Exception):
                await _ws_send(
                    {
                        "type": "error",
                        "message": f"Transcription error: {sanitize_secret(str(exc))}",
                    }
                )
        finally:
            await translation_coordinator.close()
            await sarvam_session.close()
            pcm_buffer.clear()
        return

    fw_details = stt_status.get("providers", {}).get("faster_whisper", {})
    ready_provider = provider_override or stt_status.get("active_provider")
    await _ws_send(
        {
            "type": "ready",
            "message": "Authorized in-memory transcription session active. Audio is never saved.",
            "audio_retained": False,
            "provider": ready_provider,
            "provider_name": (
                fw_details.get("display_name") if provider_override else stt_status.get("display_name")
            ),
            "configured": (
                fw_details.get("configured", False)
                if provider_override
                else stt_status.get("configured", False)
            ),
            "fallback_enabled": stt_status.get("fallback_enabled", False),
            "fallback_provider": stt_status.get("fallback_provider"),
            "model": (
                fw_details.get("model_identifier")
                if provider_override
                else (stt_status.get("model_size") or stt_status.get("model_identifier"))
            ),
            "model_used": (
                fw_details.get("model_identifier") if provider_override else stt_status.get("model_identifier")
            ),
            "language": language,
            "speaker_label": speaker_label,
        }
    )
    if fallback_startup_warning is not None:
        await _ws_send(fallback_startup_warning)

    async def _process_and_clear_buffer() -> None:
        nonlocal elapsed_seconds, segment_counter
        if not pcm_buffer:
            return
        raw_chunk = bytes(pcm_buffer)
        pcm_buffer.clear()  # Immediately discard buffer before transcription even finishes

        chunk_duration = len(raw_chunk) / float(max(sample_rate, 1) * 2)
        chunk_offset = elapsed_seconds
        elapsed_seconds += chunk_duration

        await _ws_send({"type": "status", "state": "processing"})
        try:
            result = await asyncio.to_thread(
                transcription_service.transcribe_pcm_int16,
                raw_chunk,
                sample_rate=sample_rate,
                offset_seconds=chunk_offset,
                language=language,
                speaker_label=speaker_label,
                provider_name=provider_override,
            )
        except TranscriptionProviderError as exc:
            await _ws_send(
                {
                    "type": "error",
                    "code": exc.code,
                    "provider": exc.provider,
                    "message": exc.message,
                }
            )
            await _ws_send({"type": "status", "state": "error"})
            return
        finally:
            del raw_chunk

        if result.fallback_used:
            await _ws_send(
                {
                    "type": "provider_warning",
                    "primary_provider": result.primary_provider,
                    "active_provider": result.provider,
                    "reason": result.fallback_reason,
                    "message": (
                        f"Primary STT provider '{result.primary_provider}' failed; "
                        f"explicitly falling back to '{result.provider}' ({result.fallback_reason})."
                    ),
                }
            )

        segments_payload, segment_counter = TranscriptNormalizer.to_ws_segments_payload(
            result,
            starting_sequence_index=segment_counter,
        )

        await _ws_send_and_schedule_translation(
            {
                "type": "segments",
                "segments": segments_payload,
                "provider": result.provider,
                "model_used": result.model_used,
                "fallback_used": result.fallback_used,
                "primary_provider": result.primary_provider,
                "fallback_reason": result.fallback_reason,
                "detected_language": result.language,
                "language_probability": result.language_probability,
                "processing_seconds": result.processing_seconds,
                "skipped_silence": result.skipped_silence,
                "audio_retained": False,
            }
        )
        await _ws_send({"type": "status", "state": "listening"})

    try:
        while True:
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                break

            if message.get("bytes") is not None:
                raw_frame = message["bytes"]
                try:
                    validate_pcm_bytes(raw_frame, expected_sample_rate=sample_rate, max_frame_seconds=12)
                except TranscriptionProviderError as pcm_err:
                    await _ws_send(
                        {
                            "type": "error",
                            "code": pcm_err.code,
                            "provider": ready_provider,
                            "message": pcm_err.message,
                        }
                    )
                    continue
                pcm_buffer.extend(raw_frame)
                if len(pcm_buffer) > MAX_BUFFER_BYTES:
                    del pcm_buffer[: len(pcm_buffer) - MAX_BUFFER_BYTES]
                if len(pcm_buffer) >= CHUNK_THRESHOLD_BYTES:
                    await _process_and_clear_buffer()

            elif message.get("text") is not None:
                try:
                    cmd = json.loads(message["text"])
                except json.JSONDecodeError:
                    await _ws_send({"type": "error", "message": "Malformed JSON control message."})
                    continue

                cmd_type = cmd.get("type")
                if cmd_type == "config":
                    if cmd.get("language"):
                        language = str(cmd["language"])
                    if cmd.get("speaker_label"):
                        speaker_label = str(cmd["speaker_label"])
                    if cmd.get("sample_rate"):
                        sample_rate = int(cmd["sample_rate"])
                    await _ws_send(
                        {
                            "type": "config_updated",
                            "language": language,
                            "speaker_label": speaker_label,
                            "sample_rate": sample_rate,
                        }
                    )
                elif cmd_type == "flush":
                    await _process_and_clear_buffer()
                elif cmd_type == "retry_translation":
                    seq_idx = cmd.get("sequence_index")
                    retry_text = str(cmd.get("text") or "").strip()
                    if isinstance(seq_idx, int) and retry_text:
                        translation_coordinator.schedule_segment(
                            sequence_index=seq_idx,
                            text=retry_text,
                            source_language=cmd.get("language") or language,
                            force=True,
                        )
                elif cmd_type == "stop":
                    await _process_and_clear_buffer()
                    await translation_coordinator.drain(timeout_seconds=3.0)
                    await _ws_send({"type": "stopped", "audio_retained": False})
                    break
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        try:
            await websocket.send_json({"type": "error", "message": f"Transcription error: {exc}"})
        except Exception:
            pass
    finally:
        # Guaranteed immediate in-memory buffer disposal
        await translation_coordinator.close()
        pcm_buffer.clear()
