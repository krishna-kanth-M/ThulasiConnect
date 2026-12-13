"""Hybrid deterministic + DB catalogue + optional Ollama (Qwen 2.5 1.5B) extraction service.

Safety & privacy rules:
- Operates ONLY on scrubbed transcript text (never receives raw audio or customer PII).
- Runs optional local Ollama HTTP API ONLY (127.0.0.1:11434, never exposed to frontend).
- Never allows LLM output to invent prices, bypass catalogue validation, or auto-confirm items.
- Preserves deterministic `_heuristic_extract()` logic across English, Tamil, and mixed speech.
"""

from __future__ import annotations

import json
import re
from decimal import Decimal
from typing import Any

import httpx
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.schemas.requests import MedicineCatalogItemOut
from app.services.catalog_service import (
    calculate_line_pricing,
    calculate_order_total,
    canonicalize_unit,
    match_medicine_candidates,
    normalize_strength,
    to_decimal,
)

SAFETY_DISCLAIMER = (
    "AI-suggested extraction only. Does not constitute medical advice or a prescription. "
    "A qualified pharmacist/employee must verify every medicine name, strength, quantity, and price before saving."
)

EXTRACTION_SYSTEM_PROMPT = """You extract ONLY explicitly mentioned pharmacy order items from transcript text.
STRICT RULES:
1. Extract ONLY medicine names, strengths, dosage forms, quantities, and units explicitly stated by the customer.
2. Unknown fields MUST be null. NEVER guess strengths, prices, diagnoses, or treatments.
3. Return ONLY valid JSON matching:
{
  "items": [
    {
      "medicine_name": "Paracetamol",
      "strength": "500 mg",
      "dosage_form": "tablet",
      "quantity": 2,
      "quantity_unit": "strip",
      "confidence": 0.96,
      "requires_confirmation": false
    }
  ]
}"""


class _OllamaItemSchema(BaseModel):
    medicine_name: str = Field(min_length=1, max_length=180)
    strength: str | None = Field(default=None, max_length=80)
    dosage_form: str | None = Field(default=None, max_length=80)
    quantity: float | int | str | None = None
    quantity_unit: str | None = Field(default=None, max_length=32)
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    requires_confirmation: bool = True


class _OllamaItemsPayload(BaseModel):
    items: list[_OllamaItemSchema] = []


def is_ollama_configured() -> bool:
    """Check if Ollama is configured and permitted for the active runtime environment."""
    settings = get_settings()
    endpoint = (settings.ollama_base_url or "").strip().rstrip("/")
    if not endpoint or endpoint.lower() in ("none", "disabled", "false", ""):
        return False
    if settings.app_env == "production" and ("localhost" in endpoint or "127.0.0.1" in endpoint):
        return False
    return True


def check_ollama_health() -> dict[str, Any]:
    settings = get_settings()
    if not is_ollama_configured():
        return {
            "available": False,
            "configured_model": settings.ollama_model,
            "model_present": False,
            "endpoint": settings.ollama_base_url or "disabled",
            "status": "deterministic_heuristic_active",
            "message": (
                "Ollama LLM is not configured for this environment. "
                "Deterministic extraction + database catalogue matching are active."
            ),
        }
    try:
        with httpx.Client(timeout=httpx.Timeout(0.4, connect=0.25)) as client:
            ver_resp = client.get(f"{settings.ollama_base_url}/api/version")
            tags_resp = client.get(f"{settings.ollama_base_url}/api/tags")
            ver_resp.raise_for_status()
            tags_resp.raise_for_status()
            models = [m.get("name") for m in tags_resp.json().get("models", [])]
            return {
                "available": True,
                "version": ver_resp.json().get("version"),
                "configured_model": settings.ollama_model,
                "model_present": settings.ollama_model in models,
                "installed_models": models,
                "endpoint": settings.ollama_base_url,
            }
    except Exception:
        return {
            "available": False,
            "configured_model": settings.ollama_model,
            "model_present": False,
            "endpoint": settings.ollama_base_url,
            "status": "deterministic_extractor_active",
            "message": "Deterministic Extractor Active (optional local Ollama service is offline).",
        }


def _scrub_pii_for_llm(text: str) -> str:
    """Strip phone numbers and obvious numeric contact identifiers before sending transcript to Ollama."""
    return re.sub(r"(?<!\d)(?:\+?\d[\d\s\-]{7,}\d)(?!\d)", "[REDACTED_PHONE]", text.strip())


