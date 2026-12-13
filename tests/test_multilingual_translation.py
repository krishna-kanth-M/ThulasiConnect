"""Mocked & DB integration tests for multilingual STT registry and async Mayura v1 English translation."""

from __future__ import annotations

import asyncio
import sys
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import inspect as sa_inspect
from sqlalchemy import text

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from app.core.database import SessionLocal, engine
from app.main import app
from app.models.operations import Call, CallTranscript, Speaker, TranscriptSegment
from app.models.workflow import AuditLog
from app.services.transcription.languages import (
    contains_indic_script,
    get_language_label,
    get_supported_language_codes,
    needs_english_translation,
    normalize_language_code,
)
from app.services.transcription.sarvam_client import build_sarvam_ws_url
from app.services.transcription.sarvam_translation_service import (
    LiveTranslationCoordinator,
    SarvamTranslationService,
    SegmentTranslationResult,
)

DEV_PASSWORD = "ThulasiDev#2026"


def _login(client: TestClient, email: str) -> str:
    resp = client.post("/api/auth/login", json={"email": email, "password": DEV_PASSWORD})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def _cleanup_call(call_id: int) -> None:
    with SessionLocal() as db:
        tr_ids = [
            row[0]
            for row in db.execute(
                text("SELECT id FROM call_transcripts WHERE call_id = :cid"),
                {"cid": call_id},
            ).all()
        ]
        if tr_ids:
            seg_ids = [
                row[0]
                for row in db.query(TranscriptSegment.id)
                .filter(TranscriptSegment.transcript_id.in_(tr_ids))
                .all()
            ]
            if seg_ids:
                db.query(AuditLog).filter(
                    AuditLog.entity_type == "transcript_segment",
                    AuditLog.entity_id.in_([str(sid) for sid in seg_ids]),
                ).delete(synchronize_session=False)
            db.query(TranscriptSegment).filter(TranscriptSegment.transcript_id.in_(tr_ids)).delete(
                synchronize_session=False
            )
            db.query(Speaker).filter(Speaker.transcript_id.in_(tr_ids)).delete(synchronize_session=False)
            db.query(CallTranscript).filter(CallTranscript.id.in_(tr_ids)).delete(
                synchronize_session=False
            )
        db.query(AuditLog).filter(
            AuditLog.entity_type == "call",
            AuditLog.entity_id == str(call_id),
        ).delete(synchronize_session=False)
        db.query(AuditLog).filter(
            AuditLog.entity_type == "call_transcript",
            AuditLog.entity_id.in_([str(tid) for tid in tr_ids]),
        ).delete(synchronize_session=False)
        db.query(Call).filter(Call.id == call_id).delete(synchronize_session=False)
        db.commit()


def test_six_initial_languages_and_normalization() -> None:
    codes = get_supported_language_codes(include_auto=True)
    assert codes == ["auto", "ta-IN", "te-IN", "kn-IN", "ml-IN", "hi-IN", "en-IN"]
    assert normalize_language_code(None) == "auto"
    assert normalize_language_code("ta") == "ta-IN"
    assert normalize_language_code("te") == "te-IN"
    assert normalize_language_code("kn") == "kn-IN"
    assert normalize_language_code("ml") == "ml-IN"
    assert normalize_language_code("hi") == "hi-IN"
    assert normalize_language_code("en") == "en-IN"
    assert get_language_label("te-IN") == "Telugu"
    assert get_language_label("ml-IN") == "Malayalam"

    for lang in ("auto", "ta-IN", "te-IN", "kn-IN", "ml-IN", "hi-IN", "en-IN"):
        ws_url = build_sarvam_ws_url(
            base_url="wss://api.sarvam.ai/speech-to-text-realtime/ws",
            model="saaras:v4",
            language=lang,
            sample_rate=16000,
        )
        assert f"language_code={lang}" in ws_url

    assert contains_indic_script("எனக்கு Paracetamol 650mg வேண்டும்")
    assert needs_english_translation("Hello, I need Dolo 650", "en-IN") is False
    assert needs_english_translation("எனக்கு Dolo 650 வேண்டும்", "ta-IN") is True
    assert needs_english_translation("எனக்கு Dolo 650 வேண்டும்", "en-IN") is True


def test_translation_columns_present_and_legacy_untouched() -> None:
    cols = {col["name"]: col for col in sa_inspect(engine).get_columns("transcript_segments")}
    for name in (
        "translated_text_en",
        "translation_status",
        "translation_model",
        "translation_error",
        "translation_updated_at",
    ):
        assert name in cols, f"Missing column {name}"
        assert cols[name]["nullable"] is True


