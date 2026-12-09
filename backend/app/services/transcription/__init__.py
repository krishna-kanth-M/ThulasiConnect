"""Provider-based Speech-to-Text abstraction package for ThulasiConnect."""

from app.services.transcription.base import TranscriptionProvider
from app.services.transcription.faster_whisper_provider import FasterWhisperProvider
from app.services.transcription.indiaspeaks_provider import IndiaSpeaksProvider
from app.services.transcription.models import (
    NormalizedTranscriptResult,
    NormalizedTranscriptSegment,
    TranscribedChunkSegment,
    TranscriptionProviderError,
    TranscriptionProviderNotConfiguredError,
)
from app.services.transcription.normalizer import TranscriptNormalizer
from app.services.transcription.sarvam_client import SarvamProvider, SarvamRealtimeSession
from app.services.transcription.service import TranscriptionService, transcription_service

__all__ = [
    "FasterWhisperProvider",
    "IndiaSpeaksProvider",
    "NormalizedTranscriptResult",
    "NormalizedTranscriptSegment",
    "SarvamProvider",
    "SarvamRealtimeSession",
    "TranscribedChunkSegment",
    "TranscriptNormalizer",
    "TranscriptionProvider",
    "TranscriptionProviderError",
    "TranscriptionProviderNotConfiguredError",
    "TranscriptionService",
    "transcription_service",
]