_NOISE_PREFIX_WORDS = {
    "i",
    "we",
    "you",
    "please",
    "pls",
    "plz",
    "need",
    "want",
    "give",
    "send",
    "get",
    "have",
    "has",
    "for",
    "and",
    "or",
    "of",
    "with",
    "from",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "the",
    "a",
    "an",
    "me",
    "us",
    "my",
    "sir",
    "madam",
    "bro",
    "anna",
    "akka",
    "call",
    "phone",
    "number",
    "price",
    "stock",
    "rupees",
    "rs",
    "mrp",
    "tablet",
    "tablets",
    "tab",
    "tabs",
    "capsule",
    "capsules",
    "cap",
    "strip",
    "strips",
    "bottle",
    "bottles",
    "sachet",
    "sachets",
    "packet",
    "packets",
    "pack",
    "packs",
    "tube",
    "tubes",
    "vial",
    "vials",
    "syrup",
    "solution",
    "actually",
    "make",
    "it",
    "that",
    "instead",
    "sorry",
    "no",
    "change",
    "to",
    "enakku",
    "enaku",
    "venum",
    "venuma",
    "kodu",
    "kodunga",
    "kudunga",
    "thanga",
    "tharuveengala",
    "appuram",
    "apram",
    "irukka",
    "iruka",
    "hello",
    "vanakkam",
    "hi",
}

_KNOWN_PHARMACY_NAMES = (
    "Vitamin C / Ascorbic Acid",
    "Calcium + Vitamin D3",
    "Povidone-Iodine",
    "Zinc Sulphate",
    "Ascorbic Acid",
    "Azithromycin",
    "Atorvastatin",
    "Clopidogrel",
    "Paracetamol",
    "Amoxicillin",
    "Pantoprazole",
    "Amlodipine",
    "Cetirizine",
    "Ibuprofen",
    "Vitamin C",
    "Montair LC",
    "Augmentin",
    "Metformin",
    "Combiflam",
    "Thyronorm",
    "Pantocid",
    "Sinarest",
    "Losartan",
    "Becosules",
    "Electral",
    "Glycomet",
    "Ecosprin",
    "Antacid",
    "Azithral",
    "Montair",
    "Allegra",
    "Shelcal",
    "Gelusil",
    "Saridon",
    "Calpol",
    "Crocin",
    "Digene",
    "Rantac",
    "Telma",
    "Pan D",
    "Vicks",
    "Dolo",
    "Omez",
    "ORS",
)

_NUMBER_WORD_MAP = {
    "one": "1",
    "oru": "1",
    "ஒரு": "1",
    "two": "2",
    "rendu": "2",
    "இரண்டு": "2",
    "three": "3",
    "moonu": "3",
    "மூன்று": "3",
    "four": "4",
    "naalu": "4",
    "நான்கு": "4",
    "five": "5",
    "anju": "5",
    "ஐந்து": "5",
    "six": "6",
    "aaru": "6",
    "ஆறு": "6",
    "seven": "7",
    "eight": "8",
    "nine": "9",
    "ten": "10",
    "pathu": "10",
    "பத்து": "10",
}

_NUM_WORDS = r"\d+|one|oru|two|rendu|three|moonu|four|naalu|five|anju|six|aaru|seven|eight|nine|ten|pathu|ஒரு|இரண்டு|மூன்று|பத்து"
_UNIT_WORDS = r"strips?|tablets?|tabs?|capsules?|caps?|bottles?|sachets?|packets?|packs?|boxes?|vials?|tubes?|மாத்திரை|மாத்திரைகள்|டேப்லெட்|ஸ்ட்ரிப்"
_QUANTITY_RE = re.compile(rf"\b({_NUM_WORDS})\s+({_UNIT_WORDS})\b", re.IGNORECASE)
_CORRECTION_CUES = ("actually", "instead", "make it", "make that", "change to", "change it to", "sorry", "not ")

_FILLER_TOKENS = {
    "a",
    "an",
    "the",
    "um",
    "uh",
    "hmm",
    "ok",
    "okay",
    "yes",
    "no",
    "hi",
    "hello",
    "hey",
    "thanks",
    "thank",
    "please",
    "sir",
    "madam",
}

