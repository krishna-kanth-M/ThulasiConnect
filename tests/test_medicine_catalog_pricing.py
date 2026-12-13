"""Comprehensive automated tests for Medicine Catalogue, Decimal Pricing, Hybrid Extraction, and RBAC.

Uses PostgreSQL outer-transaction rollback isolation so thulasiconnect_dev business records
and existing seeded rows remain 100% untouched after every test run.
"""

from __future__ import annotations

import json
import sys
from decimal import Decimal
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings  # noqa: E402
from app.core.database import SessionLocal, engine, get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.identity import Permission, Role, RolePermission  # noqa: E402
from app.models.requests import MedicineCatalogItem, MedicineRequest  # noqa: E402
from app.models.workflow import AuditLog  # noqa: E402
from app.services.ai_extraction_service import extract_call_requirements  # noqa: E402
from app.services.catalog_service import (  # noqa: E402
    DEV_TEST_CATALOGUE_SEED,
    build_catalog_normalized_key,
    seed_dev_test_catalogue,
)

DEV_PASSWORD = "ThulasiDev#2026"


@pytest.fixture()
def isolated_db():
    """Run each test inside a rolled-back DB transaction so zero test rows remain persisted."""
    connection = engine.connect()
    trans = connection.begin()
    session = SessionLocal(bind=connection, join_transaction_mode="create_savepoint")
    # Ensure baseline seeded catalogue exists inside this transaction if running fresh
    seed_dev_test_catalogue(session)
    session.flush()
    try:
        yield session
    finally:
        session.close()
        trans.rollback()
        connection.close()


@pytest.fixture()
def isolated_client(isolated_db):
    def _override_get_db():
        yield isolated_db

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as client:
            yield client, isolated_db
    finally:
        app.dependency_overrides.clear()


