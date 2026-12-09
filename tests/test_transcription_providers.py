"""Unit & integration tests for Phase 2 Provider-Based Transcription Architecture."""

import sys
import wave
from pathlib import Path
from unittest.mock import MagicMock

import numpy as np
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings  # noqa: E402
from app.core.rbac import AuthContext, get_current_user  # noqa: E402
from app.routers import transcription as transcription_router  # noqa: E402
from app.services.ai_extraction_service import extract_call_requirements  # noqa: E402
from app.services.transcription import (  # noqa: E402
    IndiaSpeaksProvider,
    NormalizedTranscriptResult,
    TranscriptionProvider,
    TranscriptionProviderError,
    TranscriptionProviderNotConfiguredError,
    TranscriptionService,
    TranscriptNormalizer,
)


def _make_tone_pcm_int16(duration_sec: float = 0.5, sample_rate: int = 16000) -> bytes:
    t = np.linspace(0.0, duration_sec, int(duration_sec * sample_rate), endpoint=False)
    signal = (0.25 * np.sin(2.0 * np.pi * 440.0 * t) * 32767.0).astype(np.int16)
    return signal.tobytes()


def test_provider_selection_and_status(monkeypatch: pytest.MonkeyPatch) -> None:
    svc = TranscriptionService()

    monkeypatch.setenv("TRANSCRIPTION_PROVIDER", "faster_whisper")
    monkeypatch.setenv("TRANSCRIPTION_FALLBACK_ENABLED", "false")
    get_settings.cache_clear()
    st_fw = svc.get_status()
    assert st_fw["active_provider"] == "faster_whisper"
    assert st_fw["configured_provider"] == "faster_whisper"
    assert st_fw["fallback_enabled"] is False
    assert st_fw["audio_storage_enabled"] is False
    assert st_fw["engine"] == "faster-whisper"

    monkeypatch.setenv("TRANSCRIPTION_PROVIDER", "indiaspeaks")
    get_settings.cache_clear()
    st_is = svc.get_status()
    assert st_is["active_provider"] == "indiaspeaks"
    assert st_is["configured"] is False
    assert st_is["ready"] is False
    assert st_is["is_external_api"] is True
    assert "not configured" in (st_is["message"] or "").lower()

    get_settings.cache_clear()


def test_unknown_provider_raises_clear_error() -> None:
    svc = TranscriptionService()
    with pytest.raises(TranscriptionProviderError) as exc_info:
        svc.get_provider("nonexistent_engine")
    assert exc_info.value.code == "UNKNOWN_PROVIDER"


def test_indiaspeaks_placeholder_fails_clearly_without_network() -> None:
    provider = IndiaSpeaksProvider()
    pcm = _make_tone_pcm_int16(0.25)

    with pytest.raises(TranscriptionProviderNotConfiguredError) as exc_info:
        provider.transcribe_pcm_int16(pcm, sample_rate=16000, language="ta")

    assert exc_info.value.provider == "indiaspeaks"
    assert exc_info.value.code == "PROVIDER_NOT_CONFIGURED"
    assert "not configured" in exc_info.value.message.lower()


def test_non_silent_fallback_behaviour(monkeypatch: pytest.MonkeyPatch) -> None:
    class _MockWorkingProvider(TranscriptionProvider):
        provider_id = "faster_whisper"
        display_name = "Mock Faster-Whisper"

        def get_status(self):
            return {"provider": self.provider_id, "configured": True, "ready": True, "model_identifier": "mock-fw"}

        def transcribe_pcm_int16(self, pcm_bytes, **kwargs):
            return {
                "segments": [
                    {
                        "start_seconds": 0.1,
                        "end_seconds": 1.4,
                        "text": "Dolo 650mg two strips",
                        "language": "en",
                        "confidence": 0.92,
                    }
                ],
                "language": "en",
                "language_probability": 0.95,
                "processing_seconds": 0.05,
                "model_used": "mock-fw",
            }

    svc = TranscriptionService(
        providers={
            "indiaspeaks": IndiaSpeaksProvider(),
            "faster_whisper": _MockWorkingProvider(),
        }
    )
    pcm = _make_tone_pcm_int16(0.5)

    # When fallback is disabled, primary failure MUST surface cleanly (never silently switch)
    monkeypatch.setenv("TRANSCRIPTION_PROVIDER", "indiaspeaks")
    monkeypatch.setenv("TRANSCRIPTION_FALLBACK_ENABLED", "false")
    get_settings.cache_clear()
    with pytest.raises(TranscriptionProviderNotConfiguredError):
        svc.transcribe_pcm_int16(pcm, sample_rate=16000)

    # When fallback is explicitly enabled, primary failure uses Faster-Whisper AND tags fallback metadata
    monkeypatch.setenv("TRANSCRIPTION_FALLBACK_ENABLED", "true")
    get_settings.cache_clear()
    res = svc.transcribe_pcm_int16(pcm, sample_rate=16000, offset_seconds=4.0, speaker_label="Speaker 1")
    assert isinstance(res, NormalizedTranscriptResult)
    assert res.provider == "faster_whisper"
    assert res.fallback_used is True
    assert res.primary_provider == "indiaspeaks"
    assert "not configured" in (res.fallback_reason or "").lower()
    assert res.segments[0].text == "Dolo 650mg two strips"
    assert res.segments[0].start_seconds == 4.1

    get_settings.cache_clear()


