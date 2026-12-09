"""Priority 1 Security, 3-Role RBAC, Branch Isolation, Owner Restrictions & WebSocket Auth Tests.

Runs against live PostgreSQL 16 without modifying schema or deleting/converting legacy DB rows.
"""

import os
import sys
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from starlette.websockets import WebSocketDisconnect

BACKEND_DIR = Path(__file__).resolve().parents[1] / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import Settings, get_settings, validate_production_security  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.rate_limit import auth_rate_limiter  # noqa: E402
from app.main import app  # noqa: E402
from app.models.identity import Role, User  # noqa: E402

TEST_PASSWORD = os.getenv("TEST_DEV_PASSWORD", "ThulasiDev#2026")


@pytest.fixture(autouse=True)
def _reset_rate_limiter():
    auth_rate_limiter.clear_all()
    yield
    auth_rate_limiter.clear_all()


@pytest.fixture(scope="module")
def client() -> TestClient:
    with TestClient(app) as tc:
        yield tc


def _login(client: TestClient, email: str, password: str = TEST_PASSWORD) -> tuple[str, dict]:
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, f"Login failed for {email}: {resp.text}"
    body = resp.json()
    return body["access_token"], body["user"]


def _hdr(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_exactly_three_roles_and_legacy_accounts_untouched(client: TestClient) -> None:
    """Confirm DB preserves legacy records untouched while runtime restricts active roles to 3."""
    with SessionLocal() as db:
        all_role_codes = set(db.scalars(select(Role.code)).all())
        assert "zonal_manager" in all_role_codes
        assert "system_admin" in all_role_codes
        admin_user = db.scalar(select(User).where(User.email == "admin@thulasipharmacy.local"))
        assert admin_user is not None

    # Legacy roles MUST NOT auto-convert or log in under Version 1
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "admin@thulasipharmacy.local", "password": TEST_PASSWORD},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "zonal.west@thulasipharmacy.local", "password": TEST_PASSWORD},
        ).status_code
        == 403
    )

    owner_tok, _ = _login(client, "owner@thulasipharmacy.local")
    roles_resp = client.get("/api/roles", headers=_hdr(owner_tok))
    assert roles_resp.status_code == 200
    exposed_codes = {r["code"] for r in roles_resp.json()}
    assert exposed_codes == {"pharmacist", "branch_manager", "owner"}

    # Creating a user with legacy role must fail cleanly (400)
    bad_user = client.post(
        "/api/users",
        headers=_hdr(owner_tok),
        json={
            "email": f"legacy.block.{uuid.uuid4().hex[:6]}@thulasipharmacy.local",
            "full_name": "Blocked Legacy Role Test",
            "password": "StrongPassword#123",
            "role_codes": ["zonal_manager"],
        },
    )
    assert bad_user.status_code == 400


def test_pharmacist_permissions_and_cross_branch_isolation(client: TestClient) -> None:
    ph_tok, ph_user = _login(client, "pharmacist.rspuram@thulasipharmacy.local")
    mdu_ph_tok, mdu_ph_user = _login(client, "pharmacist.madurai@thulasipharmacy.local")
    owner_tok, _ = _login(client, "owner@thulasipharmacy.local")

    assert ph_user["primary_role"] == "pharmacist"
    assert ph_user["scope_level"] == "self"
    assert ph_user["branch_id"] != mdu_ph_user["branch_id"]

    # Allowed endpoints for pharmacist
    assert client.get("/api/dashboard/overview", headers=_hdr(ph_tok)).status_code == 200
    assert client.get("/api/calls", headers=_hdr(ph_tok)).status_code == 200
    assert client.get("/api/customers", headers=_hdr(ph_tok)).status_code == 200
    assert client.get("/api/requests", headers=_hdr(ph_tok)).status_code == 200
    assert client.get("/api/followups", headers=_hdr(ph_tok)).status_code == 200
    assert client.get("/api/transcription/status", headers=_hdr(ph_tok)).status_code == 200

    # Forbidden admin/reporting endpoints for pharmacist
    assert client.get("/api/users", headers=_hdr(ph_tok)).status_code == 403
    assert client.get("/api/roles", headers=_hdr(ph_tok)).status_code == 403
    assert client.get("/api/audit-logs", headers=_hdr(ph_tok)).status_code == 403
    assert client.get("/api/admin/system-health", headers=_hdr(ph_tok)).status_code == 403
    assert client.get("/api/reports/daily_calls", headers=_hdr(ph_tok)).status_code == 403
    assert client.post("/api/followups/evaluate-escalations", headers=_hdr(ph_tok)).status_code == 403

    # Cross-branch access attempts rejected (403)
    other_branch = mdu_ph_user["branch_id"]
    assert client.get(f"/api/calls?branch_id={other_branch}", headers=_hdr(ph_tok)).status_code == 403
    assert client.get(f"/api/customers?branch_id={other_branch}", headers=_hdr(ph_tok)).status_code == 403
    assert client.get(f"/api/requests?branch_id={other_branch}", headers=_hdr(ph_tok)).status_code == 403
    assert client.get(f"/api/followups?branch_id={other_branch}", headers=_hdr(ph_tok)).status_code == 403

    # Create a call on Madurai branch and confirm RS Puram pharmacist cannot view it
    mdu_call = client.post(
        "/api/calls",
        headers=_hdr(mdu_ph_tok),
        json={
            "customer_name": "Madurai Isolation Check",
            "customer_phone": "9840011223",
            "call_source_type": "manual_telephone_call",
        },
    )
    assert mdu_call.status_code == 201
    mdu_call_id = mdu_call.json()["id"]
    assert client.get(f"/api/calls/{mdu_call_id}", headers=_hdr(ph_tok)).status_code == 403

    # Pharmacist cannot link another branch's customer_id when registering a call
    mdu_custs = client.get("/api/customers", headers=_hdr(mdu_ph_tok)).json()
    if mdu_custs:
        cross_call = client.post(
            "/api/calls",
            headers=_hdr(ph_tok),
            json={"customer_id": mdu_custs[0]["id"], "call_source_type": "manual_telephone_call"},
        )
        assert cross_call.status_code == 403

    # Owner can view saved Madurai call detail
    assert client.get(f"/api/calls/{mdu_call_id}", headers=_hdr(owner_tok)).status_code == 200


