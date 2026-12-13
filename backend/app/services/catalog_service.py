"""Database-backed medicine catalogue, development test seed, and Decimal pricing engine."""

from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.requests import MedicineCatalogItem

MONEY_QUANT = Decimal("0.01")

PACK_UNITS = (
    "Strip",
    "Tablet",
    "Capsule",
    "Sachet",
    "Bottle",
    "Tube",
    "Vial",
    "Pack",
)

_UNIT_CANONICAL_MAP: dict[str, str] = {
    "strip": "Strip",
    "strips": "Strip",
    "ஸ்ட்ரிப்": "Strip",
    "tablet": "Tablet",
    "tablets": "Tablet",
    "tab": "Tablet",
    "tabs": "Tablet",
    "மாத்திரை": "Tablet",
    "மாத்திரைகள்": "Tablet",
    "டேப்லெட்": "Tablet",
    "capsule": "Capsule",
    "capsules": "Capsule",
    "cap": "Capsule",
    "caps": "Capsule",
    "sachet": "Sachet",
    "sachets": "Sachet",
    "packet": "Sachet",
    "packets": "Sachet",
    "bottle": "Bottle",
    "bottles": "Bottle",
    "tube": "Tube",
    "tubes": "Tube",
    "vial": "Vial",
    "vials": "Vial",
    "pack": "Pack",
    "packs": "Pack",
    "box": "Pack",
    "boxes": "Pack",
}

DEV_TEST_CATALOGUE_SEED: tuple[dict[str, Any], ...] = (
    {
        "generic_name": "Paracetamol",
        "brand_name": None,
        "strength": "500 mg",
        "dosage_form": "tablet",
        "pack_size": 10,
        "pack_unit": "Strip",
        "price_per_pack": Decimal("15.00"),
        "stock_status": "available",
        "requires_prescription": False,
    },
    {
        "generic_name": "Cetirizine",
        "brand_name": None,
        "strength": "10 mg",
        "dosage_form": "tablet",
        "pack_size": 10,
        "pack_unit": "Strip",
        "price_per_pack": Decimal("18.00"),
        "stock_status": "available",
        "requires_prescription": False,
    },
    {
        "generic_name": "Ibuprofen",
        "brand_name": None,
        "strength": "200 mg",
        "dosage_form": "tablet",
        "pack_size": 10,
        "pack_unit": "Strip",
        "price_per_pack": Decimal("22.00"),
        "stock_status": "available",
        "requires_prescription": False,
    },
    {
        "generic_name": "Pantoprazole",
        "brand_name": None,
        "strength": "40 mg",
        "dosage_form": "tablet",
        "pack_size": 10,
        "pack_unit": "Strip",
        "price_per_pack": Decimal("35.00"),
        "stock_status": "available",
        "requires_prescription": True,
    },
    {
        "generic_name": "Vitamin C / Ascorbic Acid",
        "brand_name": None,
        "strength": "500 mg",
        "dosage_form": "tablet",
        "pack_size": 10,
        "pack_unit": "Strip",
        "price_per_pack": Decimal("30.00"),
        "stock_status": "available",
        "requires_prescription": False,
    },
    {
        "generic_name": "Zinc Sulphate",
        "brand_name": None,
        "strength": "20 mg",
        "dosage_form": "dispersible tablet",
        "pack_size": 10,
        "pack_unit": "Strip",
        "price_per_pack": Decimal("25.00"),
        "stock_status": "available",
        "requires_prescription": False,
    },
    {
        "generic_name": "ORS",
        "brand_name": None,
        "strength": None,
        "dosage_form": "sachet",
        "pack_size": 1,
        "pack_unit": "Sachet",
        "price_per_pack": Decimal("22.00"),
        "stock_status": "available",
        "requires_prescription": False,
    },
    {
        "generic_name": "Calcium + Vitamin D3",
        "brand_name": None,
        "strength": None,
        "dosage_form": "tablet",
        "pack_size": 10,
        "pack_unit": "Strip",
        "price_per_pack": Decimal("45.00"),
        "stock_status": "available",
        "requires_prescription": False,
    },
    {
        "generic_name": "Antacid",
        "brand_name": None,
        "strength": None,
        "dosage_form": "chewable tablet",
        "pack_size": 10,
        "pack_unit": "Strip",
        "price_per_pack": Decimal("28.00"),
        "stock_status": "available",
        "requires_prescription": False,
    },
    {
        "generic_name": "Povidone-Iodine",
        "brand_name": None,
        "strength": "5%",
        "dosage_form": "solution",
        "pack_size": 100,
        "pack_unit": "Bottle",
        "price_per_pack": Decimal("65.00"),
        "stock_status": "available",
        "requires_prescription": False,
    },
)


