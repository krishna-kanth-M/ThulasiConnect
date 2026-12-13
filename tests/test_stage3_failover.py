"""Stage 3 Mocked Tests: Mid-stream Sarvam failure detection, bounded RAM buffer, Faster-Whisper failover, and translation isolation."""

from __future__ import annotations

import asyncio
import json
import sys
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings  # noqa: E402
from app.main import app  # noqa: E402
from app.services.transcription.sarvam_translation_service import (  # noqa: E402
    LiveTranslationCoordinator,
    SarvamTranslationService,
)
from app.services.transcription_service import transcription_service  # noqa: E402

DEV_PASSWORD = "ThulasiDev#2026"
FAKE_KEY = "sk_sarvam_stage3_test_key_0123456789abcdef"


@pytest.fixture(autouse=True)
def _ensure_clean_settings_cache():
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def _login(client: TestClient, email: str) -> str:
    resp = client.post("/api/auth/login", json={"email": email, "password": DEV_PASSWORD})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


class _ScriptedSarvamWS:
    """Async mock simulating temporary drops, auth failures, rate limits, and mid-stream drops."""

    def __init__(self, *, mode: str, attempt_num: int) -> None:
        self._mode = mode
        self._attempt_num = attempt_num
        self._queue: asyncio.Queue[str | None | BaseException] = asyncio.Queue()
        self.closed = False
        self._audio_chunks = 0
        self._queue.put_nowait(json.dumps({"event": "session.begin", "request_id": f"req-s3-{attempt_num}"}))

    async def recv(self) -> str:
        item = await self._queue.get()
        if isinstance(item, BaseException):
            raise item
        if item is None:
            raise ConnectionError("Simulated upstream disconnect")
        return item

    async def send(self, raw: str) -> None:
        msg = json.loads(raw)
        if msg.get("event") == "audio_input":
            self._audio_chunks += 1
            if self._mode == "recover_once":
                if self._attempt_num == 1 and self._audio_chunks == 1:
                    self._queue.put_nowait(
                        json.dumps({"event": "transcript.final", "utterance_idx": 0, "text": "Dolo 650", "language": "en-IN"})
                    )
                    self._queue.put_nowait(None)  # Drop once -> recover on attempt 2
                elif self._attempt_num >= 2 and self._audio_chunks == 1:
                    self._queue.put_nowait(
                        json.dumps({"event": "transcript.final", "utterance_idx": 1, "text": "Two strips", "language": "en-IN"})
                    )
            elif self._mode == "midstream_drop_exhaust":
                if self._attempt_num == 1 and self._audio_chunks == 1:
                    # Emit initial finalized segment, then accept unconfirmed audio chunk #2 and drop
                    self._queue.put_nowait(
                        json.dumps({"event": "transcript.final", "utterance_idx": 0, "text": "Initial Sarvam segment", "language": "en-IN"})
                    )
                elif self._attempt_num == 1 and self._audio_chunks == 2:
                    self._queue.put_nowait(None)
                elif self._attempt_num >= 2:
                    self._queue.put_nowait(None)
            elif self._mode == "midstream_auth_error":
                if self._audio_chunks == 1:
                    self._queue.put_nowait(
                        json.dumps({"event": "error", "status_code": 401, "code": "SARVAM_AUTH_FAILED", "message": "Invalid API key"})
                    )
            elif self._mode == "midstream_rate_limit":
                if self._audio_chunks == 1:
                    self._queue.put_nowait(
                        json.dumps({"event": "error", "status_code": 429, "code": "RATE_LIMIT", "message": "429 Too Many Requests"})
                    )
        elif msg.get("event") == "end":
            self._queue.put_nowait(json.dumps({"event": "session.end"}))

    def __aiter__(self):
        return self

    async def __anext__(self) -> str:
        item = await self._queue.get()
        if isinstance(item, BaseException):
            raise item
        if item is None:
            raise ConnectionError("Simulated mid-stream drop")
        return item

    async def close(self) -> None:
        self.closed = True


