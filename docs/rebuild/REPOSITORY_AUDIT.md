# ThulasiConnect — Complete Repository Audit

**Audit Date:** December 7, 2026  
**Scope:** Complete read-only inspection of the ThulasiConnect codebase, PostgreSQL 16 schema & local row counts (`thulasiconnect_dev`), dependencies, AI/speech modules, integrations, security controls, tests, and deployment manifests.  
**Audit Purpose:** Pre-rebuild baseline prior to rebuilding ThulasiConnect around **Sarvam AI** speech-to-text, **three user roles**, and **no ShopAid integration**.

---

## 1. High-Level Repository Layout

| Area | Path | Purpose & Current State |
|---|---|---|
| **Frontend App** | [frontend/](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/) | React 19 + TypeScript + Vite 6 + Tailwind CSS v4 SPA (`16` active/legacy pages + layout + auth + UI primitives). |
| **Backend API** | [backend/](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/) | FastAPI + Python 3.13 + SQLAlchemy 2.0 + Alembic migrations (`13` routers, `50` routes, `5` model modules, `6` service modules + `transcription/` package). |
| **AI Services** | [ai-services/](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/ai-services/) | Holds `ai-services/requirements.txt` (Faster-Whisper + NumPy + HTTPX) and local gitignored model cache directory (`ai-services/models/`). |
| **Database Migrations** | [backend/alembic/](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/alembic/) | Two migrations: `cc32ff675d54_initial_schema.py` (all 26 app tables) and `9f4a2b8c1d7e_add_performance_indexes.py` (3 composite/FK indexes). |
| **Deployment** | [deployment/](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/deployment/), [render.yaml](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/render.yaml), [vercel.json](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/vercel.json), [.github/workflows/deploy.yml](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/.github/workflows/deploy.yml) | Docker image for Render Free, `docker-compose.prod.yml`, Vercel SPA rewrites, and a GitHub Pages workflow. |
| **Tests** | [tests/](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/tests/), [frontend/e2e/](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/e2e/) | Backend API/provider pytest suites (`17` tests), standalone mic/WAV transcription scripts, and Playwright E2E spec (`app.spec.ts`). |
| **Scripts** | [scripts/](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/scripts/), [start_thulasiconnect.bat](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/start_thulasiconnect.bat), [stop_thulasiconnect.bat](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/stop_thulasiconnect.bat) | Local Windows PowerShell & `.bat` launchers for portable PostgreSQL 16, Uvicorn, Vite, env checks, and simulation/diagram scripts. |
| **Documentation** | [docs/](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/) & root `THULASICONNECT_*.md` | Extensive historical discovery, redesign, architecture, local deployment, and performance optimization docs. |
| **Leftover Test Artifacts** | `.playwright-mcp/`, `frontend/test-results/` | Captured Playwright logs, snapshots, and screenshots left inside the workspace. |

---

## 2. Frontend Audit

### 2.1 Architecture, Routing & Navigation
- **Entry & Routing:** [frontend/src/App.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/App.tsx) wraps the app in `QueryClientProvider`, `ToastProvider`, `AuthProvider`, and `BrowserRouter`. `LoginPage` is eagerly loaded; `AppLayout` and all `14` routed pages are lazy-loaded via `React.lazy()`. `/zones` redirects cleanly to `/branches` (`{/* Decommissioned /zones route redirects cleanly to /branches */}`).
- **Navigation Shell:** [frontend/src/layouts/AppLayout.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/layouts/AppLayout.tsx) renders an `11`-link permission-filtered sidebar (`Overview`, `Calls`, `Customers`, `Medicine Requests`, `Follow-ups`, `Employees`, `Branches`, `Reports`, `Notifications`, `Administration`, `Settings`), a header CTA (`Start Live Call` gated on `live_call:use`), and a background notification counter polling `/api/notifications/unread-count` every `60s`.
- **Styling & UI Library:** Tailwind CSS v4 (`@tailwindcss/vite`) with `clsx` and `lucide-react`. Reusable UI components live in [frontend/src/components/ui.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/components/ui.tsx) (`Button`, `Card`, `Badge`, `StatCard`, `Modal`, `LoadingState`, `ErrorBanner`, `ToastProvider`). Notably, `shadcn`, `class-variance-authority`, and `tailwind-merge` are installed in `package.json` but never imported.

