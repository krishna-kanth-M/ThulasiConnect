"""Sarvam Mayura v1 asynchronous translation service for pharmacy transcripts.

Official API contract verified against sarvamai SDK (0.1.50) & docs.sarvam.ai:
- Endpoint: POST https://api.sarvam.ai/translate
- SDK method: AsyncSarvamAI(api_subscription_key=...).text.translate(...)
- Model: mayura:v1 (up to 1,000 characters per call, supports auto + ta-IN/te-IN/kn-IN/ml-IN/hi-IN -> en-IN)
- Parameters: source_language_code, target_language_code="en-IN", mode="modern-colloquial", numerals_format="international"
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import re
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from app.core.config import get_settings
from app.services.transcription.languages import (
    contains_indic_script,
    needs_english_translation,
    normalize_language_code,
)
from app.services.transcription.sarvam_client import sanitize_secret

TRANSLATION_MODEL = "mayura:v1"
TARGET_LANGUAGE_CODE = "en-IN"
MAX_MAYURA_CHARS = 950


def _split_text_for_mayura(text: str, max_chars: int = MAX_MAYURA_CHARS) -> list[str]:
    """Split oversized segments cleanly on sentence/whitespace bounds within Mayura's 1,000-char limit."""
    cleaned = text.strip()
    if len(cleaned) <= max_chars:
        return [cleaned]

    chunks: list[str] = []
    remaining = cleaned
    while len(remaining) > max_chars:
        window = remaining[:max_chars]
        split_at = max(
            window.rfind(". "),
            window.rfind("? "),
            window.rfind("! "),
            window.rfind("\n"),
            window.rfind(" "),
        )
        if split_at <= max_chars // 3:
            split_at = max_chars
        else:
            split_at += 1
        part = remaining[:split_at].strip()
        if part:
            chunks.append(part)
        remaining = remaining[split_at:].strip()
    if remaining:
        chunks.append(remaining)
    return chunks


@dataclass
class SegmentTranslationResult:
    translated_text_en: str | None
    translation_status: str  # completed | failed
    translation_model: str | None
    detected_source_language: str | None
    translation_error: str | None
    translation_updated_at: datetime
    latency_ms: float = 0.0


class SarvamTranslationService:
    """Stateless async client translating finalized non-English pharmacy segments to English."""

    def __init__(self, client_factory: Callable[[str], Any] | None = None) -> None:
        self._client_factory = client_factory or self._default_client_factory

    @staticmethod
    def _default_client_factory(key: str) -> Any:
        try:
            from sarvamai import AsyncSarvamAI
        except ImportError as exc:
            raise RuntimeError("sarvamai SDK is not installed in backend environment.") from exc
        return AsyncSarvamAI(api_subscription_key=key)

    async def translate_to_english(
        self,
        text: str,
        *,
        source_language: str | None = None,
    ) -> SegmentTranslationResult:
        """Translate finalized transcript text into English using Sarvam Mayura v1.

        Never alters original text; skips calling Sarvam for pure English text.
        """
        cleaned = (text or "").strip()
        now = datetime.now(UTC)

        if not cleaned:
            return SegmentTranslationResult(
                translated_text_en=None,
                translation_status="completed",
                translation_model=None,
                detected_source_language=normalize_language_code(source_language),
                translation_error=None,
                translation_updated_at=now,
                latency_ms=0.0,
            )

        if not needs_english_translation(cleaned, source_language):
            return SegmentTranslationResult(
                translated_text_en=cleaned,
                translation_status="completed",
                translation_model="passthrough-en",
                detected_source_language="en-IN",
                translation_error=None,
                translation_updated_at=now,
                latency_ms=0.0,
            )

        settings = get_settings()
        api_key = (settings.sarvam_api_key or "").strip()
        if not api_key:
            return SegmentTranslationResult(
                translated_text_en=None,
                translation_status="failed",
                translation_model=TRANSLATION_MODEL,
                detected_source_language=None,
                translation_error="SARVAM_API_KEY is not configured for translation.",
                translation_updated_at=now,
                latency_ms=0.0,
            )

        canonical_src = normalize_language_code(source_language)
        # If code-mixed Indic text was tagged en-IN by STT, let Mayura auto-detect source script cleanly
        if canonical_src == "en-IN" and contains_indic_script(cleaned):
            src_arg = "auto"
        elif canonical_src in ("ta-IN", "te-IN", "kn-IN", "ml-IN", "hi-IN", "auto"):
            src_arg = canonical_src
        else:
            src_arg = "auto"

        t0 = time.perf_counter()
        client: Any = None
        try:
            client = self._client_factory(api_key)
            parts = _split_text_for_mayura(cleaned)
            translated_parts: list[str] = []
            detected_src: str | None = None
            for part in parts:
                resp = await asyncio.wait_for(
                    client.text.translate(
                        input=part,
                        source_language_code=src_arg,
                        target_language_code=TARGET_LANGUAGE_CODE,
                        model=TRANSLATION_MODEL,
                        mode="modern-colloquial",
                        numerals_format="international",
                    ),
                    timeout=12.0,
                )
                tr_piece = (getattr(resp, "translated_text", "") or "").strip()
                if tr_piece:
                    translated_parts.append(tr_piece)
                resp_src = getattr(resp, "source_language_code", None)
                if resp_src and not detected_src:
                    detected_src = str(resp_src).strip()

            latency_ms = round((time.perf_counter() - t0) * 1000.0, 1)
            combined = " ".join(translated_parts).strip()
            if not combined:
                return SegmentTranslationResult(
                    translated_text_en=None,
                    translation_status="failed",
                    translation_model=TRANSLATION_MODEL,
                    detected_source_language=detected_src,
                    translation_error="Translation service returned an empty English response.",
                    translation_updated_at=datetime.now(UTC),
                    latency_ms=latency_ms,
                )

            return SegmentTranslationResult(
                translated_text_en=re.sub(r"\s+", " ", combined).strip(),
                translation_status="completed",
                translation_model=TRANSLATION_MODEL,
                detected_source_language=detected_src or (None if src_arg == "auto" else src_arg),
                translation_error=None,
                translation_updated_at=datetime.now(UTC),
                latency_ms=latency_ms,
            )
        except Exception as exc:
            latency_ms = round((time.perf_counter() - t0) * 1000.0, 1)
            safe_err = sanitize_secret(str(exc), api_key)[:240]
            return SegmentTranslationResult(
                translated_text_en=None,
                translation_status="failed",
                translation_model=TRANSLATION_MODEL,
                detected_source_language=None,
                translation_error=safe_err or "Sarvam translation request failed.",
                translation_updated_at=datetime.now(UTC),
                latency_ms=latency_ms,
            )
        finally:
            close_fn = getattr(getattr(client, "_client_wrapper", None), "httpx_client", None)
            if close_fn is not None and hasattr(close_fn, "aclose"):
                with contextlib.suppress(Exception):
                    await close_fn.aclose()


