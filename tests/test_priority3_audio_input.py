"""Priority 3 Tests: Narrow calls.audio_input_type schema, privacy guard, and Owner mic restrictions."""

from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import inspect, text

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from app.core.database import SessionLocal, engine
from app.main import app

DEV_PASSWORD = "ThulasiDev#2026"


def _login(client: TestClient, email: str) -> str:
    resp = client.post("/api/auth/login", json={"email": email, "password": DEV_PASSWORD})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def test_calls_audio_input_type_column_and_nullable_legacy_rows() -> None:
    cols = {col["name"]: col for col in inspect(engine).get_columns("calls")}
    assert "audio_input_type" in cols
    assert cols["audio_input_type"]["nullable"] is True
    assert getattr(cols["audio_input_type"]["type"], "length", None) == 32

    with SessionLocal() as db:
        legacy_count = db.execute(
            text("SELECT COUNT(*) FROM calls WHERE started_at < '2026-12-07T00:00:00Z' AND audio_input_type IS NOT NULL")
        ).scalar_one()
        assert legacy_count == 0


def test_audio_input_type_persistence_and_os_device_label_rejection() -> None:
    with TestClient(app) as client:
        ph_token = _login(client, "pharmacist.rspuram@thulasipharmacy.local")
        headers = {"Authorization": f"Bearer {ph_token}"}

        # Valid generic category persists cleanly
        create_resp = client.post(
            "/api/calls",
            headers=headers,
            json={
                "customer_name": "Priority 3 Mic Test Caller",
                "customer_phone": "9840099111",
                "call_direction": "inbound",
                "call_source_type": "browser_microphone_test",
                "audio_input_type": "bluetooth_headset",
                "summary": "Priority 3 audio_input_type validation test",
            },
        )
        assert create_resp.status_code == 201, create_resp.text
        created = create_resp.json()
        assert created["audio_input_type"] == "bluetooth_headset"

        # Patch to another allowed generic category
        patch_resp = client.patch(
            f"/api/calls/{created['id']}",
            headers=headers,
            json={"audio_input_type": "external_mic"},
        )
        assert patch_resp.status_code == 200, patch_resp.text
        assert patch_resp.json()["audio_input_type"] == "external_mic"

        # Raw OS microphone label / arbitrary deviceId MUST be rejected by Pydantic validation (HTTP 422)
        bad_resp = client.post(
            "/api/calls",
            headers=headers,
            json={
                "customer_name": "Privacy Reject Test",
                "customer_phone": "9840099112",
                "audio_input_type": "Realtek(R) High Definition Audio Mic",
            },
        )
        assert bad_resp.status_code == 422


def test_owner_blocked_from_call_creation_and_live_ws() -> None:
    with TestClient(app) as client:
        owner_token = _login(client, "owner@thulasipharmacy.local")
        headers = {"Authorization": f"Bearer {owner_token}"}

        assert client.post("/api/calls", headers=headers, json={"audio_input_type": "laptop_builtin"}).status_code == 403
        assert client.get("/api/transcription/status", headers=headers).status_code == 403

        with client.websocket_connect("/api/ws/transcription/live") as ws:
            ws.send_json({"type": "auth", "token": owner_token, "language": "auto", "sample_rate": 16000})
            msg = ws.receive_json()
            assert msg["type"] == "error"
            assert msg["code"] == "FORBIDDEN"