### 2.2 Authentication & Role-Based UI
- [frontend/src/features/authentication/AuthContext.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/features/authentication/AuthContext.tsx) manages JWT session bootstrap via `/api/auth/me`, `login`, `logout`, `hasPermission`, and `hasRole`.
- [frontend/src/pages/LoginPage.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/pages/LoginPage.tsx) includes a email/password sign-in form, password-reset request/confirm flows (displaying `dev_reset_token` when returned in development mode), and 4 quick-select email buttons (`pharmacist.rspuram@thulasipharmacy.local`, `manager.rspuram@thulasipharmacy.local`, `owner@thulasipharmacy.local`, `admin@thulasipharmacy.local`).
- **Role Adaptation:** Pages adapt labels and sections dynamically via `hasPermission(...)` / `user.primary_role` (`DashboardPage`, `FollowUpsPage`, `CallsPage`, `BranchesPage`, `AdministrationPage`, `SystemHealthPage`).

### 2.3 Audio Capture & WebSocket Implementation
- Implemented directly inside the `1,174`-line [frontend/src/pages/LiveCallDeskPage.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/pages/LiveCallDeskPage.tsx):
  - Requests microphone access with `navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })`.
  - Connects to `/api/ws/transcription/live?token=<JWT>&language=...&sample_rate=16000&speaker_label=...`.
  - Uses **`AudioContext.createScriptProcessor(4096, 1, 1)`** (deprecated Web Audio API node on the main UI thread) plus a manual nearest-neighbor `downsampleTo16kInt16` helper to send raw binary `Int16Array` PCM frames.
  - Sends zero audio files to disk (`<audio>` count is zero) and disposes `MediaStream` / `AudioContext` on stop/unmount.

### 2.4 Unused, Legacy, & Duplicate Frontend Files
1. **Orphan Route File:** [frontend/src/pages/ZonesPage.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/pages/ZonesPage.tsx) (`277` lines) — unreferenced anywhere in routing after Zonal Manager decommissioning.
2. **Legacy Backup Files (`4` `.bak` files):** `AuthContext.tsx.bak`, `LoginPage.tsx.bak`, `api.ts.bak`, `mockData.ts.bak` sitting alongside active source files.
3. **Oversized Mock Fallback Bundle:** [frontend/src/services/mockData.ts](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/services/mockData.ts) (`1,636` lines) is statically imported at line 1 of [api.ts](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/services/api.ts), though disabled unless `VITE_ENABLE_DEV_MOCK_FALLBACK === 'true'` in non-prod builds.
4. **Monolithic Page Component:** `LiveCallDeskPage.tsx` (`1,174` lines) mixes 7 concerns (call registration, customer autocomplete, WebAudio mic capture, WebSocket client, transcript editing, Ollama extraction trigger, ShopAid CSV catalog search, request/follow-up creation).
5. **Stale E2E Assertions:** [frontend/e2e/app.spec.ts](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/e2e/app.spec.ts) still asserts `'2. Live Transcription (Faster-Whisper CPU INT8)'`, `'Customer Requests'` nav link, and `zonal_manager` UI login.

---

## 3. Backend Audit

### 3.1 FastAPI Structure & Endpoint Surface
[backend/app/main.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/main.py) initializes lifespan startup (seeding roles, permissions, call outcomes, ShopAid/telephony configs, and starting `escalation_scheduler`), registers `GZipMiddleware(minimum_size=500)` and `CORSMiddleware`, and mounts **13 routers (`49` HTTP routes + `1` WebSocket route = `50` total endpoints)**:

