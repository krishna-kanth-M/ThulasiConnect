# THULASICONNECT — COMPLETE SYSTEM INVESTIGATION REPORT

**Report Path:** `docs/system-architecture/PROJECT_INVESTIGATION.md`  
**Inspection Date:** 2026-12-01  
**Scope:** Full static source-code and configuration audit of `c:\Users\KRISHNA KANTH M\Downloads\ThulasiConnect` (`backend/`, `frontend/`, `ai-services/`, `deployment/`, `tests/`, `scripts/`, `docs/`, and root configuration files).  
**Constraint Compliance:** No application code, database schemas, APIs, or business workflows were modified. No architecture diagrams are included in this report.

---

## 1. Executive Summary & Verification Basis

ThulasiConnect is a full-stack modular monolith for multi-branch retail pharmacy call logging, in-memory live speech transcription, text-based medicine requirement extraction, multi-item medicine request tracking, callback follow-ups, and supervisor escalations.

### 1.1 Verification Method Used in This Investigation
- **Direct Source Inspection:** Read all backend core modules, models, schemas, routers, business services, CLI scripts, Alembic migrations, frontend entry points, pages, API client, automated tests, and deployment configurations.
- **Programmatic Introspection (Python):** Compiled `backend/app/main.py` (`app.openapi()` and router inspection) and `backend/app/core/database.py` (`Base.metadata.tables`) to enumerate the exact **58 REST endpoints**, **1 WebSocket endpoint**, and **26 SQLAlchemy database tables**.
- **Runtime Environment Check:** Probed local service ports at inspection time (`2026-12-01`):
  - PostgreSQL (`127.0.0.1:5432`): **DOWN**
  - FastAPI (`127.0.0.1:8000`): **DOWN**
  - Vite (`127.0.0.1:5173`): **DOWN**
  - Ollama (`127.0.0.1:11434`): **DOWN**
- Because the local runtime services were offline at inspection time, live HTTP/DB/WebSocket execution and live Playwright E2E runs could **not** be re-executed during this session. Verification status below reflects whether behavior is proven in source code, backed by existing automated test suites (`tests/test_backend_api.py`), or unverified at runtime / drifting between recent UI/RBAC changes and older tests/docs.

### 1.2 Documentation vs. Actual Code Location & Drift
- **`THULASICONNECT_COMPLETE_SYSTEM_BLUEPRINT.md`** exists at the **repository root** (`./THULASICONNECT_COMPLETE_SYSTEM_BLUEPRINT.md`), not inside `docs/system-discovery/` or `docs/system-architecture/`.
- **`docs/system-discovery/`** contains 15 files (`01_APPLICATION_OVERVIEW.md` through `15_OPEN_QUESTIONS_AND_UNVERIFIED_FEATURES.md`) from an earlier audit (`2026-11-18`).
- **`docs/system-architecture/`** contains 16 prior markdown documents (`THULASICONNECT_SYSTEM_ARCHITECTURE.md`, `ARCHITECTURE_VALIDATION_REPORT.md`, etc.) plus `presentation/` assets (`2026-11-25`).
- **Critical Discrepancies Found Between Prior Docs and Actual Code:**
  1. `docs/system-architecture/ARCHITECTURE_VALIDATION_REPORT.md` claims `telephony_adapter.py` contains a *"PBX call event parser, signature verification stub, call reference linking"*. Actual `backend/app/services/telephony_adapter.py` (44 lines) **only** contains `ensure_telephony_config(db)`, which seeds a disconnected `integration_configs` record. There is no PBX webhook endpoint, parser, or signature verifier.
  2. `ARCHITECTURE_VALIDATION_REPORT.md` states `transcription_service.py` uses *"Faster-Whisper / PyAnnote"*. Actual `backend/app/services/transcription_service.py` does **not** import or use PyAnnote; `get_status()` explicitly reports `"speaker_diarization_mode": "not_verified_single_channel"`, and speaker tags come from a manual dropdown in the UI.
  3. Prior docs describe a **5-role hierarchy** including an active `zonal_manager` and a **3-tier escalation chain** (L1 Branch Manager -> L2 Zonal Manager -> L3 Owner). Subsequent product-redesign commits (`backend/app/core/rbac.py`, `backend/app/services/escalation_service.py`, `frontend/src/App.tsx`, `frontend/src/layouts/AppLayout.tsx`, `frontend/src/pages/LoginPage.tsx`) partially decommissioned `zonal_manager` from `ROLE_DEFINITIONS`, `GET /api/roles`, and escalation evaluation (now L1 `branch_manager`, L2 `owner`), while leaving legacy `zonal_manager` logic in `resolve_auth_context`, `organization.py`, `AdministrationPage.tsx`, `ZonesPage.tsx`, and `tests/test_backend_api.py`.
  4. `MEDICINE_REQUEST_WORKFLOW.md` and `THULASICONNECT_SYSTEM_ARCHITECTURE.md` describe *"inter-branch stock transfers"* across sister branches. No inter-branch transfer table, endpoint, or service exists in the backend (`MedicineRequest` is bound to a single `branch_id`).
  5. `FRONTEND_ARCHITECTURE.md` cites React 18, whereas `frontend/package.json` specifies `react@^19.0.0`.

---

## 2. Project Structure

