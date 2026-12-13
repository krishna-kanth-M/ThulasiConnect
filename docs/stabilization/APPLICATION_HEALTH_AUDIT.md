# ThulasiConnect — Complete Application Health Audit (Stage 1)

**Date:** 2026-12-11  
**Branch:** `main` (HEAD: `2027f29 feat: add multilingual transcription and English translation` + 6 locally modified uncommitted files)  
**Scope:** Full-stack audit of backend startup, dependencies, PostgreSQL schema/data, 3-role RBAC/auth, Sarvam + Faster-Whisper failover, Sarvam Mayura v1 translation, medicine extraction, frontend layout/dashboards, and test baselines before making any stabilization or redesign edits.

---

## 1. Current Baseline Snapshot (Verified Directly)

### 1.1 PostgreSQL & Alembic Status
- **Database:** `thulasiconnect_dev` (PostgreSQL 16 on `127.0.0.1:5432`)
- **Alembic revision:** `c7d9e3f4a1b2 (head)` — clean, synchronized
- **Live table row counts preserved:**
  - `users`: 8
  - `branches`: 3
  - `calls`: 63
  - `call_transcripts`: 25
  - `transcript_segments`: 25
  - `medicine_requests`: 26
  - `follow_ups`: 25
  - `escalations`: 60

