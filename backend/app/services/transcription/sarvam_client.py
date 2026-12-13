"""Sarvam AI Saaras v4 Realtime WebSocket Streaming STT client and provider adapter.

Protocol (verified against https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/realtime-streaming):
- Endpoint: wss://api.sarvam.ai/speech-to-text-realtime/ws
- Header: Api-Subscription-Key: <SARVAM_API_KEY> (backend-only secret)
- Handshake query params: model=saaras:v4, language_code=auto|ta-IN|en-IN,
  encoding=linear16, sample_rate=16000, endpointing=vad|manual, keyterms=<JSON array <= 50 x 64 chars>
- Audio uplink event: {"event": "audio_input", "audio": "<base64 linear16 mono PCM>"}
- Graceful shutdown: {"event": "flush"} (manual endpointing) + {"event": "end"} -> waits for session.end
- Server events: session.begin, vad.speech_start, vad.speech_end,
  transcript.partial, transcript.final, session.end, config.updated, pong, error

PRIVACY & MEMORY CONTRACT:
- Audio bytes live solely in ephemeral RAM queues/ring-buffers (<= sarvam_buffer_max_seconds).
- Never written to disk and never persisted to PostgreSQL.
- Reconnect replay clears committed audio upon transcript.final and drops all buffers promptly on close.
"""

from __future__ import annotations

import asyncio
import base64
import contextlib
import json
import re
from collections import deque
from collections.abc import Awaitable, Callable
from typing import Any
from urllib.parse import urlencode

import websockets

from app.core.config import get_settings
from app.services.transcription.base import TranscriptionProvider
from app.services.transcription.languages import (
    get_supported_language_codes,
    normalize_language_code,
)
from app.services.transcription.models import (
    NormalizedTranscriptResult,
    NormalizedTranscriptSegment,
    TranscriptionProviderError,
    TranscriptionProviderNotConfiguredError,
)
from app.services.transcription.normalizer import TranscriptNormalizer

CURATED_PHARMACY_KEYTERMS: tuple[str, ...] = (
    "Dolo 650",
    "Paracetamol",
    "Azithromycin",
    "Metformin",
    "Amlodipine",
    "Atorvastatin",
    "Pantoprazole",
    "Montair LC",
    "Augmentin",
    "Cetirizine",
    "Telma",
    "Glycomet",
    "Shelcal",
    "Becosules",
    "Ecosprin",
    "Crocin",
    "Allegra",
    "Pan D",
    "Rantac",
    "Omez",
    "Calpol",
    "Amoxicillin",
    "Ciprofloxacin",
    "Losartan",
    "Glimepiride",
    "Thyronorm",
    "Insulin",
    "Asthalin",
    "Budecort",
    "Volini",
    "Betadine",
    "ORS",
    "Strip",
    "Tablets",
    "Capsules",
    "Syrup",
)

_KEY_HEADER_RE = re.compile(r"(api-subscription-key['\"]?\s*[:=]\s*['\"]?)([^'\",\s}]+)", re.IGNORECASE)
_BACKOFF_DELAYS_SECONDS: tuple[float, ...] = (0.5, 1.5, 3.0)
_MP3_BITRATES_V1_L3 = (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0)
_MP3_BITRATES_V2_L3 = (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0)
_MP3_SAMPLERATES_V1 = (44100, 48000, 32000)