```text
ThulasiConnect/
├── .env / .env.example / .env.local         # Environment templates & local dev settings
├── .github/workflows/deploy.yml             # GitHub Pages static frontend build & deploy workflow
├── THULASICONNECT_COMPLETE_SYSTEM_BLUEPRINT.md  # Root master blueprint doc (127 lines)
├── README.md / pyproject.toml               # Setup docs, Ruff config (py313), Pytest testpaths
├── render.yaml                              # Root Render Blueprint (web service + Postgres 16)
├── vercel.json / .vercel/project.json       # Root Vercel SPA build & rewrite config
├── start_thulasiconnect.bat / stop_thulasiconnect.bat
├── ai-services/
│   ├── requirements.txt                     # faster-whisper, numpy, httpx (CPU INT8, no CUDA)
│   └── models/models--Systran--faster-whisper-base/  # Local cached CTranslate2 Whisper base model
├── backend/
│   ├── alembic.ini & alembic/               # Alembic config + env.py + cc32ff675d54_initial_schema.py
│   ├── requirements.txt                     # FastAPI, Uvicorn, SQLAlchemy 2, Alembic, PyJWT, argon2-cffi, psycopg
│   └── app/
│       ├── main.py                          # FastAPI app, lifespan seeding, CORS, 13 routers, /api/health
│       ├── cli/bootstrap_admin.py           # CLI to create initial admin + optional synthetic demo data
│       ├── core/                            # config.py, database.py, security.py, rbac.py, audit.py
│       ├── models/                          # identity.py, organization.py, operations.py, requests.py, workflow.py
│       ├── schemas/                         # auth.py, organization.py, operations.py, requests.py, workflow.py
│       ├── routers/                         # 13 APIRouter modules (58 REST + 1 WS total)
│       └── services/                        # transcription_service.py, ai_extraction_service.py,
│                                            # escalation_service.py, scheduler.py, shopaid_adapter.py,
│                                            # telephony_adapter.py
├── frontend/
│   ├── package.json / vite.config.ts / tsconfig.json / eslint.config.js
│   ├── vercel.json / playwright.config.ts / public/404.html
│   ├── e2e/app.spec.ts                      # 5 Playwright E2E tests (expects pre-redesign UI copy)
│   └── src/
│       ├── App.tsx / main.tsx / index.css   # Router, QueryClient, ToastProvider, Tailwind v4 tokens
│       ├── components/ui.tsx                # Shared UI primitives (Button, Card, Badge, Modal, etc.)
│       ├── features/authentication/AuthContext.tsx
│       ├── layouts/AppLayout.tsx            # Sidebar, header, unread badge, Quick Call link
│       ├── services/api.ts & mockData.ts    # Fetch wrapper, JWT check, dev-only mock fallback
│       ├── types/api.ts                     # TypeScript API contracts
│       └── pages/                           # 15 page components (ZonesPage.tsx unrouted)
├── deployment/                              # Dockerfile.backend, entrypoint.sh, migrate.sh,
│                                            # docker-compose.prod.yml, render.yaml, .env.production.example
├── scripts/                                 # PowerShell dev scripts + presentation/escalation helper scripts
├── tests/                                   # test_backend_api.py, test_transcription.py,
│                                            # test_live_microphone.py, record_sample.py, sample.wav
└── docs/                                    # API, DB, deployment, local-deployment, phone-integration,
                                             # product-redesign, production-audit, system-architecture, system-discovery
```

---

## 3. Frontend Architecture Findings

### 3.1 Core Stack & Configuration
- **Framework & Build:** React `^19.0.0`, `react-dom@^19.0.0`, TypeScript `~5.7.2`, Vite `^6.0.5`, `@tailwindcss/vite@^4.0.0` (`frontend/package.json`).
- **State & Routing:** `@tanstack/react-query@^5.62.0` (`QueryClient` with `retry: 1`, `refetchOnWindowFocus: false`), `react-router-dom@^7.1.0` (`BrowserRouter`), `lucide-react` icons, `recharts@^2.15.0` (used on `DashboardPage.tsx` for Branch Manager 7-day call bar chart). Note: `react-hook-form`, `@hookform/resolvers`, and `zod` are listed in `dependencies` in `package.json`, while inspected page forms use React `useState` directly.
- **Dev Proxy:** `frontend/vite.config.ts` binds `127.0.0.1:5173` and proxies `/api` (with `ws: true`) to `http://127.0.0.1:8000`.
- **Design System (`frontend/src/index.css`, `frontend/src/components/ui.tsx`):** Tailwind CSS v4 `@theme` palette using Navy `#17365D`, Accent `#2F6BBA`, Secondary `#EAF1F8`, Canvas `#F6F8FB`, Surface `#FFFFFF`, Border `#E4E9F0`, Main Text `#172B4D`, Muted `#667085`, Success `#16845B`, Warning `#C58A20`, Error `#C74646`.

### 3.2 Authentication, API Client & Mock Guard
- **`AuthContext.tsx`:** Manages `user`, `loading`, `login()`, `logout()`, `refreshUser()`, `hasPermission(...perms)`, `hasRole(...roles)`. On mount, calls `GET /api/auth/me` if `getStoredToken()` returns a valid 3-part JWT.
- **`frontend/src/services/api.ts`:**
  - `isValidJwtFormat()` enforces a 3-segment base64url JWT string; invalid/mock tokens in `localStorage`/`sessionStorage` (`tc_access_token`) are purged.
  - `apiRequest()` attaches `Authorization: Bearer <token>`, rejects HTML static fallback responses (`HTTP 405` or `text/html` on `/api/`) with `ApiError(503)`, and **never** enables mock fallback on `/api/auth/` or when `import.meta.env.PROD` is true.
  - Development mock fallback (`mockData.ts`, 1636 lines) only triggers if `!isAuthEndpoint && !import.meta.env.PROD && import.meta.env.VITE_ENABLE_DEV_MOCK_FALLBACK === 'true'`.

### 3.3 Navigation & Page Inventory (`App.tsx` & `AppLayout.tsx`)
`App.tsx` wraps authenticated routes in `ProtectedRoute` checking `hasPermission(...)` and renders `AppLayout`. Sidebar (`AppLayout.tsx`) exposes 11 navigation definitions filtered by permissions; `/zones` redirects `<Navigate to="/branches" replace />`, while `ZonesPage.tsx` remains on disk unrouted.

| Route | Component | Required Permissions in `App.tsx` | Primary Purpose & Notes |
|---|---|---|---|
| `/login` | `LoginPage.tsx` | PublicOnlyRoute | Email/password sign-in, password reset request/confirm, 4 role email quick-fill buttons (no hardcoded passwords). |
| `/` | `DashboardPage.tsx` | Authenticated (any logged-in user) | Renders role-specific views for `pharmacist`, `branch_manager`, `owner`, `system_admin`. *(No dedicated view for legacy `zonal_manager`.)* |
| `/live-call` | `LiveCallDeskPage.tsx` | `live_call:use` | 3-panel workspace: Call Registration + Customer Autocomplete, In-Memory Mic WS STT (`ScriptProcessorNode`), AI Extraction + ShopAid CSV Lookup + Confirm Items + Request/Follow-up Save. |
| `/calls` | `CallsPage.tsx` | `calls:read_own`, `calls:read_branch`, `calls:read_org` | Call list with search, source type, registration status, outcome, branch, employee, date filters, plus manual call registration modal. *(Note: `calls:read_zone` omitted from route guard.)* |
| `/calls/:id` | `CallDetailPage.tsx` | `calls:read_own`, `calls:read_branch`, `calls:read_org` | Call metadata editing, outcome update, editable text transcript segments, linked request/follow-up links. Explicitly states no audio stored. |
| `/customers` | `CustomersPage.tsx` | `customers:read` | Customer search, branch filter, create/edit customer modal. |
| `/requests` | `RequestsPage.tsx` | `requests:read_own`, `requests:read_branch`, `requests:read_org` | Multi-item medicine request list, create modal, manage modal with status history, item editing, assignment. **UI/Backend Mismatch Found:** Modal `<select>` offers `"substitute_available"` (`RequestsPage.tsx` line 513), which backend `AvailabilityStatus` Literal does not allow (would return HTTP 422), and omits backend's `"order_required"`. |
| `/followups` | `FollowUpsPage.tsx` | `followups:read_own`, `followups:read_branch`, `followups:read_org` | 5-tab view (`Due Today`, `Upcoming`, `Overdue`, `Escalated`, `Completed`), schedule callback, complete modal, reassign modal, manual escalation check trigger, acknowledge/resolve escalation. |
| `/employees` | `EmployeesPage.tsx` | `performance:read_own`, `performance:read_branch`, `performance:read_org` | Employee performance table + `metric_definitions` card. |
| `/branches` | `BranchesPage.tsx` | `branches:read`, `admin:branches` | Branch cards with staffing warnings, 30-day metrics, create/edit branch modal. *(Admin create modal still requires selecting a `zone_id`.)* |
| `/reports` | `ReportsPage.tsx` | `reports:branch`, `reports:org` | 8 report types with date/branch filters and CSV export download. |
| `/notifications` | `NotificationsPage.tsx` | `notifications:read` | User-scoped notification list, unread filter, mark-read / mark-all-read. |
| `/administration` | `AdministrationPage.tsx` | `admin:users`, `admin:roles`, `admin:settings` | 5 tabs: Users & Access, Roles & Permissions, Integrations (ShopAid CSV upload/catalog, Telephony, Notification Channels), Escalation Policy (still displays L1/L2/L3 inputs with Zonal Manager), Audit Logs. |
| `/system-health` | `SystemHealthPage.tsx` | `admin:audit_logs`, `admin:settings` | Live probes across 10 backend/DB/AI/STT/integration components (`GET /api/admin/system-health`). **Note:** Not linked in `AppLayout.tsx` sidebar; reachable only by direct URL. |
| `/settings` | `SettingsPage.tsx` | Authenticated (any user) | User scope summary, change password, runtime Whisper/Ollama status (`GET /api/transcription/status`). |
| `/zones` | *(Redirect)* | — | Redirects to `/branches`. `ZonesPage.tsx` is orphaned in `src/pages/`. |