def normalize_strength(value: str | None) -> str:
    if not value:
        return ""
    cleaned = re.sub(r"\s+", "", value.strip().lower())
    return cleaned


def normalize_token(value: str | None) -> str:
    if not value:
        return ""
    return re.sub(r"\s+", " ", value.strip().lower())


def canonicalize_unit(unit: str | None) -> str | None:
    if not unit:
        return None
    cleaned = re.sub(r"\s+", " ", unit.strip().lower())
    if cleaned in _UNIT_CANONICAL_MAP:
        return _UNIT_CANONICAL_MAP[cleaned]
    for canonical in PACK_UNITS:
        if cleaned == canonical.lower():
            return canonical
    return unit.strip().capitalize() if unit.strip() else None


def to_decimal(val: Decimal | str | int | float | None) -> Decimal | None:
    if val is None or val == "":
        return None
    if isinstance(val, Decimal):
        return val
    try:
        return Decimal(str(val).strip())
    except (InvalidOperation, ValueError):
        return None


def quantize_money(val: Decimal | None) -> Decimal | None:
    if val is None:
        return None
    return val.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def build_catalog_normalized_key(
    *,
    generic_name: str,
    brand_name: str | None,
    strength: str | None,
    dosage_form: str,
    pack_unit: str,
) -> str:
    unit = canonicalize_unit(pack_unit) or normalize_token(pack_unit)
    parts = [
        normalize_token(generic_name),
        normalize_token(brand_name),
        normalize_strength(strength),
        normalize_token(dosage_form),
        normalize_token(unit),
    ]
    return "|".join(parts)


def seed_dev_test_catalogue(db: Session) -> dict[str, Any]:
    """Idempotently seed fictional development medicines strictly outside production."""
    settings = get_settings()
    if settings.app_env.strip().lower() == "production":
        return {"seeded": 0, "skipped_existing": 0, "blocked_production": True}

    seeded = 0
    skipped = 0
    for row in DEV_TEST_CATALOGUE_SEED:
        norm_key = build_catalog_normalized_key(
            generic_name=row["generic_name"],
            brand_name=row["brand_name"],
            strength=row["strength"],
            dosage_form=row["dosage_form"],
            pack_unit=row["pack_unit"],
        )
        existing = db.scalar(select(MedicineCatalogItem).where(MedicineCatalogItem.normalized_key == norm_key))
        if existing is not None:
            # Never overwrite an existing real or seeded catalogue entry
            skipped += 1
            continue

        # Also guard against overwriting a genuine entry matching generic + strength + unit
        real_match = db.scalar(
            select(MedicineCatalogItem).where(
                MedicineCatalogItem.is_test_seed.is_(False),
                func.lower(MedicineCatalogItem.generic_name) == row["generic_name"].lower(),
                func.coalesce(func.lower(MedicineCatalogItem.strength), "")
                == (row["strength"] or "").lower(),
                func.lower(MedicineCatalogItem.pack_unit) == row["pack_unit"].lower(),
            )
        )
        if real_match is not None:
            skipped += 1
            continue

        db.add(
            MedicineCatalogItem(
                generic_name=row["generic_name"],
                brand_name=row["brand_name"],
                strength=row["strength"],
                dosage_form=row["dosage_form"],
                pack_size=row["pack_size"],
                pack_unit=row["pack_unit"],
                price_per_pack=quantize_money(row["price_per_pack"]),
                stock_status=row["stock_status"],
                requires_prescription=row["requires_prescription"],
                is_active=True,
                is_test_seed=True,
                normalized_key=norm_key,
                notes=(
                    "DEVELOPMENT TEST SEED ONLY — Fictional pricing for software testing; "
                    "not real Thulasi Pharmacy inventory or verified MRP."
                ),
            )
        )
        seeded += 1

    db.flush()
    return {"seeded": seeded, "skipped_existing": skipped, "blocked_production": False}