def _looks_like_mpeg_or_adts_stream(data: bytes) -> str | None:
    """Detect genuine multi-frame MP3 or ADTS AAC headers without false-positiving on raw linear16 PCM.

    In little-endian signed 16-bit PCM, quiet negative samples (e.g. -1 = 0xFFFF, -257 = 0xFFFE)
    commonly produce bytes starting with 0xFF 0xE0..0xFF. Requiring parsed frame-header validity
    plus a matching second sync frame at the exact calculated MPEG/ADTS frame offset prevents false
    rejections on raw PCM while catching real compressed MP3/AAC binary frames.
    """
    if len(data) < 14 or data[0] != 0xFF or (data[1] & 0xE0) != 0xE0:
        return None

    # ADTS AAC: syncword 0xFFF (12 bits) + layer == 00
    if (data[1] & 0xF6) == 0xF0:
        sr_idx = (data[2] >> 2) & 0x0F
        frame_len = ((data[3] & 0x03) << 11) | (data[4] << 3) | ((data[5] >> 5) & 0x07)
        if sr_idx < 13 and frame_len >= 7 and frame_len + 2 <= len(data):
            if data[frame_len] == 0xFF and (data[frame_len + 1] & 0xF6) == 0xF0:
                return "ADTS/AAC"

    # MPEG-1 / MPEG-2 / MPEG-2.5 Layer III (layer bits == 01)
    version_bits = (data[1] >> 3) & 0x03
    layer_bits = (data[1] >> 1) & 0x03
    bitrate_idx = (data[2] >> 4) & 0x0F
    sr_idx = (data[2] >> 2) & 0x03
    padding = (data[2] >> 1) & 0x01
    if version_bits != 1 and layer_bits == 1 and 1 <= bitrate_idx <= 14 and sr_idx < 3:
        base_sr = _MP3_SAMPLERATES_V1[sr_idx]
        if version_bits == 3:
            sr = base_sr
            bitrate = _MP3_BITRATES_V1_L3[bitrate_idx] * 1000
            coeff = 144
        else:
            sr = base_sr // 2 if version_bits == 2 else base_sr // 4
            bitrate = _MP3_BITRATES_V2_L3[bitrate_idx] * 1000
            coeff = 72
        frame_len = (coeff * bitrate) // sr + padding
        if frame_len >= 24 and frame_len + 2 <= len(data):
            if data[frame_len] == 0xFF and (data[frame_len + 1] & 0xFE) == (data[1] & 0xFE):
                return "MP3"

    return None


def sanitize_secret(text: str, api_key: str = "") -> str:
    """Redact Sarvam subscription keys from any surfaced error string or log message."""
    cleaned = text or ""
    if api_key and api_key.strip():
        cleaned = cleaned.replace(api_key.strip(), "***REDACTED***")
    cleaned = _KEY_HEADER_RE.sub(r"\1***REDACTED***", cleaned)
    return cleaned


def map_language_to_sarvam(language: str | None) -> str:
    """Map ThulasiConnect language codes/aliases to Sarvam Realtime BCP-47 values."""
    return normalize_language_code(language)


def build_sarvam_keyterms(custom_csv: str | None = None) -> list[str]:
    """Validate and bound medical keyterms (max 50 items, max 64 chars each)."""
    raw_items = (
        [part.strip() for part in custom_csv.split(",") if part.strip()]
        if custom_csv and custom_csv.strip()
        else list(CURATED_PHARMACY_KEYTERMS)
    )
    seen: set[str] = set()
    bounded: list[str] = []
    for term in raw_items:
        trimmed = term[:64].strip()
        if not trimmed:
            continue
        key = trimmed.lower()
        if key in seen:
            continue
        seen.add(key)
        bounded.append(trimmed)
        if len(bounded) >= 50:
            break
    return bounded


def build_sarvam_ws_url(
    *,
    base_url: str,
    model: str = "saaras:v4",
    language: str | None = "auto",
    sample_rate: int = 16000,
    endpointing: str = "vad",
    keyterms: list[str] | None = None,
) -> str:
    """Build the Sarvam AI Saaras v4 Realtime WebSocket URL with documented query parameters."""
    if sample_rate not in (8000, 16000):
        raise ValueError(f"Sarvam Realtime supports sample_rate 8000 or 16000 Hz (got {sample_rate}).")

    params: dict[str, str] = {
        "model": model or "saaras:v4",
        "language_code": map_language_to_sarvam(language),
        "encoding": "linear16",
        "sample_rate": str(sample_rate),
        "endpointing": endpointing if endpointing in ("vad", "manual") else "vad",
    }
    if keyterms and params["model"] == "saaras:v4":
        validated_terms = [t[:64].strip() for t in keyterms if t and t.strip()][:50]
        if validated_terms:
            params["keyterms"] = json.dumps(validated_terms, ensure_ascii=False)

    sep = "&" if "?" in base_url else "?"
    return f"{base_url}{sep}{urlencode(params)}"