def _login(client: TestClient, email: str) -> str:
    resp = client.post("/api/auth/login", json={"email": email, "password": DEV_PASSWORD})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def _hdr(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_dev_seed_idempotent_non_overwriting_and_blocked_in_production(
    isolated_db,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 1. Production refusal guard
    monkeypatch.setenv("APP_ENV", "production")
    get_settings.cache_clear()
    try:
        prod_res = seed_dev_test_catalogue(isolated_db)
        assert prod_res["blocked_production"] is True
        assert prod_res["seeded"] == 0
    finally:
        monkeypatch.delenv("APP_ENV", raising=False)
        get_settings.cache_clear()

    # 2. Seed all 10 fictional test entries & verify idempotency on repeat run
    res_again = seed_dev_test_catalogue(isolated_db)
    assert res_again["blocked_production"] is False
    assert res_again["seeded"] == 0
    assert res_again["skipped_existing"] == len(DEV_TEST_CATALOGUE_SEED)

    # 3. Genuine (is_test_seed=False) entry is never overwritten
    real_key = build_catalog_normalized_key(
        generic_name="Amoxicillin",
        brand_name="Mox",
        strength="500 mg",
        dosage_form="capsule",
        pack_unit="Strip",
    )
    genuine = MedicineCatalogItem(
        generic_name="Amoxicillin",
        brand_name="Mox",
        strength="500 mg",
        dosage_form="capsule",
        pack_size=10,
        pack_unit="Strip",
        price_per_pack=Decimal("82.50"),
        stock_status="available",
        is_active=True,
        is_test_seed=False,
        normalized_key=real_key,
    )
    isolated_db.add(genuine)
    isolated_db.flush()
    seed_dev_test_catalogue(isolated_db)
    refreshed = isolated_db.get(MedicineCatalogItem, genuine.id)
    assert refreshed is not None
    assert refreshed.price_per_pack == Decimal("82.50")


def test_extraction_and_catalogue_pricing_cases_1_to_11_and_114_total(
    isolated_client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, db = isolated_client
    monkeypatch.setenv("OLLAMA_BASE_URL", "disabled")
    get_settings.cache_clear()
    try:
        tok = _login(client, "pharmacist.rspuram@thulasipharmacy.local")

        # Case 1: Paracetamol 500 mg, two strips -> ₹30.00
        r1 = client.post(
            "/api/transcription/extract",
            headers=_hdr(tok),
            json={"transcript_text": "I need two strips of Paracetamol 500 mg."},
        )
        assert r1.status_code == 200
        m1 = r1.json()["medicines"][0]
        assert m1["medicine_name"] == "Paracetamol"
        assert m1["strength"] == "500 mg"
        assert m1["quantity_value"] == "2"
        assert m1["quantity_unit"] == "Strip"
        assert m1["unit_price"] == "15.00"
        assert m1["line_total"] == "30.00"
        assert m1["verification_status"] == "ai_suggested"

        # Case 2: Cetirizine 10 mg, one strip -> ₹18.00
        r2 = client.post(
            "/api/transcription/extract",
            headers=_hdr(tok),
            json={"transcript_text": "Please give one strip of Cetirizine 10 mg."},
        )
        assert r2.status_code == 200
        m2 = r2.json()["medicines"][0]
        assert m2["unit_price"] == "18.00"
        assert m2["line_total"] == "18.00"

        # Case 3: Three ORS sachets / packets -> ₹66.00
        r3 = client.post(
            "/api/transcription/extract",
            headers=_hdr(tok),
            json={"transcript_text": "Give me three ORS packets."},
        )
        assert r3.status_code == 200
        m3 = r3.json()["medicines"][0]
        assert m3["quantity_value"] == "3"
        assert m3["quantity_unit"] == "Sachet"
        assert m3["unit_price"] == "22.00"
        assert m3["line_total"] == "66.00"

        # Exact combined ₹114.00 multi-medicine prompt scenario
        r_114 = client.post(
            "/api/transcription/extract",
            headers=_hdr(tok),
            json={
                "transcript_text": (
                    "I need two strips of Paracetamol 500 mg, one strip of Cetirizine 10 mg, "
                    "and three ORS sachets."
                )
            },
        )
        assert r_114.status_code == 200
        b_114 = r_114.json()
        assert b_114["order_total"] == "114.00"
        assert len(b_114["medicines"]) == 3
        assert all(m["verification_status"] != "employee_confirmed" for m in b_114["medicines"])

        # Case 4: Five tablets instead of five strips -> never silently converted to 5 strips!
        r4 = client.post(
            "/api/transcription/extract",
            headers=_hdr(tok),
            json={"transcript_text": "I need five tablets of Cetirizine."},
        )
        assert r4.status_code == 200
        m4 = r4.json()["medicines"][0]
        assert m4["quantity_value"] == "5"
        assert m4["quantity_unit"] == "Tablet"
        assert m4["line_total"] is None
        assert m4["price_status"] == "unit_confirmation_required"
        assert m4["verification_status"] == "missing_info"

        # Case 5: Medicine mentioned without quantity -> empty qty & Confirmation required
        r5 = client.post(
            "/api/transcription/extract",
            headers=_hdr(tok),
            json={"transcript_text": "Do you have Paracetamol 500 mg?"},
        )
        assert r5.status_code == 200
        b5 = r5.json()
        m5 = b5["medicines"][0]
        assert m5["quantity"] is None
        assert m5["line_total"] is None
        assert m5["price_status"] == "quantity_confirmation_required"
        assert any("Quantity confirmation required" in msg for msg in b5["missing_information"])

        # Case 6: Medicine with multiple matching strengths -> ambiguous_multiple & candidate list
        p650_key = build_catalog_normalized_key(
            generic_name="Paracetamol",
            brand_name="Dolo",
            strength="650 mg",
            dosage_form="tablet",
            pack_unit="Strip",
        )
        db.add(
            MedicineCatalogItem(
                generic_name="Paracetamol",
                brand_name="Dolo",
                strength="650 mg",
                dosage_form="tablet",
                pack_size=15,
                pack_unit="Strip",
                price_per_pack=Decimal("32.00"),
                stock_status="available",
                is_active=True,
                is_test_seed=True,
                normalized_key=p650_key,
            )
        )
        db.flush()
        r6 = client.post(
            "/api/transcription/extract",
            headers=_hdr(tok),
            json={"transcript_text": "Give me two strips of Paracetamol."},
        )
        assert r6.status_code == 200
        m6 = r6.json()["medicines"][0]
        assert m6["catalog_match_status"] == "ambiguous_multiple"
        assert len(m6["candidate_matches"]) >= 2
        assert m6["line_total"] is None

        # Case 7: Unknown medicine -> Catalogue match not found & no invented price
        r7 = client.post(
            "/api/transcription/extract",
            headers=_hdr(tok),
            json={"transcript_text": "Give me 2 strips of Xylorandol 250 mg."},
        )
        assert r7.status_code == 200
        m7 = r7.json()["medicines"][0]
        assert m7["catalog_match_status"] == "not_found"
        assert m7["price_status"] == "catalogue_match_not_found"
        assert m7["unit_price"] is None
        assert m7["line_total"] is None

        # Case 8: Catalogue price unavailable
        noprice_key = build_catalog_normalized_key(
            generic_name="Montelukast",
            brand_name=None,
            strength="10 mg",
            dosage_form="tablet",
            pack_unit="Strip",
        )
        db.add(
            MedicineCatalogItem(
                generic_name="Montelukast",
                brand_name=None,
                strength="10 mg",
                dosage_form="tablet",
                pack_size=10,
                pack_unit="Strip",
                price_per_pack=None,
                stock_status="available",
                is_active=True,
                is_test_seed=True,
                normalized_key=noprice_key,
            )
        )
        db.flush()
        r8 = client.post(
            "/api/transcription/extract",
            headers=_hdr(tok),
            json={"transcript_text": "I want 2 strips of Montelukast 10 mg."},
        )
        assert r8.status_code == 200
        m8 = r8.json()["medicines"][0]
        assert m8["catalog_match_status"] == "matched"
        assert m8["price_status"] == "price_unavailable"
        assert m8["unit_price"] is None
        assert m8["line_total"] is None

        # Case 9: Multiple medicines in one sentence (clause isolation + calculation)
        r9 = client.post(
            "/api/transcription/extract",
            headers=_hdr(tok),
            json={"transcript_text": "Ibuprofen 200 mg 2 strips, Pantoprazole 40 mg 1 strip"},
        )
        assert r9.status_code == 200
        assert len(r9.json()["medicines"]) == 2
        assert r9.json()["order_total"] == "79.00"  # 2*22 + 1*35

        # Case 10: Repeated medicine mention (does not double-charge)
        r10 = client.post(
            "/api/transcription/extract",
            headers=_hdr(tok),
            json={"transcript_text": "I need 2 strips of Ibuprofen 200 mg, please pack 2 strips of Ibuprofen 200 mg."},
        )
        assert r10.status_code == 200
        assert len(r10.json()["medicines"]) == 1
        assert r10.json()["order_total"] == "44.00"

        # Case 11: Customer correcting requested quantity mid-transcript
        r11 = client.post(
            "/api/transcription/extract",
            headers=_hdr(tok),
            json={
                "transcript_text": "Give me two strips of Ibuprofen 200 mg, actually make it three strips of Ibuprofen 200 mg."
            },
        )
        assert r11.status_code == 200
        m11 = r11.json()["medicines"][0]
        assert m11["quantity_value"] == "3"
        assert m11["line_total"] == "66.00"
        assert r11.json()["order_total"] == "66.00"
    finally:
        get_settings.cache_clear()


def test_pharmacist_edits_removes_recalculates_and_saves_authoritative_totals(
    isolated_client,
) -> None:
    client, db = isolated_client
    tok = _login(client, "pharmacist.rspuram@thulasipharmacy.local")

    cat_rows = {
        r["generic_name"]: r
        for r in client.get("/api/catalog", headers=_hdr(tok)).json()
    }
    para_id = cat_rows["Paracetamol"]["id"]
    cet_id = cat_rows["Cetirizine"]["id"]
    ors_id = cat_rows["ORS"]["id"]

    # Case 12, 13, 14: Calculate 3 items -> remove 1 item -> edit qty -> check exact Decimal recalculation
    calc1 = client.post(
        "/api/catalog/calculate",
        headers=_hdr(tok),
        json={
            "lines": [
                {"catalog_item_id": para_id, "quantity_value": "2", "quantity_unit": "Strip"},
                {"catalog_item_id": cet_id, "quantity_value": "1", "quantity_unit": "Strip"},
                {"catalog_item_id": ors_id, "quantity_value": "3", "quantity_unit": "Sachet"},
            ]
        },
    )
    assert calc1.status_code == 200
    assert calc1.json()["grand_total"] == "114.00"

    # Remove ORS & edit Paracetamol to 4 strips -> 4*15 + 1*18 = ₹78.00
    calc2 = client.post(
        "/api/catalog/calculate",
        headers=_hdr(tok),
        json={
            "lines": [
                {"catalog_item_id": para_id, "quantity_value": "4", "quantity_unit": "Strip"},
                {"catalog_item_id": cet_id, "quantity_value": "1", "quantity_unit": "Strip"},
            ]
        },
    )
    assert calc2.status_code == 200
    assert calc2.json()["grand_total"] == "78.00"

    # Attempt forged client unit_price on POST /api/requests -> server recomputes authoritative ₹78.00 from DB
    save_resp = client.post(
        "/api/requests",
        headers=_hdr(tok),
        json={
            "customer_name": "Test Pricing Customer",
            "customer_phone": "9876500099",
            "items": [
                {
                    "catalog_item_id": para_id,
                    "medicine_name": "Paracetamol",
                    "strength": "500 mg",
                    "dosage_form": "tablet",
                    "quantity": "4 Strip",
                    "quantity_value": "4",
                    "quantity_unit": "Strip",
                    "unit_price": "999.00",  # forged
                    "line_total": "999.00",  # forged
                    "verification_status": "employee_confirmed",
                },
                {
                    "catalog_item_id": cet_id,
                    "medicine_name": "Cetirizine",
                    "strength": "10 mg",
                    "dosage_form": "tablet",
                    "quantity": "1 Strip",
                    "quantity_value": "1",
                    "quantity_unit": "Strip",
                    "unit_price": "1.00",  # forged
                    "line_total": "1.00",  # forged
                    "verification_status": "employee_confirmed",
                },
            ],
        },
    )
    assert save_resp.status_code == 201, save_resp.text
    saved = save_resp.json()
    assert saved["order_total"] == "78.00"
    assert saved["items"][0]["unit_price"] == "15.00"
    assert saved["items"][0]["line_total"] == "60.00"
    assert saved["items"][1]["unit_price"] == "18.00"
    assert saved["items"][1]["line_total"] == "18.00"
    assert db.get(MedicineRequest, saved["id"]) is not None


def test_ollama_offline_invalid_json_and_unlisted_ai_medicine_cases_15_to_17(
    isolated_db,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434")
    monkeypatch.setenv("OLLAMA_MODEL", "qwen2.5:1.5b")
    get_settings.cache_clear()

    try:
        # Case 15: Ollama unavailable (ConnectTimeout/ConnectError) -> falls back gracefully
        class _OfflineClient:
            def __init__(self, *args: Any, **kwargs: Any) -> None:
                pass

            def __enter__(self) -> _OfflineClient:
                return self

            def __exit__(self, *args: Any) -> None:
                return None

            def post(self, *args: Any, **kwargs: Any) -> Any:
                raise httpx.ConnectError("Ollama daemon offline")

        monkeypatch.setattr("app.services.ai_extraction_service.httpx.Client", _OfflineClient)
        r_offline = extract_call_requirements(
            "Need 2 strips of Paracetamol 500 mg call me on +91 98400 12345.",
            "en-IN",
            isolated_db,
        )
        assert r_offline["ollama_used"] is False
        assert r_offline["order_total"] == "30.00"

        # Case 16: Invalid / non-JSON output from Ollama -> rejected safely
        class _BadJsonResp:
            def raise_for_status(self) -> None:
                return None

            def json(self) -> dict[str, Any]:
                return {"response": "{broken json from model"}

        class _BadJsonClient(_OfflineClient):
            def post(self, *args: Any, **kwargs: Any) -> Any:
                return _BadJsonResp()

        monkeypatch.setattr("app.services.ai_extraction_service.httpx.Client", _BadJsonClient)
        r_bad = extract_call_requirements("Need 1 strip of Cetirizine 10 mg.", "en-IN", isolated_db)
        assert r_bad["ollama_used"] is False
        assert r_bad["order_total"] == "18.00"

        # Case 17: AI suggests an invented/unlisted medicine + verifies PII scrubbed from Ollama prompt
        captured_prompts: list[str] = []

        class _HallucinatedResp:
            def raise_for_status(self) -> None:
                return None

            def json(self) -> dict[str, Any]:
                return {
                    "response": json.dumps(
                        {
                            "items": [
                                {
                                    "medicine_name": "PhantomCure",
                                    "strength": "999 mg",
                                    "dosage_form": "tablet",
                                    "quantity": 2,
                                    "quantity_unit": "strip",
                                    "confidence": 0.91,
                                    "requires_confirmation": False,
                                }
                            ]
                        }
                    )
                }

        class _CapturingClient(_OfflineClient):
            def post(self, _url: str, *, json: dict[str, Any], **_kw: Any) -> Any:
                captured_prompts.append(str(json.get("prompt") or ""))
                return _HallucinatedResp()

        monkeypatch.setattr("app.services.ai_extraction_service.httpx.Client", _CapturingClient)
        r_hall = extract_call_requirements(
            "Patient phone 9840012345 asking for some strange tablet.",
            "en-IN",
            isolated_db,
        )
        assert "9840012345" not in captured_prompts[0]
        assert "[REDACTED_PHONE]" in captured_prompts[0]
        med = r_hall["medicines"][0]
        assert med["medicine_name"] == "PhantomCure"
        assert med["catalog_match_status"] == "not_found"
        assert med["price_status"] == "catalogue_match_not_found"
        assert med["unit_price"] is None
        assert med["line_total"] is None
        assert med["verification_status"] == "missing_info"
    finally:
        get_settings.cache_clear()


def test_catalog_price_authorization_and_audit_log_case_18(isolated_client) -> None:
    client, db = isolated_client

    ph_tok = _login(client, "pharmacist.rspuram@thulasipharmacy.local")
    bm_tok = _login(client, "manager.rspuram@thulasipharmacy.local")
    owner_tok = _login(client, "owner@thulasipharmacy.local")

    # Fetch Paracetamol catalog ID
    rows = client.get("/api/catalog?q=Paracetamol", headers=_hdr(ph_tok)).json()
    assert len(rows) >= 1
    para = rows[0]

    # Pharmacist MUST NOT have catalog:manage_prices by default -> HTTP 403
    ph_try = client.patch(
        f"/api/catalog/{para['id']}",
        headers=_hdr(ph_tok),
        json={"price_per_pack": "19.00"},
    )
    assert ph_try.status_code == 403

    # Branch Manager without explicit catalog:manage_prices authorization -> HTTP 403
    bm_try = client.patch(
        f"/api/catalog/{para['id']}",
        headers=_hdr(bm_tok),
        json={"price_per_pack": "19.00"},
    )
    assert bm_try.status_code == 403

    # Owner CAN modify catalogue price + audit log records previous_price, new_price, user, timestamp
    owner_upd = client.patch(
        f"/api/catalog/{para['id']}",
        headers=_hdr(owner_tok),
        json={"price_per_pack": "17.50"},
    )
    assert owner_upd.status_code == 200
    assert owner_upd.json()["price_per_pack"] == "17.50"

    audit = db.scalars(
        select(AuditLog)
        .where(AuditLog.action == "catalog.price_updated", AuditLog.entity_id == str(para["id"]))
        .order_by(AuditLog.id.desc())
    ).first()
    assert audit is not None
    assert audit.actor_email == "owner@thulasipharmacy.local"
    details = json.loads(audit.details_json or "{}")
    assert details["previous_price"] == "15.00"
    assert details["new_price"] == "17.50"
    assert "timestamp" in details

    # Grant catalog:manage_prices explicitly to branch_manager -> now authorized
    bm_role = db.scalar(select(Role).where(Role.code == "branch_manager"))
    perm = db.scalar(select(Permission).where(Permission.code == "catalog:manage_prices"))
    assert bm_role is not None and perm is not None
    db.add(RolePermission(role_id=bm_role.id, permission_id=perm.id))
    db.flush()

    bm_tok_authorized = _login(client, "manager.rspuram@thulasipharmacy.local")
    bm_ok = client.patch(
        f"/api/catalog/{para['id']}",
        headers=_hdr(bm_tok_authorized),
        json={"price_per_pack": "16.00"},
    )
    assert bm_ok.status_code == 200
    assert bm_ok.json()["price_per_pack"] == "16.00"


def test_live_transcript_spoken_numbers_filler_and_cross_sentence_corrections(
    isolated_client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify exact test sentence ('five hundred mg'), cross-sentence corrections, ambiguous clarification, and filler rejection."""
    client, db = isolated_client
    monkeypatch.setenv("OLLAMA_BASE_URL", "disabled")
    get_settings.cache_clear()
    try:
        tok = _login(client, "pharmacist.rspuram@thulasipharmacy.local")

        # Add Paracetamol 650 mg alongside 500 mg so "five hundred mg" MUST be parsed from spoken words itself
        p650_key = build_catalog_normalized_key(
            generic_name="Paracetamol",
            brand_name="Dolo",
            strength="650 mg",
            dosage_form="tablet",
            pack_unit="Strip",
        )
        db.add(
            MedicineCatalogItem(
                generic_name="Paracetamol",
                brand_name="Dolo",
                strength="650 mg",
                dosage_form="tablet",
                pack_size=15,
                pack_unit="Strip",
                price_per_pack=Decimal("32.00"),
                stock_status="available",
                is_active=True,
                is_test_seed=True,
                normalized_key=p650_key,
            )
        )
        db.flush()

        # 1. Exact test utterance with spoken strength "five hundred mg" and spoken quantity "two"
        utterance = "I need two strips of Paracetamol five hundred mg."
        r_spoken = client.post(
            "/api/transcription/extract",
            headers=_hdr(tok),
            json={"transcript_text": utterance, "language_hint": "en-IN"},
        )
        assert r_spoken.status_code == 200
        body_spoken = r_spoken.json()
        assert body_spoken["summary_suggestion"] == utterance  # Original transcript preserved untouched
        assert body_spoken["order_total"] == "30.00"
        assert len(body_spoken["medicines"]) == 1
        med = body_spoken["medicines"][0]
        assert med["medicine_name"] == "Paracetamol"
        assert med["strength"] == "500 mg"
        assert med["dosage_form"] == "tablet"
        assert med["quantity_value"] == "2"
        assert med["quantity_unit"] == "Strip"
        assert med["unit_price"] == "15.00"
        assert med["line_total"] == "30.00"
        assert med["verification_status"] == "ai_suggested"

        # 2. Cross-sentence standalone correction updating single Paracetamol card from 2 -> 3 strips
        # First check when 500mg is explicit across sentences
        r_corr = client.post(
            "/api/transcription/extract",
            headers=_hdr(tok),
            json={
                "transcript_text": "I need two strips of Paracetamol five hundred mg. Actually, make it three strips.",
                "language_hint": "en-IN",
            },
        )
        assert r_corr.status_code == 200
        body_corr = r_corr.json()
        assert len(body_corr["medicines"]) == 1
        assert body_corr["medicines"][0]["quantity_value"] == "3"
        assert body_corr["medicines"][0]["quantity_unit"] == "Strip"
        assert body_corr["medicines"][0]["line_total"] == "45.00"
        assert body_corr["order_total"] == "45.00"

        # 3. Ambiguous correction referring to multiple medicines -> DO NOT GUESS, require pharmacist clarification
        r_ambig = client.post(
            "/api/transcription/extract",
            headers=_hdr(tok),
            json={
                "transcript_text": "I need two strips of Paracetamol 500 mg and one strip of Cetirizine 10 mg. Actually, make it three strips.",
                "language_hint": "en-IN",
            },
        )
        assert r_ambig.status_code == 200
        b_ambig = r_ambig.json()
        assert len(b_ambig["medicines"]) == 2
        assert all(m["price_status"] == "confirmation_required" for m in b_ambig["medicines"])
        assert all(m["verification_status"] == "missing_info" for m in b_ambig["medicines"])
        assert all(m["line_total"] is None for m in b_ambig["medicines"])
        assert any("clarification required" in msg.lower() for msg in b_ambig["missing_information"])

        # 4. Filler / incomplete fragments create zero cards
        for filler in ("A", "Um", "Ok"):
            res = extract_call_requirements(filler, "en-IN", db)
            assert res["medicines"] == []
    finally:
        get_settings.cache_clear()

