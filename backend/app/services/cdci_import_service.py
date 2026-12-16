"""Idempotent NRCeS CDCI Flat File Package importer with full audit reporting."""

from __future__ import annotations

import io
import json
import zipfile
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models.cdci import (
    CdciBrand,
    CdciDrugForm,
    CdciGeneric,
    CdciImportBatch,
    CdciProduct,
    CdciRoute,
    CdciSubstance,
    CdciSupplier,
)

BATCH_SIZE = 5000


@dataclass
class MasterAudit:
    source_rows: int = 0
    valid_rows: int = 0
    imported_rows: int = 0
    skipped_rows: int = 0
    duplicate_rows: int = 0
    invalid_reference_rows: int = 0
    irregular_rows: list[str] = field(default_factory=list)


def _derive_initial_rx(classification: str | None, source_reg: str | None) -> tuple[str, str | None]:
    """Derive initial rx_requirement conservatively from CDCI fields without guessing."""
    combined = f"{classification or ''} {source_reg or ''}".strip().lower()
    if not combined:
        return "unverified", None
    if "schedule x" in combined or "narcotic" in combined or "psychotropic" in combined:
        return "special_control", "Schedule X / Narcotic"
    if "schedule h1" in combined:
        return "special_control", "Schedule H1"
    if "schedule h" in combined or "prescription" in combined or "rx" in combined:
        return "prescription_required", "Schedule H / Rx"
    if "otc" in combined or "non-prescription" in combined or "non prescription" in combined:
        return "non_prescription", "OTC"
    return "unverified", None


def _iter_tsv_rows(zf: zipfile.ZipFile, filename_suffix: str):
    target = next((n for n in zf.namelist() if n.endswith(filename_suffix)), None)
    if not target:
        raise FileNotFoundError(f"Missing {filename_suffix} in CDCI ZIP")
    with zf.open(target) as raw:
        wrapper = io.TextIOWrapper(raw, encoding="utf-8", errors="replace")
        header_line = wrapper.readline().rstrip("\r\n")
        headers = [h.strip() for h in header_line.split("\t")]
        for line_no, line in enumerate(wrapper, start=2):
            line = line.rstrip("\r\n")
            if not line.strip():
                continue
            yield line_no, headers, line.split("\t")


def _upsert_batches(db: Session, model: Any, rows: list[dict[str, Any]], update_cols: list[str]) -> int:
    total = 0
    for i in range(0, len(rows), BATCH_SIZE):
        chunk = rows[i : i + BATCH_SIZE]
        stmt = pg_insert(model).values(chunk)
        if update_cols:
            set_map = {col: getattr(stmt.excluded, col) for col in update_cols}
            stmt = stmt.on_conflict_do_update(index_elements=["id"], set_=set_map)
        else:
            stmt = stmt.on_conflict_do_nothing(index_elements=["id"])
        db.execute(stmt)
        total += len(chunk)
    return total