def test_normalizer_does_not_fabricate_missing_fields() -> None:
    raw = {
        "segments": [
            {
                "text": "Vanakkam, Telma 40 irukka?",
                # deliberately omit confidence, language, speaker_label, start/end timestamps
            }
        ],
        "processing_seconds": 0.12,
    }
    res = TranscriptNormalizer.normalize(
        raw,
        provider="mock_provider",
        model_used="mock-v1",
        default_speaker_label="Unknown speaker",
        offset_seconds=2.0,
    )
    assert res.provider == "mock_provider"
    assert res.language is None
    assert res.language_probability is None
    assert len(res.segments) == 1
    seg = res.segments[0]
    assert seg.confidence is None
    assert seg.language is None
    assert seg.speaker_label == "Unknown speaker"
    assert seg.is_final is True

    ws_payload, next_seq = TranscriptNormalizer.to_ws_segments_payload(res, starting_sequence_index=3)
    assert next_seq == 4
    assert ws_payload[0]["sequence_index"] == 3
    assert ws_payload[0]["provider"] == "mock_provider"
    assert ws_payload[0]["is_final"] is True
    assert ws_payload[0]["is_edited"] is False
    assert ws_payload[0]["confidence"] is None


def test_faster_whisper_provider_still_transcribes_real_sample_wav(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TRANSCRIPTION_PROVIDER", "faster_whisper")
    get_settings.cache_clear()

    sample_wav = REPO_ROOT / "tests" / "sample.wav"
    assert sample_wav.exists(), "tests/sample.wav must exist for real Faster-Whisper regression verification"

    with wave.open(str(sample_wav), "rb") as wf:
        assert wf.getsampwidth() == 2
        channels = wf.getnchannels()
        sr = wf.getframerate()
        frames = wf.readframes(wf.getnframes())

    if channels > 1:
        arr = np.frombuffer(frames, dtype=np.int16).reshape(-1, channels).mean(axis=1).astype(np.int16)
        pcm_bytes = arr.tobytes()
    else:
        pcm_bytes = frames

    svc = TranscriptionService()
    result = svc.transcribe_pcm_int16(
        pcm_bytes,
        sample_rate=sr,
        language="auto",
        speaker_label="Speaker 1",
    )
    assert result.provider == "faster_whisper"
    assert result.fallback_used is False
    assert result.model_used and "faster-whisper" in result.model_used

    # Silence input still skips cleanly
    silent_res = svc.transcribe_pcm_int16(np.zeros(4000, dtype=np.int16).tobytes(), sample_rate=16000)
    assert silent_res.skipped_silence is True
    assert silent_res.segments == []


def test_normalized_transcript_feeds_medicine_extraction_unchanged(monkeypatch: pytest.MonkeyPatch) -> None:
    raw = {
        "segments": [
            {
                "start_seconds": 0.0,
                "end_seconds": 3.5,
                "text": "Dolo 650mg 2 strips stock irukka? Price evlo?",
                "language": "ta",
                "confidence": 0.88,
            }
        ],
        "language": "ta",
        "processing_seconds": 0.1,
    }
    normalized = TranscriptNormalizer.normalize(raw, provider="indiaspeaks", model_used="indiaspeaks-mock")
    # Force heuristic extraction so test runs offline deterministically without Ollama daemon dependency
    monkeypatch.setenv("OLLAMA_BASE_URL", "disabled")
    get_settings.cache_clear()

    ext = extract_call_requirements(normalized.text, normalized.language)
    assert ext["source"] == "heuristic_fallback"
    assert any("dolo" in m["medicine_name"].lower() for m in ext["medicines"])
    assert all(m["verification_status"] in ("ai_suggested", "missing_info") for m in ext["medicines"])

    get_settings.cache_clear()


def test_websocket_and_status_provider_contract_and_indiaspeaks_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify WebSocket events preserve schema and report IndiaSpeaks unconfigured failures safely."""
    app = FastAPI()
    app.include_router(transcription_router.router)
    ctx = AuthContext(
        user=MagicMock(id=1, email="pharm@test.local"),
        roles={"pharmacist"},
        permissions={"live_call:use"},
        employee_id=1,
        primary_role="pharmacist",
        scope_level="branch",
        allowed_branch_ids={1},
    )
    app.dependency_overrides[get_current_user] = lambda: ctx

    monkeypatch.setattr(transcription_router, "SessionLocal", lambda: MagicMock())
    monkeypatch.setattr(transcription_router, "authenticate_token", lambda _db, _tok: ctx)

    monkeypatch.setenv("TRANSCRIPTION_PROVIDER", "indiaspeaks")
    monkeypatch.setenv("TRANSCRIPTION_FALLBACK_ENABLED", "false")
    get_settings.cache_clear()

    client = TestClient(app)
    status_res = client.get("/api/transcription/status")
    assert status_res.status_code == 200
    st = status_res.json()
    assert st["speech_to_text"]["active_provider"] == "indiaspeaks"
    assert st["speech_to_text"]["configured"] is False
    assert st["privacy_mode"]["audio_recording_storage"] is False
    assert st["privacy_mode"]["external_stt_configured"] is False

    # Sending audio when primary is indiaspeaks and fallback is disabled MUST send explicit error event
    with client.websocket_connect("/api/ws/transcription/live") as ws:
        ws.send_json({"type": "auth", "token": "dummy", "language": "ta"})
        ready = ws.receive_json()
        assert ready["type"] == "ready"
        assert ready["provider"] == "indiaspeaks"
        assert ready["configured"] is False
        assert ready["audio_retained"] is False

        ws.send_bytes(_make_tone_pcm_int16(0.25))
        ws.send_json({"type": "flush"})

        events = [ws.receive_json(), ws.receive_json(), ws.receive_json()]
        err_ev = next((e for e in events if e.get("type") == "error"), None)
        assert err_ev is not None
        assert err_ev["provider"] == "indiaspeaks"
        assert err_ev["code"] == "PROVIDER_NOT_CONFIGURED"

    # Enable explicit fallback and verify non-silent provider_warning + normalized segments event
    class _StubWorkingFW(TranscriptionProvider):
        provider_id = "faster_whisper"
        display_name = "Faster-Whisper Stub"

        def get_status(self):
            return {"provider": self.provider_id, "configured": True, "ready": True, "model_identifier": "stub-fw"}

        def transcribe_pcm_int16(self, pcm_bytes, **kwargs):
            return {
                "segments": [{"start_seconds": 0.0, "end_seconds": 1.0, "text": "Paracetamol 500mg", "language": "en", "confidence": 0.9}],
                "language": "en",
                "processing_seconds": 0.02,
                "model_used": "stub-fw",
            }

    stub_svc = TranscriptionService(providers={"indiaspeaks": IndiaSpeaksProvider(), "faster_whisper": _StubWorkingFW()})
    monkeypatch.setattr(transcription_router, "transcription_service", stub_svc)
    monkeypatch.setenv("TRANSCRIPTION_PROVIDER", "indiaspeaks")
    monkeypatch.setenv("TRANSCRIPTION_FALLBACK_ENABLED", "true")
    get_settings.cache_clear()

    with client.websocket_connect("/api/ws/transcription/live") as ws:
        ws.send_json({"type": "auth", "token": "dummy", "language": "en"})
        ready = ws.receive_json()
        assert ready["type"] == "ready"
        ws.send_bytes(_make_tone_pcm_int16(0.25))
        ws.send_json({"type": "stop"})

        collected = []
        for _ in range(6):
            ev = ws.receive_json()
            collected.append(ev)
            if ev.get("type") == "stopped":
                break

        warn_ev = next((e for e in collected if e.get("type") == "provider_warning"), None)
        seg_ev = next((e for e in collected if e.get("type") == "segments"), None)
        assert warn_ev is not None
        assert warn_ev["primary_provider"] == "indiaspeaks"
        assert warn_ev["active_provider"] == "faster_whisper"
        assert seg_ev is not None
        assert seg_ev["fallback_used"] is True
        assert seg_ev["segments"][0]["text"] == "Paracetamol 500mg"
        assert seg_ev["segments"][0]["provider"] == "faster_whisper"
        assert seg_ev["segments"][0]["is_final"] is True

    get_settings.cache_clear()