def validate_pcm_bytes(
    data: bytes,
    *,
    expected_sample_rate: int = 16000,
    max_frame_seconds: int = 4,
) -> None:
    """Validate mono 16-bit PCM binary input, rejecting WebM/Opus/WAV/FLAC/MP3/AAC containers."""
    if not data:
        return

    container_name: str | None = None
    if data.startswith(b"\x1a\x45\xdf\xa3"):
        container_name = "WebM/EBML"
    elif data.startswith(b"OggS\x00"):
        container_name = "Ogg/Opus"
    elif len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        container_name = "WAV/RIFF container"
    elif data.startswith(b"fLaC"):
        container_name = "FLAC"
    elif (
        len(data) >= 10
        and data[:3] == b"ID3"
        and data[3] in (2, 3, 4)
        and data[4] == 0x00
        and ((data[6] | data[7] | data[8] | data[9]) & 0x80) == 0
    ):
        container_name = "MP3/ID3"
    else:
        container_name = _looks_like_mpeg_or_adts_stream(data)

    if container_name is not None:
        raise TranscriptionProviderError(
            provider="sarvam",
            code="INVALID_AUDIO_CONTAINER",
            message=f"Rejected compressed/container audio ({container_name}); mono 16-bit linear16 PCM is required.",
            recoverable=False,
        )

    if len(data) % 2 != 0:
        raise TranscriptionProviderError(
            provider="sarvam",
            code="INVALID_PCM_ALIGNMENT",
            message=f"Invalid linear16 PCM byte length ({len(data)}): must be a multiple of 2 bytes.",
            recoverable=False,
        )

    max_bytes = max(expected_sample_rate, 8000) * 2 * max(max_frame_seconds, 1)
    if len(data) > max_bytes:
        raise TranscriptionProviderError(
            provider="sarvam",
            code="FRAME_TOO_LARGE",
            message=f"Incoming PCM frame exceeds {max_bytes}-byte safety cap ({len(data)} bytes).",
            recoverable=False,
        )


def encode_audio_input_event(pcm_chunk: bytes) -> dict[str, str]:
    """Wrap raw mono linear16 PCM chunk into Sarvam Realtime `audio_input` JSON frame."""
    return {
        "event": "audio_input",
        "audio": base64.b64encode(pcm_chunk).decode("ascii"),
    }


def _extract_optional_float(payload: dict[str, Any], *keys: str) -> float | None:
    for key in keys:
        val = payload.get(key)
        if val is not None:
            try:
                return float(val)
            except (TypeError, ValueError):
                return None
    return None


def _extract_optional_str(payload: dict[str, Any], *keys: str) -> str | None:
    for key in keys:
        val = payload.get(key)
        if val is not None and str(val).strip():
            return str(val).strip()
    return None