| Router Module | Route Count | Domain |
|---|---|---|
| [main.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/main.py) | 1 | `GET /api/health` |
| [auth.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/auth.py) | 6 | Login, logout (`RevokedToken`), `/me`, change password, password reset request/confirm |
| [users.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/users.py) | 6 | User CRUD, role list, permission matrix CRUD |
| [organization.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/organization.py) | 7 | Zones CRUD (`legacy`), Branches CRUD, Employees list |
| [customers.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/customers.py) | 3 | Branch-scoped customer list/create/update |
| [calls.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/calls.py) | 6 | Call outcomes, Call list/create/detail/update, transcript + speaker/segment persistence |
| [transcription.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/transcription.py) | 3 | `GET /api/transcription/status`, `POST /api/transcription/extract`, `WS /api/ws/transcription/live` |
| [requests.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/requests.py) | 4 | Medicine request list/create/detail/update with multi-item upsert + `RequestStatusHistory` |
| [followups.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/followups.py) | 8 | Follow-ups CRUD, manual escalation run, Escalations list/resolve, Escalation SLA policy read/update |
| [dashboard.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/dashboard.py) | 3 | `/api/dashboard/overview`, `/api/performance/employees`, `/api/performance/branches` |
| [notifications.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/notifications.py) | 4 | User notifications list, unread count, mark read, mark all read |
| [reports.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/reports.py) | 2 | Parameterized JSON reports & CSV export |
| [integrations.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/integrations.py) | 5 | Integration status list/update, ShopAid CSV import & catalog search, Audit log viewer |
| [system_health.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/system_health.py) | 1 | `GET /api/admin/system-health` live infrastructure diagnostics |

### 3.2 Authentication, RBAC & Business Workflows
- **Auth & Security Helpers:** [security.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/core/security.py) uses Argon2id (`PasswordHasher(time_cost=2, memory_cost=65536, parallelism=2)`), HS256 JWT tokens with UUID `jti`, and `secrets.token_urlsafe(32)` reset tokens (stored SHA-256 hashed in `password_reset_tokens`).
- **RBAC:** [rbac.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/core/rbac.py) defines **53 permissions** and **5 DB roles** (`pharmacist`, `branch_manager`, `zonal_manager` [documented as decommissioned yet still resolved to `"zone"` scope in `resolve_auth_context`], `owner`, `system_admin`) supporting hierarchical scope enforcement (`org` / `zone` / `branch` / `self`).
- **Background Scheduler:** [scheduler.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/scheduler.py) runs an `asyncio` loop (15s initial delay, 60s interval) executing `evaluate_overdue_followups_and_escalations` inside a thread with PostgreSQL session advisory lock `pg_try_advisory_lock(84251293)`.
- **Escalations & Notifications:** [escalation_service.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/escalation_service.py) marks overdue follow-ups, generates employee reminders, escalates to Level 1 (`branch_manager`, default 60 min) and Level 2 (`owner`, default 1440 min), creates system-admin config warnings if no recipient exists, and deduplicates notifications using `Notification.dedup_key`. External Email/SMS/WhatsApp channels are **disconnected** stubs; only in-app notifications are functional.

---

## 4. AI & Speech Processing Audit