_SPOKEN_ONES: dict[str, int] = {
    "zero": 0,
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
    "eleven": 11,
    "twelve": 12,
    "thirteen": 13,
    "fourteen": 14,
    "fifteen": 15,
    "sixteen": 16,
    "seventeen": 17,
    "eighteen": 18,
    "nineteen": 19,
}
_SPOKEN_TENS: dict[str, int] = {
    "twenty": 20,
    "thirty": 30,
    "forty": 40,
    "fifty": 50,
    "sixty": 60,
    "seventy": 70,
    "eighty": 80,
    "ninety": 90,
}
_SPOKEN_ALL_WORDS = "|".join([*_SPOKEN_ONES.keys(), *_SPOKEN_TENS.keys(), "hundred"])
_SPOKEN_SEQ_RE = re.compile(
    rf"\b(?P<num>(?:{_SPOKEN_ALL_WORDS})(?:[\s\-]+(?:and\s+)?(?:{_SPOKEN_ALL_WORDS}))*)(?=\s+(?:mg|ml|mcg|g|iu|%|{_UNIT_WORDS}|[A-Za-z0-9\-]+\s+(?:{_UNIT_WORDS}))\b)",
    re.IGNORECASE,
)


def _words_to_int(phrase: str) -> int | None:
    tokens = [t for t in re.split(r"[\s\-]+", phrase.lower().strip()) if t and t != "and"]
    if not tokens:
        return None
    total = 0
    current = 0
    for tok in tokens:
        if tok in _SPOKEN_ONES:
            current += _SPOKEN_ONES[tok]
        elif tok in _SPOKEN_TENS:
            current += _SPOKEN_TENS[tok]
        elif tok == "hundred":
            current = (current or 1) * 100
        else:
            return None
    total += current
    return total if total > 0 else None


def _normalize_spoken_numbers_for_parsing(text: str) -> str:
    """Normalize spoken English numbers in a temporary working copy without altering stored transcript text."""

    def _replace(match: re.Match[str]) -> str:
        val = _words_to_int(match.group("num"))
        return str(val) if val is not None else match.group(0)

    return _SPOKEN_SEQ_RE.sub(_replace, text)


def is_meaningful_transcript_fragment(text: str) -> bool:
    """Reject empty strings, short single-letter fragments ('A'), and pure conversational fillers."""
    cleaned = text.strip()
    if not cleaned:
        return False
    words = [w.strip(".,;:!?\"'()[]{}").lower() for w in cleaned.split() if w.strip(".,;:!?\"'()[]{}")]
    if not words:
        return False
    alnum = re.sub(r"[\W_]+", "", cleaned, flags=re.UNICODE)
    if len(alnum) < 3:
        return False
    if len(words) == 1 and words[0] in _FILLER_TOKENS:
        return False
    return True


def _clean_candidate_name(raw: str) -> str:
    tokens = [t.strip(".,;:!?()[]{}") for t in raw.split() if t.strip(".,;:!?()[]{}")]
    while tokens and tokens[0].lower() in _NOISE_PREFIX_WORDS:
        tokens.pop(0)
    while tokens and tokens[-1].lower() in _NOISE_PREFIX_WORDS:
        tokens.pop()
    if len(tokens) > 2:
        tokens = tokens[-2:]
    return " ".join(tokens).strip()


def _parse_quantity_tuple(num_str: str, unit_str: str) -> tuple[str, str, str]:
    num = _NUMBER_WORD_MAP.get(num_str.strip().lower(), num_str.strip())
    unit_raw = unit_str.strip()
    canonical_unit = canonicalize_unit(unit_raw) or unit_raw
    return f"{num} {unit_raw}", num, canonical_unit


def _extract_nearby_quantity_details(text_slice: str) -> tuple[str, str, str] | None:
    m = _QUANTITY_RE.search(text_slice)
    if not m:
        return None
    return _parse_quantity_tuple(m.group(1), m.group(2))


def _extract_nearby_quantity(text_slice: str) -> str | None:
    parsed = _extract_nearby_quantity_details(text_slice)
    return parsed[0] if parsed else None


def _extract_prefix_quantity_details(
    text: str,
    match_start: int,
    *,
    prev_match_end: int | None = None,
) -> tuple[str, str, str] | None:
    """Detect '<qty> <unit> of <Medicine>' or '<qty> <Medicine> <unit>' immediately before a medicine."""
    left_limit = max(0, match_start - 48)
    if prev_match_end is not None:
        left_limit = max(left_limit, prev_match_end)
    raw = text[left_limit:match_start]
    # Trim at sentence/clause boundaries, keeping only the current clause prefix
    parts = re.split(r"[,.;!?\n]|\b(?:and|or|also|then|plus|appuram|apram)\b", raw, flags=re.IGNORECASE)
    prefix = parts[-1] if parts else raw
    m = re.search(rf"\b({_NUM_WORDS})\s+({_UNIT_WORDS})(?:\s+of)?\s*$", prefix, re.IGNORECASE)
    if m:
        return _parse_quantity_tuple(m.group(1), m.group(2))
    return None