### 1.2 Live 3-Role API Endpoint Matrix (`TestClient`)
- `GET /api/health` → `200 OK` (`database_connected: true`, `audio_storage_enabled: false`, `scheduler.running: true`)
- `pharmacist`: `auth/me` `200`, `dashboard/overview` `200`, `calls` `200`, `customers` `200`, `requests` `200`, `followups` `200`, `notifications/unread-count` `200`, `transcription/status` `200`, `performance/employees` `200`, `reports` `403`, `admin/system-health` `403`.
- `branch_manager`: same + `reports` `200`, `admin/system-health` `403`.
- `owner`: `auth/me` `200`, `dashboard/overview` `200`, `calls` `200`, `customers` `200`, `requests` `200`, `followups` `200`, `notifications/unread-count` `200`, `performance/employees` `200`, `reports` `200`, `admin/system-health` `200`, **`transcription/status` `403` (see Finding #4)**.

### 1.3 Quality Check Baseline
- **Backend `pytest` (offline suites):** `42 passed` (`test_multilingual_translation.py`, `test_priority1_auth_rbac.py`, `test_priority3_audio_input.py`, `test_sarvam_contract.py`, `test_transcription_providers.py`, `test_backend_api.py`).
- **`ruff check backend tests`:** `11` lint/import-sort issues (`I001`, `UP035`, `UP007`) across `alembic/versions/` and `tests/` (`0` errors in `backend/app/`).
- **Frontend AudioWorklet unit tests (`node --test tests/pcm-resampler.test.mjs`):** `5 passed`.
- **Frontend `tsc --noEmit`:** `0 errors`.
- **Frontend `eslint .`:** `0 errors`, `2` pre-existing `react-refresh/only-export-components` warnings (`ui.tsx`, `AuthContext.tsx`).

---

## 2. Prioritized Issues Identified

### Issue 1 — Missing `sarvamai` Dependency in `backend/requirements.txt` (Container Startup Crash)
- **Severity:** CRITICAL
- **Root Cause:** Commit `2027f29` introduced `from sarvamai import AsyncSarvamAI` at module import time in `sarvam_translation_service.py`, which is imported by `backend/app/routers/transcription.py` on startup (`main.py`). However, `sarvamai` was only installed manually in the local `.venv` and was never added to `backend/requirements.txt` (or `ai-services/requirements.txt`).
- **Affected Files:**
  - `backend/requirements.txt`
  - `backend/app/services/transcription/sarvam_translation_service.py` (line 22)
  - `deployment/Dockerfile.backend`
- **Recommended Solution:** Add `sarvamai>=0.1.50,<1.0.0` (verified local version) to `backend/requirements.txt` and ensure translation imports handle clean errors without risking startup failure.
- **Dependencies:** None (Stage 2).
- **Testing Required:** Fresh import check / verify requirements completeness against all backend imports and run full `pytest`.

---

### Issue 2 — Sarvam-to-Faster-Whisper Failover Only Works at Startup, Not Mid-Stream
- **Severity:** HIGH
- **Root Cause:** In `backend/app/routers/transcription.py` (`websocket_live_transcription`), `try: await sarvam_session.start()` catches `TranscriptionProviderError` and falls back to `provider_override = "faster_whisper"` only during initial handshake (lines 382–430). Once `sarvam_session` connects, the handler enters an isolated `while True:` loop (`lines 431–531`) and returns when finished. If Sarvam fails mid-call (upstream disconnect exceeding `sarvam_reconnect_max_attempts`, upstream `error` event, rate limit, or revoked/failing auth):
  1. `SarvamRealtimeSession._run_lifecycle()` emits `{"type": "error"}` and `{"type": "status", "state": "error"}` and exits (`_session_end_event.set()`).
  2. The WebSocket receive loop keeps accepting PCM frames and pushing them into `sarvam_session._send_queue` of a dead runner without switching to Faster-Whisper or stopping cleanly.
  3. Unconfirmed recent PCM frames queued after the last finalized transcript are not handed over to Faster-Whisper.
- **Affected Files:**
  - `backend/app/routers/transcription.py` (lines 382–640)
  - `backend/app/services/transcription/sarvam_client.py` (lines 389–463, 671–776)
  - `backend/app/services/transcription/faster_whisper_provider.py`
  - `frontend/src/pages/LiveCallDeskPage.tsx` (WS status/fallback state handling)
- **Recommended Solution:**
  - Introduce a unified live session controller inside `/api/ws/transcription/live` that maintains a bounded, short-lived RAM ring buffer of unfinalized PCM bytes alongside `sequence_index` continuity (`segment_counter` shared across primary & fallback) and tracks `active_provider`.
  - When Sarvam exhausts bounded reconnects or emits a non-recoverable upstream error mid-stream while `TRANSCRIPTION_FALLBACK_ENABLED=true`:
    1. Cleanly close the failed `SarvamRealtimeSession`.
    2. Emit a structured `provider_warning` (`primary_provider="sarvam"`, `active_provider="faster_whisper"`, `supports_streaming=false`, explicit notice of batch delay) + `status: "listening"` (no silent drops, no duplicate segments).
    3. Seed the bounded in-memory Faster-Whisper chunk loop with the short unfinalized RAM audio tail (`<= MAX_BUFFER_BYTES`), run Faster-Whisper 4s chunked batch transcription (`supports_streaming=false` clearly communicated), and keep the call running smoothly until employee clicks Stop.
    4. Do NOT oscillate back to Sarvam mid-call (hysteresis: stay on Faster-Whisper for the remainder of the active call to preserve ordering and prevent duplicates).
- **Dependencies:** Stage 2 stabilization first, then Stage 3 failover implementation.
- **Testing Required:** Mocked mid-stream Sarvam drop/auth-failure/upstream-error tests verifying bounded RAM transition to Faster-Whisper, segment sequence ordering, zero duplicates, explicit `provider_warning`, and no infinite reconnect loops.

---

### Issue 3 — Uncommitted Local Fixes, Config/Env Drift & Windows Local Startup Fragility
- **Severity:** HIGH
- **Root Cause:**
  1. Six files are currently modified locally outside Git (`transcription.py`, `ai_extraction_service.py`, `faster_whisper_provider.py`, `LiveCallDeskPage.tsx`, `api.ts`, `test_multilingual_translation.py`), and `.env` has `TRANSCRIPTION_PROVIDER=sarvam` + `TRANSCRIPTION_FALLBACK_ENABLED=true`, whereas `backend/app/core/config.py` defaults to `transcription_provider = "faster_whisper"` and `transcription_fallback_enabled = False`, `.env.example` omits `TRANSCRIPTION_PROVIDER` / `TRANSCRIPTION_FALLBACK_ENABLED`, and `render.yaml` omits Sarvam env declarations.
  2. When running locally via background shells on Windows, `scripts/start-postgres.ps1` (`pg_ctl start`) terminates when its non-persistent shell exits unless started via persistent console (`start_thulasiconnect.bat`) or daemon process, leaving the backend/frontend unable to connect on subsequent runs without restarting PostgreSQL, Uvicorn, and Vite.
  3. Because Ollama (`http://127.0.0.1:11434`) is not installed/running locally, `check_ollama_health()` in `ai_extraction_service.py` blocks `/api/transcription/status` for up to `0.8s` connect timeout on every Live Call Desk visit, and `system_health.py` flags `ollama` / `ai_model` as `CONFIGURED BUT DISCONNECTED` (`timed out` / connection refused).
- **Affected Files:**
  - `backend/app/core/config.py` (lines 61–62)
  - `.env.example`, `render.yaml`
  - `backend/app/services/ai_extraction_service.py`
  - `backend/app/routers/system_health.py` (lines 120–225)
- **Recommended Solution:**
  - Align `.env.example` and `config.py` defaults (`transcription_provider = "sarvam"`, `transcription_fallback_enabled = True` when configured safely, keeping production guard strict in `validate_production_security` and preserving explicit test overrides).
  - Update `system_health.py` to clearly surface Sarvam STT readiness, Faster-Whisper fallback readiness, Sarvam Mayura v1 translation readiness, and treat absent local Ollama cleanly as `"Deterministic Extractor Active"` rather than alarming disconnect errors when `ollama_base_url` is unreachable locally.
- **Dependencies:** Stage 2 stabilization.
- **Testing Required:** Config validation tests (`test_sarvam_contract.py`, `test_transcription_providers.py`, `test_priority1_auth_rbac.py`), `system-health` endpoint test.

---

### Issue 4 — Owner Role Triggers `HTTP 403` When Visiting `/settings` (`SettingsPage.tsx`)
- **Severity:** HIGH
- **Root Cause:** `SettingsPage.tsx` (lines 16–19) unconditionally runs `useQuery` against `GET /api/transcription/status`, even when the logged-in user is **Owner**. However, `backend/app/routers/transcription.py` (lines 55–63) protects `/api/transcription/status` with `require_permissions("live_call:use")` and explicitly returns `HTTP 403` for `owner`.
- **Affected Files:**
  - `frontend/src/pages/SettingsPage.tsx` (lines 16–19, 93–149)
- **Recommended Solution:** Guard the `/api/transcription/status` query with `enabled: !hasRole('owner') && hasPermission('live_call:use')`, and render clean Account/Governance/Organization-Status summary UI for `owner` without exposing live microphone/transcription status cards or triggering `403` console/network errors.
- **Dependencies:** Stage 2 bug fix (critical before Stage 4 exposes `Settings` in Owner's primary top nav).
- **Testing Required:** Playwright E2E test verifying `owner` visits `/settings` with `0` failed network responses (`403`) and `0` console errors.

---

### Issue 5 — Legacy Vertical Left Sidebar & Navigation Clutter (`AppLayout.tsx`)
- **Severity:** HIGH (Major UI Objective — Phase 4)
- **Root Cause:** `AppLayout.tsx` renders a permanent `256px` dark left sidebar (`<aside className="hidden w-64 ...">`) containing 13 items (`Overview`, `Live Call Desk`, `Calls`, `Customers`, `Medicine Requests`, `Follow-ups`, `Employees`, `Branches`, `Reports`, `Notifications`, `Administration`, `System Health`, `Settings`) while duplicating branch info, profile, start call CTA, and notifications in the top header.
- **Affected Files:**
  - `frontend/src/layouts/AppLayout.tsx`
  - `frontend/e2e/app.spec.ts`, `frontend/e2e/priority3-mic.spec.ts`, `frontend/e2e/audio-pipeline.spec.ts` (update nav selectors if link labels/structure change cleanly)
- **Recommended Solution:** Replace `AppLayout.tsx` completely with the approved two-band horizontal layout:
  1. **Top Header:** Logo + `ThulasiConnect` on left; current branch pill, notification bell + unread badge, user name + role + profile dropdown (Account/Settings & Logout) on right.
  2. **Horizontal Navigation Bar:** Single compact left-to-right navigation row directly below header with strict role filtering:
     - **Pharmacist:** `Dashboard`, `Live Calls`, `Customers`, `Medicine Requests`, `Follow-ups`
     - **Branch Manager:** `Dashboard`, `Live Calls`, `Customers`, `Medicine Requests`, `Follow-ups`, `Employees`, `Reports`
     - **Owner:** `Dashboard`, `Customers`, `Medicine Requests`, `Follow-ups`, `Employees`, `Reports`, `Settings` (Owner NEVER sees `Live Calls`, mic controls, or live transcription)
  3. Keep all secondary routes (`/calls`, `/calls/:id`, `/branches`, `/notifications`, `/administration`, `/system-health`, `/settings`) functional via in-page links/cards/profile dropdown, and make mobile navigation a clean responsive dropdown/drawer with zero permanent sidebar at any breakpoint.
- **Dependencies:** Stage 4 implementation.
- **Testing Required:** Playwright desktop, tablet, and mobile responsive navigation tests across all 3 roles.

---

### Issue 6 — Overloaded & Inconsistent Role Dashboards (`PharmacistDashboard`, `BranchManagerDashboard`, `OwnerDashboard`)
- **Severity:** MEDIUM
- **Root Cause:**
  - `OwnerDashboard.tsx` (`374` lines) renders 9 KPI `StatCard`s and multiple stacked sections with repetitive links (`Branches`, `Reports`, `Administration`, `System Health`, `Audit Logs`), while `missed_calls` computed by `/api/dashboard/overview` is omitted from all 3 dashboards.
  - `PharmacistDashboard.tsx` does not surface recent notifications cleanly and lacks missed-call visibility.
  - Palette tokens diverge across pages (`#17365D` / `#2F6BBA` / `#F6F8FB` in dashboards & layout vs `#112D4E` / `#3F72AF` / `#F9F7F7` / `#DBE2EF` in `CallsPage`, `RequestsPage`, `LiveCallDeskPage`).
- **Affected Files:**
  - `frontend/src/components/dashboard/PharmacistDashboard.tsx`
  - `frontend/src/components/dashboard/BranchManagerDashboard.tsx`
  - `frontend/src/components/dashboard/OwnerDashboard.tsx`
  - `frontend/src/components/dashboard/DashboardShared.tsx`
  - `frontend/src/pages/DashboardPage.tsx`
- **Recommended Solution:** Streamline all 3 dashboards around clean `#112D4E` / `#3F72AF` / `#F9F7F7` / `#FFFFFF` / `#DBE2EF` design tokens, eliminate duplicate KPIs/cards, surface `Missed Calls` + operational alerts/notifications cleanly, and keep Owner strictly scoped to saved supervisory records.
- **Dependencies:** Stage 4.
- **Testing Required:** Playwright dashboard verification per role + TypeScript + ESLint + Vite production build.

---

### Issue 7 — Medicine Extraction Lookahead Bleeding & Missing `reconnecting` WebSocket UI State
- **Severity:** MEDIUM
- **Root Cause:**
  1. In `backend/app/services/ai_extraction_service.py` (line 305), `window = text[match.end() : match.end() + 48]` searches up to 48 characters ahead without stopping at punctuation/comma boundaries or the next medicine name, causing `"Enakku Dolo 650 2 strips venum, Pan D 5 capsules"` to infer `dosage_form="capsule"` on `Dolo 650`.
  2. In `frontend/src/pages/LiveCallDeskPage.tsx`, `wsStatus` union only has `'idle' | 'connecting' | 'listening' | 'processing' | 'error'` — upstream `status="reconnecting"` events from Sarvam map silently to `'listening'`, and there is no prominent banner distinguishing **Sarvam Saaras v4 (Realtime)** vs **Faster-Whisper (Fallback Active — Delayed Batch Mode)** vs **Reconnecting**.
  3. When a mid-stream Sarvam WebSocket close happens unexpectedly, `LiveCallDeskPage.tsx` does not clearly distinguish clean stop vs unexpected disconnect/error recovery.
- **Affected Files:**
  - `backend/app/services/ai_extraction_service.py` (lines 297–347)
  - `frontend/src/pages/LiveCallDeskPage.tsx`
- **Recommended Solution:**
  - Bound `window` in `_heuristic_extract` at `,`/`;`/`.`/`and` boundaries so attributes of medicine B never bleed onto medicine A.
  - Extend `wsStatus` in `LiveCallDeskPage.tsx` with `'reconnecting'`, display clear provider badges (`Sarvam Active` / `Faster-Whisper Fallback` / `Reconnecting`), preserve captured segments across fallback, and surface clear retry/disconnect alerts.
- **Dependencies:** Stage 2 & Stage 3.
- **Testing Required:** Targeted unit test for multi-medicine extraction boundaries + mocked WS fallback/reconnecting UI Playwright test.

---

### Issue 8 — Linter / Test Hygiene (`ruff` Style Warnings & ESLint Warnings)
- **Severity:** LOW
- **Root Cause:**
  - `ruff check backend tests` reports 11 auto-fixable style warnings (`I001`, `UP035`, `UP007`) in Alembic migrations and test scripts (`alembic/versions/`, `tests/`).
  - `eslint .` reports 2 `react-refresh/only-export-components` warnings (`ui.tsx` exporting `useToast`/`inputClass`, `AuthContext.tsx` exporting `useAuth`).
- **Affected Files:** `tests/*.py`, `backend/alembic/versions/*.py`, `frontend/src/components/ui.tsx`, `frontend/src/features/authentication/AuthContext.tsx`.
- **Recommended Solution:** Run `ruff check --fix` on touched/test files and optionally move non-component exports cleanly if refactoring shared UI helpers during Stage 4 so `ruff` and `eslint` pass cleanly with zero warnings.
- **Dependencies:** Stage 5 regression pass.

---

## 3. Verification Status Summary Across Features

| Feature Area | Current Condition | Notes |
|---|---|---|
| Login, JWT Auth, 3-Role RBAC, Rate Limiting | **Working** | All 8 tests in `test_priority1_auth_rbac.py` pass; Owner/legacy guards intact |
| PostgreSQL 16 + Alembic Migrations | **Working** | `c7d9e3f4a1b2 (head)`; zero corrupt rows or destructive drift |
| Microphone Selection & AudioWorklet PCM (`16 kHz linear16`) | **Working** | `pcm-resampler.test.mjs` (`5/5`) passes; offline Test Microphone mode verified |
| Sarvam Realtime STT (`saaras:v4`) | **Working when reachable; vulnerable mid-stream** | Works end-to-end when API is reachable; fails to fall back if outage hits mid-stream; `sarvamai` missing from `backend/requirements.txt` |
| Faster-Whisper Local Fallback | **Works at startup only; `base` CPU batching** | Now normalizes `ta-IN`/`en-IN`; needs mid-stream WS transition + bounded RAM buffer |
| English Translation (`mayura:v1`) | **Working (optional default-off locally)** | Non-blocking async queue, retry & `Outdated` regeneration verified |
| Deterministic Medicine Extraction | **Working with minor lookahead bug** | Extracts Tamil/English/Tanglish; needs clause-boundary limit (`window` bleed fix) |
| Customers, Calls, Requests, Follow-ups, Escalations, Notifications, Reports | **Working** | All backend APIs return `200`/`403` per RBAC |
| Settings Page (`/settings`) | **Broken for Owner (`403` network error)** | Unconditional `/api/transcription/status` fetch fails for `owner` |
| Navigation & Dashboards UI | **Needs Redesign (Phase 4)** | Vertical 13-item left sidebar + overloaded dashboards pending Stage 4 |

---

## 4. Proposed Next Stage (Awaiting Review & Approval)

**STOPPED AT STAGE 1.**  
Upon your approval to proceed to **Stage 2 (Core Stability, Dependencies, Extraction, Owner `/settings` 403 Fix & Baseline Alignment)** and subsequently **Stage 3 (Mid-Stream Sarvam-to-Faster-Whisper Failover)** and **Stage 4 (Horizontal Top Navigation & Simplified Dashboards)**, work will proceed stage-by-stage with regression verification after each stage.