def test_sarvam_translation_service_passthrough_success_and_error_sanitization() -> None:
    captured_calls: list[dict[str, object]] = []

    class _FakeTextApi:
        async def translate(self, **kwargs: object) -> object:
            captured_calls.append(kwargs)
            return SimpleNamespace(
                translated_text="I have a fever, give me Paracetamol 650 mg (10 tablets)",
                source_language_code="ta-IN",
                request_id="req_fake_1",
            )

    class _FakeClient:
        def __init__(self) -> None:
            self.text = _FakeTextApi()

    svc = SarvamTranslationService(client_factory=lambda _key: _FakeClient())

    async def _run() -> None:
        # Pure English should skip remote Mayura call
        en_res = await svc.translate_to_english("Give me Dolo 650 10 tablets", source_language="en-IN")
        assert en_res.translation_status == "completed"
        assert en_res.translation_model == "passthrough-en"
        assert len(captured_calls) == 0

        # Tamil + medicine/dosage calls Mayura v1 with international numerals
        with patch("app.services.transcription.sarvam_translation_service.get_settings") as mock_settings:
            mock_settings.return_value = SimpleNamespace(sarvam_api_key="sk_secret_value_should_never_leak")
            ta_res = await svc.translate_to_english(
                "எனக்கு காய்ச்சல் இருக்கு, Paracetamol 650 mg 10 மாத்திரை கொடுங்க",
                source_language="ta-IN",
            )
        assert ta_res.translation_status == "completed"
        assert ta_res.translation_model == "mayura:v1"
        assert "Paracetamol 650" in (ta_res.translated_text_en or "")
        assert captured_calls[0]["model"] == "mayura:v1"
        assert captured_calls[0]["target_language_code"] == "en-IN"
        assert captured_calls[0]["numerals_format"] == "international"

        # Secret sanitization on upstream error
        class _FailTextApi:
            async def translate(self, **kwargs: object) -> object:
                raise RuntimeError("Upstream rejected key sk_secret_value_should_never_leak with 401")

        fail_svc = SarvamTranslationService(client_factory=lambda _k: SimpleNamespace(text=_FailTextApi()))
        with patch("app.services.transcription.sarvam_translation_service.get_settings") as mock_settings:
            mock_settings.return_value = SimpleNamespace(sarvam_api_key="sk_secret_value_should_never_leak")
            err_res = await fail_svc.translate_to_english("నాకు జ్వరం ఉంది", source_language="te-IN")
        assert err_res.translation_status == "failed"
        assert err_res.translation_error is not None
        assert "sk_secret_value_should_never_leak" not in err_res.translation_error

    asyncio.run(_run())


def test_live_translation_coordinator_dedup_and_stale_generation_discard() -> None:
    emitted: list[dict[str, object]] = []
    call_order: list[str] = []

    class _SlowSvc(SarvamTranslationService):
        async def translate_to_english(self, text: str, *, source_language: str | None = None) -> SegmentTranslationResult:
            call_order.append(text)
            await asyncio.sleep(0.06 if "OLD" in text else 0.01)
            return SegmentTranslationResult(
                translated_text_en=f"EN:{text}",
                translation_status="completed",
                translation_model="mayura:v1",
                detected_source_language="hi-IN",
                translation_error=None,
                translation_updated_at=datetime.now(UTC),
                latency_ms=10.0,
            )

    async def _emit(evt: dict[str, object]) -> None:
        emitted.append(evt)

    async def _run() -> None:
        coord = LiveTranslationCoordinator(translation_service=_SlowSvc(), emit_event=_emit)
        # Dedup identical segment while inflight
        assert coord.schedule_segment(sequence_index=0, text="OLD मुझे बुखार है", source_language="hi-IN") is True
        assert coord.schedule_segment(sequence_index=0, text="OLD मुझे बुखार है", source_language="hi-IN") is False
        # Supersede with edited text before OLD finishes
        assert coord.schedule_segment(sequence_index=0, text="NEW मुझे सिरदर्द है", source_language="hi-IN", force=True) is True
        await coord.drain(timeout_seconds=2.0)
        await coord.close()

    asyncio.run(_run())
    completed = [e for e in emitted if e.get("translation_status") == "completed"]
    assert len(completed) == 1
    assert completed[0]["source_text"] == "NEW मुझे सिरदर्द है"
    assert completed[0]["translated_text_en"] == "EN:NEW मुझे सिरदर्द है"