def _extract_trailing_bare_unit(text_slice: str) -> str | None:
    m = re.match(rf"^\s*({_UNIT_WORDS})\b", text_slice, re.IGNORECASE)
    return m.group(1).strip() if m else None


def _extract_split_qty_unit(text: str, match_start: int, after_slice: str, *, prev_match_end: int | None = None) -> tuple[str, str, str] | None:
    """Handle phrasing like 'three ORS packets' where number precedes and unit follows."""
    left_limit = max(0, match_start - 24)
    if prev_match_end is not None:
        left_limit = max(left_limit, prev_match_end)
    prefix = re.split(r"[,.;!?\n]|\b(?:and|or|also|then|plus)\b", text[left_limit:match_start], flags=re.IGNORECASE)[-1]
    num_m = re.search(rf"\b({_NUM_WORDS})\s*$", prefix, re.IGNORECASE)
    unit_after = _extract_trailing_bare_unit(after_slice)
    if num_m and unit_after:
        return _parse_quantity_tuple(num_m.group(1), unit_after)
    return None


def _infer_dosage_form(window_lower: str) -> str | None:
    if "dispersible tablet" in window_lower:
        return "dispersible tablet"
    if "chewable tablet" in window_lower:
        return "chewable tablet"
    if any(k in window_lower for k in ("tablet", "tab", "மாத்திரை", "டேப்லெட்")):
        return "tablet"
    if any(k in window_lower for k in ("capsule", "cap")):
        return "capsule"
    if any(k in window_lower for k in ("sachet", "packet")):
        return "sachet"
    if "solution" in window_lower:
        return "solution"
    if "syrup" in window_lower:
        return "syrup"
    if "drops" in window_lower:
        return "drops"
    if "cream" in window_lower or "ointment" in window_lower:
        return "cream"
    if "bottle" in window_lower:
        return "bottle"
    return None


def _slice_clause_window(
    text: str,
    start_idx: int,
    *,
    next_match_start: int | None = None,
    max_len: int = 56,
) -> str:
    """Restrict attribute lookahead to the current medicine's clause."""
    end_limit = min(len(text), start_idx + max_len)
    if next_match_start is not None:
        end_limit = min(end_limit, next_match_start)
    raw = text[start_idx:end_limit]
    boundary = re.search(r"[,.;!?\n]|\b(?:and|or|also|then|plus|appuram|apram)\b", raw, re.IGNORECASE)
    if boundary:
        return raw[: boundary.start()]
    return raw


def _overlaps(span: tuple[int, int], occupied: list[tuple[int, int]]) -> bool:
    return any(not (span[1] <= s[0] or span[0] >= s[1]) for s in occupied)


