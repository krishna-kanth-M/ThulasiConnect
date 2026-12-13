# ThulasiConnect — Stage 2 Core Stability Report

**Date:** 2026-12-11  
**Stage Scope:** Stage 2 — Core Stability Fixes (Dependencies, Configuration Alignment, System Health, Owner Settings 403 Fix, Extraction Clause Boundaries, WebSocket UI State Visibility).  
**Excluded (Deferred per Execution Rules):** Stage 3 mid-stream Sarvam-to-Faster-Whisper failover and Stage 4 horizontal top navigation / dashboard redesign.  
**Database / Deployment / Git Status:** Zero schema changes, zero Alembic migrations, zero record deletions, zero production deployments, zero commits or pushes.

---

## 1. Six-File Pre-Existing Local Diff Review (Preserved Intact)

All six pre-existing locally modified files were inspected before making Stage 2 changes and preserved without resetting, checking out, or discarding work:

1. `backend/app/routers/transcription.py`: Optional `auto_translate` WebSocket auth/config flag enabling Tamil, English, and Tanglish transcription without forced automatic translation unless toggled on.
2. `backend/app/services/transcription/faster_whisper_provider.py`: `_normalize_whisper_language()` normalizing BCP-47 regional tags (`ta-IN` → `ta`, `en-IN` → `en`, `ta-en` → `None`) so Faster-Whisper never throws `FASTER_WHISPER_ERROR` when invoked with frontend language codes.
3. `backend/app/services/ai_extraction_service.py`: Deterministic multilingual regex/catalog improvements for Tamil, English, and Tanglish medicine/quantity/availability/pricing extraction when local Ollama is offline.
4. `frontend/src/services/api.ts`: Optional `auto_translate` property on `LiveWsAuthPayload` and `createLiveWsAuthPayload()`.
5. `frontend/src/pages/LiveCallDeskPage.tsx`: `autoTranslate` toggle defaulting to `false`, optional per-segment `Translate` button, and clearer extraction button labeling.
6. `tests/test_multilingual_translation.py`: Regression coverage for `_normalize_whisper_language` and Tanglish `_heuristic_extract`.

---

## 2. Dependency Changes

- **`backend/requirements.txt`:** Added `sarvamai>=0.1.50,<1.0.0` (verified installed cleanly via `pip check` → `No broken requirements found.`).
- **`backend/app/services/transcription/sarvam_translation_service.py`:** Removed top-level `from sarvamai import AsyncSarvamAI` import and switched to `_default_client_factory()` inside `translate_to_english()`'s `try:` block. Confirmed via simulated missing-module test (`sys.modules["sarvamai"] = None`) that FastAPI startup succeeds (`STARTUP_SMOKE_OK`) and missing SDK returns `translation_status="failed"` cleanly without crashing the application.

---

## 3. Configuration Changes

- **`backend/app/core/config.py`:**
  - Documented and updated `transcription_fallback_enabled: bool = True`.
  - Added `is_sarvam_key_usable()` and `@model_validator(mode="after")` (`_resolve_default_transcription_provider`) so:
    - When `TRANSCRIPTION_PROVIDER` is unset and a valid non-placeholder `SARVAM_API_KEY` is present, `sarvam` is selected automatically.
    - When `SARVAM_API_KEY` is missing/placeholder on a fresh install and `TRANSCRIPTION_PROVIDER` is unset, `transcription_provider` resolves safely to `faster_whisper` so the app remains usable immediately.
    - When `TRANSCRIPTION_PROVIDER=sarvam` is pinned explicitly in production (`APP_ENV=production`) without a valid key, `validate_production_security()` still fails closed (`RuntimeError`).
- **`.env.example`:** Documented `TRANSCRIPTION_PROVIDER=sarvam` (with automatic `faster_whisper` resolution note if unset), `TRANSCRIPTION_FALLBACK_ENABLED=true`, and `# SARVAM_API_KEY=REPLACE_WITH_SARVAM_API_KEY` (zero secrets exposed).
- **`render.yaml`:** Documented `TRANSCRIPTION_FALLBACK_ENABLED: "true"` alongside existing `OLLAMA_BASE_URL: ""` without altering Render deployment service topology or production secrets.

---

## 4. Health-Check Changes

- **`backend/app/services/ai_extraction_service.py` (`check_ollama_health`):** Tightened timeouts (`0.4s` read, `0.25s` connect) and returned a neutral `status: "deterministic_extractor_active"` message when optional local Ollama is unreachable instead of reporting raw connection errors.
- **`backend/app/routers/system_health.py` (`GET /api/admin/system-health`):**
  - Preserved the 10 monitored component entries expected by existing API contract tests.
  - Component `ollama`: Reports `"Optional Local Ollama Service"` as `"NOT CONFIGURED"` (`last_error: null`, `fallback: "Deterministic Extractor Active"`) when disabled or offline locally, using a bounded `0.5s` timeout.
  - Component `ai_model`: Reports `"Medicine Extraction (Deterministic Extractor Active)"` as `"CONNECTED AND VERIFIED"` when deterministic extraction is operational and optional Ollama is offline/uninstalled.
  - Component `speech_to_text`: Exposes explicit readiness details for primary `sarvam_stt_ready` / `sarvam_stt_model`, fallback `faster_whisper_fallback_ready` / `fallback_ready`, and translation `translation_provider: "sarvam"` / `translation_model: "mayura:v1"` / `translation_ready`.

---

## 5. Owner Settings Fix (`HTTP 403` Elimination)