| Component | Location | Status & Behavior |
|---|---|---|
| **Provider Orchestrator** | [backend/app/services/transcription/service.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/transcription/service.py) + backward-compat [transcription_service.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/transcription_service.py) | Registry supporting `faster_whisper` and `indiaspeaks`; normalizes outputs via `TranscriptNormalizer`; enforces non-silent fallback (`transcription_fallback_enabled` defaults `False`). |
| **Faster-Whisper Adapter** | [faster_whisper_provider.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/transcription/faster_whisper_provider.py) | Active working local CPU INT8 engine (`whisper_model_size=base`, Silero VAD via `onnxruntime`, NumPy resampling, RMS `< 0.002` silence skip). Works offline, but pulls heavy runtime libraries (`faster-whisper`, `ctranslate2`, `onnxruntime`, `libgomp1`). |
| **IndiaSpeaksAI Placeholder** | [indiaspeaks_provider.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/transcription/indiaspeaks_provider.py) | Explicit stub throwing `TranscriptionProviderNotConfiguredError`; never had official API docs or credentials supplied. |
| **Medicine Extraction LLM** | [ai_extraction_service.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/ai_extraction_service.py) | Calls local Ollama HTTP API (`qwen2.5:1.5b`) when `OLLAMA_BASE_URL` is configured (and not localhost in production), falling back cleanly to `_heuristic_extract` regex parser (`English` + basic Tanglish keywords `irukka`/`evlo`). |
| **Language Detection** | [faster_whisper_provider.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/transcription/faster_whisper_provider.py) + WS protocol | Relies on Whisper `info.language` (`auto`, `en`, `ta`) and user dropdown selection. |
| **Speaker Identification** | `Speaker` model + `LiveCallDeskPage.tsx` dropdown | **No automatic diarization exists.** Reported explicitly as `"not_verified_single_channel"`; staff manually choose `Unknown speaker`, `Speaker 1`, or `Speaker 2`. |
| **Standalone Audio Scripts** | [tests/test_transcription.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/tests/test_transcription.py), [tests/test_live_microphone.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/tests/test_live_microphone.py), [tests/record_sample.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/tests/record_sample.py) | Local test scripts using `faster_whisper`, `numpy`, and `sounddevice` (not listed in requirements files) plus `tests/sample.wav` (note `.gitignore` lists `*.wav`). |

---

## 5. Database Audit (Schema & Local PostgreSQL State)

Inspected read-only against local `thulasiconnect_dev` (PostgreSQL 16, revision `9f4a2b8c1d7e`):

### 5.1 Table Inventory & Row Counts (`27` tables total)