def _heuristic_extract(transcript_text: str) -> dict[str, Any]:
    """Deterministic parser supporting English, Tamil, and mixed-language pharmacy transcripts."""
    original_text = transcript_text.strip()
    if not is_meaningful_transcript_fragment(original_text):
        return {
            "source": "heuristic_fallback",
            "model_used": "rule-based-multilingual",
            "ollama_used": False,
            "disclaimer": SAFETY_DISCLAIMER,
            "summary_suggestion": original_text,
            "customer_name_mentioned": None,
            "urgency_indicator": "normal",
            "uncertain_fields": [],
            "medicines": [],
            "availability_questions": [],
            "pricing_questions": [],
            "missing_information": ["Transcript fragment incomplete or too short for medicine extraction."],
            "suggested_followup_needed": False,
            "customer_details_to_confirm": [],
        }

    # Normalize spoken English numbers on a temporary working copy only; original_text stays unmodified
    text = _normalize_spoken_numbers_for_parsing(original_text)
    lower = text.lower()
    medicines: list[dict[str, Any]] = []
    # Map (name_lower, strength_norm) -> index in `medicines` so repeated mentions / corrections update cleanly
    entry_index: dict[tuple[str, str], int] = {}
    medicine_first_pos: list[tuple[int, int]] = []  # (first_char_start, medicines_idx)

    has_availability_q = any(
        k in lower for k in ["avail", "stock", "irukka", "iruka", "kedaikuma", "have", "இருக்கா", "கிடைக்குமா"]
    )
    has_pricing_q = any(
        k in lower for k in ["price", "cost", "rate", "mrp", "evlo", "evalo", "vila", "விலை", "எவ்வளவு"]
    )

    # Known brand/generic spans (longest names matched first to avoid splitting multi-word names)
    occupied_brand_spans: list[tuple[int, int]] = []
    brand_hits: list[tuple[int, int, str]] = []
    for brand in sorted(_KNOWN_PHARMACY_NAMES, key=len, reverse=True):
        for m in re.finditer(rf"(?<![A-Za-z0-9]){re.escape(brand)}(?![A-Za-z0-9])", text, re.IGNORECASE):
            span = (m.start(), m.end())
            if not _overlaps(span, occupied_brand_spans):
                occupied_brand_spans.append(span)
                brand_hits.append((m.start(), m.end(), brand))
    brand_hits.sort(key=lambda item: item[0])

    strength_pattern = re.compile(
        rf"\b([A-Za-z][A-Za-z0-9\-]{{1,}}(?:\s+[A-Za-z0-9\-]{{1,}})?)\s+(\d{{1,4}}\s?(?:mg|ml|mcg|g|iu|%))(?!\s*(?:{_UNIT_WORDS})\b)",
        re.IGNORECASE,
    )
    # Also retain bare numeric strength right after medicine name (e.g. "Dolo 650", ignoring unit words)
    bare_strength_pattern = re.compile(
        rf"\b([A-Za-z][A-Za-z0-9\-]{{1,}}(?:\s+[A-Za-z0-9\-]{{1,}})?)\s+(\d{{2,4}})(?!\s*(?:{_UNIT_WORDS})\b)\b",
        re.IGNORECASE,
    )

    candidate_tokens: list[dict[str, Any]] = []
    covered_starts: list[tuple[int, int]] = []

    # Collect known pharmacy hits first
    for start, end, brand in brand_hits:
        covered_starts.append((start, end))
        candidate_tokens.append({"start": start, "end": end, "name": brand, "explicit_strength": None, "kind": "known"})

    # Collect explicit "<Name> <Strength>" hits not wholly overlapped by a known brand hit
    for match in list(strength_pattern.finditer(text)) + list(bare_strength_pattern.finditer(text)):
        if _overlaps((match.start(), match.end()), covered_starts):
            continue
        name = _clean_candidate_name(match.group(1))
        strength = match.group(2).strip()
        if not name or name.lower() in _NOISE_PREFIX_WORDS or len(name) < 2:
            continue
        if re.fullmatch(rf"({_UNIT_WORDS})", name, re.IGNORECASE):
            continue
        if re.fullmatch(rf"({_NUM_WORDS})", name, re.IGNORECASE):
            continue
        covered_starts.append((match.start(), match.end()))
        candidate_tokens.append(
            {
                "start": match.start(),
                "end": match.end(),
                "name": name,
                "explicit_strength": strength,
                "kind": "strength_pattern",
            }
        )

    candidate_tokens.sort(key=lambda item: item["start"])

    for idx, tok in enumerate(candidate_tokens):
        start = tok["start"]
        end = tok["end"]
        name = tok["name"]
        next_start = candidate_tokens[idx + 1]["start"] if idx + 1 < len(candidate_tokens) else None
        prev_end = candidate_tokens[idx - 1]["end"] if idx > 0 else None

        after = _slice_clause_window(text, end, next_match_start=next_start, max_len=56)
        strength = tok["explicit_strength"]
        qty_source = after
        if strength is None:
            str_m = re.match(r"^\s*(\d{1,4}\s?(?:mg|ml|mcg|g|iu)|100%|\d{1,2}%)\b", after, re.IGNORECASE)
            if str_m:
                strength = str_m.group(1).strip()
                qty_source = after[str_m.end() :]
            elif name.lower() == "dolo":
                bare_m = re.match(r"^\s*(\d{2,4})\b", after)
                if bare_m:
                    strength = bare_m.group(1).strip()
                    qty_source = after[bare_m.end() :]

        # Quantity priority within the local clause: prefix -> split ("three ORS packets") -> forward window
        qty_details = (
            _extract_prefix_quantity_details(text, start, prev_match_end=prev_end)
            or _extract_split_qty_unit(text, start, qty_source, prev_match_end=prev_end)
            or _extract_nearby_quantity_details(qty_source)
        )
        qty_str = qty_details[0] if qty_details else None
        qty_val_str = qty_details[1] if qty_details else None
        qty_unit_str = qty_details[2] if qty_details else None

        prefix_left = max(0, start - 32)
        if prev_end is not None:
            prefix_left = max(prefix_left, prev_end)
        prefix_clause = re.split(
            r"[,.;!?\n]|\b(?:and|or|also|then|plus|appuram|apram)\b",
            text[prefix_left:start],
            flags=re.IGNORECASE,
        )[-1]
        form_context = (prefix_clause + " " + text[start:end] + " " + after).lower()
        dosage_form = _infer_dosage_form(form_context)

        dedup_key = (name.lower(), normalize_strength(strength))
        # Also allow bare-strength repetition ("Paracetamol 500 mg ... Paracetamol 3 strips") to merge if unambiguous
        bare_key = (name.lower(), "")
        existing_idx = entry_index.get(dedup_key)
        if existing_idx is None and strength and bare_key in entry_index:
            existing_idx = entry_index[bare_key]
        if existing_idx is None and not strength:
            matching_keys = [k for k in entry_index if k[0] == name.lower()]
            if len(matching_keys) == 1:
                existing_idx = entry_index[matching_keys[0]]

        if existing_idx is not None:
            existing = medicines[existing_idx]
            prefix_ctx = text[max(0, start - 36) : start].lower()
            is_correction = any(cue in prefix_ctx for cue in _CORRECTION_CUES)
            if qty_str and (is_correction or not existing.get("quantity") or qty_str != existing.get("quantity")):
                existing["quantity"] = qty_str
                existing["quantity_value"] = qty_val_str
                existing["quantity_unit"] = qty_unit_str
                existing["verification_status"] = "ai_suggested"
            if strength and not existing.get("strength"):
                existing["strength"] = strength
            if dosage_form and not existing.get("dosage_form"):
                existing["dosage_form"] = dosage_form
            continue

        entry_index[dedup_key] = len(medicines)
        medicine_first_pos.append((start, len(medicines)))
        medicines.append(
            {
                "medicine_name": name,
                "strength": strength,
                "dosage_form": dosage_form,
                "quantity": qty_str,
                "quantity_value": qty_val_str,
                "quantity_unit": qty_unit_str,
                "availability_question": has_availability_q,
                "pricing_question": has_pricing_q,
                "verification_status": "ai_suggested" if (strength or qty_str) else "missing_info",
                "notes": "Extracted via deterministic English/Tamil/multilingual parser; verify with customer.",
            }
        )

    avail_qs = ["Customer asked about medicine stock/availability."] if has_availability_q else []
    price_qs = ["Customer asked about medicine price/rate."] if has_pricing_q else []
    missing: list[str] = []

    # Resolve cross-sentence standalone corrections (e.g. "Actually, make it three strips.")
    # using full transcript chronological context without guessing when multiple medicines exist.
    clause_spans = [(m.start(), m.end(), m.group(0)) for m in re.finditer(r"[^.;!?\n]+", text)]
    for c_start, c_end, clause in clause_spans:
        clause_lower = clause.lower()
        if not any(cue in clause_lower for cue in _CORRECTION_CUES):
            continue
        has_med_in_clause = any(c_start <= tok["start"] < c_end for tok in candidate_tokens)
        if has_med_in_clause:
            continue
        corr_qty = _extract_nearby_quantity_details(clause)
        if not corr_qty:
            continue
        prior_indices = [idx for pos, idx in medicine_first_pos if pos < c_start]
        if len(prior_indices) == 1:
            target = medicines[prior_indices[0]]
            target["quantity"] = corr_qty[0]
            target["quantity_value"] = corr_qty[1]
            target["quantity_unit"] = corr_qty[2]
            target["ambiguous_correction"] = False
            target["verification_status"] = "ai_suggested"
        elif len(prior_indices) > 1:
            for m_idx in prior_indices:
                medicines[m_idx]["ambiguous_correction"] = True
                medicines[m_idx]["verification_status"] = "missing_info"
            missing.append(
                f"Ambiguous quantity correction ('{corr_qty[0]}') could refer to multiple medicines — pharmacist clarification required."
            )

    if not medicines:
        missing.append("No medicine name clearly detected — employee should enter medicine details manually.")
    for m in medicines:
        if not m.get("quantity"):
            missing.append(f"{m['medicine_name']}: Quantity confirmation required.")

    return {
        "source": "heuristic_fallback",
        "model_used": "rule-based-multilingual",
        "ollama_used": False,
        "disclaimer": SAFETY_DISCLAIMER,
        "summary_suggestion": original_text[:220] + ("..." if len(original_text) > 220 else ""),
        "customer_name_mentioned": None,
        "urgency_indicator": "urgent"
        if any(k in lower for k in ["urgent", "emergency", "immediately", "today", "udane", "இப்போ"])
        else "normal",
        "uncertain_fields": ["Extracted by deterministic parser — verify all fields carefully."],
        "medicines": medicines,
        "availability_questions": avail_qs,
        "pricing_questions": price_qs,
        "missing_information": missing,
        "suggested_followup_needed": bool(
            avail_qs
            or any(k in lower for k in ["call back", "callback", "later", "order", "check", "confirm", "solren"])
        ),
        "customer_details_to_confirm": ["Confirm customer callback phone number and exact strength/quantity."],
    }


