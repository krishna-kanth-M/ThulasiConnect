"""Backward-compatible facade re-exporting provider-based TranscriptionService."""

from app.services.transcription import (
    FasterWhisperProvider,
    IndiaSpeaksProvider,
    NormalizedTranscriptResult,
    NormalizedTranscriptSegment,
    TranscribedChunkSegment,
    TranscriptionProvider,
    TranscriptionProviderError,
    TranscriptionProviderNotConfiguredError,
    TranscriptionService,
    TranscriptNormalizer,
    transcription_service,
)

__all__ = [
    "FasterWhisperProvider",
    "IndiaSpeaksProvider",
    "NormalizedTranscriptResult",
    "NormalizedTranscriptSegment",
    "TranscribedChunkSegment",
    "TranscriptNormalizer",
    "TranscriptionProvider",
    "TranscriptionProviderError",
    "TranscriptionProviderNotConfiguredError",
    "TranscriptionService",
    "transcription_service",
]
