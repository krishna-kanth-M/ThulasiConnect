"""Multilingual language registry and translation eligibility helpers.

Supports the initial six Indian pharmacy rollout languages cleanly while allowing
future regional languages to be added declaratively without changing pipeline code.
"""

from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class SupportedLanguage:
    code: str
    label: str
    requires_english_translation: bool
    aliases: tuple[str, ...] = ()


# Extensible ordered registry: future Indian languages can be appended here safely.
SUPPORTED_LANGUAGES: tuple[SupportedLanguage, ...] = (
    SupportedLanguage("auto", "Automatic Detection", requires_english_translation=True, aliases=("unknown", "")),
    SupportedLanguage("ta-IN", "Tamil", requires_english_translation=True, aliases=("ta", "tamil", "ta-in")),
    SupportedLanguage("te-IN", "Telugu", requires_english_translation=True, aliases=("te", "telugu", "te-in")),
    SupportedLanguage("kn-IN", "Kannada", requires_english_translation=True, aliases=("kn", "kannada", "kn-in")),
    SupportedLanguage("ml-IN", "Malayalam", requires_english_translation=True, aliases=("ml", "malayalam", "ml-in")),
    SupportedLanguage("hi-IN", "Hindi", requires_english_translation=True, aliases=("hi", "hindi", "hi-in")),
    SupportedLanguage(
        "en-IN",
        "English",
        requires_english_translation=False,
        aliases=("en", "english", "en-in", "en-us", "en-gb"),
    ),
)

_ALIAS_TO_CANONICAL: dict[str, str] = {}
_CANONICAL_INFO: dict[str, SupportedLanguage] = {}
for _entry in SUPPORTED_LANGUAGES:
    _CANONICAL_INFO[_entry.code] = _entry
    _ALIAS_TO_CANONICAL[_entry.code.lower()] = _entry.code
    for _alias in _entry.aliases:
        _ALIAS_TO_CANONICAL[_alias.lower()] = _entry.code

# Unicode ranges covering Devanagari, Tamil, Telugu, Kannada, Malayalam
_INDIC_SCRIPT_RE = re.compile(r"[\u0900-\u097F\u0B80-\u0BFF\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F]")


def normalize_language_code(language: str | None) -> str:
    """Map language codes or aliases to canonical BCP-47 tags (`auto`, `ta-IN`, etc.)."""
    raw = (language or "").strip()
    if not raw:
        return "auto"
    mapped = _ALIAS_TO_CANONICAL.get(raw.lower())
    if mapped is not None:
        return mapped
    return raw


def get_language_label(language: str | None) -> str | None:
    """Return human-readable language display name if known, or preserve raw tag."""
    if not language or not str(language).strip():
        return None
    canonical = normalize_language_code(language)
    info = _CANONICAL_INFO.get(canonical)
    return info.label if info else canonical


def get_supported_language_codes(*, include_auto: bool = True) -> list[str]:
    return [entry.code for entry in SUPPORTED_LANGUAGES if include_auto or entry.code != "auto"]


def contains_indic_script(text: str) -> bool:
    return bool(_INDIC_SCRIPT_RE.search(text or ""))


def needs_english_translation(text: str, detected_language: str | None) -> bool:
    """Determine whether a finalized segment requires English translation.

    - Empty strings never require translation.
    - Pure English (`en-IN` / `en`) without Indic script does not require translation.
    - Tamil, Telugu, Kannada, Malayalam, Hindi, unknown/auto, or text containing Indic script
      requires English translation.
    """
    cleaned = (text or "").strip()
    if not cleaned:
        return False

    if contains_indic_script(cleaned):
        return True

    canonical = normalize_language_code(detected_language)
    if canonical == "en-IN":
        return False

    info = _CANONICAL_INFO.get(canonical)
    if info is not None:
        return info.requires_english_translation

    # Unknown or future regional language tags default to translating safely unless pure English
    return not canonical.lower().startswith("en")