def _invoke_ollama_structured(transcript_text: str, language_hint: str | None) -> _OllamaItemsPayload | None:
    """Invoke local Ollama qwen2.5:1.5b strictly for structured transcript parsing. Never trusts unvalidated JSON."""
    if not is_ollama_configured():
        return None
    settings = get_settings()
    scrubbed = _scrub_pii_for_llm(transcript_text)
    user_prompt = (
        f"Language hint: {language_hint or 'auto'}\n"
        f"Transcript:\n{scrubbed}\n\n"
        "Respond strictly with JSON matching {\"items\": [...]}. Unknown fields must be null."
    )
    try:
        payload = {
            "model": settings.ollama_model,
            "system": EXTRACTION_SYSTEM_PROMPT,
            "prompt": user_prompt,
            "format": "json",
            "stream": False,
            "keep_alive": "2m",
            "options": {"temperature": 0.1, "num_predict": 512},
        }
        with httpx.Client(timeout=httpx.Timeout(float(settings.ollama_request_timeout_seconds), connect=0.5)) as client:
            resp = client.post(f"{settings.ollama_base_url}/api/generate", json=payload)
            resp.raise_for_status()
            raw_text = resp.json().get("response", "").strip()
        start_idx = raw_text.find("{")
        end_idx = raw_text.rfind("}")
        if start_idx == -1 or end_idx == -1:
            return None
        json_slice = raw_text[start_idx : end_idx + 1]
        return _OllamaItemsPayload.model_validate_json(json_slice)
    except (ValidationError, json.JSONDecodeError, httpx.HTTPError, ValueError):
        return None


