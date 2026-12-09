"""Provider-independent internal transcript data structures and exceptions."""

from dataclasses import dataclass, field


class TranscriptionProviderError(Exception):
    """Structured failure raised by a speech-to-text provider."""

    def __init__(
        self,
        *,
        provider: str,
        code: str,
        message: str,
        recoverable: bool = True,
    ) -> None:
        super().__init__(message)
        self.provider = provider
        self.code = code
        self.message = message
        self.recoverable = recoverable


class TranscriptionProviderNotConfiguredError(TranscriptionProviderError):
    """Raised when a selected STT provider lacks required credentials/documentation."""

    def __init__(self, *, provider: str, message: str) -> None:
        super().__init__(
            provider=provider,
            code="PROVIDER_NOT_CONFIGURED",
            message=message,
            recoverable=True,
        )


@dataclass
class NormalizedTranscriptSegment:
    """Provider-agnostic transcript segment compatible with WS events and PostgreSQL storage."""

    start_seconds: float
    end_seconds: float
    text: str
    language: str | None = None
    confidence: float | None = None
    speaker_label: str = "Unknown speaker"
    is_final: bool = True
    provider: str = ""
    model_used: str | None = None


# Backward-compatible alias for earlier Phase 1 callers
TranscribedChunkSegment = NormalizedTranscriptSegment


@dataclass
class NormalizedTranscriptResult:
    """Common normalized response returned by TranscriptionService across all STT providers."""

    segments: list[NormalizedTranscriptSegment] = field(default_factory=list)
    text: str = ""
    provider: str = ""
    model_used: str | None = None
    language: str | None = None
    language_probability: float | None = None
    processing_seconds: float = 0.0
    skipped_silence: bool = False
    fallback_used: bool = False
    primary_provider: str | None = None
    fallback_reason: str | None = None
