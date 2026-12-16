"""Database-backed Medicine Catalogue and Decimal Pricing API endpoints."""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.database import get_db
from app.core.rbac import AuthContext, require_permissions
from app.models.requests import MedicineCatalogItem
from app.schemas.requests import (
    MedicineCatalogItemCreateIn,
    MedicineCatalogItemOut,
    MedicineCatalogItemUpdateIn,
    PriceCalculationLineOut,
    PriceCalculationRequestIn,
    PriceCalculationResponseOut,
)
from app.services.catalog_service import (
    build_catalog_normalized_key,
    calculate_line_pricing,
    calculate_order_total,
    canonicalize_unit,
    quantize_money,
    search_medicine_catalog,
)

router = APIRouter(prefix="/api/catalog", tags=["Medicine Catalogue & Pricing"])


@router.get("", response_model=list[MedicineCatalogItemOut])
def list_or_search_catalog(
    q: str | None = Query(default=None),
    generic_name: str | None = Query(default=None),
    brand_name: str | None = Query(default=None),
    strength: str | None = Query(default=None),
    dosage_form: str | None = Query(default=None),
    active_only: bool = Query(default=True),
    limit: int = Query(default=50, ge=1, le=200),
    _ctx: AuthContext = Depends(
        require_permissions(
            "dashboard:view",
            "integrations:lookup_catalog",
            "requests:read_own",
            "requests:read_branch",
            "requests:read_org",
            "catalog:manage_prices",
        )
    ),
    db: Session = Depends(get_db),
) -> list[MedicineCatalogItemOut]:
    rows = search_medicine_catalog(
        db,
        q=q,
        generic_name=generic_name,
        brand_name=brand_name,
        strength=strength,
        dosage_form=dosage_form,
        active_only=active_only,
        limit=limit,
    )
    return [MedicineCatalogItemOut.model_validate(r) for r in rows]