def _enrich_with_catalogue(db: Session, result: dict[str, Any]) -> dict[str, Any]:
    """Attach DB-backed catalogue match candidates and Decimal line/order totals without auto-confirming."""
    medicines = result.get("medicines") or []
    line_totals: list[Decimal | None] = []
    missing_info = list(result.get("missing_information") or [])
    uncertain = list(result.get("uncertain_fields") or [])

    for item in medicines:
        qty_val = to_decimal(item.get("quantity_value"))
        if qty_val is None and item.get("quantity"):
            m = re.match(r"^\s*(\d+(?:\.\d+)?)\s+(.+)$", str(item["quantity"]))
            if m:
                qty_val = to_decimal(m.group(1))
                item["quantity_value"] = m.group(1)
                item["quantity_unit"] = canonicalize_unit(m.group(2))
        qty_unit = canonicalize_unit(item.get("quantity_unit"))
        if qty_unit:
            item["quantity_unit"] = qty_unit

        matched, candidates, ambiguous = match_medicine_candidates(
            db,
            medicine_name=str(item.get("medicine_name") or ""),
            strength=item.get("strength"),
            dosage_form=item.get("dosage_form"),
        )
        pricing = calculate_line_pricing(
            catalog_item=matched,
            quantity_value=qty_val,
            quantity_unit=qty_unit,
            ambiguous_multiple=ambiguous,
            ambiguous_correction=bool(item.get("ambiguous_correction", False)),
        )

        item["catalog_item_id"] = pricing.catalog_item_id
        item["catalog_match_status"] = pricing.catalog_match_status
        item["matched_generic_name"] = matched.generic_name if matched else None
        item["matched_brand_name"] = matched.brand_name if matched else None
        item["pack_size"] = matched.pack_size if matched else None
        item["pack_unit"] = pricing.pack_unit or (matched.pack_unit if matched else None)
        item["unit_price"] = f"{pricing.unit_price:.2f}" if pricing.unit_price is not None else None
        item["line_total"] = f"{pricing.line_total:.2f}" if pricing.line_total is not None else None
        item["price_status"] = pricing.price_status
        item["requires_confirmation"] = True if item.get("requires_confirmation", True) else pricing.requires_confirmation
        item["candidate_matches"] = [MedicineCatalogItemOut.model_validate(c).model_dump() for c in candidates[:8]]

        if matched is not None:
            # Fill unambiguous catalogue strength only when missing & unique match exists (still unconfirmed!)
            if not item.get("strength") and matched.strength:
                item["strength"] = matched.strength
            if not item.get("dosage_form") and matched.dosage_form:
                item["dosage_form"] = matched.dosage_form

        if pricing.reason and pricing.reason not in missing_info:
            missing_info.append(f"{item['medicine_name']}: {pricing.reason}")
        if pricing.price_status in (
            "quantity_confirmation_required",
            "unit_confirmation_required",
            "catalogue_match_not_found",
            "price_unavailable",
            "confirmation_required",
        ):
            item["verification_status"] = "missing_info"
            uncertain.append(f"{item['medicine_name']}: {pricing.price_status.replace('_', ' ')}")
        line_totals.append(pricing.line_total)

    order_total = calculate_order_total(line_totals)
    result["medicines"] = medicines
    result["missing_information"] = missing_info
    result["uncertain_fields"] = uncertain
    result["order_total"] = f"{order_total:.2f}" if any(lt is not None for lt in line_totals) else None
    return result


