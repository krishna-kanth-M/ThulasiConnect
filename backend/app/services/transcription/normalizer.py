"""Normalizes raw STT provider responses into ThulasiConnect's common transcript schema."""

from typing import Any

from app.services.transcription.models import (
    NormalizedTranscriptResult,
    NormalizedTranscriptSegment,
)


class TranscriptNormalizer:
    """Converts provider-specific payloads into NormalizedTranscriptResult without fabricating fields."""

    @staticmethod
    def normalize(
        raw_payload: dict[str, Any],
        *,
        provider: str,
        model_used: str | None = None,
        default_speaker_label: str = "Unknown speaker",
        offset_seconds: float = 0.0,
    ) -> NormalizedTranscriptResult:
        """Normalize provider segments and metadata while preserving omitted fields as None."""
        raw_segments = raw_payload.get("segments")
        normalized_segments: list[NormalizedTranscriptSegment] = []

        if isinstance(raw_segments, list):
            for seg in raw_segments:
                if isinstance(seg, NormalizedTranscriptSegment):
                    text_val = seg.text.strip()
                    if not text_val:
                        continue
                    normalized_segments.append(
                        NormalizedTranscriptSegment(
                            start_seconds=round(float(seg.start_seconds), 2),
                            end_seconds=round(float(seg.end_seconds), 2),
                            text=text_val,
                            language=seg.language,
                            confidence=seg.confidence,
                            speaker_label=seg.speaker_label or default_speaker_label,
                            is_final=bool(seg.is_final),
                            provider=seg.provider or provider,
                            model_used=seg.model_used or model_used,
                        )
                    )
                    continue

                if not isinstance(seg, dict):
                    continue
                text_val = str(seg.get("text") or "").strip()
                if not text_val:
                    continue

                raw_start = seg.get("start_seconds", seg.get("start"))
                raw_end = seg.get("end_seconds", seg.get("end"))
                start_sec = round(offset_seconds + float(raw_start), 2) if raw_start is not None else round(offset_seconds, 2)
                end_sec = round(offset_seconds + float(raw_end), 2) if raw_end is not None else start_sec

                conf_raw = seg.get("confidence")
                conf_val = round(max(0.0, min(1.0, float(conf_raw))), 3) if conf_raw is not None else None

                lang_raw = seg.get("language", raw_payload.get("language"))
                lang_val = str(lang_raw).strip() if lang_raw is not None and str(lang_raw).strip() else None

                speaker_raw = seg.get("speaker_label", seg.get("speaker"))
                speaker_val = str(speaker_raw).strip() if speaker_raw else default_speaker_label

                normalized_segments.append(
                    NormalizedTranscriptSegment(
                        start_seconds=start_sec,
                        end_seconds=end_sec,
                        text=text_val,
                        language=lang_val,
                        confidence=conf_val,
                        speaker_label=speaker_val,
                        is_final=bool(seg.get("is_final", True)),
                        provider=str(seg.get("provider") or provider),
                        model_used=str(seg.get("model_used") or model_used) if (seg.get("model_used") or model_used) else None,
                    )
                )
        elif raw_payload.get("text"):
            text_val = str(raw_payload["text"]).strip()
            if text_val:
                lang_raw = raw_payload.get("language")
                normalized_segments.append(
                    NormalizedTranscriptSegment(
                        start_seconds=round(offset_seconds, 2),
                        end_seconds=round(offset_seconds, 2),
                        text=text_val,
                        language=str(lang_raw).strip() if lang_raw else None,
                        confidence=None,
                        speaker_label=default_speaker_label,
                        is_final=bool(raw_payload.get("is_final", True)),
                        provider=provider,
                        model_used=model_used,
                    )
                )

        combined_text = "\n".join(seg.text for seg in normalized_segments).strip()
        lang_prob = raw_payload.get("language_probability")

        return NormalizedTranscriptResult(
            segments=normalized_segments,
            text=combined_text,
            provider=provider,
            model_used=model_used,
            language=raw_payload.get("language"),
            language_probability=round(float(lang_prob), 3) if lang_prob is not None else None,
            processing_seconds=float(raw_payload.get("processing_seconds") or 0.0),
            skipped_silence=bool(raw_payload.get("skipped_silence", False)),
            fallback_used=False,
            primary_provider=None,
            fallback_reason=None,
        )

    @staticmethod
    def to_ws_segments_payload(
        result: NormalizedTranscriptResult,
        *,
        starting_sequence_index: int = 0,
    ) -> tuple[list[dict[str, Any]], int]:
        """Serialize normalized segments into the WebSocket JSON array format expected by LiveCallDesk."""
        seq = starting_sequence_index
        out: list[dict[str, Any]] = []
        for seg in result.segments:
            out.append(
                {
                    "sequence_index": seq,
                    "start_seconds": seg.start_seconds,
                    "end_seconds": seg.end_seconds,
                    "text": seg.text,
                    "language": seg.language,
                    "confidence": seg.confidence,
                    "speaker_label": seg.speaker_label,
                    "is_edited": False,
                    "is_final": seg.is_final,
                    "provider": seg.provider or result.provider,
                    "model_used": seg.model_used or result.model_used,
                }
            )
            seq += 1
        return out, seq