def search_medicine_catalog(
    db: Session,
    *,
    q: str | None = None,
    generic_name: str | None = None,
    brand_name: str | None = None,
    strength: str | None = None,
    dosage_form: str | None = None,
    active_only: bool = True,
    limit: int = 50,
) -> list[MedicineCatalogItem]:
    stmt = select(MedicineCatalogItem)
    if active_only:
        stmt = stmt.where(MedicineCatalogItem.is_active.is_(True))
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                MedicineCatalogItem.generic_name.ilike(pat),
                MedicineCatalogItem.brand_name.ilike(pat),
                MedicineCatalogItem.strength.ilike(pat),
                MedicineCatalogItem.dosage_form.ilike(pat),
            )
        )
    if generic_name and generic_name.strip():
        stmt = stmt.where(MedicineCatalogItem.generic_name.ilike(f"%{generic_name.strip()}%"))
    if brand_name and brand_name.strip():
        stmt = stmt.where(MedicineCatalogItem.brand_name.ilike(f"%{brand_name.strip()}%"))
    if dosage_form and dosage_form.strip():
        stmt = stmt.where(MedicineCatalogItem.dosage_form.ilike(f"%{dosage_form.strip()}%"))

    rows = list(db.scalars(stmt.order_by(MedicineCatalogItem.generic_name.asc(), MedicineCatalogItem.id.asc()).limit(limit)).all())
    if strength and strength.strip():
        target_str = normalize_strength(strength)
        rows = [r for r in rows if normalize_strength(r.strength) == target_str]
    return rows


def match_medicine_candidates(
    db: Session,
    *,
    medicine_name: str,
    strength: str | None = None,
    dosage_form: str | None = None,
) -> tuple[MedicineCatalogItem | None, list[MedicineCatalogItem], bool]:
    """Match an extracted medicine query conservatively against active DB catalogue rows.

    Returns `(matched_item, candidate_matches, has_ambiguous_multiple)`.
    Never guesses a strength when multiple active entries match!
    """
    query = normalize_token(medicine_name)
    if not query:
        return None, [], False

    active_rows = list(
        db.scalars(
            select(MedicineCatalogItem)
            .where(MedicineCatalogItem.is_active.is_(True))
            .order_by(MedicineCatalogItem.generic_name.asc(), MedicineCatalogItem.id.asc())
        ).all()
    )

    exact_matches: list[MedicineCatalogItem] = []
    partial_matches: list[MedicineCatalogItem] = []

    for row in active_rows:
        g_norm = normalize_token(row.generic_name)
        b_norm = normalize_token(row.brand_name)
        g_parts = [p.strip() for p in re.split(r"[/,+]", g_norm) if p.strip()]
        if query == g_norm or (b_norm and query == b_norm) or query in g_parts:
            exact_matches.append(row)
        elif query in g_norm or (b_norm and query in b_norm):
            partial_matches.append(row)

    candidates = exact_matches or partial_matches
    if not candidates:
        return None, [], False

    # Filter cleanly by explicit strength if customer stated one
    if strength and strength.strip():
        target_strength = normalize_strength(strength)
        str_filtered = [c for c in candidates if normalize_strength(c.strength) == target_strength]
        if str_filtered:
            candidates = str_filtered
        else:
            # Explicit strength stated by customer does not exist in catalogue candidates
            return None, candidates, False

    if dosage_form and dosage_form.strip() and len(candidates) > 1:
        form_norm = normalize_token(dosage_form)
        form_filtered = [c for c in candidates if form_norm in normalize_token(c.dosage_form)]
        if form_filtered:
            candidates = form_filtered

    if len(candidates) == 1:
        return candidates[0], candidates, False

    return None, candidates, True


@dataclass(frozen=True)
class LinePricingResult:
    catalog_item_id: int | None
    catalog_match_status: str  # matched | ambiguous_multiple | not_found
    unit_price: Decimal | None
    pack_unit: str | None
    quantity_value: Decimal | None
    quantity_unit: str | None
    line_total: Decimal | None
    price_status: str  # resolved | price_unavailable | quantity_confirmation_required | unit_confirmation_required | catalogue_match_not_found
    requires_confirmation: bool
    reason: str | None = None


def is_unit_compatible_with_pack(requested_unit: str | None, pack_unit: str | None) -> bool:
    req = canonicalize_unit(requested_unit)
    pack = canonicalize_unit(pack_unit)
    if not req or not pack:
        return False
    if req == pack:
        return True
    # Sachet packets may arrive as "Pack" or "Sachet"
    if pack == "Sachet" and req == "Pack":
        return True
    return False


