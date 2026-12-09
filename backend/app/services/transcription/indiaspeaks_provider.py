"""Phase 2 placeholder adapter for IndiaSpeaksAI Speech-to-Text.

IMPORTANT: Official IndiaSpeaksAI API documentation and credentials have not yet been supplied.
Per Phase 2 rules, this placeholder NEVER invents endpoints, request schemas, auth headers, or
streaming protocols. It clearly reports NOT CONFIGURED status and fails safely when invoked.
"""

from typing import Any

from app.services.transcription.base import TranscriptionProvider
from app.services.transcription.models import TranscriptionProviderNotConfiguredError


class IndiaSpeaksProvider(TranscriptionProvider):
    """Non-functional placeholder for future Phase 3 IndiaSpeaksAI ASR API integration."""

    provider_id = "indiaspeaks"
    display_name = "IndiaSpeaksAI ASR (Not Configured)"
    is_external_api = True
    supports_streaming = False
    supports_diarization = False

    NOT_CONFIGURED_MESSAGE = (
        "IndiaSpeaksAI Speech-to-Text integration is not configured: official API documentation "
        "and credentials have not been supplied yet (Phase 3 pending)."
    )

    def get_status(self) -> dict[str, Any]:
        return {
            "provider": self.provider_id,
            "display_name": self.display_name,
            "engine": "indiaspeaks",
            "configured": False,
            "ready": False,
            "status": "NOT CONFIGURED",
            "api_documentation_supplied": False,
            "is_external_api": self.is_external_api,
            "supports_streaming": self.supports_streaming,
            "supports_diarization": self.supports_diarization,
            "model_size": None,
            "model_identifier": "indiaspeaks-unconfigured",
            "audio_storage_enabled": False,
            "speaker_diarization_mode": "not_verified_single_channel",
            "supported_languages": ["auto", "en", "ta"],
            "message": self.NOT_CONFIGURED_MESSAGE,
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
        """Explicitly fail without calling any invented external API and discard audio bytes."""
        try:
            raise TranscriptionProviderNotConfiguredError(
                provider=self.provider_id,
                message=self.NOT_CONFIGURED_MESSAGE,
            )
        finally:
            del pcm_bytes
