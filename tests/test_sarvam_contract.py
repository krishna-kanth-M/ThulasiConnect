"""Priority 4 Mocked Contract, Protocol, Security, and Resilience Tests for Sarvam Saaras v4 Realtime."""

from __future__ import annotations

import asyncio
import base64
import json
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import Settings, get_settings, validate_production_security  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.models.operations import CallTranscript  # noqa: E402
from app.services.transcription.models import TranscriptionProviderError  # noqa: E402
from app.services.transcription.sarvam_client import (  # noqa: E402
    SarvamRealtimeSession,
    build_sarvam_keyterms,
    build_sarvam_ws_url,
    sanitize_secret,
    validate_pcm_bytes,
)
from app.services.transcription_service import transcription_service  # noqa: E402

DEV_PASSWORD = "ThulasiDev#2026"
FAKE_SARVAM_KEY = "sk_sarvam_9a8b7c6d5e4f3210fedcba9876543210"


def _login(client: TestClient, email: str) -> str:
    resp = client.post("/api/auth/login", json={"email": email, "password": DEV_PASSWORD})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


class _FakeSarvamUpstreamWS:
    """In-memory async mock mimicking wss://api.sarvam.ai/speech-to-text-realtime/ws."""

    def __init__(
        self,
        *,
        on_send: Any = None,
        scripted_messages: list[str] | None = None,
        drop_after_audio_count: int | None = None,
    ) -> None:
        self.sent_texts: list[str] = []
        self.closed = False
        self._incoming: asyncio.Queue[str | None] = asyncio.Queue()
        self._on_send = on_send
        self._audio_count = 0
        self._drop_after_audio_count = drop_after_audio_count
        for raw in scripted_messages or [json.dumps({"event": "session.begin", "request_id": "req-mock-001"})]:
            self._incoming.put_nowait(raw)

    async def recv(self) -> str:
        item = await self._incoming.get()
        if item is None:
            raise ConnectionError("Simulated upstream disconnect")
        return item

    async def send(self, payload: str) -> None:
        self.sent_texts.append(payload)
        parsed = json.loads(payload)
        if parsed.get("event") == "audio_input":
            self._audio_count += 1
            if self._drop_after_audio_count is not None and self._audio_count >= self._drop_after_audio_count:
                self._incoming.put_nowait(None)
                return
        if self._on_send:
            await self._on_send(parsed, self._incoming)

    def __aiter__(self):
        return self

    async def __anext__(self) -> str:
        item = await self._incoming.get()
        if item is None:
            raise ConnectionError("Simulated mid-stream WebSocket drop")
        if item == "__CLOSE_OK__":
            raise StopAsyncIteration
        return item

    async def close(self) -> None:
        self.closed = True


def test_sarvam_url_query_params_and_keyterms_limits() -> None:
    oversized = [f"MedTerm_{i}_" + ("x" * 70) for i in range(65)]
    terms = build_sarvam_keyterms(",".join(oversized))
    assert len(terms) == 50
    assert all(len(t) <= 64 for t in terms)

    url = build_sarvam_ws_url(
        base_url="wss://api.sarvam.ai/speech-to-text-realtime/ws",
        model="saaras:v4",
        language="ta",
        sample_rate=16000,
        endpointing="vad",
        keyterms=["Dolo 650", "Azithromycin"],
    )
    parsed = urlparse(url)
    qs = parse_qs(parsed.query)
    assert f"{parsed.scheme}://{parsed.netloc}{parsed.path}" == "wss://api.sarvam.ai/speech-to-text-realtime/ws"
    assert qs["model"] == ["saaras:v4"]
    assert qs["language_code"] == ["ta-IN"]
    assert qs["encoding"] == ["linear16"]
    assert "input_audio_codec" not in qs
    assert "channels" not in qs
    assert qs["sample_rate"] == ["16000"]
    assert qs["endpointing"] == ["vad"]
    assert json.loads(qs["keyterms"][0]) == ["Dolo 650", "Azithromycin"]