def test_branch_manager_permissions_and_cross_branch_isolation(client: TestClient) -> None:
    bm_tok, bm_user = _login(client, "manager.rspuram@thulasipharmacy.local")
    owner_tok, _ = _login(client, "owner@thulasipharmacy.local")

    assert bm_user["primary_role"] == "branch_manager"
    assert bm_user["scope_level"] == "branch"

    branches = client.get("/api/branches", headers=_hdr(owner_tok)).json()
    mdu_branch = next(b for b in branches if b["code"] == "MDU-KKN")

    # Branch manager allowed branch supervision + live desk + branch reports
    assert client.get("/api/dashboard/overview", headers=_hdr(bm_tok)).status_code == 200
    assert client.get("/api/calls", headers=_hdr(bm_tok)).status_code == 200
    assert client.get("/api/reports/branch_performance", headers=_hdr(bm_tok)).status_code == 200
    assert client.get("/api/transcription/status", headers=_hdr(bm_tok)).status_code == 200

    # Branch manager blocked from org admin & other branches
    assert client.get(f"/api/calls?branch_id={mdu_branch['id']}", headers=_hdr(bm_tok)).status_code == 403
    assert client.get(f"/api/customers?branch_id={mdu_branch['id']}", headers=_hdr(bm_tok)).status_code == 403
    assert client.get(f"/api/requests?branch_id={mdu_branch['id']}", headers=_hdr(bm_tok)).status_code == 403
    assert client.get(f"/api/followups?branch_id={mdu_branch['id']}", headers=_hdr(bm_tok)).status_code == 403
    assert (
        client.post(
            "/api/customers",
            headers=_hdr(bm_tok),
            json={"branch_id": mdu_branch["id"], "full_name": "Cross Branch Denied", "phone_number": "9000011111"},
        ).status_code
        == 403
    )
    assert client.get("/api/users", headers=_hdr(bm_tok)).status_code == 403
    assert client.get("/api/roles", headers=_hdr(bm_tok)).status_code == 403
    assert client.get("/api/audit-logs", headers=_hdr(bm_tok)).status_code == 403


