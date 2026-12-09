"""Generate 10 synthetic non-patient 16kHz mono PCM WAV fixtures using Sarvam TTS (bulbul:v3).

Strictly non-patient synthetic pharmacy phrases labeled synthetic (not human-accent validation).
"""

from __future__ import annotations

import base64
from pathlib import Path
import sys
import wave

from dotenv import load_dotenv
from sarvamai import SarvamAI

REPO_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(REPO_ROOT / ".env", override=False)

sys.path.insert(0, str(REPO_ROOT / "backend"))
from app.core.config import get_settings  # noqa: E402

FIXTURES_DIR = REPO_ROOT / "tests" / "fixtures"

# 10 synthetic non-patient pharmacy utterances (6 primary languages + 4 code-mixed cases)
SYNTHETIC_CASES: list[tuple[str, str, str, str]] = [
    (
        "synthetic_ta_in.wav",
        "ta-IN",
        "priya",
        "எனக்கு காய்ச்சல் இருக்கிறது, பாராசிட்டமால் அறுநூற்று ஐம்பது மில்லிகிராம் பத்து மாத்திரை கொடுங்கள்.",
    ),
    (
        "synthetic_te_in.wav",
        "te-IN",
        "kavitha",
        "నాకు జ్వరం మరియు దగ్గు ఉంది, పారాసెటమాల్ ఆరు వందల యాభై మిల్లీగ్రాములు పది మాత్రలు ఇవ్వండి.",
    ),
    (
        "synthetic_kn_in.wav",
        "kn-IN",
        "priya",
        "ನನಗೆ ಜ್ವರ ಮತ್ತು ತಲೆನೋವು ಇದೆ, ಪ್ಯಾರಸಿಟಮಾಲ್ ಆರುನೂರ ಐವತ್ತು ಮಿಲಿಗ್ರಾಂ ಹತ್ತು ಮಾತ್ರೆ ಕೊಡಿ.",
    ),
    (
        "synthetic_ml_in.wav",
        "ml-IN",
        "priya",
        "എനിക്ക് പനിയും ചുമയും ഉണ്ട്, പാരസെറ്റമോൾ അറുനൂറ്റമ്പത് മില്ലിഗ്രാം പത്ത് ഗുളിക തരൂ.",
    ),
    (
        "synthetic_hi_in.wav",
        "hi-IN",
        "ritu",
        "मुझे बुखार और सिरदर्द है, कृपया पैरासिटामोल छह सौ पचास मिलीग्राम की दस गोलियां दे दीजिए।",
    ),
    (
        "synthetic_en_in.wav",
        "en-IN",
        "priya",
        "Hello, please give me two strips of Dolo 650 milligram tablets and one Cetirizine ten milligram strip.",
    ),
    (
        "synthetic_ta_en_mixed.wav",
        "ta-IN",
        "priya",
        "எனக்கு fever இருக்கு, Dolo 650 ஒரு strip அப்புறம் Azithromycin 500 mg மூன்று tablet கொடுங்க.",
    ),
    (
        "synthetic_te_en_mixed.wav",
        "te-IN",
        "kavitha",
        "నాకు cold మరియు fever ఉంది, Dolo 650 ఒక strip అలాగే Cetirizine 10 mg tablets ఇవ్వండి.",
    ),
    (
        "synthetic_kn_en_mixed.wav",
        "kn-IN",
        "priya",
        "ನನಗೆ throat pain ಇದೆ, Azithromycin 500 mg ಒಂದು strip ಮತ್ತು Pan D ಐದು capsules ಕೊಡಿ.",
    ),
    (
        "synthetic_ml_en_mixed.wav",
        "ml-IN",
        "priya",
        "എനിക്ക് headache ഉണ്ട്, Saridon ഒരു strip പിന്നെ Dolo 650 പത്ത് tablets തരാമോ?",
    ),
]


def main() -> None:
    FIXTURES_DIR.mkdir(parents=True, exist_ok=True)
    key = (get_settings().sarvam_api_key or "").strip()
    if not key:
        raise RuntimeError("SARVAM_API_KEY missing from environment/.env.")

    client = SarvamAI(api_subscription_key=key)
    for filename, lang_code, speaker, text in SYNTHETIC_CASES:
        out_path = FIXTURES_DIR / filename
        resp = client.text_to_speech.convert(
            text=text,
            language_code=lang_code,
            speaker=speaker,
            model="bulbul:v3",
            speech_sample_rate=16000,
            output_audio_codec="wav",
        )
        audios = getattr(resp, "audios", None) or []
        if not audios:
            raise RuntimeError(f"Sarvam TTS returned no audio for {filename}")
        wav_bytes = base64.b64decode(audios[0])
        out_path.write_bytes(wav_bytes)
        with wave.open(str(out_path), "rb") as wf:
            print(
                f"SYNTHETIC FIXTURE {filename}: lang={lang_code} channels={wf.getnchannels()} "
                f"rate={wf.getframerate()}Hz width={wf.getsampwidth()}B frames={wf.getnframes()}"
            )


if __name__ == "__main__":
    main()