def calculate_line_pricing(
    *,
    catalog_item: MedicineCatalogItem | None,
    quantity_value: Decimal | None,
    quantity_unit: str | None,
    ambiguous_multiple: bool = False,
    ambiguous_correction: bool = False,
) -> LinePricingResult:
    """Compute exact Decimal line total without guessing missing quantity, unit, or price."""
    norm_req_unit = canonicalize_unit(quantity_unit)
    if ambiguous_correction:
        return LinePricingResult(
            catalog_item_id=catalog_item.id if catalog_item else None,
            catalog_match_status="matched" if catalog_item else "not_found",
            unit_price=quantize_money(catalog_item.price_per_pack) if catalog_item else None,
            pack_unit=catalog_item.pack_unit if catalog_item else None,
            quantity_value=quantity_value,
            quantity_unit=norm_req_unit,
            line_total=None,
            price_status="confirmation_required",
            requires_confirmation=True,
            reason="Customer correction could refer to multiple medicines — pharmacist clarification required.",
        )

    if ambiguous_multiple:
        return LinePricingResult(
            catalog_item_id=None,
            catalog_match_status="ambiguous_multiple",
            unit_price=None,
            pack_unit=None,
            quantity_value=quantity_value,
            quantity_unit=norm_req_unit,
            line_total=None,
            price_status="confirmation_required",
            requires_confirmation=True,
            reason="Multiple matching strengths/products in catalogue — pharmacist must select exact item.",
        )

    if catalog_item is None:
        return LinePricingResult(
            catalog_item_id=None,
            catalog_match_status="not_found",
            unit_price=None,
            pack_unit=None,
            quantity_value=quantity_value,
            quantity_unit=norm_req_unit,
            line_total=None,
            price_status="catalogue_match_not_found",
            requires_confirmation=True,
            reason="Catalogue match not found — enter manually and confirm.",
        )

    pack_unit = catalog_item.pack_unit
    pack_price = quantize_money(catalog_item.price_per_pack)
    if pack_price is None:
        return LinePricingResult(
            catalog_item_id=catalog_item.id,
            catalog_match_status="matched",
            unit_price=None,
            pack_unit=pack_unit,
            quantity_value=quantity_value,
            quantity_unit=norm_req_unit or pack_unit,
            line_total=None,
            price_status="price_unavailable",
            requires_confirmation=True,
            reason="Catalogue price unavailable — pharmacist confirmation required.",
        )

    if quantity_value is None or quantity_value <= Decimal("0"):
        return LinePricingResult(
            catalog_item_id=catalog_item.id,
            catalog_match_status="matched",
            unit_price=pack_price,
            pack_unit=pack_unit,
            quantity_value=None,
            quantity_unit=norm_req_unit,
            line_total=None,
            price_status="quantity_confirmation_required",
            requires_confirmation=True,
            reason="Quantity confirmation required.",
        )

    # Never silently convert loose units (e.g. 5 tablets) into pack units (5 strips)!
    if norm_req_unit is None:
        return LinePricingResult(
            catalog_item_id=catalog_item.id,
            catalog_match_status="matched",
            unit_price=pack_price,
            pack_unit=pack_unit,
            quantity_value=quantity_value,
            quantity_unit=None,
            line_total=None,
            price_status="unit_confirmation_required",
            requires_confirmation=True,
            reason="Unit confirmation required before pricing.",
        )

    if not is_unit_compatible_with_pack(norm_req_unit, pack_unit):
        return LinePricingResult(
            catalog_item_id=catalog_item.id,
            catalog_match_status="matched",
            unit_price=pack_price,
            pack_unit=pack_unit,
            quantity_value=quantity_value,
            quantity_unit=norm_req_unit,
            line_total=None,
            price_status="unit_confirmation_required",
            requires_confirmation=True,
            reason=(
                f"Requested {quantity_value.normalize()} {norm_req_unit}(s) while catalogue price "
                f"is per {pack_unit} ({pack_size_label(catalog_item)}). Do not auto-convert; confirm pack quantity."
            ),
        )

    line_total = quantize_money(Decimal(quantity_value) * pack_price)
    return LinePricingResult(
        catalog_item_id=catalog_item.id,
        catalog_match_status="matched",
        unit_price=pack_price,
        pack_unit=pack_unit,
        quantity_value=quantity_value,
        quantity_unit=norm_req_unit,
        line_total=line_total,
        price_status="resolved",
        requires_confirmation=catalog_item.requires_prescription,
        reason="Requires prescription verification." if catalog_item.requires_prescription else None,
    )


def pack_size_label(item: MedicineCatalogItem) -> str:
    if item.pack_size and item.pack_unit:
        return f"{item.pack_size} per {item.pack_unit}"
    return item.pack_unit


def calculate_order_total(line_totals: list[Decimal | None]) -> Decimal:
    total = Decimal("0.00")
    for lt in line_totals:
        if lt is not None:
            total += lt
    return total.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