def test_production_secret_validation_and_sanitization() -> None:
    strong_secret = "9f4a2b8c1d7ecc32ff675d54a1b2c3d4e5f60123456789abcdef0123456789ab"

    missing = Settings(
        app_env="production",
        app_secret_key=strong_secret,
        jwt_secret_key=strong_secret,
        transcription_provider="sarvam",
        sarvam_api_key="",
        cors_allowed_origins="https://thulasiconnect.vercel.app",
    )
    with pytest.raises(RuntimeError, match="SARVAM_API_KEY"):
        validate_production_security(missing)

    placeholder = Settings(
        app_env="production",
        app_secret_key=strong_secret,
        jwt_secret_key=strong_secret,
        transcription_provider="sarvam",
        sarvam_api_key="replace-with-placeholder-key",
        cors_allowed_origins="https://thulasiconnect.vercel.app",
    )
    with pytest.raises(RuntimeError, match="SARVAM_API_KEY"):
        validate_production_security(placeholder)

    valid = Settings(
        app_env="production",
        app_secret_key=strong_secret,
        jwt_secret_key=strong_secret,
        transcription_provider="sarvam",
        sarvam_api_key=FAKE_SARVAM_KEY,
        cors_allowed_origins="https://thulasiconnect.vercel.app",
    )
    validate_production_security(valid)

    sanitized = sanitize_secret(f"Handshake rejected Api-Subscription-Key={FAKE_SARVAM_KEY}", FAKE_SARVAM_KEY)
    assert FAKE_SARVAM_KEY not in sanitized
    assert "***REDACTED***" in sanitized


def test_pcm_and_webm_validation_rejections() -> None:
    validate_pcm_bytes(b"\x01\x00" * 1600, expected_sample_rate=16000)
    # Empty frame is safely ignored
    validate_pcm_bytes(b"", expected_sample_rate=16000)

    # Quiet negative raw linear16 LE samples (-1 = 0xFFFF, -257 = 0xFFFE, -1025 = 0xFFFB, -4097 = 0xEFFF)
    # previously triggered a false-positive MP3/AAC header rejection — MUST pass as valid PCM!
    for sample_pair in (b"\xff\xff", b"\xff\xfe", b"\xff\xfb", b"\xff\xf1", b"\xff\xef"):
        validate_pcm_bytes(sample_pair + (b"\x00\x00" * 1599), expected_sample_rate=16000)

    # Genuine multi-frame MP3 (MPEG-1 Layer III 128kbps 44.1kHz -> 417-byte frame) MUST be rejected
    mp3_frame = b"\xff\xfb\x90\x00" + (b"\x00" * (417 - 4))
    with pytest.raises(TranscriptionProviderError) as mp3_exc:
        validate_pcm_bytes(mp3_frame + mp3_frame)
    assert mp3_exc.value.code == "INVALID_AUDIO_CONTAINER"

    # Genuine multi-frame ADTS AAC (7-byte header + second sync at frame_len=16) MUST be rejected
    adts_header = bytes([0xFF, 0xF1, 0x50, 0x80, 0x02, 0x1F, 0xFC])  # sr_idx=4, frame_len=16
    adts_frame = adts_header + (b"\x00" * (16 - 7))
    with pytest.raises(TranscriptionProviderError) as aac_exc:
        validate_pcm_bytes(adts_frame + adts_frame)
    assert aac_exc.value.code == "INVALID_AUDIO_CONTAINER"

    # ID3v2 header MUST be rejected
    with pytest.raises(TranscriptionProviderError) as id3_exc:
        validate_pcm_bytes(b"ID3\x03\x00\x00\x00\x00\x00\x10" + (b"\x00" * 20))
    assert id3_exc.value.code == "INVALID_AUDIO_CONTAINER"

    with pytest.raises(TranscriptionProviderError) as webm_exc:
        validate_pcm_bytes(b"\x1a\x45\xdf\xa3\x9f\x42\x86\x81")
    assert webm_exc.value.code == "INVALID_AUDIO_CONTAINER"

    with pytest.raises(TranscriptionProviderError) as ogg_exc:
        validate_pcm_bytes(b"OggS\x00\x02")
    assert ogg_exc.value.code == "INVALID_AUDIO_CONTAINER"

    with pytest.raises(TranscriptionProviderError) as align_exc:
        validate_pcm_bytes(b"\x00\x01\x02")
    assert align_exc.value.code == "INVALID_PCM_ALIGNMENT"

    with pytest.raises(TranscriptionProviderError) as big_exc:
        validate_pcm_bytes(b"\x00\x00" * (16000 * 5), expected_sample_rate=16000)
    assert big_exc.value.code == "FRAME_TOO_LARGE"