---

## 4. Backend Architecture Findings

- **Entrypoint (`backend/app/main.py`):**
  - FastAPI application (`title="ThulasiConnect API"`, `version="1.0.0"`).
  - `lifespan`: Opens a DB session on boot to run `ensure_roles_and_permissions_seeded`, `ensure_call_outcomes_seeded`, `ensure_shopaid_config`, `ensure_telephony_config`, commits, and starts `escalation_scheduler` (`interval_seconds=60`). Stops scheduler cleanly on shutdown.
  - `CORSMiddleware`: Configures `allow_origins` from `CORS_ALLOWED_ORIGINS` (`http://127.0.0.1:5173,http://localhost:5173` by default).
  - Includes 13 routers + inline `GET /api/health`.
- **Configuration (`backend/app/core/config.py`):**
  - Pydantic `BaseSettings` reading `.env` from `PROJECT_ROOT`.
  - Normalizes `postgres://` and `postgresql://` to `postgresql+psycopg://`.
  - Enforces `audio_storage_enabled: bool = False`.
  - Holds Whisper settings (`base`, `cpu`, `int8`, `cpu_threads=4`, `beam_size=3`, `vad_filter=True`), Ollama settings (`http://127.0.0.1:11434`, `qwen2.5:1.5b`, timeout `45s`), and default escalation thresholds (`60`, `240`, `1440` minutes).
- **Database Session (`backend/app/core/database.py`):**
  - Synchronous SQLAlchemy 2.0 `create_engine` with `pool_pre_ping=True`, `pool_size=5`, `max_overflow=10`, `connect_timeout=5`.
- **Security (`backend/app/core/security.py`):**
  - Password hashing via Argon2id (`PasswordHasher(time_cost=2, memory_cost=65536, parallelism=2)`).
  - HS256 JWT tokens (`sub`, `roles`, `jti`, `iat`, `exp`) with default 480-minute expiry (`JWT_ACCESS_TOKEN_EXPIRE_MINUTES`).
  - Cryptographically random URL-safe password reset tokens (`secrets.token_urlsafe(32)`), stored SHA-256 hashed in DB.
- **Audit Logging (`backend/app/core/audit.py`):**
  - `write_audit_log()` writes append-only `AuditLog` entries (`actor_user_id`, `actor_email`, `action`, `entity_type`, `entity_id`, `details_json`, `ip_address`) inside the active transaction.
- **Background Scheduler (`backend/app/services/scheduler.py`):**
  - `EscalationScheduler` runs an `asyncio` loop every 60 seconds, executing `_run_once_sync` in a worker thread (`asyncio.to_thread`).
  - Acquires non-blocking PostgreSQL session advisory lock (`pg_try_advisory_lock(84251293)`) so multi-worker deployments do not duplicate escalation runs, and unlocks in `finally`.

---

## 5. Database Findings