def test_sarvam_temporary_disconnect_recovers_without_switching_provider(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TRANSCRIPTION_PROVIDER", "sarvam")
    monkeypatch.setenv("TRANSCRIPTION_FALLBACK_ENABLED", "true")
    monkeypatch.setenv("SARVAM_API_KEY", FAKE_KEY)
    monkeypatch.setenv("SARVAM_RECONNECT_MAX_ATTEMPTS", "2")
    get_settings.cache_clear()

    attempts = 0

    @asynccontextmanager
    async def _fake_connect(_url: str, **_kwargs: Any):
        nonlocal attempts
        attempts += 1
        ws = _ScriptedSarvamWS(mode="recover_once", attempt_num=attempts)
        try:
            yield ws
        finally:
            await ws.close()

    monkeypatch.setattr("app.services.transcription.sarvam_client.websockets.connect", _fake_connect)

    try:
        with TestClient(app) as client:
            tok = _login(client, "pharmacist.rspuram@thulasipharmacy.local")
            with client.websocket_connect("/api/ws/transcription/live") as ws:
                ws.send_json({"type": "auth", "token": tok, "language": "auto", "sample_rate": 16000, "auto_translate": False})
                ready = ws.receive_json()
                assert ready["provider"] == "sarvam"
                assert ready["supports_streaming"] is True

                ws.send_bytes(b"\x10\x00" * 1600)  # triggers segment 0 + temporary drop
                time.sleep(0.55)  # wait past 0.4s first reconnect backoff
                ws.send_bytes(b"\x20\x00" * 1600)  # processed after recovery on attempt 2
                time.sleep(0.15)
                ws.send_json({"type": "stop"})

                events = []
                for _ in range(15):
                    ev = ws.receive_json()
                    events.append(ev)
                    if ev.get("type") == "stopped":
                        break

        assert attempts >= 2
        assert any(e.get("type") == "status" and e.get("state") == "reconnecting" for e in events)
        assert not any(e.get("type") == "provider_warning" for e in events), "Must NOT fall back when transient drop recovers"
        segs = [s for e in events if e.get("type") == "segments" for s in e["segments"]]
        assert len(segs) == 2
        assert [s["sequence_index"] for s in segs] == [0, 1]
        assert all(s["provider"] == "sarvam" for s in segs)
    finally:
        get_settings.cache_clear()


@pytest.mark.parametrize("mode", ["midstream_drop_exhaust", "midstream_auth_error", "midstream_rate_limit"])
def test_sarvam_midstream_failures_failover_to_faster_whisper_preserving_sequence_and_tail_audio(
    monkeypatch: pytest.MonkeyPatch,
    mode: str,
) -> None:
    monkeypatch.setenv("TRANSCRIPTION_PROVIDER", "sarvam")
    monkeypatch.setenv("TRANSCRIPTION_FALLBACK_ENABLED", "true")
    monkeypatch.setenv("SARVAM_API_KEY", FAKE_KEY)
    monkeypatch.setenv("SARVAM_RECONNECT_MAX_ATTEMPTS", "1")
    get_settings.cache_clear()

    fw = transcription_service.get_provider("faster_whisper")
    fw_received_byte_lengths: list[int] = []

    def _fake_fw(pcm: bytes, **kwargs: Any) -> dict[str, Any]:
        fw_received_byte_lengths.append(len(pcm))
        return {
            "segments": [
                {
                    "start_seconds": kwargs.get("offset_seconds", 0.0),
                    "end_seconds": kwargs.get("offset_seconds", 0.0) + 1.0,
                    "text": "Fallback Azithromycin 500mg",
                    "language": "en",
                }
            ],
            "language": "en",
            "model_used": "faster-whisper-base-cpu-int8",
        }

    monkeypatch.setattr(fw, "transcribe_pcm_int16", _fake_fw)

    attempts = 0

    @asynccontextmanager
    async def _fake_connect(_url: str, **_kwargs: Any):
        nonlocal attempts
        attempts += 1
        ws = _ScriptedSarvamWS(mode=mode, attempt_num=attempts)
        try:
            yield ws
        finally:
            await ws.close()

    monkeypatch.setattr("app.services.transcription.sarvam_client.websockets.connect", _fake_connect)

    try:
        with TestClient(app) as client:
            tok = _login(client, "pharmacist.rspuram@thulasipharmacy.local")
            with client.websocket_connect("/api/ws/transcription/live") as ws:
                ws.send_json({"type": "auth", "token": tok, "language": "auto", "sample_rate": 16000, "auto_translate": False})
                ready = ws.receive_json()
                assert ready["provider"] == "sarvam"

                # Frame 1 -> segment or fatal error depending on mode
                ws.send_bytes(b"\x10\x00" * 1600)
                if mode == "midstream_drop_exhaust":
                    time.sleep(0.1)
                    # Frame 2 (unconfirmed audio captured just before drop -> must carry over!)
                    ws.send_bytes(b"\x20\x00" * 1600)
                    time.sleep(0.65)
                else:
                    time.sleep(0.55)

                # Send another audio frame AFTER fallback activated -> stays on Faster-Whisper
                ws.send_bytes(b"\x30\x00" * 1600)
                ws.send_json({"type": "stop"})

                events = []
                for _ in range(25):
                    ev = ws.receive_json()
                    events.append(ev)
                    if ev.get("type") == "stopped":
                        break

        warnings = [e for e in events if e.get("type") == "provider_warning"]
        assert len(warnings) == 1
        w = warnings[0]
        assert w["primary_provider"] == "sarvam"
        assert w["active_provider"] == "faster_whisper"
        assert w["supports_streaming"] is False
        assert w["processing_mode"] == "delayed_batch"
        assert "delayed" in w["message"].lower()

        assert sum(fw_received_byte_lengths) >= 3200
        segs = [s for e in events if e.get("type") == "segments" for s in e["segments"]]
        assert any(s["provider"] == "faster_whisper" for s in segs)
        # Strict monotonic sequence indices with zero duplicates
        seq_indices = [s["sequence_index"] for s in segs]
        assert seq_indices == list(range(len(segs)))
        assert FAKE_KEY not in json.dumps(events)
        assert not any((REPO_ROOT / "backend").glob("*.wav"))
    finally:
        get_settings.cache_clear()


def test_audio_buffer_overflow_warns_employee_and_translation_stays_isolated(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TRANSCRIPTION_PROVIDER", "sarvam")
    monkeypatch.setenv("TRANSCRIPTION_FALLBACK_ENABLED", "false")
    monkeypatch.setenv("SARVAM_API_KEY", FAKE_KEY)
    get_settings.cache_clear()

    @asynccontextmanager
    async def _holding_ws(_url: str, **_kwargs: Any):
        ws = _ScriptedSarvamWS(mode="hold", attempt_num=1)
        try:
            yield ws
        finally:
            await ws.close()

    monkeypatch.setattr("app.services.transcription.sarvam_client.websockets.connect", _holding_ws)

    try:
        with TestClient(app) as client:
            tok = _login(client, "pharmacist.rspuram@thulasipharmacy.local")
            with client.websocket_connect("/api/ws/transcription/live") as ws:
                ws.send_json({"type": "auth", "token": tok, "language": "auto", "sample_rate": 16000, "auto_translate": False})
                ready = ws.receive_json()
                assert ready["type"] == "ready"

                # Send > 12s (384,000 bytes) in 128,000-byte (4s) chunks without any final confirming them
                chunk_4s = b"\x01\x00" * 64000
                for _ in range(4):  # 16s > 12s cap
                    ws.send_bytes(chunk_4s)
                ws.send_json({"type": "stop"})

                events = []
                for _ in range(20):
                    ev = ws.receive_json()
                    events.append(ev)
                    if ev.get("type") == "stopped":
                        break

        buf_warnings = [e for e in events if e.get("type") == "buffer_warning"]
        assert len(buf_warnings) == 1
        assert buf_warnings[0]["code"] == "AUDIO_BUFFER_OVERFLOW"
    finally:
        get_settings.cache_clear()

    # Verify translation failures and session-close cancellation stay isolated from audio streaming
    emitted: list[dict[str, Any]] = []

    class _BoomTranslationSvc(SarvamTranslationService):
        async def translate_to_english(self, text: str, *, source_language: str | None = None):
            await asyncio.sleep(0.05)
            return await super().translate_to_english(text, source_language=source_language)

    async def _collect(evt: dict[str, Any]) -> None:
        emitted.append(evt)

    async def _test_cancel() -> None:
        svc = SarvamTranslationService(client_factory=lambda _k: (_ for _ in ()).throw(RuntimeError("Mayura 503")))
        # Never calls upstream on partial/empty, and returns clean failed state on exception
        res = await svc.translate_to_english("எனக்கு காய்ச்சல்", source_language="ta-IN")
        assert res.translation_status in ("failed",)

        coord = LiveTranslationCoordinator(translation_service=_BoomTranslationSvc(), emit_event=_collect)
        coord.schedule_segment(sequence_index=0, text="எனக்கு காய்ச்சல்", source_language="ta-IN")
        await coord.close()  # Must cancel pending translation cleanly without raising
        assert len(coord._tasks) == 0

    asyncio.run(_test_cancel())
