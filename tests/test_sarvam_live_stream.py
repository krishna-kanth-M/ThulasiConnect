"""Priority 4 Live Real-Audio Functional Tests against Sarvam Saaras v4 Realtime.

Strictly gated on a real non-placeholder SARVAM_API_KEY in backend environment configuration.
Streams mono 16 kHz linear16 PCM clips (~100 ms chunks) through FastAPI /api/ws/transcription/live
to wss://api.sarvam.ai/speech-to-text-realtime/ws across:
1. Tamil speech
2. English speech
3. Tamil-English mixed (Tanglish) pharmacy speech
"""

from __future__ import annotations

import os
import sys
import wave
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings  # noqa: E402
from app.main import app  # noqa: E402

DEV_PASSWORD = "ThulasiDev#2026"
_PLACEHOLDERS = ("replace", "placeholder", "dev-only", "changeme")


def _has_live_sarvam_key() -> bool:
    key = (os.environ.get("SARVAM_API_KEY") or get_settings().sarvam_api_key or "").strip()
    if not key or len(key) < 16:
        return False
    lower = key.lower()
    return not any(p in lower for p in _PLACEHOLDERS)


pytestmark = pytest.mark.skipif(
    not _has_live_sarvam_key(),
    reason="Live Sarvam Saaras v4 streaming tests require a valid local SARVAM_API_KEY.",
)


def _load_pcm_16k_mono(fixture_name: str) -> bytes:
    path = REPO_ROOT / "tests" / "fixtures" / fixture_name
    if not path.exists():
        pytest.skip(f"Non-patient audio fixture missing: {path}")
    with wave.open(str(path), "rb") as wf:
        assert wf.getnchannels() == 1
        assert wf.getsampwidth() == 2
        assert wf.getframerate() == 16000
        return wf.readframes(wf.getnframes())


@pytest.mark.parametrize(
    ("fixture_file", "language_code"),
    [
        ("tamil_pharmacy_sample.wav", "ta-IN"),
        ("english_pharmacy_sample.wav", "en-IN"),
        ("tanglish_pharmacy_sample.wav", "auto"),
    ],
)
def test_sarvam_live_stream_three_languages(
    monkeypatch: pytest.MonkeyPatch,
    fixture_file: str,
    language_code: str,
) -> None:
    pcm = _load_pcm_16k_mono(fixture_file)
    monkeypatch.setenv("TRANSCRIPTION_PROVIDER", "sarvam")
    monkeypatch.setenv("TRANSCRIPTION_FALLBACK_ENABLED", "false")
    get_settings.cache_clear()

    try:
        with TestClient(app) as client:
            login_resp = client.post(
                "/api/auth/login",
                json={"email": "pharmacist.rspuram@thulasipharmacy.local", "password": DEV_PASSWORD},
            )
            assert login_resp.status_code == 200
            token = login_resp.json()["access_token"]

            partials: list[dict] = []
            finals: list[dict] = []
            with client.websocket_connect("/api/ws/transcription/live") as ws:
                ws.send_json({"type": "auth", "token": token, "language": language_code, "sample_rate": 16000})
                ready = ws.receive_json()
                assert ready["type"] == "ready"
                assert ready["provider"] == "sarvam"

                chunk_bytes = 3200  # 100 ms @ 16 kHz mono 16-bit PCM
                for idx in range(0, len(pcm), chunk_bytes):
                    ws.send_bytes(pcm[idx : idx + chunk_bytes])

                ws.send_json({"type": "stop"})
                for _ in range(30):
                    ev = ws.receive_json()
                    if ev.get("type") == "partial":
                        partials.append(ev)
                    elif ev.get("type") == "segments":
                        finals.append(ev)
                    elif ev.get("type") == "stopped":
                        assert ev["audio_retained"] is False
                        break

            assert len(finals) >= 1, f"Expected >= 1 final transcript event for {language_code}"
            combined = " ".join(s["text"] for f in finals for s in f.get("segments", []))
            assert len(combined.strip()) > 0
    finally:
        get_settings.cache_clear()
