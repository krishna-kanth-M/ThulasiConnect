"""Provider-based Speech-to-Text orchestrator (Phase 2).

Resolves the configured STT provider cleanly via registry, normalizes outputs across
providers via TranscriptNormalizer, and enforces explicit (non-silent) fallback policy.
"""

from typing import Any

import numpy as np

from app.core.config import get_settings
from app.services.transcription.base import TranscriptionProvider
from app.services.transcription.faster_whisper_provider import FasterWhisperProvider
from app.services.transcription.indiaspeaks_provider import IndiaSpeaksProvider
from app.services.transcription.models import (
    NormalizedTranscriptResult,
    TranscriptionProviderError,
)
from app.services.transcription.normalizer import TranscriptNormalizer
from app.services.transcription.sarvam_client import SarvamProvider


class TranscriptionService:
    """Routes in-memory STT requests to configured provider with explicit, non-silent fallback."""

    FALLBACK_PROVIDER_ID = "faster_whisper"

    def __init__(
        self,
        providers: dict[str, TranscriptionProvider] | None = None,
    ) -> None:
        self._providers: dict[str, TranscriptionProvider] = providers or {
            "faster_whisper": FasterWhisperProvider(),
            "sarvam": SarvamProvider(),
            "indiaspeaks": IndiaSpeaksProvider(),
        }

    def register_provider(self, provider: TranscriptionProvider) -> None:
        """Register or replace a provider adapter by its provider_id."""
        self._providers[provider.provider_id] = provider

    def get_provider(self, provider_id: str | None = None) -> TranscriptionProvider:
        """Resolve a configured provider by name or fail clearly on unknown provider ID."""
        settings = get_settings()
        key = (provider_id or settings.transcription_provider or "faster_whisper").strip().lower()
        provider = self._providers.get(key)
        if provider is None:
            available = ", ".join(sorted(self._providers.keys()))
            raise TranscriptionProviderError(
                provider=key,
                code="UNKNOWN_PROVIDER",
                message=f"Configured transcription provider '{key}' is not registered (available: {available}).",
                recoverable=False,
            )
        return provider

    def get_default_model_identifier(self) -> str:
        """Return safe model identifier for the active provider."""
        provider = self.get_provider()
        st = provider.get_status()
        return str(st.get("model_identifier") or provider.provider_id)

    def get_status(self) -> dict[str, Any]:
        """Return provider-aware STT runtime status while preserving backward-compatible keys."""
        settings = get_settings()
        configured_id = (settings.transcription_provider or "faster_whisper").strip().lower()
        provider_statuses: dict[str, dict[str, Any]] = {
            pid: prov.get_status() for pid, prov in self._providers.items()
        }

        try:
            active_provider = self.get_provider(configured_id)
            active_status = provider_statuses[active_provider.provider_id]
        except TranscriptionProviderError as exc:
            return {
                "configured_provider": configured_id,
                "active_provider": configured_id,
                "display_name": f"Unknown Provider ({configured_id})",
                "engine": configured_id,
                "configured": False,
                "ready": False,
                "fallback_enabled": settings.transcription_fallback_enabled,
                "fallback_provider": self.FALLBACK_PROVIDER_ID,
                "audio_storage_enabled": False,
                "speaker_diarization_mode": "not_verified_single_channel",
                "supported_languages": ["auto", "en", "ta"],
                "error": exc.message,
                "providers": provider_statuses,
            }

        fw_status = provider_statuses.get("faster_whisper", {})
        return {
            # Provider-based Phase 2 metadata
            "configured_provider": configured_id,
            "active_provider": active_provider.provider_id,
            "display_name": active_status.get("display_name", active_provider.display_name),
            "configured": active_status.get("configured", False),
            "ready": active_status.get("ready", False),
            "is_external_api": active_status.get("is_external_api", False),
            "supports_streaming": active_status.get("supports_streaming", False),
            "supports_diarization": active_status.get("supports_diarization", False),
            "fallback_enabled": settings.transcription_fallback_enabled,
            "fallback_provider": self.FALLBACK_PROVIDER_ID,
            "fallback_ready": fw_status.get("ready", False),
            "model_identifier": active_status.get("model_identifier", active_provider.provider_id),
            "message": active_status.get("message"),
            "providers": provider_statuses,
            # Backwards-compatible summary fields for existing UI/health callers
            "engine": active_status.get("engine", active_provider.provider_id),
            "model_size": active_status.get("model_size"),
            "device": active_status.get("device"),
            "compute_type": active_status.get("compute_type"),
            "cpu_threads": active_status.get("cpu_threads"),
            "vad_filter": active_status.get("vad_filter"),
            "download_root": active_status.get("download_root"),
            "loaded": active_status.get("loaded", False),
            "last_load_seconds": active_status.get("last_load_seconds"),
            "audio_storage_enabled": False,
            "speaker_diarization_mode": active_status.get(
                "speaker_diarization_mode", "not_verified_single_channel"
            ),
            "supported_languages": active_status.get("supported_languages", ["auto", "en", "ta"]),
        }

    def transcribe_pcm_int16(
        self,
        pcm_bytes: bytes,
        *,
        sample_rate: int = 16000,
        offset_seconds: float = 0.0,
        language: str | None = None,
        speaker_label: str = "Unknown speaker",
        provider_name: str | None = None,
        fallback_enabled: bool | None = None,
    ) -> NormalizedTranscriptResult:
        """Transcribe raw 16 kHz mono Int16 PCM via primary provider, or explicit non-silent fallback."""
        settings = get_settings()
        allow_fallback = (
            settings.transcription_fallback_enabled
            if fallback_enabled is None
            else fallback_enabled
        )
        primary = self.get_provider(provider_name)

        try:
            raw = primary.transcribe_pcm_int16(
                pcm_bytes,
                sample_rate=sample_rate,
                offset_seconds=offset_seconds,
                language=language,
                speaker_label=speaker_label,
            )
            return TranscriptNormalizer.normalize(
                raw,
                provider=primary.provider_id,
                model_used=raw.get("model_used") or primary.get_status().get("model_identifier"),
                default_speaker_label=speaker_label,
                offset_seconds=offset_seconds,
            )
        except TranscriptionProviderError as primary_err:
            if not allow_fallback or primary.provider_id == self.FALLBACK_PROVIDER_ID:
                raise

            fallback = self._providers.get(self.FALLBACK_PROVIDER_ID)
            if fallback is None:
                raise

            raw_fb = fallback.transcribe_pcm_int16(
                pcm_bytes,
                sample_rate=sample_rate,
                offset_seconds=offset_seconds,
                language=language,
                speaker_label=speaker_label,
            )
            normalized = TranscriptNormalizer.normalize(
                raw_fb,
                provider=fallback.provider_id,
                model_used=raw_fb.get("model_used") or fallback.get_status().get("model_identifier"),
                default_speaker_label=speaker_label,
                offset_seconds=offset_seconds,
            )
            # Mark fallback explicitly so callers/UI never treat provider switches as silent
            normalized.fallback_used = True
            normalized.primary_provider = primary.provider_id
            normalized.fallback_reason = primary_err.message
            return normalized
        finally:
            del pcm_bytes

    def transcribe_float32(
        self,
        audio_f32: np.ndarray,
        *,
        offset_seconds: float = 0.0,
        language: str | None = None,
        speaker_label: str = "Unknown speaker",
    ) -> NormalizedTranscriptResult:
        """Backward-compatible helper delegating float32 arrays to the FasterWhisperProvider."""
        fw = self._providers.get("faster_whisper")
        if not isinstance(fw, FasterWhisperProvider):
            raise TranscriptionProviderError(
                provider="faster_whisper",
                code="PROVIDER_UNAVAILABLE",
                message="Faster-Whisper provider is not registered for float32 inference.",
                recoverable=False,
            )
        raw = fw.transcribe_float32(
            audio_f32,
            offset_seconds=offset_seconds,
            language=language,
            speaker_label=speaker_label,
        )
        return TranscriptNormalizer.normalize(
            raw,
            provider=fw.provider_id,
            model_used=raw.get("model_used") or fw.model_identifier,
            default_speaker_label=speaker_label,
            offset_seconds=offset_seconds,
        )


transcription_service = TranscriptionService()
