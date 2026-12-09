"""Abstract base contract for ThulasiConnect Speech-to-Text providers."""

from abc import ABC, abstractmethod
from typing import Any


class TranscriptionProvider(ABC):
    """Contract that all speech-to-text provider adapters must implement.

    Implementations MUST process temporary audio buffers strictly in memory and
    discard references immediately after transcription (zero call audio retention).
    """

    provider_id: str
    display_name: str
    is_external_api: bool = False
    supports_streaming: bool = False
    supports_diarization: bool = False

    @abstractmethod
    def get_status(self) -> dict[str, Any]:
        """Return safe runtime readiness metadata (never returning API secrets)."""

    @abstractmethod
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