class SarvamRealtimeSession:
    """Concurrent streaming WebSocket proxy session for Sarvam Saaras v4 Realtime STT.

    Maintains bounded uplink queueing and an ephemeral <= `buffer_max_seconds` RAM replay
    ring buffer cleared on `transcript.final` and teardown. If an unexpected upstream drop
    occurs between VAD finals, uncommitted frames in the bounded ring buffer (<= 4s) may be
    replayed once on reconnect.
    """

    def __init__(
        self,
        *,
        api_key: str,
        ws_url: str = "wss://api.sarvam.ai/speech-to-text-realtime/ws",
        model: str = "saaras:v4",
        language: str = "auto",
        sample_rate: int = 16000,
        speaker_label: str = "Unknown speaker",
        endpointing: str = "vad",
        keyterms: list[str] | None = None,
        chunk_bytes: int = 3200,
        max_reconnect_attempts: int = 3,
        buffer_max_seconds: int = 4,
        on_event: Callable[[dict[str, Any]], Awaitable[None]],
        ws_connect_fn: Callable[..., Any] | None = None,
    ) -> None:
        if not api_key or not api_key.strip():
            raise TranscriptionProviderNotConfiguredError(
                provider="sarvam",
                message="Sarvam AI Speech-to-Text is not configured (SARVAM_API_KEY is missing).",
            )
        if sample_rate not in (8000, 16000):
            raise TranscriptionProviderError(
                provider="sarvam",
                code="UNSUPPORTED_SAMPLE_RATE",
                message=f"Sarvam Realtime requires 8000 or 16000 Hz sample_rate (got {sample_rate}).",
                recoverable=False,
            )

        self._api_key = api_key.strip()
        self._ws_base_url = ws_url
        self._model = model
        self._language = language
        self._sample_rate = sample_rate
        self._speaker_label = speaker_label
        self._endpointing = endpointing
        self._keyterms = keyterms if keyterms is not None else build_sarvam_keyterms()
        self._chunk_bytes = max(320, chunk_bytes - (chunk_bytes % 2))
        self._max_reconnect_attempts = max(0, max_reconnect_attempts)
        self._max_buffer_bytes = max(1, buffer_max_seconds) * sample_rate * 2
        self._on_event = on_event
        self._ws_connect_fn = ws_connect_fn or websockets.connect

        self._send_queue: asyncio.Queue[tuple[str, Any]] = asyncio.Queue(maxsize=128)
        self._replay_chunks: deque[bytes] = deque()
        self._replay_bytes = 0
        self._pending_partial = bytearray()

        self._runner_task: asyncio.Task[None] | None = None
        self._ready_event = asyncio.Event()
        self._session_end_event = asyncio.Event()
        self._fatal_startup_error: TranscriptionProviderError | None = None
        self.last_error: TranscriptionProviderError | None = None
        self._closing = False
        self._closed = False
        self._request_id: str | None = None
        self._segment_counter = 0
        self._seen_final_utterances: set[tuple[int | None, str]] = set()

    @property
    def request_id(self) -> str | None:
        return self._request_id

    async def start(self) -> None:
        """Open initial upstream Sarvam Realtime WebSocket and start concurrent pump loop."""
        self._runner_task = asyncio.create_task(self._run_lifecycle(), name="sarvam-realtime-session")
        await self._ready_event.wait()
        if self._fatal_startup_error is not None:
            raise self._fatal_startup_error

    def _record_replay_chunk(self, chunk: bytes) -> None:
        self._replay_chunks.append(chunk)
        self._replay_bytes += len(chunk)
        while self._replay_bytes > self._max_buffer_bytes and self._replay_chunks:
            evicted = self._replay_chunks.popleft()
            self._replay_bytes -= len(evicted)
            del evicted

    def _clear_replay_buffer(self) -> None:
        self._replay_chunks.clear()
        self._replay_bytes = 0

    async def _enqueue(self, kind: str, payload: Any) -> None:
        if self._closed:
            return
        if self._send_queue.full() and kind == "audio":
            # Keep bounded queue non-blocking under slow upstream by shedding oldest unsent audio frame
            try:
                _old = self._send_queue.get_nowait()
                self._send_queue.task_done()
                del _old
            except asyncio.QueueEmpty:
                pass
        await self._send_queue.put((kind, payload))

    async def send_pcm_bytes(self, pcm_bytes: bytes) -> None:
        """Validate mono linear16 PCM and slice into ~100ms (3200-byte) Realtime audio_input frames."""
        validate_pcm_bytes(pcm_bytes, expected_sample_rate=self._sample_rate)
        if not pcm_bytes or self._closed:
            return

        self._pending_partial.extend(pcm_bytes)
        while len(self._pending_partial) >= self._chunk_bytes:
            chunk = bytes(self._pending_partial[: self._chunk_bytes])
            del self._pending_partial[: self._chunk_bytes]
            self._record_replay_chunk(chunk)
            await self._enqueue("audio", chunk)

    async def update_config(self, *, language: str | None = None, speaker_label: str | None = None) -> None:
        if language:
            self._language = language
            await self._enqueue(
                "json",
                {
                    "event": "config.update",
                    "language_code": map_language_to_sarvam(language),
                },
            )
        if speaker_label:
            self._speaker_label = speaker_label

    async def flush(self) -> None:
        """Forward any partial aligned tail chunk and trigger manual flush if in manual mode."""
        await self._flush_partial_chunk()
        if self._endpointing == "manual":
            await self._enqueue("json", {"event": "flush"})

    async def _flush_partial_chunk(self) -> None:
        if len(self._pending_partial) >= 2:
            even_len = len(self._pending_partial) - (len(self._pending_partial) % 2)
            tail = bytes(self._pending_partial[:even_len])
            del self._pending_partial[:even_len]
            if tail:
                self._record_replay_chunk(tail)
                await self._enqueue("audio", tail)
        self._pending_partial.clear()

    async def finish(self, timeout_seconds: float = 2.5) -> None:
        """Flush valid partial PCM, send graceful end signal, wait bounded time for trailing finals."""
        if self._closed:
            return
        self._closing = True
        await self._flush_partial_chunk()
        if self._endpointing == "manual":
            await self._enqueue("json", {"event": "flush"})
        await self._enqueue("end", {"event": "end"})

        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(self._session_end_event.wait(), timeout=timeout_seconds)

        await self.close()

    async def close(self) -> None:
        """Terminate background tasks and immediately clear ephemeral audio buffers."""
        self._closing = True
        self._closed = True
        if self._runner_task and not self._runner_task.done():
            self._runner_task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._runner_task
        self._pending_partial.clear()
        self._clear_replay_buffer()
        while not self._send_queue.empty():
            try:
                _item = self._send_queue.get_nowait()
                self._send_queue.task_done()
                del _item
            except asyncio.QueueEmpty:
                break

    async def _emit_safe(self, event_payload: dict[str, Any]) -> None:
        await self._on_event(event_payload)

    async def _handle_upstream_message(self, raw_message: str | bytes) -> bool:
        """Process a single Sarvam server JSON event. Returns False when session ends cleanly."""
        if isinstance(raw_message, bytes):
            raw_message = raw_message.decode("utf-8", errors="replace")
        try:
            payload = json.loads(raw_message)
        except json.JSONDecodeError:
            return True
        if not isinstance(payload, dict):
            return True

        event_name = str(payload.get("event") or payload.get("type") or "").strip().lower()

        if event_name == "session.begin":
            self._request_id = _extract_optional_str(payload, "request_id")
            self._ready_event.set()
            return True

        if event_name in ("vad.speech_start", "vad.speech_end"):
            await self._emit_safe(
                {
                    "type": "vad",
                    "state": "speech_start" if event_name.endswith("speech_start") else "speech_end",
                }
            )
            return True

        if event_name == "transcript.partial":
            text = _extract_optional_str(payload, "transcript", "text") or ""
            raw_lang = _extract_optional_str(payload, "language_code", "language")
            lang = None if (raw_lang and raw_lang.lower() == "unknown") else raw_lang
            utt_idx = payload.get("utterance_idx")
            await self._emit_safe(
                {
                    "type": "partial",
                    "event": "transcript.partial",
                    "utterance_idx": utt_idx if isinstance(utt_idx, int) else None,
                    "text": text,
                    "language": lang,
                    "is_final": False,
                    "provider": "sarvam",
                    "model_used": self._model,
                    "audio_retained": False,
                }
            )
            return True

        if event_name == "transcript.final":
            self._clear_replay_buffer()
            text = _extract_optional_str(payload, "transcript", "text")
            if text:
                raw_utt = payload.get("utterance_idx")
                utt_idx = raw_utt if isinstance(raw_utt, int) else None
                dedup_key = (utt_idx, text.strip())
                if dedup_key in self._seen_final_utterances:
                    return True
                self._seen_final_utterances.add(dedup_key)

                raw_lang = _extract_optional_str(payload, "language_code", "language")
                lang = None if (raw_lang and raw_lang.lower() == "unknown") else raw_lang
                conf = _extract_optional_float(payload, "language_confidence", "confidence")
                start_s = _extract_optional_float(payload, "start_s", "start_seconds")
                end_s = _extract_optional_float(payload, "end_s", "end_seconds")

                seg_dict: dict[str, Any] = {
                    "text": text,
                    "language": lang,
                    "confidence": conf,
                    "speaker_label": self._speaker_label,
                    "is_final": True,
                    "provider": "sarvam",
                    "model_used": self._model,
                }
                if start_s is not None:
                    seg_dict["start_seconds"] = start_s
                if end_s is not None:
                    seg_dict["end_seconds"] = end_s

                normalized = TranscriptNormalizer.normalize(
                    {
                        "text": text,
                        "language": lang,
                        "language_probability": _extract_optional_float(
                            payload, "language_probability", "language_confidence"
                        ),
                        "segments": [seg_dict],
                    },
                    provider="sarvam",
                    model_used=self._model,
                    default_speaker_label=self._speaker_label,
                )
                segments_payload, self._segment_counter = TranscriptNormalizer.to_ws_segments_payload(
                    normalized,
                    starting_sequence_index=self._segment_counter,
                )
                await self._emit_safe(
                    {
                        "type": "segments",
                        "event": "transcript.final",
                        "segments": segments_payload,
                        "provider": "sarvam",
                        "model_used": self._model,
                        "fallback_used": False,
                        "detected_language": normalized.language,
                        "language_probability": normalized.language_probability,
                        "audio_retained": False,
                    }
                )
            return True

        if event_name == "session.end":
            self._session_end_event.set()
            return False

        if event_name == "error":
            code = _extract_optional_str(payload, "code") or "SARVAM_STREAM_ERROR"
            msg = sanitize_secret(
                _extract_optional_str(payload, "message") or "Sarvam Realtime error.",
                self._api_key,
            )
            status_code = payload.get("status_code")
            is_rate_limit = status_code == 429 or "rate_limit" in code.lower() or "429" in msg
            if is_rate_limit and code == "SARVAM_STREAM_ERROR":
                code = "SARVAM_RATE_LIMIT"
            code_lower = code.lower()
            is_fatal = (
                bool(payload.get("is_fatal", False))
                or status_code in (400, 401, 403, 422)
                or any(
                    token in code_lower
                    for token in ("auth", "subscription_key", "api_key", "unauthorized", "forbidden")
                )
            )
            raise TranscriptionProviderError(
                provider="sarvam",
                code=code,
                message=msg,
                recoverable=not is_fatal,
            )

        return True

    async def _pump_single_connection(self, ws: Any, *, replay_on_connect: bool) -> None:
        # Wait briefly for session.begin when upstream emits it
        try:
            first_raw = await asyncio.wait_for(ws.recv(), timeout=5.0)
            should_continue = await self._handle_upstream_message(first_raw)
            self._ready_event.set()
            if not should_continue:
                return
        except TimeoutError as exc:
            raise TranscriptionProviderError(
                provider="sarvam",
                code="SARVAM_HANDSHAKE_TIMEOUT",
                message="Timed out waiting for Sarvam session initialization.",
                recoverable=True,
            ) from exc

        if replay_on_connect and self._replay_chunks:
            for chunk in list(self._replay_chunks):
                await ws.send(json.dumps(encode_audio_input_event(chunk)))

        async def _sender_loop() -> None:
            while True:
                kind, payload = await self._send_queue.get()
                try:
                    if kind == "audio":
                        await ws.send(json.dumps(encode_audio_input_event(payload)))
                        del payload
                    elif kind == "json":
                        await ws.send(json.dumps(payload))
                    elif kind == "end":
                        await ws.send(json.dumps(payload))
                        return
                finally:
                    self._send_queue.task_done()

        async def _receiver_loop() -> None:
            async for msg in ws:
                keep_going = await self._handle_upstream_message(msg)
                if not keep_going:
                    return

        sender_task = asyncio.create_task(_sender_loop(), name="sarvam-sender")
        receiver_task = asyncio.create_task(_receiver_loop(), name="sarvam-receiver")
        try:
            done, pending = await asyncio.wait(
                {sender_task, receiver_task},
                return_when=asyncio.FIRST_EXCEPTION,
            )
            for finished in done:
                exc = finished.exception()
                if exc is not None:
                    raise exc

            if receiver_task in done and sender_task in pending:
                # Cancel sender task cleanly, then treat unexpected EOF (without session.end) as recoverable
                sender_task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await sender_task
                if not self._closing and not self._session_end_event.is_set():
                    raise TranscriptionProviderError(
                        provider="sarvam",
                        code="SARVAM_UNEXPECTED_CLOSE",
                        message="Sarvam Realtime connection closed unexpectedly.",
                        recoverable=True,
                    )
            elif sender_task in done and receiver_task in pending:
                # Graceful "end" sent -> await bounded trailing finals / session.end
                try:
                    await asyncio.wait_for(receiver_task, timeout=2.5)
                except TimeoutError:
                    receiver_task.cancel()
                    with contextlib.suppress(asyncio.CancelledError):
                        await receiver_task
        finally:
            for task in (sender_task, receiver_task):
                if not task.done():
                    task.cancel()
                    with contextlib.suppress(asyncio.CancelledError, Exception):
                        await task

    async def _run_lifecycle(self) -> None:
        attempt = 0
        url = build_sarvam_ws_url(
            base_url=self._ws_base_url,
            model=self._model,
            language=self._language,
            sample_rate=self._sample_rate,
            endpointing=self._endpointing,
            keyterms=self._keyterms,
        )
        headers = {"Api-Subscription-Key": self._api_key}

        while not self._closed:
            try:
                async with self._ws_connect_fn(url, additional_headers=headers, open_timeout=8.0) as ws:
                    if attempt > 0:
                        await self._emit_safe({"type": "status", "state": "listening"})
                    await self._pump_single_connection(ws, replay_on_connect=(attempt > 0))
                    self._session_end_event.set()
                    return
            except asyncio.CancelledError:
                raise
            except TranscriptionProviderError as exc:
                safe_msg = sanitize_secret(exc.message, self._api_key)
                if not self._ready_event.is_set() and not exc.recoverable:
                    self._fatal_startup_error = TranscriptionProviderError(
                        provider="sarvam",
                        code=exc.code,
                        message=safe_msg,
                        recoverable=False,
                    )
                    self._ready_event.set()
                    return
                if not exc.recoverable or self._closing or attempt >= self._max_reconnect_attempts:
                    final_err = TranscriptionProviderError(
                        provider="sarvam",
                        code=exc.code,
                        message=safe_msg,
                        recoverable=False,
                    )
                    self.last_error = final_err
                    await self._emit_safe(
                        {
                            "type": "error",
                            "code": final_err.code,
                            "provider": "sarvam",
                            "message": final_err.message,
                        }
                    )
                    await self._emit_safe({"type": "status", "state": "error"})
                    self._ready_event.set()
                    self._session_end_event.set()
                    return
            except Exception as exc:
                safe_msg = sanitize_secret(str(exc), self._api_key)
                raw_status = getattr(getattr(exc, "response", None), "status_code", None)
                if raw_status in (401, 403):
                    auth_err = TranscriptionProviderError(
                        provider="sarvam",
                        code="SARVAM_AUTH_FAILED",
                        message="Sarvam AI authentication failed. Verify backend SARVAM_API_KEY.",
                        recoverable=False,
                    )
                    self.last_error = auth_err
                    if not self._ready_event.is_set():
                        self._fatal_startup_error = auth_err
                        self._ready_event.set()
                        return
                    await self._emit_safe(
                        {
                            "type": "error",
                            "code": auth_err.code,
                            "provider": "sarvam",
                            "message": auth_err.message,
                        }
                    )
                    await self._emit_safe({"type": "status", "state": "error"})
                    self._session_end_event.set()
                    return

                if self._closing or attempt >= self._max_reconnect_attempts:
                    err_code = "SARVAM_RATE_LIMIT" if raw_status == 429 else "SARVAM_UNAVAILABLE"
                    err_msg = (
                        "Sarvam AI rate limit reached."
                        if raw_status == 429
                        else f"Sarvam Realtime connection failed: {safe_msg}"
                    )
                    unavail_err = TranscriptionProviderError(
                        provider="sarvam",
                        code=err_code,
                        message=err_msg,
                        recoverable=False,
                    )
                    self.last_error = unavail_err
                    if not self._ready_event.is_set():
                        self._fatal_startup_error = unavail_err
                        self._ready_event.set()
                        return
                    await self._emit_safe(
                        {
                            "type": "error",
                            "code": err_code,
                            "provider": "sarvam",
                            "message": err_msg,
                        }
                    )
                    await self._emit_safe({"type": "status", "state": "error"})
                    self._session_end_event.set()
                    return

            attempt += 1
            await self._emit_safe(
                {
                    "type": "status",
                    "state": "reconnecting",
                    "attempt": attempt,
                    "max_attempts": self._max_reconnect_attempts,
                }
            )
            delay = _BACKOFF_DELAYS_SECONDS[min(attempt - 1, len(_BACKOFF_DELAYS_SECONDS) - 1)]
            await asyncio.sleep(delay)


