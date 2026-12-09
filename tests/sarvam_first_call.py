"""Minimal smoke-test script for verifying one genuine Sarvam AI Speech-to-Text API call."""

from __future__ import annotations

import os
from pathlib import Path
import sys

from dotenv import load_dotenv
import httpx
from sarvamai import SarvamAI
from sarvamai.core.api_error import ApiError

REPO_ROOT = Path(__file__).resolve().parents[1]
SAMPLE_AUDIO = REPO_ROOT / "tests" / "sample.wav"


def _scrub(text: str, secret: str) -> str:
    if secret and secret in text:
        return text.replace(secret, "***REDACTED***")
    return text


def main() -> int:
    load_dotenv(REPO_ROOT / ".env", override=False)
    api_key = (os.environ.get("SARVAM_API_KEY") or "").strip()
    if not api_key:
        print("ERROR: SARVAM_API_KEY is not set in the environment or root .env file.", file=sys.stderr)
        return 1

    if not SAMPLE_AUDIO.exists():
        print(f"ERROR: Sample audio file not found at {SAMPLE_AUDIO}", file=sys.stderr)
        return 1

    client = SarvamAI(api_subscription_key=api_key)

    try:
        with SAMPLE_AUDIO.open("rb") as audio_file:
            response = client.speech_to_text.transcribe(
                file=audio_file,
                model="saaras:v4",
                mode="transcribe",
                language_code="unknown",
            )
    except ApiError as exc:
        status = getattr(exc, "status_code", None)
        body = _scrub(str(getattr(exc, "body", "") or exc), api_key)
        if status in (401, 403):
            print(f"AUTH_ERROR (HTTP {status}): Sarvam API key rejected. Details: {body}", file=sys.stderr)
        else:
            print(f"API_ERROR (HTTP {status}): {body}", file=sys.stderr)
        return 1
    except httpx.HTTPError as exc:
        print(f"NETWORK_ERROR: {_scrub(str(exc), api_key)}", file=sys.stderr)
        return 1
    except Exception as exc:
        print(f"UNEXPECTED_ERROR: {_scrub(str(exc), api_key)}", file=sys.stderr)
        return 1

    print("SUCCESS: First Sarvam AI Speech-to-Text API call succeeded.")
    print("Model: saaras:v4")
    print("Operation: POST /speech-to-text (speech_to_text.transcribe, mode=transcribe)")
    print("Request ID:", getattr(response, "request_id", None))
    print("Detected Language:", getattr(response, "language_code", None))
    print("Language Probability:", getattr(response, "language_probability", None))
    print("Transcript:", repr(getattr(response, "transcript", "")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