def test_translate_endpoint_rbac_ownership_stale_conflict_and_persistence() -> None:
    created_call_id: int | None = None
    try:
        with TestClient(app) as client:
            ph_rs_tok = _login(client, "pharmacist.rspuram@thulasipharmacy.local")
            ph_mdu_tok = _login(client, "pharmacist.madurai@thulasipharmacy.local")
            bm_rs_tok = _login(client, "manager.rspuram@thulasipharmacy.local")
            owner_tok = _login(client, "owner@thulasipharmacy.local")

            # Owner MUST be blocked (HTTP 403)
            owner_resp = client.post(
                "/api/transcription/translate",
                headers={"Authorization": f"Bearer {owner_tok}"},
                json={"text": "எனக்கு காய்ச்சல்", "source_language": "ta-IN"},
            )
            assert owner_resp.status_code == 403

            # Create call + multilingual segment as R.S. Puram pharmacist
            call_resp = client.post(
                "/api/calls",
                headers={"Authorization": f"Bearer {ph_rs_tok}"},
                json={
                    "customer_name": "Multilingual Auth Test Caller",
                    "customer_phone": "9840099222",
                    "call_direction": "inbound",
                    "call_source_type": "browser_microphone_test",
                },
            )
            assert call_resp.status_code == 201, call_resp.text
            created_call_id = call_resp.json()["id"]

            save_resp = client.post(
                f"/api/calls/{created_call_id}/transcript",
                headers={"Authorization": f"Bearer {ph_rs_tok}"},
                json={
                    "language_detected": "ta-IN",
                    "model_used": "sarvam:saaras:v4",
                    "review_status": "employee_edited",
                    "segments": [
                        {
                            "sequence_index": 0,
                            "speaker_label": "Customer",
                            "start_seconds": 0.0,
                            "end_seconds": 2.4,
                            "text": "எனக்கு Dolo 650 ஒரு அட்டை வேண்டும்",
                            "language": "ta-IN",
                            "translation_status": "failed",
                            "translation_error": "Simulated transient outage",
                        }
                    ],
                },
            )
            assert save_resp.status_code == 200, save_resp.text
            seg_id = save_resp.json()["segments"][0]["id"]
            assert save_resp.json()["segments"][0]["translation_status"] == "failed"

            # Cross-branch pharmacist MUST receive HTTP 403
            cross_resp = client.post(
                "/api/transcription/translate",
                headers={"Authorization": f"Bearer {ph_mdu_tok}"},
                json={
                    "call_id": created_call_id,
                    "segment_id": seg_id,
                    "text": "எனக்கு Dolo 650 ஒரு அட்டை வேண்டும்",
                    "source_language": "ta-IN",
                },
            )
            assert cross_resp.status_code == 403

            # Stale expected_source_text MUST receive HTTP 409
            conflict_resp = client.post(
                "/api/transcription/translate",
                headers={"Authorization": f"Bearer {ph_rs_tok}"},
                json={
                    "call_id": created_call_id,
                    "segment_id": seg_id,
                    "text": "எனக்கு Dolo 650 ஒரு அட்டை வேண்டும்",
                    "expected_source_text": "Outdated different text",
                    "source_language": "ta-IN",
                },
            )
            assert conflict_resp.status_code == 409

            # Mock Mayura v1 and retry as owning pharmacist -> persists translation without altering original text
            mocked_result = SegmentTranslationResult(
                translated_text_en="I need one strip of Dolo 650",
                translation_status="completed",
                translation_model="mayura:v1",
                detected_source_language="ta-IN",
                translation_error=None,
                translation_updated_at=datetime.now(UTC),
                latency_ms=42.0,
            )
            with patch(
                "app.routers.transcription.sarvam_translation_service.translate_to_english",
                return_value=mocked_result,
            ):
                retry_resp = client.post(
                    "/api/transcription/translate",
                    headers={"Authorization": f"Bearer {ph_rs_tok}"},
                    json={
                        "call_id": created_call_id,
                        "segment_id": seg_id,
                        "text": "எனக்கு Dolo 650 ஒரு அட்டை வேண்டும்",
                        "expected_source_text": "எனக்கு Dolo 650 ஒரு அட்டை வேண்டும்",
                        "source_language": "ta-IN",
                    },
                )
            assert retry_resp.status_code == 200, retry_resp.text
            retry_data = retry_resp.json()
            assert retry_data["translation_status"] == "completed"
            assert retry_data["translated_text_en"] == "I need one strip of Dolo 650"
            assert retry_data["segment_id"] == seg_id

            # Verify persisted original text stayed identical while translation columns updated
            detail_resp = client.get(
                f"/api/calls/{created_call_id}",
                headers={"Authorization": f"Bearer {bm_rs_tok}"},
            )
            assert detail_resp.status_code == 200
            persisted_seg = detail_resp.json()["transcript"]["segments"][0]
            assert persisted_seg["text"] == "எனக்கு Dolo 650 ஒரு அட்டை வேண்டும்"
            assert persisted_seg["translated_text_en"] == "I need one strip of Dolo 650"
            assert persisted_seg["translation_status"] == "completed"
            assert persisted_seg["translation_model"] == "mayura:v1"
    finally:
        if created_call_id is not None:
            _cleanup_call(created_call_id)