class SarvamProvider(TranscriptionProvider):
    """Provider adapter registering Sarvam AI Saaras v4 Realtime inside TranscriptionService."""

    provider_id = "sarvam"
    display_name = "Sarvam AI Saaras v4 Realtime"
    is_external_api = True
    supports_streaming = True
    supports_diarization = False

    def create_realtime_session(
        self,
        *,
        language: str = "auto",
        sample_rate: int = 16000,
        speaker_label: str = "Unknown speaker",
        on_event: Callable[[dict[str, Any]], Awaitable[None]],
        ws_connect_fn: Callable[..., Any] | None = None,
    ) -> SarvamRealtimeSession:
        settings = get_settings()
        return SarvamRealtimeSession(
            api_key=settings.sarvam_api_key,
            ws_url=settings.sarvam_ws_url,
            model=settings.sarvam_stt_model,
            language=language,
            sample_rate=sample_rate,
            speaker_label=speaker_label,
            endpointing=settings.sarvam_endpointing,
            keyterms=build_sarvam_keyterms(settings.sarvam_keyterms_csv),
            chunk_bytes=settings.sarvam_chunk_bytes,
            max_reconnect_attempts=settings.sarvam_reconnect_max_attempts,
            buffer_max_seconds=settings.sarvam_buffer_max_seconds,
            on_event=on_event,
            ws_connect_fn=ws_connect_fn,
        )

    def get_status(self) -> dict[str, Any]:
        settings = get_settings()
        configured = bool((settings.sarvam_api_key or "").strip())
        return {
            "provider": self.provider_id,
            "display_name": self.display_name,
            "engine": "sarvam",
            "configured": configured,
            "ready": configured,
            "status": "READY" if configured else "NOT CONFIGURED",
            "is_external_api": self.is_external_api,
            "supports_streaming": self.supports_streaming,
            "supports_diarization": self.supports_diarization,
            "ws_url": settings.sarvam_ws_url,
            "model_size": None,
            "model_identifier": settings.sarvam_stt_model,
            "sample_rate": settings.sarvam_sample_rate,
            "endpointing": settings.sarvam_endpointing,
            "audio_storage_enabled": False,
            "speaker_diarization_mode": "excluded_v1",
            "supported_languages": get_supported_language_codes(include_auto=True),
            "message": (
                "Sarvam AI Saaras v4 Realtime configured and ready (API key stored on backend only)."
                if configured
                else "SARVAM_API_KEY is not configured in backend environment."
            ),
        }

    def transcribe_pcm_int16(
        self,
        pcm_bytes: bytes,
        *,
        sample_rate: int = 16000,
        offset_seconds: float = 0.0,
        language: str | None = None,
        speaker_label: str = "Unknown speaker",
    ) -> dict[str, Any]:
        """Single-shot synchronous fallback helper streaming one in-memory PCM buffer over Realtime."""
        settings = get_settings()
        if not (settings.sarvam_api_key or "").strip():
            try:
                raise TranscriptionProviderNotConfiguredError(
                    provider=self.provider_id,
                    message="SARVAM_API_KEY is not configured in backend environment.",
                )
            finally:
                del pcm_bytes

        validate_pcm_bytes(pcm_bytes, expected_sample_rate=sample_rate, max_frame_seconds=30)

        async def _run_once(audio_payload: bytes) -> dict[str, Any]:
            collected_segments: list[NormalizedTranscriptSegment] = []
            detected_lang: str | None = None
            lang_prob: float | None = None
            last_error: TranscriptionProviderError | None = None

            async def _collect(evt: dict[str, Any]) -> None:
                nonlocal detected_lang, lang_prob, last_error
                if evt.get("type") == "segments":
                    for s in evt.get("segments", []):
                        collected_segments.append(
                            NormalizedTranscriptSegment(
                                start_seconds=float(s.get("start_seconds") or offset_seconds),
                                end_seconds=float(s.get("end_seconds") or offset_seconds),
                                text=str(s.get("text") or ""),
                                language=s.get("language"),
                                confidence=s.get("confidence"),
                                speaker_label=str(s.get("speaker_label") or speaker_label),
                                is_final=bool(s.get("is_final", True)),
                                provider="sarvam",
                                model_used=settings.sarvam_stt_model,
                            )
                        )
                    if evt.get("detected_language"):
                        detected_lang = str(evt["detected_language"])
                    if evt.get("language_probability") is not None:
                        lang_prob = float(evt["language_probability"])
                elif evt.get("type") == "error":
                    last_error = TranscriptionProviderError(
                        provider="sarvam",
                        code=str(evt.get("code") or "SARVAM_ERROR"),
                        message=str(evt.get("message") or "Sarvam streaming failed."),
                    )

            session = self.create_realtime_session(
                language=language or "auto",
                sample_rate=sample_rate,
                speaker_label=speaker_label,
                on_event=_collect,
            )
            try:
                await session.start()
                await session.send_pcm_bytes(audio_payload)
                await session.finish(timeout_seconds=3.0)
            finally:
                await session.close()
                del audio_payload

            if last_error is not None and not collected_segments:
                raise last_error

            return {
                "segments": collected_segments,
                "text": "\n".join(s.text for s in collected_segments),
                "language": detected_lang,
                "language_probability": lang_prob,
                "model_used": settings.sarvam_stt_model,
            }

        try:
            return asyncio.run(_run_once(pcm_bytes))
        finally:
            del pcm_bytes


__all__ = [
    "CURATED_PHARMACY_KEYTERMS",
    "NormalizedTranscriptResult",
    "SarvamProvider",
    "SarvamRealtimeSession",
    "build_sarvam_keyterms",
    "build_sarvam_ws_url",
    "encode_audio_input_event",
    "map_language_to_sarvam",
    "sanitize_secret",
    "validate_pcm_bytes",
]
