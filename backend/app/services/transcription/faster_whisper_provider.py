"""Faster-Whisper local CPU INT8 provider adapter (strictly in-memory)."""

import importlib.util
import math
import os
import sys
import threading
import time
from pathlib import Path
from typing import Any

import numpy as np

from app.core.config import get_settings
from app.services.transcription.base import TranscriptionProvider
from app.services.transcription.models import (
    NormalizedTranscriptSegment,
    TranscriptionProviderError,
)

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")


def _normalize_whisper_language(language: str | None) -> str | None:
    """Normalize BCP-47 tags (e.g. ta-IN, en-IN) into ISO-639-1 codes accepted by Faster-Whisper."""
    if not language:
        return None
    clean = language.strip().lower()
    if clean in ("", "auto", "unknown", "ta-en", "tanglish"):
        return None
    if "-" in clean:
        prefix = clean.split("-", 1)[0]
        if len(prefix) == 2:
            return prefix
    return clean


class FasterWhisperProvider(TranscriptionProvider):
    """Thread-safe adapter wrapping local Faster-Whisper (CPU INT8, Silero VAD)."""

    provider_id = "faster_whisper"
    display_name = "Faster-Whisper (Local CPU INT8)"
    is_external_api = False
    supports_streaming = False
    supports_diarization = False

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._model: Any = None
        self._loaded_model_size: str | None = None
        self._last_load_seconds: float | None = None

    @property
    def model_identifier(self) -> str:
        settings = get_settings()
        size = self._loaded_model_size or settings.whisper_model_size
        return f"faster-whisper-{size}-{settings.whisper_device}-{settings.whisper_compute_type}"

    def get_status(self) -> dict[str, Any]:
        settings = get_settings()
        model_dir = Path(settings.resolved_whisper_download_root)
        cache_exists = model_dir.exists() and any(model_dir.glob("*faster-whisper*"))
        try:
            pkg_available = (
                "faster_whisper" in sys.modules
                or importlib.util.find_spec("faster_whisper") is not None
            )
        except Exception:
            pkg_available = False

        return {
            "provider": self.provider_id,
            "display_name": self.display_name,
            "engine": "faster-whisper",
            "configured": pkg_available,
            "ready": pkg_available and (cache_exists or self._model is not None),
            "is_external_api": self.is_external_api,
            "supports_streaming": self.supports_streaming,
            "supports_diarization": self.supports_diarization,
            "model_size": self._loaded_model_size or settings.whisper_model_size,
            "model_identifier": self.model_identifier,
            "device": settings.whisper_device,
            "compute_type": settings.whisper_compute_type,
            "cpu_threads": settings.whisper_cpu_threads,
            "vad_filter": settings.whisper_vad_filter,
            "download_root": settings.resolved_whisper_download_root,
            "model_cache_present": cache_exists,
            "loaded": self._model is not None,
            "last_load_seconds": self._last_load_seconds,
            "audio_storage_enabled": False,
            "speaker_diarization_mode": "not_verified_single_channel",
            "supported_languages": ["auto", "en", "ta"],
        }

    def _ensure_model(self, model_size: str | None = None) -> Any:
        settings = get_settings()
        target_size = model_size or settings.whisper_model_size
        with self._lock:
            if self._model is not None and self._loaded_model_size == target_size:
                return self._model

            from faster_whisper import WhisperModel

            t0 = time.perf_counter()
            self._model = WhisperModel(
                target_size,
                device=settings.whisper_device,
                compute_type=settings.whisper_compute_type,
                cpu_threads=settings.whisper_cpu_threads,
                download_root=settings.resolved_whisper_download_root,
            )
            self._loaded_model_size = target_size
            self._last_load_seconds = round(time.perf_counter() - t0, 2)
            return self._model

    def transcribe_pcm_int16(
        self,
        pcm_bytes: bytes,
        *,
        sample_rate: int = 16000,
        offset_seconds: float = 0.0,
        language: str | None = None,
        speaker_label: str = "Unknown speaker",
    ) -> dict[str, Any]:
        """Transcribe raw 16-bit signed little-endian mono PCM strictly in memory."""
        if not pcm_bytes:
            return {
                "segments": [],
                "language": language,
                "language_probability": None,
                "processing_seconds": 0.0,
                "model_used": self.model_identifier,
            }

        audio_i16 = np.frombuffer(pcm_bytes, dtype=np.int16)
        if audio_i16.size == 0:
            return {
                "segments": [],
                "language": language,
                "language_probability": None,
                "processing_seconds": 0.0,
                "model_used": self.model_identifier,
            }

        audio_f32 = audio_i16.astype(np.float32) / 32768.0
        del audio_i16

        if sample_rate != 16000 and sample_rate > 0:
            target_len = int(round(audio_f32.size * 16000 / sample_rate))
            if target_len > 0:
                x_old = np.linspace(0.0, 1.0, num=audio_f32.size, endpoint=False)
                x_new = np.linspace(0.0, 1.0, num=target_len, endpoint=False)
                audio_f32 = np.interp(x_new, x_old, audio_f32).astype(np.float32)

        return self.transcribe_float32(
            audio_f32,
            offset_seconds=offset_seconds,
            language=language,
            speaker_label=speaker_label,
        )

    def transcribe_float32(
        self,
        audio_f32: np.ndarray,
        *,
        offset_seconds: float = 0.0,
        language: str | None = None,
        speaker_label: str = "Unknown speaker",
    ) -> dict[str, Any]:
        """Transcribe a 16 kHz float32 NumPy array in RAM and discard temporary references."""
        settings = get_settings()
        t0 = time.perf_counter()
        try:
            rms = float(np.sqrt(np.mean(np.square(audio_f32)))) if audio_f32.size else 0.0
            if rms < 0.002:
                return {
                    "segments": [],
                    "language": language,
                    "language_probability": None,
                    "processing_seconds": round(time.perf_counter() - t0, 3),
                    "skipped_silence": True,
                    "model_used": self.model_identifier,
                }

            model = self._ensure_model()
            lang_arg = _normalize_whisper_language(language)
            segments_iter, info = model.transcribe(
                audio_f32,
                beam_size=settings.whisper_beam_size,
                vad_filter=settings.whisper_vad_filter,
                language=lang_arg,
                condition_on_previous_text=False,
                no_speech_threshold=0.6,
            )

            detected_lang = getattr(info, "language", lang_arg)
            raw_prob = getattr(info, "language_probability", None)
            lang_prob = round(float(raw_prob), 3) if raw_prob is not None else None
            # When auto-detect confidence is too low (e.g. short noisy English chunks tagged 'ja'),
            # omit the uncertain language label rather than rendering a bogus badge.
            effective_lang: str | None = (
                lang_arg
                if lang_arg is not None
                else (detected_lang if (lang_prob is None or lang_prob >= 0.55) else None)
            )

            out_segments: list[NormalizedTranscriptSegment] = []
            for seg in segments_iter:
                text = (seg.text or "").strip()
                if not text:
                    continue
                if getattr(seg, "no_speech_prob", 0.0) >= 0.65:
                    continue
                if getattr(seg, "compression_ratio", 0.0) > 2.4:
                    continue
                conf: float | None = None
                if getattr(seg, "avg_logprob", None) is not None:
                    conf = round(max(0.0, min(1.0, math.exp(seg.avg_logprob))), 3)

                out_segments.append(
                    NormalizedTranscriptSegment(
                        start_seconds=round(offset_seconds + float(seg.start), 2),
                        end_seconds=round(offset_seconds + float(seg.end), 2),
                        text=text,
                        language=effective_lang,
                        confidence=conf,
                        speaker_label=speaker_label,
                        is_final=True,
                        provider=self.provider_id,
                        model_used=self.model_identifier,
                    )
                )

            return {
                "segments": out_segments,
                "language": effective_lang,
                "language_probability": lang_prob,
                "processing_seconds": round(time.perf_counter() - t0, 3),
                "skipped_silence": False,
                "model_used": self.model_identifier,
            }
        except TranscriptionProviderError:
            raise
        except Exception as exc:
            raise TranscriptionProviderError(
                provider=self.provider_id,
                code="FASTER_WHISPER_ERROR",
                message=f"Faster-Whisper transcription failed: {exc}",
                recoverable=False,
            ) from exc
        finally:
            del audio_f32