class LiveTranslationCoordinator:
    """Non-blocking per-WS async scheduler preventing duplicate and stale translation emits."""

    def __init__(
        self,
        *,
        translation_service: SarvamTranslationService,
        emit_event: Callable[[dict[str, Any]], Awaitable[None]],
        max_concurrency: int = 4,
    ) -> None:
        self._svc = translation_service
        self._emit = emit_event
        self._semaphore = asyncio.Semaphore(max(1, max_concurrency))
        self._tasks: set[asyncio.Task[None]] = set()
        self._latest_generation: dict[int, int] = {}
        self._inflight_hashes: dict[int, str] = {}
        self._closed = False

    def schedule_segment(
        self,
        *,
        sequence_index: int,
        text: str,
        source_language: str | None = None,
        force: bool = False,
    ) -> bool:
        """Queue asynchronous translation for a finalized segment without blocking caller."""
        if self._closed:
            return False
        cleaned = (text or "").strip()
        if not cleaned or not needs_english_translation(cleaned, source_language):
            return False

        text_hash = hashlib.sha256(f"{source_language or 'auto'}|{cleaned}".encode()).hexdigest()
        if not force and self._inflight_hashes.get(sequence_index) == text_hash:
            return False

        gen = self._latest_generation.get(sequence_index, 0) + 1
        self._latest_generation[sequence_index] = gen
        self._inflight_hashes[sequence_index] = text_hash

        task = asyncio.create_task(
            self._run_translation(
                sequence_index=sequence_index,
                generation=gen,
                text=cleaned,
                source_language=source_language,
            ),
            name=f"translate-seg-{sequence_index}-g{gen}",
        )
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return True

    async def _run_translation(
        self,
        *,
        sequence_index: int,
        generation: int,
        text: str,
        source_language: str | None,
    ) -> None:
        async with self._semaphore:
            if self._closed or self._latest_generation.get(sequence_index) != generation:
                return
            with contextlib.suppress(Exception):
                await self._emit(
                    {
                        "type": "translation_update",
                        "sequence_index": sequence_index,
                        "source_text": text,
                        "translation_status": "processing",
                    }
                )
            res = await self._svc.translate_to_english(text, source_language=source_language)
            # Discard stale result if a newer edit/retry superseded this generation or session closed
            if self._closed or self._latest_generation.get(sequence_index) != generation:
                return
            self._inflight_hashes.pop(sequence_index, None)
            with contextlib.suppress(Exception):
                await self._emit(
                    {
                        "type": "translation_update",
                        "sequence_index": sequence_index,
                        "source_text": text,
                        "translated_text_en": res.translated_text_en,
                        "translation_status": res.translation_status,
                        "translation_model": res.translation_model,
                        "detected_source_language": res.detected_source_language,
                        "translation_error": res.translation_error,
                        "translation_updated_at": res.translation_updated_at.isoformat(),
                        "latency_ms": res.latency_ms,
                    }
                )

    async def drain(self, timeout_seconds: float = 3.0) -> None:
        if not self._tasks:
            return
        pending = list(self._tasks)
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(asyncio.gather(*pending, return_exceptions=True), timeout=timeout_seconds)

    async def close(self) -> None:
        self._closed = True
        for task in list(self._tasks):
            if not task.done():
                task.cancel()
        if self._tasks:
            await asyncio.gather(*list(self._tasks), return_exceptions=True)
        self._tasks.clear()
        self._inflight_hashes.clear()


sarvam_translation_service = SarvamTranslationService()