def import_cdci_zip(db: Session, zip_path: str) -> dict[str, Any]:
    """Import all 7 CDCI masters idempotently and record an audit batch."""
    audits: dict[str, MasterAudit] = {}

    with zipfile.ZipFile(zip_path) as zf:
        # 1. DrugFormMaster
        a_df = MasterAudit()
        df_rows: dict[str, dict[str, Any]] = {}
        for line_no, _hdr, cols in _iter_tsv_rows(zf, "DrugFormMaster.txt"):
            a_df.source_rows += 1
            if len(cols) < 2 or not cols[0].strip():
                a_df.skipped_rows += 1
                a_df.irregular_rows.append(f"DrugFormMaster line {line_no}: {cols[:2]}")
                continue
            rid = cols[0].strip()
            if rid in df_rows:
                a_df.duplicate_rows += 1
            df_rows[rid] = {"id": rid, "dose_form": cols[1].strip()}
        a_df.valid_rows = len(df_rows)
        a_df.imported_rows = _upsert_batches(db, CdciDrugForm, list(df_rows.values()), ["dose_form"])
        audits["DrugFormMaster"] = a_df

        # 2. RouteOfAdministrationMaster
        a_rt = MasterAudit()
        rt_rows: dict[str, dict[str, Any]] = {}
        for line_no, _hdr, cols in _iter_tsv_rows(zf, "RouteOfAdministrationMaster.txt"):
            a_rt.source_rows += 1
            if len(cols) < 2 or not cols[0].strip():
                a_rt.skipped_rows += 1
                continue
            rid = cols[0].strip()
            if rid in rt_rows:
                a_rt.duplicate_rows += 1
            rt_rows[rid] = {"id": rid, "route_name": cols[1].strip()}
        a_rt.valid_rows = len(rt_rows)
        a_rt.imported_rows = _upsert_batches(db, CdciRoute, list(rt_rows.values()), ["route_name"])
        audits["RouteOfAdministrationMaster"] = a_rt

        # 3. SubstanceMaster
        a_sub = MasterAudit()
        sub_rows: dict[str, dict[str, Any]] = {}
        for line_no, _hdr, cols in _iter_tsv_rows(zf, "SubstanceMaster.txt"):
            a_sub.source_rows += 1
            if len(cols) < 2 or not cols[0].strip():
                a_sub.skipped_rows += 1
                continue
            rid = cols[0].strip()
            if rid in sub_rows:
                a_sub.duplicate_rows += 1
            sub_rows[rid] = {
                "id": rid,
                "substance_name": cols[1].strip(),
                "cas_number": cols[2].strip() if len(cols) > 2 and cols[2].strip() else None,
                "unii": cols[3].strip() if len(cols) > 3 and cols[3].strip() else None,
                "last_updated_on": cols[11].strip() if len(cols) > 11 and cols[11].strip() else None,
            }
        a_sub.valid_rows = len(sub_rows)
        a_sub.imported_rows = _upsert_batches(
            db, CdciSubstance, list(sub_rows.values()), ["substance_name", "cas_number", "unii", "last_updated_on"]
        )
        audits["SubstanceMaster"] = a_sub

        # 4. SupplierMaster
        a_sup = MasterAudit()
        sup_rows: dict[str, dict[str, Any]] = {}
        for line_no, _hdr, cols in _iter_tsv_rows(zf, "SupplierMaster.txt"):
            a_sup.source_rows += 1
            if len(cols) < 2 or not cols[0].strip():
                a_sup.skipped_rows += 1
                continue
            rid = cols[0].strip()
            if rid in sup_rows:
                a_sup.duplicate_rows += 1
            sup_rows[rid] = {
                "id": rid,
                "supplier_name": cols[1].strip(),
                "country": cols[2].strip() if len(cols) > 2 and cols[2].strip() else None,
            }
        a_sup.valid_rows = len(sup_rows)
        a_sup.imported_rows = _upsert_batches(db, CdciSupplier, list(sup_rows.values()), ["supplier_name", "country"])
        audits["SupplierMaster"] = a_sup

        # 5. ProductMaster
        a_prod = MasterAudit()
        prod_rows: dict[str, dict[str, Any]] = {}
        for line_no, _hdr, cols in _iter_tsv_rows(zf, "ProductMaster.txt"):
            a_prod.source_rows += 1
            if len(cols) < 2 or not cols[0].strip():
                a_prod.skipped_rows += 1
                continue
            rid = cols[0].strip()
            if rid in prod_rows:
                a_prod.duplicate_rows += 1
            prod_rows[rid] = {"id": rid, "product_name": cols[1].strip()}
        a_prod.valid_rows = len(prod_rows)
        a_prod.imported_rows = _upsert_batches(db, CdciProduct, list(prod_rows.values()), ["product_name"])
        audits["ProductMaster"] = a_prod

        # 6. GenericMaster
        a_gen = MasterAudit()
        gen_rows: dict[str, dict[str, Any]] = {}
        for line_no, _hdr, cols in _iter_tsv_rows(zf, "GenericMaster.txt"):
            a_gen.source_rows += 1
            if len(cols) < 2 or not cols[0].strip():
                a_gen.skipped_rows += 1
                continue
            rid = cols[0].strip()
            if rid in gen_rows:
                a_gen.duplicate_rows += 1
            df_id = cols[4].strip() if len(cols) > 4 and cols[4].strip() else None
            if df_id and df_id not in df_rows:
                a_gen.invalid_reference_rows += 1
                df_id = None
            cdci_cls = cols[9].strip() if len(cols) > 9 and cols[9].strip() else None
            cdci_reg = cols[10].strip() if len(cols) > 10 and cols[10].strip() else None
            rx_req, reg_sched = _derive_initial_rx(cdci_cls, cdci_reg)
            gen_rows[rid] = {
                "id": rid,
                "generic_name": cols[1].strip(),
                "substance_ids": cols[2].strip() if len(cols) > 2 and cols[2].strip() else None,
                "route_ids": cols[3].strip() if len(cols) > 3 and cols[3].strip() else None,
                "dose_form_id": df_id,
                "cdci_classification": cdci_cls,
                "cdci_source_regulatory": cdci_reg,
                "rx_requirement": rx_req,
                "regulatory_schedule": reg_sched,
                "classification_source": "cdci_generic_master" if rx_req != "unverified" else None,
                "verification_status": "unverified",
                "last_updated_on": cols[11].strip() if len(cols) > 11 and cols[11].strip() else None,
            }
        a_gen.valid_rows = len(gen_rows)
        # Do NOT overwrite pharmacist-verified rx_requirement/verification_status on re-import
        a_gen.imported_rows = _upsert_batches(
            db,
            CdciGeneric,
            list(gen_rows.values()),
            ["generic_name", "substance_ids", "route_ids", "dose_form_id", "cdci_classification", "cdci_source_regulatory", "last_updated_on"],
        )
        audits["GenericMaster"] = a_gen

        # 7. BrandMaster (handle irregular rows safely)
        a_br = MasterAudit()
        br_rows: dict[str, dict[str, Any]] = {}
        for line_no, _hdr, cols in _iter_tsv_rows(zf, "BrandMaster.txt"):
            a_br.source_rows += 1
            if len(cols) < 2 or not cols[0].strip() or not cols[1].strip():
                a_br.skipped_rows += 1
                a_br.irregular_rows.append(f"BrandMaster line {line_no}: {cols[:3]}")
                continue
            if len(cols) != 9:
                a_br.irregular_rows.append(f"BrandMaster line {line_no} col_count={len(cols)}")
            rid = cols[0].strip()
            if rid in br_rows:
                a_br.duplicate_rows += 1
            prod_id = cols[2].strip() if len(cols) > 2 and cols[2].strip() else None
            sup_id = cols[3].strip() if len(cols) > 3 and cols[3].strip() else None
            gen_id = cols[4].strip() if len(cols) > 4 and cols[4].strip() else None
            if prod_id and prod_id not in prod_rows:
                a_br.invalid_reference_rows += 1
                prod_id = None
            if sup_id and sup_id not in sup_rows:
                a_br.invalid_reference_rows += 1
                sup_id = None
            if gen_id and gen_id not in gen_rows:
                a_br.invalid_reference_rows += 1
                gen_id = None
            br_rows[rid] = {
                "id": rid,
                "brand_name": cols[1].strip(),
                "product_id": prod_id,
                "supplier_id": sup_id,
                "generic_id": gen_id,
                "license_number": cols[5].strip() if len(cols) > 5 and cols[5].strip() else None,
                "license_status": cols[6].strip() if len(cols) > 6 and cols[6].strip() else None,
                "excipient": cols[7].strip() if len(cols) > 7 and cols[7].strip() else None,
                "last_updated_on": cols[8].strip() if len(cols) > 8 and cols[8].strip() else None,
            }
        a_br.valid_rows = len(br_rows)
        a_br.imported_rows = _upsert_batches(
            db,
            CdciBrand,
            list(br_rows.values()),
            ["brand_name", "product_id", "supplier_id", "generic_id", "license_number", "license_status", "excipient", "last_updated_on"],
        )
        audits["BrandMaster"] = a_br

    summary = {
        name: {
            "source_rows": a.source_rows,
            "valid_rows": a.valid_rows,
            "imported_rows": a.imported_rows,
            "skipped_rows": a.skipped_rows,
            "duplicate_rows": a.duplicate_rows,
            "invalid_reference_rows": a.invalid_reference_rows,
            "irregular_sample": a.irregular_rows[:5],
        }
        for name, a in audits.items()
    }
    batch = CdciImportBatch(
        source_filename=zip_path.split("\\")[-1].split("/")[-1],
        status="completed",
        counts_json=json.dumps(summary),
        audit_notes="Idempotent CDCI 7-master import completed.",
    )
    db.add(batch)
    db.commit()
    return summary