| Table | Rows | Domain | Rebuild Notes |
|---|---:|---|---|
| `users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `employees` | 8 / 5 / 53 / 81 / 8 / 6 | Identity & RBAC | **Over-engineered for 3 roles:** `53` fine-grained permissions + many-to-many join tables (`user_roles`, `role_permissions`) + legacy `zonal_manager` role (`2` legacy users in local DB). |
| `password_reset_tokens`, `revoked_tokens` | 13 / 49 | Auth Tokens | Functional; needs periodic expiry cleanup (currently accumulates expired tokens indefinitely). |
| `zones`, `branches` | 2 / 3 | Organization | `zones` is legacy/redundant if organizational hierarchy is purely Branch + Org (`zonal_manager` already decommissioned in UI). |
| `customers`, `call_outcomes`, `calls` | 6 / 8 / 25 | Operations | Core tables; clean structure with zero audio blobs/paths. |
| `call_transcripts`, `speakers`, `transcript_segments` | 14 / 14 / 14 | Transcripts | `speakers` is redundant while single-channel manual speaker labels are stored directly on `transcript_segments.speaker_label`. |
| `medicine_requests`, `medicine_request_items`, `request_status_history` | 15 / 28 / 29 | Requests | Core workflow; solid audit/status trail. |
| `follow_ups`, `escalations`, `notifications` | 14 / 38 / 62 | Workflow | Core reminder & SLA engine; well-indexed (`ix_followups_branch_status_due`). |
| `audit_logs` | 508 | Security Audit | Core tamper-evident operational log. |
| `integration_configs` | 3 | Integrations | Stores `shopaid_inventory`, `telephony_pbx`, `notification_channels` config/status JSON. |
| `shopaid_catalog_items` | 2 | ShopAid CSV | **Redundant** — ShopAid integration will be removed. |
| `app_settings` | 0 | Settings | Currently empty (`0` rows); holds optional SLA minute overrides. |
| `alembic_version` | 1 | Alembic | At `9f4a2b8c1d7e`. |

---

## 6. Integration Audit

| Integration | Current Implementation | Verdict for Sarvam Rebuild |
|---|---|---|
| **ShopAid Inventory** | `shopaid_adapter.py`, `ShopAidCatalogItem`, `/api/integrations/shopaid/*`, lookup widget in `LiveCallDeskPage` | **REMOVE** (never connected to live vendor API; explicitly dropped per rebuild requirements). |
| **IndiaSpeaksAI** | `indiaspeaks_provider.py` (`NOT CONFIGURED` stub) | **REMOVE** (superseded by **Sarvam AI**). |
| **Faster-Whisper** | `faster_whisper_provider.py` + `ai-services/requirements.txt` + `libgomp1` | **REMOVE / DEV-ONLY** (Sarvam AI becomes primary cloud STT, freeing ~512 MB Render containers from `ctranslate2`/`onnxruntime` weight). |
| **Ollama / Qwen 2.5** | `ai_extraction_service.py` (`localhost:11434` dev / empty heuristic in prod) | **REBUILD / SIMPLIFY** — deterministic heuristic works today; Sarvam AI text/chat or structured LLM API (or kept heuristic) should replace local Ollama dependency for production consistency. |
| **Telephony / SIP / PBX** | `telephony_adapter.py` (`disconnected` webhook stub) | **REMOVE premature UI stub or DEFER** until real SIP/cloud telephony webhook provider is selected. |
| **Notification Channels (Email/SMS/WhatsApp)** | Seeded metadata row in `integrations.py` (`disconnected`) | **DEFER / SIMPLIFY** — In-app works; remove misleading disconnected channel config rows until SMTP/WhatsApp is actually integrated. |

---

## 7. Security & Deployment Audit

### 7.1 Security Posture & Gaps
- **Passwords:** Strong Argon2id hashing (`64 MiB`, `t=2`, `p=2`). Admin bootstrap via CLI (`app.cli.bootstrap_admin`) avoids hardcoded prod secrets in repo.
- **JWT & Session Revocation:** Signed HS256 JWTs (`480 min` TTL) verified against `RevokedToken` table on every request.
  - **Gap 1 (XSS Exposure):** Frontend persists JWT in `localStorage` (`tc_access_token` in [api.ts](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/services/api.ts#L52)).
  - **Gap 2 (WS Token in Query String):** `/api/ws/transcription/live?token=<JWT>` exposes bearer tokens in proxy/browser/server URL logs; should migrate to WebSocket first-frame auth message or short-lived WS ticket.
  - **Gap 3 (Insecure Dev Config Defaults):** [config.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/core/config.py#L24-L25) defaults `app_secret_key` and `jwt_secret_key` to static strings unless overridden (no startup fail-closed guard if `app_env == "production"`!).
  - **Gap 4 (Missing Rate Limiting):** `/api/auth/login` and `/api/auth/password-reset/request` have zero brute-force throttling.
  - **Gap 5 (Token Cleanup):** Expired rows in `revoked_tokens` and `password_reset_tokens` are never purged.
- **CORS:** Tightly parsed via `CORS_ALLOWED_ORIGINS` without `*` wildcard.
- **Privacy Guarantee:** Zero raw audio persistence enforced (`AUDIO_STORAGE_ENABLED=false`, RAM-only `bytearray` cleared immediately, no audio table columns, `.gitignore` blocks audio extensions).

### 7.2 Deployment Configuration & Recovery
- **Duplicate/Conflicting Deployment Manifests:**
  - Root [render.yaml](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/render.yaml) specifies **Render Free** (where `entrypoint.sh` -> `migrate.sh` runs `alembic upgrade head` automatically), whereas [deployment/render.yaml](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/deployment/render.yaml) targets **Starter** with `preDeployCommand`.
  - Root [vercel.json](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/vercel.json) defines `buildCommand` + `outputDirectory` (`frontend/dist`), while duplicate [frontend/vercel.json](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/vercel.json) also exists.
  - [.github/workflows/deploy.yml](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/.github/workflows/deploy.yml) deploys frontend to **GitHub Pages** on every `main` push even though production frontend is on Vercel.
- **Heavy Container Build:** [deployment/Dockerfile.backend](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/deployment/Dockerfile.backend) installs `ai-services/requirements.txt` (`faster-whisper`, `ctranslate2`, `onnxruntime`, `numpy`) and `libgomp1`, inflating image size and memory footprint unnecessarily once Sarvam AI is primary.
- **Backup & Recovery:** No automated PostgreSQL backup/export/restore script exists for Render Free (Render Free PG expires/lacks automated backups compared to Starter).