@router.post("", response_model=MedicineCatalogItemOut, status_code=status.HTTP_201_CREATED)
def create_catalog_entry(
    payload: MedicineCatalogItemCreateIn,
    request: Request,
    ctx: AuthContext = Depends(require_permissions("catalog:manage_prices")),
    db: Session = Depends(get_db),
) -> MedicineCatalogItemOut:
    pack_unit = canonicalize_unit(payload.pack_unit) or payload.pack_unit.strip()
    norm_key = build_catalog_normalized_key(
        generic_name=payload.generic_name,
        brand_name=payload.brand_name,
        strength=payload.strength,
        dosage_form=payload.dosage_form,
        pack_unit=pack_unit,
    )
    existing = db.scalar(select(MedicineCatalogItem).where(MedicineCatalogItem.normalized_key == norm_key))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Duplicate medicine catalogue entry already exists for this generic/brand/strength/form/pack unit.",
        )

    price_dec = quantize_money(payload.price_per_pack)
    entry = MedicineCatalogItem(
        generic_name=payload.generic_name.strip(),
        brand_name=payload.brand_name.strip() if payload.brand_name else None,
        strength=payload.strength.strip() if payload.strength else None,
        dosage_form=payload.dosage_form.strip(),
        pack_size=payload.pack_size,
        pack_unit=pack_unit,
        price_per_pack=price_dec,
        stock_status=payload.stock_status,
        requires_prescription=payload.requires_prescription,
        is_active=payload.is_active,
        is_test_seed=False,
        normalized_key=norm_key,
        notes=payload.notes.strip() if payload.notes else None,
    )
    db.add(entry)
    db.flush()

    write_audit_log(
        db,
        action="catalog.item_created",
        entity_type="medicine_catalog",
        entity_id=entry.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        details={
            "generic_name": entry.generic_name,
            "strength": entry.strength,
            "pack_unit": entry.pack_unit,
            "previous_price": None,
            "new_price": f"{price_dec:.2f}" if price_dec is not None else None,
            "timestamp": datetime.now(UTC).isoformat(),
        },
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(entry)
    return MedicineCatalogItemOut.model_validate(entry)


@router.patch("/{item_id}", response_model=MedicineCatalogItemOut)
def update_catalog_entry(
    item_id: int,
    payload: MedicineCatalogItemUpdateIn,
    request: Request,
    ctx: AuthContext = Depends(require_permissions("catalog:manage_prices")),
    db: Session = Depends(get_db),
) -> MedicineCatalogItemOut:
    entry = db.get(MedicineCatalogItem, item_id)
    if not entry:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine catalogue entry not found.")

    prev_price = quantize_money(entry.price_per_pack)
    new_generic = payload.generic_name.strip() if payload.generic_name is not None else entry.generic_name
    new_brand = payload.brand_name.strip() if payload.brand_name else (None if payload.brand_name == "" else entry.brand_name)
    new_strength = payload.strength.strip() if payload.strength else (None if payload.strength == "" else entry.strength)
    new_form = payload.dosage_form.strip() if payload.dosage_form is not None else entry.dosage_form
    new_unit = (
        (canonicalize_unit(payload.pack_unit) or payload.pack_unit.strip())
        if payload.pack_unit is not None
        else entry.pack_unit
    )

    new_norm_key = build_catalog_normalized_key(
        generic_name=new_generic,
        brand_name=new_brand,
        strength=new_strength,
        dosage_form=new_form,
        pack_unit=new_unit,
    )
    if new_norm_key != entry.normalized_key:
        dup = db.scalar(
            select(MedicineCatalogItem).where(
                MedicineCatalogItem.normalized_key == new_norm_key,
                MedicineCatalogItem.id != entry.id,
            )
        )
        if dup is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Another medicine catalogue entry already matches those attributes.",
            )

    entry.generic_name = new_generic
    entry.brand_name = new_brand
    entry.strength = new_strength
    entry.dosage_form = new_form
    entry.pack_unit = new_unit
    entry.normalized_key = new_norm_key

    if payload.pack_size is not None:
        entry.pack_size = payload.pack_size
    if payload.clear_price:
        entry.price_per_pack = None
    elif payload.price_per_pack is not None:
        entry.price_per_pack = quantize_money(payload.price_per_pack)
    if payload.stock_status is not None:
        entry.stock_status = payload.stock_status
    if payload.requires_prescription is not None:
        entry.requires_prescription = payload.requires_prescription
    if payload.is_active is not None:
        entry.is_active = payload.is_active
    if payload.notes is not None:
        entry.notes = payload.notes.strip() or None

    # Mark explicitly modified entry as managed data rather than untouched test seed when price changes
    new_price = quantize_money(entry.price_per_pack)
    price_changed = prev_price != new_price
    if price_changed:
        entry.is_test_seed = False

    write_audit_log(
        db,
        action="catalog.price_updated" if price_changed else "catalog.item_updated",
        entity_type="medicine_catalog",
        entity_id=entry.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        details={
            "user_id": ctx.user.id,
            "user_email": ctx.user.email,
            "generic_name": entry.generic_name,
            "previous_price": f"{prev_price:.2f}" if prev_price is not None else None,
            "new_price": f"{new_price:.2f}" if new_price is not None else None,
            "timestamp": datetime.now(UTC).isoformat(),
        },
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(entry)
    return MedicineCatalogItemOut.model_validate(entry)


@router.post("/calculate", response_model=PriceCalculationResponseOut)
def calculate_catalog_order_pricing(
    payload: PriceCalculationRequestIn,
    _ctx: AuthContext = Depends(
        require_permissions(
            "live_call:use",
            "requests:create",
            "requests:read_own",
            "requests:read_branch",
            "requests:read_org",
        )
    ),
    db: Session = Depends(get_db),
) -> PriceCalculationResponseOut:
    results = []
    line_totals = []
    resolved_count = 0
    unresolved_count = 0

    for line in payload.lines:
        cat_item = db.get(MedicineCatalogItem, line.catalog_item_id) if line.catalog_item_id else None
        if cat_item is not None and not cat_item.is_active:
            cat_item = None
        calc = calculate_line_pricing(
            catalog_item=cat_item,
            quantity_value=line.quantity_value,
            quantity_unit=line.quantity_unit,
        )
        if calc.price_status == "resolved" and calc.line_total is not None:
            resolved_count += 1
        else:
            unresolved_count += 1
        line_totals.append(calc.line_total)
        results.append(
            PriceCalculationLineOut(
                catalog_item_id=calc.catalog_item_id,
                catalog_match_status=calc.catalog_match_status,
                unit_price=f"{calc.unit_price:.2f}" if calc.unit_price is not None else None,
                pack_unit=calc.pack_unit,
                quantity_value=str(calc.quantity_value.normalize()) if calc.quantity_value is not None else None,
                quantity_unit=calc.quantity_unit,
                line_total=f"{calc.line_total:.2f}" if calc.line_total is not None else None,
                price_status=calc.price_status,
                requires_confirmation=calc.requires_confirmation,
                reason=calc.reason,
            )
        )

    grand_total = calculate_order_total(line_totals)
    return PriceCalculationResponseOut(
        lines=results,
        grand_total=f"{grand_total:.2f}",
        resolved_count=resolved_count,
        unresolved_count=unresolved_count,
    )


@router.get("/cdci/search")
def search_cdci_catalog(
    q: str = Query(..., min_length=1, max_length=120),
    limit: int = Query(default=20, ge=1, le=50),
    db: Session = Depends(get_db),
    _: User = Depends(require_permissions("requests:read_own", "requests:read_branch", "requests:read_org")),
):
    """Search the 188k+ CDCI reference catalogue by brand, generic, product, or CDCI ID."""
    from sqlalchemy import or_
    from app.models.cdci import CdciBrand, CdciDrugForm, CdciGeneric, CdciProduct, CdciSupplier

    pattern = f"%{q.strip()}%"
    rows = (
        db.query(CdciBrand, CdciGeneric, CdciProduct, CdciSupplier, CdciDrugForm)
        .outerjoin(CdciGeneric, CdciBrand.generic_id == CdciGeneric.id)
        .outerjoin(CdciProduct, CdciBrand.product_id == CdciProduct.id)
        .outerjoin(CdciSupplier, CdciBrand.supplier_id == CdciSupplier.id)
        .outerjoin(CdciDrugForm, CdciGeneric.dose_form_id == CdciDrugForm.id)
        .filter(
            or_(
                CdciBrand.brand_name.ilike(pattern),
                CdciGeneric.generic_name.ilike(pattern),
                CdciProduct.product_name.ilike(pattern),
                CdciBrand.id == q.strip(),
                CdciGeneric.id == q.strip(),
            )
        )
        .limit(limit)
        .all()
    )
    return {
        "query": q.strip(),
        "count": len(rows),
        "items": [
            {
                "cdci_brand_id": b.id,
                "brand_name": b.brand_name,
                "cdci_generic_id": g.id if g else None,
                "generic_name": g.generic_name if g else None,
                "product_name": p.product_name if p else None,
                "supplier_name": s.supplier_name if s else None,
                "dose_form": df.dose_form if df else None,
                "rx_requirement": g.rx_requirement if g else "unverified",
                "regulatory_schedule": g.regulatory_schedule if g else None,
                "verification_status": g.verification_status if g else "unverified",
            }
            for b, g, p, s, df in rows
        ],
    }


@router.get("/cdci/stats")
def get_cdci_stats(
    db: Session = Depends(get_db),
    _: User = Depends(require_permissions("requests:read_own", "requests:read_branch", "requests:read_org")),
):
    """Return exact counts of all 7 CDCI masters and prescription classification breakdown."""
    from sqlalchemy import func
    from app.models.cdci import (
        CdciBrand,
        CdciDrugForm,
        CdciGeneric,
        CdciProduct,
        CdciRoute,
        CdciSubstance,
        CdciSupplier,
    )

    rx_rows = db.query(CdciGeneric.rx_requirement, func.count(CdciGeneric.id)).group_by(CdciGeneric.rx_requirement).all()
    return {
        "masters": {
            "brands": db.query(func.count(CdciBrand.id)).scalar() or 0,
            "generics": db.query(func.count(CdciGeneric.id)).scalar() or 0,
            "products": db.query(func.count(CdciProduct.id)).scalar() or 0,
            "substances": db.query(func.count(CdciSubstance.id)).scalar() or 0,
            "suppliers": db.query(func.count(CdciSupplier.id)).scalar() or 0,
            "drug_forms": db.query(func.count(CdciDrugForm.id)).scalar() or 0,
            "routes": db.query(func.count(CdciRoute.id)).scalar() or 0,
        },
        "rx_classification": {k: v for k, v in rx_rows},
    }


@router.patch("/cdci/generics/{generic_id}/classification")
def update_generic_rx_classification(
    generic_id: str,
    rx_requirement: str = Query(..., pattern="^(non_prescription|prescription_required|special_control|unverified)$"),
    regulatory_schedule: str | None = Query(default=None, max_length=64),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permissions("requests:update_own", "requests:update_branch", "requests:read_org")),
):
    """Verify or update a CDCI generic's prescription classification with audit logging."""
    from datetime import datetime, timezone
    from app.models.cdci import CdciGeneric
    from app.models.workflow import AuditLog

    generic = db.query(CdciGeneric).filter(CdciGeneric.id == generic_id).first()
    if not generic:
        raise HTTPException(status_code=404, detail="CDCI generic not found")

    prev = generic.rx_requirement
    generic.rx_requirement = rx_requirement
    generic.regulatory_schedule = regulatory_schedule
    generic.verification_status = "verified" if rx_requirement != "unverified" else "unverified"
    generic.verified_by_user_id = current_user.id
    generic.verified_at = datetime.now(timezone.utc)
    generic.classification_source = "pharmacist_verified"

    db.add(
        AuditLog(
            actor_user_id=current_user.id,
            action="cdci_rx_classification_updated",
            entity_type="cdci_generic",
            entity_id=generic.id,
            details=f"{prev} -> {rx_requirement} ({regulatory_schedule or 'none'})",
        )
    )
    db.commit()
    return {
        "id": generic.id,
        "generic_name": generic.generic_name,
        "rx_requirement": generic.rx_requirement,
        "regulatory_schedule": generic.regulatory_schedule,
        "verification_status": generic.verification_status,
    }