def test_owner_permissions_and_strict_live_restrictions(client: TestClient) -> None:
    owner_tok, owner_user = _login(client, "owner@thulasipharmacy.local")
    ph_tok, _ = _login(client, "pharmacist.rspuram@thulasipharmacy.local")

    assert owner_user["primary_role"] == "owner"
    assert owner_user["scope_level"] == "org"

    # Owner HAS supervisory & administrative access across branches
    assert client.get("/api/dashboard/overview", headers=_hdr(owner_tok)).status_code == 200
    assert client.get("/api/calls", headers=_hdr(owner_tok)).status_code == 200
    assert client.get("/api/requests", headers=_hdr(owner_tok)).status_code == 200
    assert client.get("/api/followups", headers=_hdr(owner_tok)).status_code == 200
    assert client.get("/api/escalations", headers=_hdr(owner_tok)).status_code == 200
    assert client.get("/api/reports/branch_performance", headers=_hdr(owner_tok)).status_code == 200
    assert client.get("/api/users", headers=_hdr(owner_tok)).status_code == 200
    assert client.get("/api/roles", headers=_hdr(owner_tok)).status_code == 200
    assert client.get("/api/audit-logs", headers=_hdr(owner_tok)).status_code == 200
    assert client.get("/api/admin/system-health", headers=_hdr(owner_tok)).status_code == 200

    # Owner CANNOT initiate interactions, modify live calls, access mic status, or trigger live extraction
    assert (
        client.post(
            "/api/calls",
            headers=_hdr(owner_tok),
            json={"customer_name": "Owner Blocked", "customer_phone": "9840099999"},
        ).status_code
        == 403
    )
    calls = client.get("/api/calls", headers=_hdr(ph_tok)).json()
    if calls:
        cid = calls[0]["id"]
        assert client.patch(f"/api/calls/{cid}", headers=_hdr(owner_tok), json={"summary": "Denied"}).status_code == 403
        assert (
            client.post(
                f"/api/calls/{cid}/transcript",
                headers=_hdr(owner_tok),
                json={"full_text": "Denied", "segments": []},
            ).status_code
            == 403
        )
    assert client.get("/api/transcription/status", headers=_hdr(owner_tok)).status_code == 403
    assert (
        client.post(
            "/api/transcription/extract",
            headers=_hdr(owner_tok),
            json={"transcript_text": "Dolo 650 2 strips"},
        ).status_code
        == 403
    )

    # Owner MUST NOT connect to live transcription WebSocket (rejected with WS 1008)
    with client.websocket_connect("/api/ws/transcription/live") as ws:
        ws.send_json({"type": "auth", "token": owner_tok})
        err = ws.receive_json()
        assert err["type"] == "error"
        assert err["code"] == "FORBIDDEN"
        with pytest.raises(WebSocketDisconnect) as ws_exc:
            ws.receive_json()
        assert ws_exc.value.code == 1008

    # Role permission API refuses granting live_call:use or calls:create to owner or locking owner out
    roles = client.get("/api/roles", headers=_hdr(owner_tok)).json()
    owner_role = next(r for r in roles if r["code"] == "owner")
    grant_attempt = client.put(
        f"/api/roles/{owner_role['id']}/permissions",
        headers=_hdr(owner_tok),
        json={"permission_codes": owner_role["permissions"] + ["live_call:use"]},
    )
    assert grant_attempt.status_code == 400
    lockout_attempt = client.put(
        f"/api/roles/{owner_role['id']}/permissions",
        headers=_hdr(owner_tok),
        json={"permission_codes": [p for p in owner_role["permissions"] if p != "admin:roles"]},
    )
    assert lockout_attempt.status_code == 400


def test_websocket_first_frame_auth_and_query_param_rejection(client: TestClient) -> None:
    ph_tok, _ = _login(client, "pharmacist.rspuram@thulasipharmacy.local")
    bm_tok, _ = _login(client, "manager.rspuram@thulasipharmacy.local")

    # 1. Passing JWT in URL query parameter MUST be rejected immediately (WS 1008)
    with pytest.raises(WebSocketDisconnect) as exc_info:
        with client.websocket_connect(f"/api/ws/transcription/live?token={ph_tok}") as ws:
            ws.receive_json()
    assert exc_info.value.code == 1008

    # 2. Sending non-auth JSON as first frame is rejected (WS 1008)
    with client.websocket_connect("/api/ws/transcription/live") as ws:
        ws.send_json({"type": "config", "language": "ta"})
        err = ws.receive_json()
        assert err["type"] == "error"
        assert err["code"] == "AUTH_REQUIRED"
        with pytest.raises(WebSocketDisconnect) as ws_exc:
            ws.receive_json()
        assert ws_exc.value.code == 1008

    # 3. Pharmacist & Branch Manager first-frame auth handshake succeeds cleanly
    for tok in (ph_tok, bm_tok):
        with client.websocket_connect("/api/ws/transcription/live") as ws:
            ws.send_json({"type": "auth", "token": tok, "language": "auto", "sample_rate": 16000})
            ready = ws.receive_json()
            assert ready["type"] == "ready"
            assert ready["audio_retained"] is False
            ws.send_json({"type": "stop"})
            stopped = ws.receive_json()
            assert stopped["type"] == "stopped"