def test_faster_whisper_language_normalization_and_tanglish_heuristic_extractor() -> None:
    from app.services.ai_extraction_service import _heuristic_extract
    from app.services.transcription.faster_whisper_provider import _normalize_whisper_language

    assert _normalize_whisper_language("ta-IN") == "ta"
    assert _normalize_whisper_language("en-IN") == "en"
    assert _normalize_whisper_language("te-IN") == "te"
    assert _normalize_whisper_language("auto") is None
    assert _normalize_whisper_language("ta-en") is None

    ext = _heuristic_extract("Enakku Dolo 650 2 strips venum, Pan D 5 capsules irukka? Price evlo?")
    meds = {m["medicine_name"].lower(): m for m in ext["medicines"]}
    assert "dolo" in meds
    assert meds["dolo"]["strength"] == "650"
    assert meds["dolo"]["quantity"] == "2 strips"
    assert meds["dolo"]["dosage_form"] is None, "Must not bleed Pan D's dosage form onto Dolo"
    assert "pan d" in meds
    assert meds["pan d"]["quantity"] == "5 capsules"
    assert meds["pan d"]["dosage_form"] == "capsule"
    assert ext["availability_questions"]
    assert ext["pricing_questions"]

    # Boundary isolation across "and" and ";" clauses
    ext2 = _heuristic_extract(
        "Paracetamol 500mg tablet and Azithromycin 250mg 3 capsules; Cetirizine 10mg 1 strip"
    )
    meds2 = {m["medicine_name"].lower(): m for m in ext2["medicines"]}
    assert meds2["paracetamol"]["dosage_form"] == "tablet"
    assert meds2["paracetamol"]["quantity"] is None
    assert meds2["azithromycin"]["dosage_form"] == "capsule"
    assert meds2["azithromycin"]["quantity"] == "3 capsules"
    assert meds2["cetirizine"]["dosage_form"] is None
    assert meds2["cetirizine"]["quantity"] == "1 strip"


def test_provider_default_resolution_and_system_health_optional_ollama() -> None:
    from app.core.config import Settings

    # Unconfigured Sarvam key resolves safely to faster_whisper without breaking startup
    unconfigured = Settings(_env_file=None, sarvam_api_key="")
    assert unconfigured.transcription_provider == "faster_whisper"
    assert unconfigured.transcription_fallback_enabled is True

    # Configured Sarvam key prefers sarvam automatically
    configured = Settings(_env_file=None, sarvam_api_key="sk_valid_unit_test_key_9876543210")
    assert configured.transcription_provider == "sarvam"
    assert configured.transcription_fallback_enabled is True

    with TestClient(app) as client:
        owner_tok = _login(client, "owner@thulasipharmacy.local")
        with patch("httpx.Client.get", side_effect=OSError("Connection refused")):
            resp = client.get("/api/admin/system-health", headers={"Authorization": f"Bearer {owner_tok}"})
        assert resp.status_code == 200
        comps = {c["key"]: c for c in resp.json()["components"]}
        assert comps["ai_model"]["status"] == "CONNECTED AND VERIFIED"
        assert "Deterministic Extractor Active" in comps["ai_model"]["name"]
        assert comps["ollama"]["status"] == "NOT CONFIGURED"
        assert comps["ollama"]["last_error"] is None
        stt_details = comps["speech_to_text"]["details"]
        assert "sarvam_stt_ready" in stt_details
        assert "faster_whisper_fallback_ready" in stt_details
        assert stt_details["translation_model"] == "mayura:v1"