- **Engine & Migrations:** PostgreSQL 16 target (`psycopg`), Alembic (`backend/alembic/env.py`) with **1 migration file**: `backend/alembic/versions/cc32ff675d54_initial_schema.py` (created `2026-11-18`).
- **Schema Completeness:** `Base.metadata.tables` defines **26 application tables** (plus Alembic's `alembic_version` at runtime = 27 total). All 26 tables match `cc32ff675d54_initial_schema.py`.
- **Audio Storage Check:** Inspected all 5 model files (`identity.py`, `organization.py`, `operations.py`, `requests.py`, `workflow.py`). **Zero** `LargeBinary`/`BYTEA` audio columns, audio file paths, or audio URL columns exist.

### 5.1 Complete 26-Table Schema Inventory

| Domain Module | Table Name | Key Columns & Relationships |
|---|---|---|
| `identity.py` | `roles` | `id`, `code` (unique), `name`, `description`, `hierarchy_level` |
| `identity.py` | `permissions` | `id`, `code` (unique), `module`, `description` |
| `identity.py` | `role_permissions` | `role_id` -> `roles.id` (CASCADE), `permission_id` -> `permissions.id` (CASCADE), `uq_role_permission` |
| `identity.py` | `users` | `email` (unique), `full_name`, `phone`, `password_hash`, `is_active`, `must_change_password`, `branch_id` -> `branches.id`, `zone_id` -> `zones.id`, `last_login_at` |
| `identity.py` | `user_roles` | `user_id` -> `users.id` (CASCADE), `role_id` -> `roles.id` (CASCADE), `uq_user_role` |
| `identity.py` | `employees` | `user_id` (unique) -> `users.id` (CASCADE), `employee_code` (unique), `branch_id` -> `branches.id`, `designation`, `is_active` |
| `identity.py` | `password_reset_tokens` | `user_id` -> `users.id`, `token_hash` (unique), `expires_at`, `used_at` |
| `identity.py` | `revoked_tokens` | `jti` (unique), `expires_at`, `revoked_at` |
| `organization.py` | `zones` | `code` (unique), `name` (unique), `region_description`, `zonal_manager_user_id` -> `users.id` (`use_alter=True`), `is_active` |
| `organization.py` | `branches` | `zone_id` -> `zones.id` (RESTRICT), `code` (unique), `name`, `city`, `address`, `phone_number`, `branch_manager_user_id` -> `users.id` (`use_alter=True`), `escalation_overdue_minutes`, `operating_hours`, `is_active` |
| `operations.py` | `customers` | `branch_id` -> `branches.id`, `full_name`, `phone_number` (indexed), `preferred_language`, `notes` |
| `operations.py` | `call_outcomes` | `code` (unique), `label`, `requires_followup`, `is_active` (8 seeded defaults) |
| `operations.py` | `calls` | `call_reference` (unique), `branch_id` -> `branches.id`, `employee_id` -> `employees.id`, `customer_id` -> `customers.id`, `customer_phone_snapshot`, `customer_name_snapshot`, `call_direction`, `call_source_type`, `attendance_status`, `registration_status`, `outcome_id` -> `call_outcomes.id`, `summary`, `detected_language`, `external_telephony_id`, `started_at`, `ended_at` |
| `operations.py` | `call_transcripts` | `call_id` (unique) -> `calls.id` (CASCADE), `full_text`, `language_detected`, `model_used`, `average_confidence`, `review_status`, `ai_extraction_json` |
| `operations.py` | `speakers` | `transcript_id` -> `call_transcripts.id` (CASCADE), `speaker_label`, `identity_status`, `display_name` |
| `operations.py` | `transcript_segments` | `transcript_id` -> `call_transcripts.id` (CASCADE), `speaker_id` -> `speakers.id`, `speaker_label`, `sequence_index`, `start_seconds`, `end_seconds`, `text`, `language`, `confidence`, `is_edited` |
| `requests.py` | `medicine_requests` | `request_reference` (unique), `branch_id` -> `branches.id`, `call_id` -> `calls.id`, `customer_id` -> `customers.id`, `customer_name_snapshot`, `customer_phone_snapshot`, `assigned_employee_id` -> `employees.id`, `created_by_user_id` -> `users.id`, `status`, `priority`, `inquiry_type`, `employee_notes`, `resolution_details`, `cancellation_reason`, `required_followup_at`, `resolved_at`, `closed_at` |
| `requests.py` | `medicine_request_items` | `request_id` -> `medicine_requests.id` (CASCADE), `medicine_name`, `strength`, `dosage_form`, `quantity`, `availability_status`, `price_inquiry`, `quoted_price`, `verification_status`, `notes` |
| `requests.py` | `request_status_history` | `request_id` -> `medicine_requests.id` (CASCADE), `from_status`, `to_status`, `changed_by_user_id` -> `users.id`, `note`, `changed_at` |
| `workflow.py` | `follow_ups` | `branch_id` -> `branches.id`, `call_id` -> `calls.id`, `request_id` -> `medicine_requests.id`, `customer_id` -> `customers.id`, `assigned_employee_id` -> `employees.id` (RESTRICT), `created_by_user_id` -> `users.id`, `title`, `notes`, `due_at`, `priority`, `status`, `completion_notes`, `completed_at`, `reminder_sent_at` |
| `workflow.py` | `escalations` | `branch_id` -> `branches.id`, `follow_up_id` -> `follow_ups.id` (CASCADE), `request_id` -> `medicine_requests.id`, `call_id` -> `calls.id`, `escalation_level`, `target_role`, `target_user_id` -> `users.id`, `reason`, `status`, `resolution_notes`, `resolved_by_user_id`, `triggered_at`, `resolved_at` |
| `workflow.py` | `notifications` | `recipient_user_id` -> `users.id` (CASCADE), `category`, `severity`, `title`, `message`, `entity_type`, `entity_id`, `dedup_key` (unique), `is_read`, `read_at` |
| `workflow.py` | `audit_logs` | `actor_user_id` -> `users.id`, `actor_email`, `action`, `entity_type`, `entity_id`, `details_json`, `ip_address`, `created_at` |
| `workflow.py` | `integration_configs` | `integration_key` (unique: `shopaid_inventory`, `telephony_pbx`, `notification_channels`), `display_name`, `status`, `mode`, `endpoint_url`, `config_json`, `status_message`, `last_synced_at`, `updated_by_user_id` |
| `workflow.py` | `shopaid_catalog_items` | `sku` (unique), `medicine_name`, `strength`, `dosage_form`, `manufacturer`, `mrp_price`, `stock_status_snapshot`, `source_label`, `imported_at` |
| `workflow.py` | `app_settings` | `key` (PK), `value`, `description`, `updated_by_user_id`, `updated_at` |

---

## 6. Complete API Inventory (58 REST + 1 WebSocket)

Enumerated directly from compiled FastAPI `app.openapi()` and router inspection:

| Router Module | Method | Path | Auth / Permission Required |
|---|---|---|---|
| `main.py` | `GET` | `/api/health` | Public health check (DB `SELECT 1`, scheduler status, `audio_storage_enabled: false`) |
| `auth.py` | `POST` | `/api/auth/login` | Public (Argon2id verify, active check, JWT issue, audit log) |
| `auth.py` | `POST` | `/api/auth/logout` | `get_current_user` (inserts `jti` into `revoked_tokens`) |
| `auth.py` | `GET` | `/api/auth/me` | `get_current_user` |
| `auth.py` | `POST` | `/api/auth/change-password` | `get_current_user` |
| `auth.py` | `POST` | `/api/auth/password-reset/request` | Public (returns `dev_reset_token` ONLY if `APP_ENV == "development"`) |
| `auth.py` | `POST` | `/api/auth/password-reset/confirm` | Public (single-use 30-min SHA-256 hashed token) |
| `users.py` | `GET` | `/api/users` | `admin:users` |
| `users.py` | `POST` | `/api/users` | `admin:users` |
| `users.py` | `PATCH` | `/api/users/{user_id}` | `admin:users` (blocks self-deactivation & self-role change) |
| `users.py` | `GET` | `/api/roles` | `admin:roles`, `admin:users` (filters to 4 active roles) |
| `users.py` | `GET` | `/api/permissions` | `admin:roles` |
| `users.py` | `PUT` | `/api/roles/{role_id}/permissions` | `admin:roles` (blocks revoking `admin:roles` from `system_admin`) |
| `organization.py` | `GET` | `/api/zones` | `zones:read`, `admin:zones` |
| `organization.py` | `POST` | `/api/zones` | `admin:zones` |
| `organization.py` | `PATCH` | `/api/zones/{zone_id}` | `admin:zones` |
| `organization.py` | `GET` | `/api/branches` | `get_current_user` (scoped by `ctx.allowed_branch_ids`) |
| `organization.py` | `POST` | `/api/branches` | `admin:branches` |
| `organization.py` | `PATCH` | `/api/branches/{branch_id}` | `admin:branches`, `branches:manage_settings` |
| `organization.py` | `GET` | `/api/employees` | `get_current_user` (scoped by `self` / `branch` / `zone` / `org`) |
| `customers.py` | `GET` | `/api/customers` | `customers:read` |
| `customers.py` | `POST` | `/api/customers` | `customers:write` |
| `customers.py` | `PATCH` | `/api/customers/{customer_id}` | `customers:write` |
| `calls.py` | `GET` | `/api/call-outcomes` | `get_current_user` |
| `calls.py` | `GET` | `/api/calls` | `calls:read_own`, `calls:read_branch`, `calls:read_zone`, `calls:read_org` |
| `calls.py` | `POST` | `/api/calls` | `calls:create` (blocks `verified_telephony_integration` unless `admin:integrations`) |
| `calls.py` | `GET` | `/api/calls/{call_id}` | `calls:read_own`, `calls:read_branch`, `calls:read_zone`, `calls:read_org` |
| `calls.py` | `PATCH` | `/api/calls/{call_id}` | `calls:update_own`, `calls:update_branch` |
| `calls.py` | `POST` | `/api/calls/{call_id}/transcript` | `calls:update_own`, `calls:update_branch`, `calls:create` |
| `transcription.py` | `GET` | `/api/transcription/status` | `get_current_user` |
| `transcription.py` | `POST` | `/api/transcription/extract` | `live_call:use`, `calls:create`, `requests:create` |
| `transcription.py` | `WS` | `/api/ws/transcription/live` | JWT query param `token` + `live_call:use` permission |
| `requests.py` | `GET` | `/api/requests` | `requests:read_own`, `requests:read_branch`, `requests:read_zone`, `requests:read_org` |
| `requests.py` | `POST` | `/api/requests` | `requests:create` |
| `requests.py` | `GET` | `/api/requests/{request_id}` | `requests:read_own`, `requests:read_branch`, `requests:read_zone`, `requests:read_org` |
| `requests.py` | `PATCH` | `/api/requests/{request_id}` | `requests:update_own`, `requests:update_branch` *(Note: `requests:update_org` not listed in `require_permissions` here)* |
| `followups.py` | `GET` | `/api/followups` | `followups:read_own`, `followups:read_branch`, `followups:read_zone`, `followups:read_org` |
| `followups.py` | `POST` | `/api/followups` | `followups:create` |
| `followups.py` | `PATCH` | `/api/followups/{followup_id}` | `followups:update_own`, `followups:update_branch` *(Note: `followups:update_org` not listed in `require_permissions` here)* |
| `followups.py` | `POST` | `/api/followups/evaluate-escalations` | `escalations:manage_branch`, `escalations:manage_zone`, `escalations:manage_org`, `admin:settings` |
| `followups.py` | `GET` | `/api/escalations` | `escalations:read_branch`, `escalations:read_zone`, `escalations:read_org` |
| `followups.py` | `PATCH` | `/api/escalations/{escalation_id}` | `escalations:manage_branch`, `escalations:manage_zone`, `escalations:manage_org` |
| `followups.py` | `GET` | `/api/settings/escalation-policy` | `get_current_user` |
| `followups.py` | `PUT` | `/api/settings/escalation-policy` | `admin:settings` |
| `dashboard.py` | `GET` | `/api/dashboard/overview` | `dashboard:view` |
| `dashboard.py` | `GET` | `/api/performance/employees` | `performance:read_own`, `performance:read_branch`, `performance:read_zone`, `performance:read_org` |
| `dashboard.py` | `GET` | `/api/performance/branches` | `performance:read_branch`, `performance:read_zone`, `performance:read_org` |
| `notifications.py` | `GET` | `/api/notifications` | `notifications:read` (strictly `recipient_user_id == ctx.user.id`) |
| `notifications.py` | `GET` | `/api/notifications/unread-count` | `notifications:read` |
| `notifications.py` | `PATCH` | `/api/notifications/{notification_id}/read` | `notifications:read` |
| `notifications.py` | `POST` | `/api/notifications/mark-all-read` | `notifications:read` |
| `reports.py` | `GET` | `/api/reports/{report_type}` | `reports:branch`, `reports:zone`, `reports:org` (8 `ReportType` values) |
| `reports.py` | `GET` | `/api/reports/{report_type}/export.csv` | `reports:branch`, `reports:zone`, `reports:org` |
| `integrations.py` | `GET` | `/api/integrations` | `get_current_user` |
| `integrations.py` | `PATCH` | `/api/integrations/{integration_key}` | `admin:integrations` |
| `integrations.py` | `POST` | `/api/integrations/shopaid/import-csv` | `admin:integrations` |
| `integrations.py` | `GET` | `/api/integrations/shopaid/catalog` | `integrations:lookup_catalog`, `admin:integrations` |
| `integrations.py` | `GET` | `/api/audit-logs` | `admin:audit_logs` |
| `system_health.py` | `GET` | `/api/admin/system-health` | `admin:audit_logs`, `admin:settings`, `admin:integrations` |

---

## 7. RBAC Findings (`backend/app/core/rbac.py`)

- **Authoritative Database Permission Resolution:** `resolve_auth_context()` loads permissions solely from `user.user_roles -> role.role_permissions -> permission.code`. Default permissions in `ROLE_DEFINITIONS` are seeded **only when a role row is newly created** (`if is_new_role:`), so runtime revocations via `PUT /api/roles/{role_id}/permissions` persist across restarts.
- **Active Roles Defined in `ROLE_DEFINITIONS` (4 roles):**
  1. `pharmacist` (level 1, scope `self`): 16 permissions (`dashboard:view`, `live_call:use`, `calls:read_own`, `calls:create`, `calls:update_own`, `customers:read`, `customers:write`, `requests:read_own`, `requests:create`, `requests:update_own`, `followups:read_own`, `followups:create`, `followups:update_own`, `performance:read_own`, `notifications:read`, `integrations:lookup_catalog`).
  2. `branch_manager` (level 2, scope `branch`): 22 permissions (branch read/update/assign for calls/requests/followups/escalations/performance/reports + `branches:read`, `branches:manage_settings`, `live_call:use`, `customers:*`, `integrations:lookup_catalog`).
  3. `owner` (level 4, scope `org`): 18 permissions (`dashboard:view`, `*_org` read/create/update/manage, `branches:read`, `branches:manage_settings`, `reports:org`, `customers:*`, `integrations:lookup_catalog`). **Code Gap Noted:** `owner` has `requests:update_org` and `followups:update_org` in `ROLE_DEFINITIONS` (only seeded for new DB roles; existing DB rows created before redesign may not have them), and `PATCH /api/requests/{id}` (`requests.py:328`) and `PATCH /api/followups/{id}` (`followups.py:254`) still only check `*_own` and `*_branch` (omitting `*_org`).
  4. `system_admin` (level 5, scope `org`): 19 permissions (`admin:*`, org-level read permissions, `branches:read`, `zones:read`, `integrations:lookup_catalog`). Cannot access `live_call:use`, `calls:create`, `requests:create`, `followups:create`, or `escalations:manage_*`.
- **Decommissioned Role Residue (`zonal_manager`):**
  - `ROLE_ZONAL_MANAGER` was removed from `ROLE_DEFINITIONS` and filtered out of `GET /api/roles`, and `App.tsx` removes `/zones`.
  - **However**, `resolve_auth_context()` (`rbac.py:198-200`) still evaluates `elif ROLE_ZONAL_MANAGER in roles: scope_level = "zone"; primary_role = ROLE_ZONAL_MANAGER`, `bootstrap_admin.py` still seeds `zonal.west` and `zonal.south` with `ROLE_ZONAL_MANAGER`, and `tests/test_backend_api.py:90` still tests `zonal.west@thulasipharmacy.local` having `scope_level == "zone"`. Meanwhile, `DashboardPage.tsx` has no handler for `view_role === 'zonal_manager'`, so a legacy zonal manager logging into the UI sees only the page header without dashboard cards.

---

## 8. Business Workflow Findings (Traced in Source Code)

1. **Employee Authentication:** `LoginPage.tsx` -> `POST /api/auth/login` -> Argon2id hash check -> active user check -> JWT signed with `HS256` (`jti` included) -> stored in `localStorage` (`tc_access_token`) -> `AuthContext.tsx` validates token format and calls `GET /api/auth/me`. Logout adds `jti` to `revoked_tokens`. Password reset generates 30-min single-use SHA-256 token; `dev_reset_token` is returned **only** when `APP_ENV == "development"`; no SMTP mail sender exists for production.
2. **Live Call Handling & Telephony Separation:** `LiveCallDeskPage.tsx` supports `browser_microphone_test` and `manual_telephone_call`. The `verified_telephony_integration` option in the UI is hardcoded `disabled`, and `POST /api/calls` blocks non-admins from submitting `verified_telephony_integration`. No PBX/SIP event listener or incoming-call auto-popup exists.
3. **Speech-to-Text Processing:** Clicking `Start Mic` in `LiveCallDeskPage.tsx` captures browser microphone via `navigator.mediaDevices.getUserMedia` + `AudioContext` + `ScriptProcessorNode` (4096 buffer), downsamples to 16 kHz Int16 mono PCM, and streams binary frames over WebSocket `/api/ws/transcription/live`. `transcription.py` buffers up to `128,000` bytes (4s chunks, hard cap 12s), clears `pcm_buffer` immediately before processing, and invokes `transcription_service.transcribe_pcm_int16()` (Faster-Whisper `base` CPU `int8`, `vad_filter=True`) in a worker thread. No audio files or audio DB blobs are ever saved.
4. **Speaker Identification:** Automated speaker diarization is **not implemented** (`"speaker_diarization_mode": "not_verified_single_channel"`). `LiveCallDeskPage.tsx` provides a manual `Speaker Tag (Unverified)` dropdown (`Unknown speaker`, `Speaker 1`, `Speaker 2`) sent as WebSocket metadata and persisted in `speakers` (`identity_status="unverified"`) and `transcript_segments` upon explicit save.
5. **Medicine Extraction:** Clicking `Extract Suggestions (Local AI)` sends concatenated transcript text (never audio) to `POST /api/transcription/extract` -> `ai_extraction_service.extract_call_requirements()`. If `is_ollama_configured()` is true (false in `production` when pointing to localhost or empty `OLLAMA_BASE_URL`), it calls local Ollama (`qwen2.5:1.5b`) with strict JSON schema & non-medical-advice prompt. On timeout, error, malformed JSON, or unconfigured Ollama, it falls back seamlessly to `_heuristic_extract()` regex parser. Returned items are tagged `ai_suggested` or `missing_info`.
6. **Pharmacist Verification:** `LiveCallDeskPage.tsx` renders an explicit `Confirm` button on each AI-suggested/missing-info item (`verification_status -> 'employee_confirmed'`). Clicking `Save Draft & Request` or `Save & Close Call` blocks submission client-side if any non-empty item is not `employee_confirmed`. (Note: backend `MedicineRequestItemIn` accepts any valid `VerificationStatus` literal without enforcing confirmation server-side.)
7. **Medicine Availability & ShopAid:** Live ShopAid POS API is **NOT IMPLEMENTED** (`BLOCKED BY EXTERNAL DEPENDENCY`). Admin can upload a CSV snapshot (`POST /api/integrations/shopaid/import-csv` -> `shopaid_catalog_items`), which pharmacists can search (`GET /api/integrations/shopaid/catalog`) and click `+ Use` to copy medicine metadata into a request item with `availability_status: 'unknown'` and a note reminding staff to verify live stock in ShopAid. Item `availability_status` is selected manually by staff.
8. **Customer Medicine Requests:** `POST /api/requests` creates a `MedicineRequest` (`REQ-YYYYMMDD-XXXXXX`), auto-creates/reuses a branch-scoped `Customer` by phone, creates `MedicineRequestItem` rows, writes initial `RequestStatusHistory`, and optionally creates a linked `FollowUp`. `PATCH /api/requests/{id}` records `RequestStatusHistory`, enforces cancellation reason when moving to `cancelled`, sets `resolved_at`/`closed_at`, and sends an in-app `Notification` on reassignment. Inter-branch transfer workflows do **not** exist in backend models or routes.
9. **Follow-ups:** Managed via `/api/followups` and `FollowUpsPage.tsx` (5 tabs: `Due Today`, `Upcoming`, `Overdue`, `Escalated`, `Completed`). Completing a follow-up (`status='completed'`) sets `completed_at` and auto-resolves any open `Escalation` linked to `follow_up_id`.
10. **Escalations:** `escalation_service.evaluate_overdue_followups_and_escalations(db)` runs every 60s via `EscalationScheduler` (with PostgreSQL advisory lock `84251293`) and on-demand via `POST /api/followups/evaluate-escalations`. It marks overdue `pending` follow-ups as `overdue`, creates a deduplicated employee reminder notification (`dedup_key = fu:{id}:employee_reminder`), creates **Level 1** `branch_manager` escalation (`bm_threshold`, default 60m), and **Level 2** `owner` escalation notifying **all** active Owners (`owner_threshold`, default 1440m). If no active recipient exists for a level, it creates a `system_alert` config warning for all active `system_admin` users. *(Minor inconsistency: `AdministrationPage.tsx` Policy tab and `escalations` comment still display 3 tiers including Zonal Manager `240m`, even though `escalation_service.py` skips Zonal Manager.)*
11. **Notifications:** Strictly **in-app DB notifications** (`notifications` table, scoped to `recipient_user_id`). Email (SMTP), SMS, and WhatsApp channels exist only as a disconnected `notification_channels` config row in `integration_configs`.
12. **Management Reporting & Dashboards:** `dashboard.py` separates `OPERATIONAL_CALL_SOURCES` (`manual_telephone_call`, `verified_telephony_integration`) from `browser_microphone_test` so mic prototypes do not inflate telephone call KPIs. `reports.py` builds 8 structured reports (`daily_calls`, `weekly_calls`, `monthly_calls`, `branch_performance`, `employee_performance`, `pending_requests`, `overdue_followups`, `escalations`) with server-side CSV streaming (`export.csv`).

---

## 9. AI & Speech-to-Text Findings

- **Local Cached Model:** `ai-services/models/models--Systran--faster-whisper-base/` (`model.bin`, `config.json`, `tokenizer.json`, `vocabulary.txt`) is present on disk inside the repository workspace.
- **CPU Execution:** Configured for `device="cpu"`, `compute_type="int8"`, `cpu_threads=4`, `beam_size=3`, `vad_filter=True`. Silences (`rms < 0.002`) are skipped before invoking Whisper.
- **Browser Capture Detail:** `LiveCallDeskPage.tsx` uses Web Audio `ScriptProcessorNode` (deprecated in browser specs in favor of `AudioWorklet`, though functional in Chrome/Edge) to capture mono float32 and downsample to 16 kHz Int16 PCM.
- **Standalone Dev Scripts (`tests/`):** `tests/test_transcription.py` and `tests/test_live_microphone.py` test `WhisperModel` directly; `tests/record_sample.py` + `tests/sample.wav` exist strictly in `tests/` as developer test artifacts.
- **Cloud Production AI Behavior:** In `render.yaml` and `deployment/.env.production.example`, `OLLAMA_BASE_URL` is intentionally empty (`""`), so cloud deployments use the deterministic `_heuristic_extract()` regex parser instead of Ollama. Also note `render.yaml` warns that Faster-Whisper requires ~2 GB RAM (`standard` plan), whereas `render.yaml` currently sets `plan: starter` (512 MB RAM).

---

## 10. Deployment & Test Findings

- **Deployment Configuration:**
  - **Backend Docker (`deployment/Dockerfile.backend`):** `python:3.13-slim` with `libpq5`, `libgomp1`, `curl`, `AUDIO_STORAGE_ENABLED=false`, copies `backend/` (note: does **not** copy `ai-services/models` into the image, so in-container Faster-Whisper would download weights at runtime unless mounted/baked, and on 512 MB Starter RAM could OOM if mic transcription is invoked). Runs `entrypoint.sh` (`uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}`).
  - **Render IaC (`render.yaml` & duplicate `deployment/render.yaml`):** Defines `thulasiconnect-backend` (Docker, Oregon, `preDeployCommand: alembic upgrade head`, `/api/health`) and `thulasiconnect-db` (PostgreSQL 16 Starter, Oregon).
  - **Docker Compose (`deployment/docker-compose.prod.yml`):** Local/VM production composition with `postgres:16-alpine` and `backend`.
  - **Vercel (`vercel.json`, `frontend/vercel.json`, `.vercel/project.json`):** Builds `frontend/dist` and rewrites all routes to `/index.html` for SPA routing.
  - **GitHub Actions (`.github/workflows/deploy.yml`):** Builds frontend with `VITE_BASE_URL=/ThulasiConnect/` and deploys static bundle to GitHub Pages on push to `main`.
- **Automated Tests:**
  - `tests/test_backend_api.py` (9 tests): Covers health, auth/logout/reset, RBAC isolation, calls/transcripts/requests/followups/escalations, WebSocket transcription & extraction, ShopAid CSV & report CSV, runtime permission revocation, metrics reconciliation, and admin `/api/admin/system-health`. *(Note: requires live PostgreSQL 16 + seeded dev accounts; tests line 90 & 125 still assert legacy `zonal_manager` `scope_level == "zone"`.)*
  - `frontend/e2e/app.spec.ts` (5 tests): Covers login/auth and journeys for Pharmacist, Branch Manager, Zonal Manager, Owner, and System Admin. **Stale vs. Current UI:** Expects pre-redesign UI copy (`Pharmacist Operational Dashboard`, `Live Call Desk` sidebar link, `Zones` sidebar link, `zonal.west` dashboard, `Run Escalation Check Now`), which changed in the recent UI redesign (`Overview`, `Start / Log Call`, `Good ...` greeting, removed `Zones` link).

---

## 11. Feature Classification Matrix

| Feature / Subsystem | Source File(s) | Main Class / Function | Classification | Notes & Evidence |
|---|---|---|---|---|
| **Auth (Argon2id, JWT, Revocation, Reset)** | `backend/app/routers/auth.py`, `core/security.py`, `frontend/.../AuthContext.tsx` | `login`, `logout`, `get_me`, `request_password_reset`, `confirm_password_reset` | **IMPLEMENTED AND VERIFIED** | Verified in code & covered by `test_backend_api.py`; production SMTP email delivery for reset tokens is not implemented (`dev_reset_token` in dev only). |
| **RBAC & Scope Enforcement (4 Active Roles)** | `backend/app/core/rbac.py`, `backend/app/routers/users.py` | `resolve_auth_context`, `require_permissions`, `update_role_permissions` | **PARTIALLY IMPLEMENTED** | DB permission persistence & revocation verified; however `resolve_auth_context` still retains legacy `zonal_manager` branch while `DashboardPage.tsx` drops it, and `PATCH /api/requests` + `PATCH /api/followups` omit `*_org` perms. |
| **Organization & Branch Management** | `backend/app/routers/organization.py`, `frontend/.../BranchesPage.tsx` | `list_branches`, `create_branch`, `update_branch`, `list_employees` | **IMPLEMENTED AND VERIFIED** | Full CRUD, staffing warnings, and manager scoping implemented in code. (`ZonesPage.tsx` exists unrouted; `/zones` redirects to `/branches`.) |
| **Customer Directory & Autocomplete** | `backend/app/routers/customers.py`, `CustomersPage.tsx`, `LiveCallDeskPage.tsx` | `list_customers`, `create_customer`, `update_customer` | **IMPLEMENTED AND VERIFIED** | Branch-scoped CRUD + phone lookup in Live Call Desk & Calls modal. |
| **Call Management & Source Separation** | `backend/app/routers/calls.py`, `CallsPage.tsx`, `CallDetailPage.tsx` | `create_call`, `list_calls`, `get_call_detail`, `update_call`, `save_call_transcript` | **IMPLEMENTED AND VERIFIED** | Cleanly separates `manual_telephone_call`, `browser_microphone_test`, and guards `verified_telephony_integration`. |
| **In-Memory Live STT (Faster-Whisper)** | `backend/app/routers/transcription.py`, `services/transcription_service.py`, `LiveCallDeskPage.tsx` | `websocket_live_transcription`, `TranscriptionService.transcribe_pcm_int16` | **IMPLEMENTED BUT UNVERIFIED** | Protocol & RAM-only disposal verified in code & synthetic test; real-world Tamil/Tanglish/counter-noise accuracy and long-session stability are unverified on target hardware. |
| **Speaker Identification / Diarization** | `backend/app/models/operations.py` (`Speaker`), `LiveCallDeskPage.tsx` | Manual dropdown (`Speaker Tag (Unverified)`) | **PARTIALLY IMPLEMENTED** | Only manual dropdown labeling (`Unknown speaker`, `Speaker 1`, `Speaker 2`) exists; automated diarization is NOT implemented. |
| **AI Medicine Extraction (Ollama + Fallback)** | `backend/app/services/ai_extraction_service.py`, `routers/transcription.py` | `extract_call_requirements`, `_heuristic_extract` | **IMPLEMENTED BUT UNVERIFIED** | Code and fallback regex parser verified; accuracy on complex Tamil/Tanglish transcripts is unverified; disabled in cloud Render env unless external endpoint configured. |
| **Pharmacist Confirmation Gate** | `frontend/src/pages/LiveCallDeskPage.tsx`, `schemas/requests.py` | `handleSaveRequestAndClose` | **PARTIALLY IMPLEMENTED** | Enforced strictly in frontend UI (`employee_confirmed` check); backend schema still permits saving `ai_suggested` items via direct API call. |
| **Medicine Requests & Status History** | `backend/app/routers/requests.py`, `frontend/src/pages/RequestsPage.tsx` | `create_request`, `list_requests`, `update_request` | **PARTIALLY IMPLEMENTED** | Core CRUD & `RequestStatusHistory` work; however `RequestsPage.tsx` dropdown contains `"substitute_available"` which mismatches backend `AvailabilityStatus` Literal (`422` error). |
| **Follow-ups & Automated Escalation Engine** | `backend/app/routers/followups.py`, `services/escalation_service.py`, `services/scheduler.py`, `FollowUpsPage.tsx` | `evaluate_overdue_followups_and_escalations`, `EscalationScheduler` | **IMPLEMENTED AND VERIFIED** | Deduplicated reminders, L1 BM -> L2 Owner escalations, and PostgreSQL advisory lock `84251293` implemented. Minor UI residue in Policy tab still shows L1/L2/L3 Zonal inputs. |
| **In-App Notifications** | `backend/app/routers/notifications.py`, `NotificationsPage.tsx` | `list_notifications`, `mark_notification_read`, `mark_all_notifications_read` | **IMPLEMENTED AND VERIFIED** | Strict recipient scoping and `dedup_key` uniqueness implemented. |
| **External Notification Channels (Email/SMS/WA)** | `backend/app/routers/integrations.py` | `ensure_notification_channels_config` | **NOT IMPLEMENTED** | Config metadata stub only (`NOT CONFIGURED`); zero SMTP, SMS, or WhatsApp delivery code exists. |
| **Dashboards & CSV Reporting** | `backend/app/routers/dashboard.py`, `routers/reports.py`, `DashboardPage.tsx`, `ReportsPage.tsx` | `get_dashboard_overview`, `get_report`, `export_report_csv` | **IMPLEMENTED AND VERIFIED** | Real PostgreSQL aggregations with explicit `METRIC_DEFINITIONS` and CSV streaming. |
| **System Health Diagnostics** | `backend/app/routers/system_health.py`, `SystemHealthPage.tsx` | `get_admin_system_health` | **IMPLEMENTED AND VERIFIED** | Probes 10 components cleanly without leaking secrets (`SystemHealthPage.tsx` unlinked in sidebar). |
| **ShopAid Live Inventory Integration** | `backend/app/services/shopaid_adapter.py`, `routers/integrations.py` | `ensure_shopaid_config`, `import_shopaid_csv_fallback`, `search_shopaid_reference_catalog` | **PARTIALLY IMPLEMENTED** | CSV reference import & read-only lookup are implemented and tested; **live ShopAid API integration is NOT IMPLEMENTED** (`BLOCKED BY EXTERNAL DEPENDENCY`). |
| **Telephony / PBX / SIP Integration** | `backend/app/services/telephony_adapter.py`, `models/operations.py` (`external_telephony_id`) | `ensure_telephony_config` | **NOT IMPLEMENTED** | Schema field (`external_telephony_id`), enum (`verified_telephony_integration`), and config seed stub exist (`status="disconnected"`), plus feasibility report in `docs/phone-integration/`. No SIP, WebRTC, webhook, or hardware bridge code exists. |
| **Inter-Branch Medicine Stock Transfer** | *(Referenced only in older docs)* | — | **NOT IMPLEMENTED** | Referenced in `docs/system-architecture/`, not present in any model, router, or UI workflow. |
| **Automated Call Audio Recording** | *(Intentionally Prohibited)* | `AUDIO_STORAGE_ENABLED=false` | **NOT IMPLEMENTED** | Intentionally prohibited across backend, DB schema, frontend, and Docker config. |

---

## 12. Missing Information & Known Gaps

1. **Missing Pharmacy Hardware/Vendor Specs:** Exact ShopAid desktop/server version & API availability; exact branch telephone line type (RJ11 copper PSTN, Fiber ONT port, or GSM Android counter phone) and telecom provider CLI format.
2. **Production Infrastructure Verification:** Live connectivity of PostgreSQL, Render deployment state, and Vercel production environment variables were not queried/verified in this static codebase investigation.
3. **Identified Code Defects / Drift Requiring Future Fix (Do Not Fix During Investigation):**
   - `frontend/src/pages/RequestsPage.tsx` uses `substitute_available` (invalid against `backend/app/schemas/requests.py` `AvailabilityStatus`).
   - `backend/app/core/rbac.py` (`resolve_auth_context`), `AdministrationPage.tsx` (Policy tab), and `tests/test_backend_api.py` retain `zonal_manager` logic/assertions partially out of sync with the 4-role redesign.
   - `frontend/e2e/app.spec.ts` selectors are out of sync with the redesigned UI (`Overview`, `Start / Log Call`, `Medicine Requests`, removed `Zones` link).
   - `deployment/Dockerfile.backend` + `render.yaml` (`starter` 512 MB plan) do not bundle `ai-services/models` and may lack sufficient RAM if live Faster-Whisper WebSocket transcription is exercised in cloud production.