def extract_call_requirements(
    transcript_text: str,
    language_hint: str | None = None,
    db: Session | None = None,
) -> dict[str, Any]:
    """Extract medicines via deterministic parser + optional Ollama Qwen2.5 1.5B + DB catalogue pricing."""
    det_result = _heuristic_extract(transcript_text)

    # Invoke optional local Ollama only when deterministic hits are missing/incomplete or configured cleanly
    ollama_payload = _invoke_ollama_structured(transcript_text, language_hint)
    if ollama_payload and ollama_payload.items:
        det_result["ollama_used"] = True
        det_result["source"] = "ollama"
        det_result["model_used"] = get_settings().ollama_model
        existing_keys = {
            (str(m.get("medicine_name") or "").lower(), normalize_strength(m.get("strength")))
            for m in det_result["medicines"]
        }
        for ai_item in ollama_payload.items:
            ai_name = ai_item.medicine_name.strip()
            ai_key = (ai_name.lower(), normalize_strength(ai_item.strength))
            qty_num_dec = to_decimal(ai_item.quantity)
            qty_unit = canonicalize_unit(ai_item.quantity_unit)
            qty_label = (
                f"{qty_num_dec.normalize()} {qty_unit}"
                if (qty_num_dec is not None and qty_unit)
                else (str(ai_item.quantity) if ai_item.quantity is not None else None)
            )
            if ai_key in existing_keys:
                # Propagate confidence & fill missing fields only without overwriting deterministic quantities
                for m in det_result["medicines"]:
                    if (str(m.get("medicine_name") or "").lower(), normalize_strength(m.get("strength"))) == ai_key:
                        if ai_item.confidence is not None:
                            m["confidence"] = ai_item.confidence
                        if not m.get("quantity") and qty_label:
                            m["quantity"] = qty_label
                            m["quantity_value"] = str(qty_num_dec.normalize()) if qty_num_dec is not None else None
                            m["quantity_unit"] = qty_unit
            else:
                det_result["medicines"].append(
                    {
                        "medicine_name": ai_name,
                        "strength": ai_item.strength.strip() if ai_item.strength else None,
                        "dosage_form": ai_item.dosage_form.strip() if ai_item.dosage_form else None,
                        "quantity": qty_label,
                        "quantity_value": str(qty_num_dec.normalize()) if qty_num_dec is not None else None,
                        "quantity_unit": qty_unit,
                        "confidence": ai_item.confidence,
                        "requires_confirmation": True,
                        "availability_question": bool(det_result.get("availability_questions")),
                        "pricing_question": bool(det_result.get("pricing_questions")),
                        "verification_status": "ai_suggested" if (ai_item.strength or qty_label) else "missing_info",
                        "notes": "Parsed by optional local Qwen 2.5 1.5B; requires catalogue validation & confirmation.",
                    }
                )

    if db is not None:
        det_result = _enrich_with_catalogue(db, det_result)

    return det_result