- **`frontend/src/pages/SettingsPage.tsx`:**
  - Guarded `/api/transcription/status` query with `enabled: !isOwner && hasPermission('live_call:use')`.
  - Replaced the live STT/microphone runtime status card with an **Organization & Supervisory Governance** card when signed in as `owner`, explicitly displaying `"Restricted for Owner Role"` and links to `/administration`, `/branches`, and `/system-health` without exposing mic or live call controls.
  - Preserved full STT/Ollama/Extractor status display for `pharmacist` and `branch_manager`.
  - Backend RBAC (`GET /api/transcription/status` still returning `403` for `owner`) remains strictly unchanged.

---

## 6. Medicine Extraction Boundary Fix

- **`backend/app/services/ai_extraction_service.py`:**
  - Added `_slice_clause_window(text, start_idx, next_match_start, max_len)` truncating attribute lookahead at clause boundaries (`,`, `.`, `;`, `!`, `?`, `\n`, `and`, `or`, `also`, `then`, `plus`, `appuram`, `apram`) as well as the start offset of the next detected medicine (`_next_boundary_after()`).
  - Resolved the bleed bug verified in Audit Issue #7: `"Enakku Dolo 650 2 strips venum, Pan D 5 capsules irukka? Price evlo?"` now assigns `quantity="2 strips"`, `dosage_form=None` to `Dolo 650` and `quantity="5 capsules"`, `dosage_form="capsule"` cleanly to `Pan D`.

---

## 7. WebSocket UI State Changes

- **`frontend/src/pages/LiveCallDeskPage.tsx`:**
  - Expanded `wsStatus` to include `'idle' | 'connecting' | 'listening' | 'processing' | 'reconnecting' | 'error'`.
  - Added `reconnectInfo` state handling `{ type: 'status', state: 'reconnecting', attempt, max_attempts }`.
  - Added `wsExpectedCloseRef` to distinguish clean user/app closes (`Stop Mic Immediately`, unmount, `stopped` frame) from unexpected WebSocket disconnects; unexpected disconnects transition to `error`, display a clear alert banner, stop local capture, and preserve captured transcript segments.
  - Rendered semantic WS connection status badge in the Live Transcription header.

---

## 8. Files Modified in Stage 2

- `backend/requirements.txt`
- `backend/app/core/config.py`
- `backend/app/routers/system_health.py`
- `backend/app/services/ai_extraction_service.py`
- `backend/app/services/transcription/sarvam_translation_service.py`
- `.env.example`
- `render.yaml`
- `frontend/src/pages/SettingsPage.tsx`
- `frontend/src/pages/LiveCallDeskPage.tsx`
- `tests/test_multilingual_translation.py`
- `frontend/e2e/app.spec.ts`
- `frontend/e2e/audio-pipeline.spec.ts`
- `docs/stabilization/STAGE_2_STABILITY_REPORT.md` (created)

*(Plus preserved pre-existing local edits in `backend/app/routers/transcription.py`, `backend/app/services/transcription/faster_whisper_provider.py`, and `frontend/src/services/api.ts`.)*

---

## 9. Verification & Baseline Comparison

| Check | Stage 1 Baseline | Stage 2 Final Result |
|---|---|---|
| FastAPI startup + health smoke check | Verified (`200 OK`) | **`STARTUP_SMOKE_OK`** (`200 OK`, `database_connected: true`) |
| Missing `sarvamai` graceful handling | Untested | **`GRACEFUL_OPTIONAL_SARVAMAI_OK`** (startup succeeds; returns `translation_status="failed"`) |
| `pip check` | Not run | **`No broken requirements found.`** |
| Backend `pytest` (offline suites) | `42 passed` | **`43 passed`** in `20.85s` (+new extraction boundary, config resolution & health tests) |
| `ruff check` on `backend/app` + modified test | `0` errors in `backend/app` | **`All checks passed!`** (`0` errors on `backend/app` + `tests/test_multilingual_translation.py`; `11` pre-existing import/typing warnings in untouched `alembic/versions/` and older `tests/*.py` scripts) |
| Frontend `node --test tests/pcm-resampler.test.mjs` | `5 passed` | **`5 passed`** |
| Frontend `npm run typecheck` (`tsc --noEmit`) | `0` errors | **`0` errors** |
| Frontend `npm run lint` (`eslint .`) | `0` errors, `2` warnings | **`0` errors**, `2` pre-existing `react-refresh/only-export-components` warnings (`ui.tsx`, `AuthContext.tsx`) |
| Frontend `npm run build` (`vite build`) | Not run in Stage 1 | **Passed** (`1667` modules transformed, `6.50s`) |
| Playwright E2E (`npx playwright test --reporter=list`) | Not run in Stage 1 | **`11 passed`** (`28.0s`), including Owner `/settings` (`0` HTTP 403, `0` console errors) & WS `reconnecting` / unexpected-disconnect state test |

---

## 10. Remaining Issues (Queued for Approved Later Stages)

1. **Stage 3 (Mid-Stream Sarvam-to-Faster-Whisper Failover):** Startup fallback works today, but mid-call Sarvam disconnections/upstream errors still need bounded RAM transition into Faster-Whisper batch mode without losing captured tail audio or duplicating segments.
2. **Stage 4 (Horizontal Top Navigation & Dashboard Simplification):** `AppLayout.tsx` still uses the 256px left vertical sidebar and the three dashboards await decluttering and `missed_calls` / notification surfacing.
3. **Pre-existing Lint Noise:** `11` import-sorting/upgrade style warnings remain in untouched Alembic migration scripts and helper scripts under `tests/`, plus `2` `react-refresh/only-export-components` warnings in `ui.tsx` and `AuthContext.tsx`.

---

**STOPPED AT STAGE 2.** Ready for review and explicit approval before starting **Stage 3 (Sarvam-to-Faster-Whisper Mid-Stream Failover & Translation Reliability)** or **Stage 4 (Horizontal Top Navigation & Simplified Dashboards)**.