def test_invalid_expired_and_revoked_tokens_on_rest_and_ws(client: TestClient) -> None:
    settings = get_settings()
    ph_tok, ph_user = _login(client, "pharmacist.rspuram@thulasipharmacy.local")

    expired_token = jwt.encode(
        {
            "sub": str(ph_user["id"]),
            "jti": str(uuid.uuid4()),
            "exp": int((datetime.now(UTC) - timedelta(minutes=5)).timestamp()),
        },
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
    )
    no_exp_token = jwt.encode(
        {"sub": str(ph_user["id"]), "jti": str(uuid.uuid4())},
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
    )
    wrong_sig_token = jwt.encode(
        {
            "sub": str(ph_user["id"]),
            "jti": str(uuid.uuid4()),
            "exp": int((datetime.now(UTC) + timedelta(minutes=10)).timestamp()),
        },
        "completely-wrong-secret-key-0123456789",
        algorithm="HS256",
    )

    for bad_tok in ("not-a-jwt", expired_token, no_exp_token, wrong_sig_token):
        assert client.get("/api/auth/me", headers=_hdr(bad_tok)).status_code == 401
        with client.websocket_connect("/api/ws/transcription/live") as ws:
            ws.send_json({"type": "auth", "token": bad_tok})
            err = ws.receive_json()
            assert err["type"] == "error"
            assert err["code"] == "AUTH_FAILED"
            with pytest.raises(WebSocketDisconnect) as ws_exc:
                ws.receive_json()
            assert ws_exc.value.code == 1008

    # Logout revokes valid token immediately on BOTH REST and WebSocket
    assert client.post("/api/auth/logout", headers=_hdr(ph_tok)).status_code == 200
    assert client.get("/api/auth/me", headers=_hdr(ph_tok)).status_code == 401
    with client.websocket_connect("/api/ws/transcription/live") as ws:
        ws.send_json({"type": "auth", "token": ph_tok})
        err = ws.receive_json()
        assert err["type"] == "error"
        assert err["code"] == "AUTH_FAILED"
        with pytest.raises(WebSocketDisconnect) as ws_exc:
            ws.receive_json()
        assert ws_exc.value.code == 1008


def test_login_rate_limiting(client: TestClient) -> None:
    max_attempts = get_settings().login_rate_limit_max_attempts
    target_email = f"ratelimit.{uuid.uuid4().hex[:6]}@thulasipharmacy.local"

    for _ in range(max_attempts):
        r = client.post("/api/auth/login", json={"email": target_email, "password": "WrongPassword123"})
        assert r.status_code == 401

    throttled = client.post("/api/auth/login", json={"email": target_email, "password": "WrongPassword123"})
    assert throttled.status_code == 429
    assert int(throttled.headers.get("Retry-After", "0")) >= 1


def test_production_startup_secret_validation(monkeypatch: pytest.MonkeyPatch) -> None:
    strong_secret = "9f4a2b8c1d7ecc32ff675d54a1b2c3d4e5f60123456789abcdef0123456789ab"

    # Missing/default secrets in production MUST raise RuntimeError
    bad_default = Settings(app_env="production", app_secret_key="dev-only-set-in-env", jwt_secret_key=strong_secret)
    with pytest.raises(RuntimeError, match="APP_SECRET_KEY"):
        validate_production_security(bad_default)

    bad_short = Settings(app_env="production", app_secret_key=strong_secret, jwt_secret_key="too-short")
    with pytest.raises(RuntimeError, match="JWT_SECRET_KEY"):
        validate_production_security(bad_short)

    bad_cors = Settings(
        app_env="production",
        app_secret_key=strong_secret,
        jwt_secret_key=strong_secret,
        cors_allowed_origins="*",
    )
    with pytest.raises(RuntimeError, match="CORS_ALLOWED_ORIGINS"):
        validate_production_security(bad_cors)

    # Full app lifespan startup MUST fail closed when APP_ENV=production and secrets are insecure
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("APP_SECRET_KEY", "dev-only-set-in-env")
    monkeypatch.setenv("JWT_SECRET_KEY", "dev-only-set-jwt-in-env")
    get_settings.cache_clear()
    with pytest.raises(RuntimeError, match="Security configuration error"):
        with TestClient(app):
            pass

    # Valid production secrets pass cleanly
    good_prod = Settings(
        app_env="production",
        app_secret_key=strong_secret,
        jwt_secret_key=strong_secret,
        cors_allowed_origins="https://thulasiconnect.vercel.app",
    )
    validate_production_security(good_prod)
    get_settings.cache_clear()
