"""Live Sarvam AI verification tests (Saaras v4 Realtime STT + Mayura v1 Translation).

Uses strictly synthetic non-patient Sarvam TTS fixtures labeled 'synthetic'
(not human-accent validation). Requires a real non-placeholder SARVAM_API_KEY.
"""

from __future__ import annotations

import asyncio
import os
from pathlib import Path
import sys
import time
import wave

from dotenv import load_dotenv
from fastapi.testclient import TestClient
import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(REPO_ROOT / ".env", override=False)

BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings  # noqa: E402
from app.main import app  # noqa: E402
from app.services.transcription.sarvam_translation_service import SarvamTranslationService  # noqa: E402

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
    reason="Live Sarvam verification tests require a valid non-placeholder SARVAM_API_KEY.",
)


SYNTHETIC_AUDIO_CASES: list[tuple[str, str]] = [
    ("synthetic_ta_in.wav", "Tamil (ta-IN) [synthetic]"),
    ("synthetic_te_in.wav", "Telugu (te-IN) [synthetic]"),
    ("synthetic_kn_in.wav", "Kannada (kn-IN) [synthetic]"),
    ("synthetic_ml_in.wav", "Malayalam (ml-IN) [synthetic]"),
    ("synthetic_hi_in.wav", "Hindi (hi-IN) [synthetic]"),
    ("synthetic_en_in.wav", "English (en-IN) [synthetic]"),
    ("synthetic_ta_en_mixed.wav", "Tamil-English mixed [synthetic]"),
    ("synthetic_te_en_mixed.wav", "Telugu-English mixed [synthetic]"),
    ("synthetic_kn_en_mixed.wav", "Kannada-English mixed [synthetic]"),
    ("synthetic_ml_en_mixed.wav", "Malayalam-English mixed [synthetic]"),
]

DIRECT_TRANSLATION_PHRASES: list[tuple[str, str, str]] = [
    ("ta-IN", "எனக்கு காய்ச்சல் இருக்கு, Dolo 650 ஒரு strip கொடுங்க.", "650"),
    ("te-IN", "నాకు జ్వరం మరియు దగ్గు ఉంది, Paracetamol 500 mg పది మాత్రలు ఇవ్వండి.", "500"),
    ("kn-IN", "ನನಗೆ ತಲೆನೋವು ಇದೆ, Cetirizine 10 mg ಐದು ಮಾತ್ರೆ ಕೊಡಿ.", "10"),
    ("ml-IN", "എനിക്ക് പനി ഉണ്ട്, Azithromycin 500 mg മൂന്ന് ഗുളിക തരൂ.", "500"),
    ("hi-IN", "मुझे बुखार है, Dolo 650 की दस गोलियां दे दीजिए।", "650"),
    ("ta-IN", "எனக்கு fever இருக்கு, Dolo 650 10 tablet வேணும்.", "650"),
    ("te-IN", "నాకు cold ఉంది, Azithromycin 500 mg ఒక strip కావాలి.", "500"),
    ("kn-IN", "ನನಗೆ throat pain ಇದೆ, Pan D 5 capsules ಕೊಡಿ.", "5"),
    ("ml-IN", "എനിക്ക് headache ഉണ്ട്, Saridon 1 strip വേണം.", "1"),
]


def _load_pcm_16k_mono(fixture_name: str) -> bytes:
    path = REPO_ROOT / "tests" / "fixtures" / fixture_name
    if not path.exists():
        pytest.skip(f"Synthetic audio fixture missing locally: {path}")
    with wave.open(str(path), "rb") as wf:
        assert wf.getnchannels() == 1
        assert wf.getsampwidth() == 2
        assert wf.getframerate() == 16000
        return wf.readframes(wf.getnframes())


@pytest.mark.parametrize(("src_lang", "phrase", "expected_num"), DIRECT_TRANSLATION_PHRASES)
def test_sarvam_mayura_real_translation_all_languages(
    src_lang: str,
    phrase: str,
    expected_num: str,
) -> None:
    svc = SarvamTranslationService()
    res = asyncio.run(svc.translate_to_english(phrase, source_language=src_lang))
    assert res.translation_status == "completed", res.translation_error
    assert res.translation_model == "mayura:v1"
    assert res.translated_text_en
    assert expected_num in res.translated_text_en
    print(
        f"[LIVE MAYURA] src={src_lang} | orig={phrase} | en={res.translated_text_en} "
        f"| latency_ms={res.latency_ms}"
    )


@pytest.mark.parametrize(("fixture_file", "label"), SYNTHETIC_AUDIO_CASES)
def test_sarvam_live_ws_multilingual_stt_and_async_translation(
    monkeypatch: pytest.MonkeyPatch,
    fixture_file: str,
    label: str,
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

            events: list[dict] = []
            with client.websocket_connect("/api/ws/transcription/live") as ws:
                ws.send_json({"type": "auth", "token": token, "language": "auto", "sample_rate": 16000})
                ready = ws.receive_json()
                assert ready["type"] == "ready"
                assert ready["provider"] == "sarvam"

                chunk_size = 3200  # 100 ms
                for offset in range(0, len(pcm), chunk_size):
                    ws.send_bytes(pcm[offset : offset + chunk_size])
                    time.sleep(0.03)
                # Append short trailing silence so VAD closes utterance before flush
                ws.send_bytes(b"\x00\x00" * 12800)
                time.sleep(0.25)
                ws.send_json({"type": "stop"})

                for _ in range(80):
                    ev = ws.receive_json()
                    events.append(ev)
                    if ev.get("type") == "stopped":
                        break

        partials = [e for e in events if e.get("type") == "partial"]
        seg_events = [e for e in events if e.get("type") == "segments"]
        translations = [
            e
            for e in events
            if e.get("type") == "translation_update" and e.get("translation_status") == "completed"
        ]
        errors = [e for e in events if e.get("type") == "error"]

        assert not errors, f"Live stream error for {label}: {errors}"
        assert len(seg_events) >= 1, f"Expected finalized transcript segments for {label}; got {events}"

        combined_orig = " ".join(
            seg["text"] for ev in seg_events for seg in ev.get("segments", [])
        ).strip()
        detected = seg_events[-1].get("detected_language")
        combined_en = " ".join(
            t.get("translated_text_en") or "" for t in translations
        ).strip()
        latencies = [t.get("latency_ms") for t in translations if t.get("latency_ms") is not None]

        print(
            f"[LIVE MULTILINGUAL {label}] partials={len(partials)} detected={detected} "
            f"| orig={combined_orig!r} | en={combined_en!r} | translation_latencies_ms={latencies}"
        )
        assert combined_orig
        if detected and str(detected).lower() not in ("en-in", "en"):
            assert len(translations) >= 1, f"Expected completed English translation for {label}: {events}"
            assert combined_en
    finally:
        get_settings.cache_clear()