def test_owner_revoked_missing_key_and_health_privacy(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TRANSCRIPTION_PROVIDER", "sarvam")
    monkeypatch.setenv("TRANSCRIPTION_FALLBACK_ENABLED", "false")
    monkeypatch.setenv("SARVAM_API_KEY", "")
    get_settings.cache_clear()

    try:
        with TestClient(app) as client:
            owner_tok = _login(client, "owner@thulasipharmacy.local")
            ph_tok = _login(client, "pharmacist.rspuram@thulasipharmacy.local")

            # Owner blocked cleanly with WS 1008
            with client.websocket_connect("/api/ws/transcription/live") as ws:
                ws.send_json({"type": "auth", "token": owner_tok})
                err = ws.receive_json()
                assert err["code"] == "FORBIDDEN"
                with pytest.raises(WebSocketDisconnect) as ws_exc:
                    ws.receive_json()
                assert ws_exc.value.code == 1008

            # Missing SARVAM_API_KEY -> clear error without connecting upstream or exposing key
            with client.websocket_connect("/api/ws/transcription/live") as ws:
                ws.send_json({"type": "auth", "token": ph_tok, "language": "auto", "sample_rate": 16000})
                err = ws.receive_json()
                assert err["type"] == "error"
                assert err["code"] == "PROVIDER_NOT_CONFIGURED"
                assert err["provider"] == "sarvam"

            # System Health shows NOT CONFIGURED when key absent, READY without leaking key when set
            health_unconf = client.get("/api/admin/system-health", headers={"Authorization": f"Bearer {owner_tok}"}).json()
            stt_comp = next(c for c in health_unconf["components"] if c["key"] == "speech_to_text")
            assert stt_comp["status"] == "NOT CONFIGURED"

            monkeypatch.setenv("SARVAM_API_KEY", FAKE_SARVAM_KEY)
            get_settings.cache_clear()
            health_conf = client.get("/api/admin/system-health", headers={"Authorization": f"Bearer {owner_tok}"})
            assert FAKE_SARVAM_KEY not in health_conf.text
            stt_conf = next(c for c in health_conf.json()["components"] if c["key"] == "speech_to_text")
            assert stt_conf["status"] == "CONNECTED BUT NOT FULLY VERIFIED"

            # Revoked JWT rejected with WS 1008 under Sarvam mode
            assert client.post("/api/auth/logout", headers={"Authorization": f"Bearer {ph_tok}"}).status_code == 200
            with client.websocket_connect("/api/ws/transcription/live") as ws:
                ws.send_json({"type": "auth", "token": ph_tok})
                err = ws.receive_json()
                assert err["code"] == "AUTH_FAILED"
                with pytest.raises(WebSocketDisconnect) as ws_exc:
                    ws.receive_json()
                assert ws_exc.value.code == 1008
    finally:
        get_settings.cache_clear()


def test_sarvam_streaming_partial_final_flush_and_no_fabrication(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TRANSCRIPTION_PROVIDER", "sarvam")
    monkeypatch.setenv("TRANSCRIPTION_FALLBACK_ENABLED", "false")
    monkeypatch.setenv("SARVAM_API_KEY", FAKE_SARVAM_KEY)
    get_settings.cache_clear()

    captured_connect: dict[str, Any] = {}
    upstream_ws = None

    async def _on_upstream_send(msg: dict[str, Any], incoming: asyncio.Queue[str | None]) -> None:
        if msg.get("event") == "audio_input":
            if len(upstream_ws.sent_texts) == 1:
                await incoming.put(
                    json.dumps(
                        {
                            "event": "transcript.partial",
                            "utterance_idx": 0,
                            "text": "Dolo 650",
                            "language": "en-IN",
                        }
                    )
                )
        elif msg.get("event") == "end":
            # Omit confidence and timestamps intentionally to confirm normalizer never fabricates them
            # Emit duplicate final with same utterance_idx=0 to verify deduplication
            dup_final = json.dumps(
                {
                    "event": "transcript.final",
                    "utterance_idx": 0,
                    "text": "Dolo 650 two strips venum",
                    "language": "ta-IN",
                }
            )
            await incoming.put(dup_final)
            await incoming.put(dup_final)
            await incoming.put(json.dumps({"event": "session.end", "audio_duration_s": 0.35}))

    @asynccontextmanager
    async def _fake_connect(url: str, **kwargs: Any):
        nonlocal upstream_ws
        captured_connect["url"] = url
        captured_connect["headers"] = kwargs.get("additional_headers")
        upstream_ws = _FakeSarvamUpstreamWS(on_send=_on_upstream_send)
        try:
            yield upstream_ws
        finally:
            await upstream_ws.close()

    monkeypatch.setattr("app.services.transcription.sarvam_client.websockets.connect", _fake_connect)

    try:
        with SessionLocal() as db:
            transcript_count_before = db.query(CallTranscript).count()

        with TestClient(app) as client:
            ph_tok = _login(client, "pharmacist.rspuram@thulasipharmacy.local")

            with client.websocket_connect("/api/ws/transcription/live") as ws:
                ws.send_json({"type": "auth", "token": ph_tok, "language": "auto", "sample_rate": 16000})
                ready = ws.receive_json()
                assert ready["type"] == "ready"
                assert ready["provider"] == "sarvam"
                assert ready["supports_streaming"] is True
                assert ready["request_id"] == "req-mock-001"
                assert FAKE_SARVAM_KEY not in json.dumps(ready)

                # Send 6400 bytes starting with 0xFFFF (-1 quiet PCM) -> split into two 3200-byte (~100ms) frames
                # Plus 800-byte valid partial tail preserved cleanly on stop
                ws.send_bytes(b"\xff\xff" + (b"\x10\x00" * 3199))
                ws.send_bytes(b"\x20\x00" * 400)
                # Empty frame safely ignored
                ws.send_bytes(b"")

                # WebM frame mid-session is rejected cleanly without crashing session
                ws.send_bytes(b"\x1a\x45\xdf\xa3\x00\x00")

                ws.send_json({"type": "stop"})

                events = []
                for _ in range(10):
                    ev = ws.receive_json()
                    events.append(ev)
                    if ev.get("type") == "stopped":
                        break

        assert captured_connect["headers"] == {"Api-Subscription-Key": FAKE_SARVAM_KEY}
        assert "encoding=linear16" in captured_connect["url"]
        assert "model=saaras%3Av4" in captured_connect["url"]
        assert "input_audio_codec" not in captured_connect["url"]

        audio_events = [json.loads(t) for t in upstream_ws.sent_texts if json.loads(t).get("event") == "audio_input"]
        end_events = [json.loads(t) for t in upstream_ws.sent_texts if json.loads(t).get("event") == "end"]
        assert len(audio_events) == 3  # 3200B + 3200B + 800B tail preserved
        assert len(base64.b64decode(audio_events[0]["audio"])) == 3200
        assert len(base64.b64decode(audio_events[1]["audio"])) == 3200
        assert len(base64.b64decode(audio_events[2]["audio"])) == 800
        assert len(end_events) == 1

        partial_ev = next(e for e in events if e.get("type") == "partial")
        assert partial_ev["text"] == "Dolo 650"
        assert partial_ev["language"] == "en-IN"

        container_err = next(e for e in events if e.get("type") == "error")
        assert container_err["code"] == "INVALID_AUDIO_CONTAINER"

        final_events = [e for e in events if e.get("type") == "segments"]
        assert len(final_events) == 1, "Duplicate transcript.final for same utterance_idx must be deduplicated"
        final_ev = final_events[0]
        assert final_ev["detected_language"] == "ta-IN"
        assert final_ev["segments"][0]["text"] == "Dolo 650 two strips venum"
        assert final_ev["segments"][0]["confidence"] is None  # not fabricated when omitted
        assert final_ev["segments"][0]["is_final"] is True

        stopped_ev = next(e for e in events if e.get("type") == "stopped")
        assert stopped_ev["audio_retained"] is False
        assert upstream_ws.closed is True

        # Partial events were NOT persisted to DB
        with SessionLocal() as db:
            assert db.query(CallTranscript).count() == transcript_count_before

        # Zero audio files written to backend/app or repo root during streaming
        assert not any(REPO_ROOT.glob("*.wav"))
        assert not any((REPO_ROOT / "backend").glob("*.wav"))
    finally:
        get_settings.cache_clear()


@pytest.mark.asyncio
async def test_sarvam_cancellation_and_browser_disconnect_cleanup() -> None:
    created_ws: _FakeSarvamUpstreamWS | None = None

    @asynccontextmanager
    async def _holding_ws(*_args: Any, **_kwargs: Any):
        nonlocal created_ws
        created_ws = _FakeSarvamUpstreamWS()
        try:
            yield created_ws
        finally:
            await created_ws.close()

    events: list[dict[str, Any]] = []

    async def _on_evt(ev: dict[str, Any]) -> None:
        events.append(ev)

    session = SarvamRealtimeSession(
        api_key=FAKE_SARVAM_KEY,
        sample_rate=16000,
        chunk_bytes=3200,
        buffer_max_seconds=2,
        on_event=_on_evt,
        ws_connect_fn=_holding_ws,
    )
    await session.start()
    await session.send_pcm_bytes(b"\x01\x00" * 3200)
    # Simulate abrupt browser WebSocket disconnect triggering cancellation + close
    await session.close()

    assert created_ws is not None
    assert created_ws.closed is True
    assert session._runner_task is not None and session._runner_task.done()
    assert session._replay_bytes == 0
    assert len(session._replay_chunks) == 0
    assert len(session._pending_partial) == 0
    assert session._send_queue.empty()


@pytest.mark.asyncio
async def test_sarvam_reconnect_bounds_buffer_cap_and_cleanup() -> None:
    connect_calls = 0

    @asynccontextmanager
    async def _always_drop_after_begin(*_args: Any, **_kwargs: Any):
        nonlocal connect_calls
        connect_calls += 1
        ws = _FakeSarvamUpstreamWS(drop_after_audio_count=1)
        try:
            yield ws
        finally:
            await ws.close()

    emitted: list[dict[str, Any]] = []

    async def _collect(ev: dict[str, Any]) -> None:
        emitted.append(ev)

    session = SarvamRealtimeSession(
        api_key=FAKE_SARVAM_KEY,
        sample_rate=16000,
        chunk_bytes=3200,
        max_reconnect_attempts=2,
        buffer_max_seconds=1,  # 32,000-byte strict cap
        on_event=_collect,
        ws_connect_fn=_always_drop_after_begin,
    )
    # Speed up backoff slightly for test determinism
    await session.start()
    assert session._max_buffer_bytes == 32000

    # Push 48,000 bytes (exceeds 1s 32,000B cap) -> ring buffer stays bounded <= 32,000 bytes
    await session.send_pcm_bytes(b"\x01\x00" * 24000)
    assert session._replay_bytes <= 32000

    # Wait for bounded reconnect attempts (1 initial + 2 retries = 3 total connects) -> error emitted cleanly
    await asyncio.wait_for(session._session_end_event.wait(), timeout=6.0)
    await session.close()

    assert connect_calls == 3
    reconnecting = [e for e in emitted if e.get("type") == "status" and e.get("state") == "reconnecting"]
    errors = [e for e in emitted if e.get("type") == "error"]
    assert len(reconnecting) == 2
    assert len(errors) == 1
    assert FAKE_SARVAM_KEY not in errors[0]["message"]
    assert session._replay_bytes == 0
    assert len(session._replay_chunks) == 0


def test_sarvam_explicit_fallback_emits_provider_warning(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TRANSCRIPTION_PROVIDER", "sarvam")
    monkeypatch.setenv("TRANSCRIPTION_FALLBACK_ENABLED", "true")
    monkeypatch.setenv("SARVAM_API_KEY", "")
    get_settings.cache_clear()

    # Keep test offline/fast by mocking faster_whisper method locally
    fw = transcription_service.get_provider("faster_whisper")
    monkeypatch.setattr(
        fw,
        "transcribe_pcm_int16",
        lambda pcm, **kw: {"segments": [{"text": "Fallback worked", "language": "en"}], "language": "en", "model_used": "base"},
    )

    try:
        with TestClient(app) as client:
            ph_tok = _login(client, "pharmacist.rspuram@thulasipharmacy.local")
            with client.websocket_connect("/api/ws/transcription/live") as ws:
                ws.send_json({"type": "auth", "token": ph_tok, "language": "en", "sample_rate": 16000})
                ready = ws.receive_json()
                warn = ws.receive_json()
                assert ready["type"] == "ready"
                assert ready["provider"] == "faster_whisper"
                assert warn["type"] == "provider_warning"
                assert warn["primary_provider"] == "sarvam"
                assert warn["active_provider"] == "faster_whisper"

                ws.send_bytes(b"\x00\x00" * 1600)
                ws.send_json({"type": "stop"})
                evs = [ws.receive_json() for _ in range(4)]
                assert any(e.get("type") == "stopped" and e.get("audio_retained") is False for e in evs)
    finally:
        get_settings.cache_clear()
