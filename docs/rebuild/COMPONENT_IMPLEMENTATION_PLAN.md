# ThulasiConnect v1 — Component Implementation Plan, Verification Matrix & Approval Checklist

**Status:** Revised Plan — Awaiting Explicit Approval Before Any Code, File, Dependency, or Database Change  
**Aligned With:** [PRODUCT_REQUIREMENTS.md](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/rebuild/PRODUCT_REQUIREMENTS.md), [ROLE_PERMISSION_MATRIX.md](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/rebuild/ROLE_PERMISSION_MATRIX.md), [AUDIO_AND_SARVAM_INTEGRATION.md](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/rebuild/AUDIO_AND_SARVAM_INTEGRATION.md), [DATABASE_DESIGN.md](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/rebuild/DATABASE_DESIGN.md)

---

## 1. Reusable Code Inventory (Preserve & Refactor Cleanly)

| File / Module | Reusable Logic | Planned Adaptation |
|---|---|---|
| [backend/app/core/database.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/core/database.py) | `engine` (`pool_size=3, max_overflow=4, pool_recycle=300`), `SessionLocal`, `get_db` | Reuse as-is. |
| [backend/app/core/security.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/core/security.py) | Argon2id (`64MiB`), HS256 JWT (`jti`), `generate_reset_token()` | Reuse as-is; add startup production secret guard in `config.py`. |
| [backend/app/core/audit.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/core/audit.py) | `write_audit_log(...)` | Reuse as-is. |
| [backend/app/routers/customers.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/customers.py) | Branch-scoped CRUD + `_customers_out_batch` + `offset`/`limit` | Keep batch SQL; remove legacy `zone` branch assumption cleanly. |
| [backend/app/routers/requests.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/requests.py) | Request CRUD, multi-item upsert, `RequestStatusHistory`, `selectinload` | Reuse cleanly for 3-role scopes (`pharmacist`, `branch_manager`, `owner`). |
| [backend/app/routers/followups.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/followups.py), [notifications.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/notifications.py) | Follow-ups, L1/L2 escalations, deduplicated notifications | Reuse; keep L1 (`branch_manager`) + L2 (`owner`), deprecate `zonal_manager` SLA setting after Stage 2 DB cleanup. |
| [backend/app/services/escalation_service.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/escalation_service.py), [scheduler.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/scheduler.py) | Batch overdue evaluator (`1` idle / `~8` active SQL), PG advisory lock `84251293` | Reuse; route escalation config alerts to `owner`, add expired token pruning (`revoked_tokens`, `password_reset_tokens`). |
| [backend/app/services/ai_extraction_service.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/ai_extraction_service.py) -> `_heuristic_extract()` | Deterministic English & Tanglish medicine/strength/quantity regex parser | **Retain** core deterministic logic (remove Ollama client; expand pharmacy quantity/Tamil-English keywords). |
| [backend/app/routers/dashboard.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/dashboard.py), [reports.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/reports.py) | PostgreSQL `COUNT`/`CASE`/`GROUP BY` aggregations + CSV export | Reuse SQL pattern; scope strictly to `3` roles and Owner saved-only metrics. |
| [frontend/src/services/api.ts](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/services/api.ts), [ui.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/components/ui.tsx), [useDebouncedValue.ts](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/hooks/useDebouncedValue.ts), [CallVolumeTrendChart.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/components/CallVolumeTrendChart.tsx) | Fetch wrapper, JWT format validator, Tailwind primitives, debounce hook, lazy bar chart | Reuse directly (strip `mockData` import from `api.ts`). |

---

## 2. Verified File, Package & Config Removal Matrix

**Rule:** Zero files, packages, or deployment configs are removed until every reference listed below is refactored/verified and post-removal tests pass.

### 2.1 Code, Package & Artifact Removals (Verified via Repo-Wide Search)

| Target | Observed References Across Repo | Impact of Removal | Post-Removal Verification Test |
|---|---|---|---|
| `frontend/src/pages/*.bak`, `services/*.bak`, `AuthContext.tsx.bak` (`4` files) | **0** imports/routes/scripts | None (stale backup clutter) | `npm run typecheck && npm run lint && npm run build` |
| `frontend/src/pages/ZonesPage.tsx` | **1** self-reference only (`0` imports in `App.tsx`/`AppLayout.tsx`) | Removes orphan page file | `npm run typecheck && npm run build` |
| `frontend/src/services/mockData.ts` | **1** import in `api.ts` (line 1, dev-flag fallback) | Requires stripping mock fallback from `api.ts`; removes 1,636 lines static data | `npm run typecheck && npm run build` + verify live API error handling |
| `react-hook-form`, `@hookform/resolvers`, `zod`, `class-variance-authority`, `tailwind-merge`, `shadcn` | **0** imports anywhere in `frontend/src/` | Smaller `node_modules` & cleaner `package.json`; zero runtime change | `npm ci && npm run typecheck && npm run lint && npm run build` |
| `shopaid_adapter.py`, ShopAid CSV routes/UI (`ShopAidCatalogItem`) | **4** backend (`models/__init__.py`, `workflow.py`, `system_health.py`, `shopaid_adapter.py`) + `main.py`, `integrations.py`, `bootstrap_admin.py`, `LiveCallDeskPage.tsx`, `AdministrationPage.tsx`, `api.ts` | Must refactor those callers before file delete (`python-multipart` only used by `integrations.py` upload route) | `ruff check`, `pytest` full API suite, `vite build`, Stage 2 DB verify |
| `telephony_adapter.py` & `IntegrationConfig` | **7** backend (`models/__init__.py`, `workflow.py`, `dashboard.py`, `integrations.py`, `system_health.py`, `shopaid_adapter.py`, `telephony_adapter.py`) + `main.py`, `bootstrap_admin.py` | Must remove `ensure_telephony_config()` & `integrations` UI cards before removal | `ruff check`, `pytest` health/admin tests, `vite build` |
| `indiaspeaks_provider.py` | **2** imports (`transcription/__init__.py`, `transcription/service.py`) | Removes unconfigured Phase 2 placeholder cleanly when Sarvam WS enters | `ruff check` + Sarvam WS pytest suite |
| `faster_whisper_provider.py`, `transcription_service.py` facade, `ai-services/requirements.txt`, `libgomp1` | **7** files (`calls.py`, `system_health.py`, `transcription.py`, `transcription/*.py`, `tests/test_transcription_providers.py`) | **BLOCKED UNTIL PRIORITY 4 SARVAM FUNCTIONAL TESTS PASS.** Cuts ~500 MB ML runtime from Docker | Live Sarvam Tamil/English/Tanglish audio stream tests + `docker build` + `/api/health` |
| `Ollama` client calls (`OLLAMA_*`) | `ai_extraction_service.py`, `system_health.py`, `config.py`, `.env.example`, `render.yaml` | Keeps deterministic `_heuristic_extract()`, removes 1.5s offline probe waits | `pytest` extraction tests + `/api/admin/system-health` |
| `python-dotenv`, `websockets` | **0** direct imports of `python-dotenv` (`pydantic-settings` reads `.env`); `websockets` unused directly until Sarvam WS client | Wait: **KEEP `websockets`** if `SarvamSTTClient` uses `websockets.connect(...)`! Only remove `python-dotenv` after verifying CLI/scripts boot | `pytest` + `python -m app.cli.bootstrap_admin --help` + WS test |

### 2.2 Deployment Config Verification Required (DO NOT Remove Without Confirming Active Target)

Duplicate/parallel deployment manifests exist in the repository. **None** may be deleted until the owner verifies which platform settings are actively wired:

| Candidate Configs | Observed Difference | Owner Verification Required Before Cleanup |
|---|---|---|
| [render.yaml](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/render.yaml) vs. [deployment/render.yaml](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/deployment/render.yaml) | Root `render.yaml` targets **Render Free** (`entrypoint.sh -> migrate.sh`); `deployment/render.yaml` targets **Render Starter** (`preDeployCommand`). | Confirm in Render Dashboard whether Blueprint sync points to root `render.yaml` (`free`) or `deployment/render.yaml`. |
| [vercel.json](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/vercel.json) vs. [frontend/vercel.json](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/vercel.json) | Root `vercel.json` builds `cd frontend && npm run build`; `frontend/vercel.json` expects Vercel Root Directory = `frontend`. | Confirm Vercel Project Settings **Root Directory** (`.`, vs `frontend`) before deleting either file. |
| [.github/workflows/deploy.yml](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/.github/workflows/deploy.yml) | Runs GitHub Pages build (`VITE_BASE_URL: /ThulasiConnect/`) on every push to `main`. | Confirm whether GitHub Pages is still desired as a static mirror or should be retired in favor of Vercel. |

---

## 3. Component Rebuild Plan (Priorities 1 → 10)

1. **Priority 1 — Simplified Auth & 3-Role Permissions:** Refactor [rbac.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/core/rbac.py), [auth.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/auth.py), [users.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/users.py), [config.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/core/config.py) -> `3` roles (`pharmacist`, `branch_manager`, `owner`); independent REST + WS `owner` live-desk restriction; prod secret validation; `/login` rate limit; token expiry cleanup; **account-by-account Owner verification** before converting any `system_admin`.
2. **Priority 2 — New UI Shell & Dashboards:** Clean `App.tsx`, `AppLayout.tsx`, `LoginPage.tsx`, `AdministrationPage.tsx`, `BranchesPage.tsx` removing Zone/ShopAid UI and hiding Live Desk from `owner`.
3. **Priority 3 — Mic Selection & Testing UX:** Build `AudioWorkletNode` (`Float32 -> mono 16 kHz linear16 PCM`, zero raw WebM), actual OS device selector (**never** persisting full device names in DB — generic `audio_input_type` only), Mic Test mode, RMS meter, Canvas waveform, disconnect alerts.
4. **Priority 4 — Sarvam AI Saaras v4 Realtime Proxy:** Build `SarvamSTTClient` connecting FastAPI ↔ `wss://api.sarvam.ai/speech-to-text-realtime/ws` (`model=saaras:v4`, `SARVAM_API_KEY` server-only, `linear16` `16 kHz` mono, medical keyterms, partial/final handling, reconnect backoff) + keep Faster-Whisper until live Sarvam streaming tests pass.
5. **Priority 5 — Live Transcription Interface:** Modular `LiveTranscriptPanel` & `useTranscriptionSocket` (`partial`/`final` live captions, language badge, error/reconnect UI, no speaker diarization).
6. **Priority 6 — Medicine Extraction & Employee Review:** Deterministic `medicine_extractor.py` + editable `MedicineReviewPanel` (`Speech → Sarvam → Extraction → Review → Save`).
7. **Priority 7 — Automatic Interaction Saving:** Auto-create `in_progress` row on start, incremental final-segment saves, clean `completed` finish, and `interrupted` recovery on disconnect.
8. **Priority 8 — Medicine Request Management:** Simple CRUD, quantities, status workflow, notes, follow-up dates (zero ShopAid).
9. **Priority 9 — Follow-ups & Escalation:** Branch Manager assignment, pharmacist own tasks, batched L1 (`branch_manager`) / L2 (`owner`) scheduler + alerts.
10. **Priority 10 — Owner & Branch Manager Supervision Dashboards + Stage 2 Cleanup:** SQL-aggregated Owner saved-only overview + branch reports; final legacy provider & Stage 2 DB cleanup **only after verification & approval**.

---

## 4. Testing Strategy

1. **Auth, RBAC & Security Verification (`pytest`):** Verify independently on BOTH REST and WebSocket endpoints that `pharmacist` (Branch A) is blocked from Branch B, `branch_manager` (Branch A) is blocked from Branch B, `owner` receives `HTTP 403` on live intake and `WS 1008` on `/api/ws/transcription/live`, revoked tokens fail on both REST and WS, rate limit returns `HTTP 429`, and prod config rejects placeholder secrets.
2. **Sarvam AI Actual Audio Streaming Functional Tests (`pytest` + Live `SARVAM_API_KEY`):** Stream genuine **mono `16 kHz` `linear16` PCM** audio fixtures (Tamil, English, and Tamil-English mixed pharmacy speech with medical keyterms) end-to-end through FastAPI WS -> Sarvam Realtime WS -> assert partials, finals, language detection, zero disk audio files, and disconnect `interrupted` persistence.
3. **Mocked Transport & Resilience Tests (`pytest` CI):** Verify browser WebM payload rejection, PCM alignment validation, upstream WS disconnect triggers reconnect backoff + `interrupted` state, and first-frame JWT auth timeout.
4. **Medicine Extraction & Request Tests (`pytest`):** Validate deterministic extractor across Tamil-English patterns (`Dolo 650 2 strips`, `Azithromycin 500mg`) + employee correction persistence.
5. **Browser Audio Hardware Tests (Manual Matrix):** Test `AudioWorklet` conversion, actual OS device dropdown, Test Mic meter/waveform, Bluetooth TWS disconnect warning, and hot device switching across Chrome & Edge.
6. **Backup & Migration Dry-Run:** Execute `pg_dump` -> `pg_restore` into `tc_backup_verify_tmp`, verify row-count parity, and test Alembic Stage 1/Stage 2 `upgrade`/`downgrade`/rollback on cloned DB before touching live DB.
7. **E2E UI & Build Checks (`Playwright`, `tsc`, `eslint`, `ruff`):** Rewrite `frontend/e2e/app.spec.ts` for the 3 roles and new Live Desk, verifying `0` lint/type/build errors.

---

## 5. Pre-Implementation Approval Checklist

Before Priority 1 begins, all items below must be confirmed or completed:

- [ ] **Architecture Approval:** Confirm [PRODUCT_REQUIREMENTS.md](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/rebuild/PRODUCT_REQUIREMENTS.md), [ROLE_PERMISSION_MATRIX.md](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/rebuild/ROLE_PERMISSION_MATRIX.md), [AUDIO_AND_SARVAM_INTEGRATION.md](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/rebuild/AUDIO_AND_SARVAM_INTEGRATION.md), and this implementation plan.
- [ ] **Database Backups Verified:** Complete `pg_dump` of `thulasiconnect_dev` (and `thulasiconnect_prod` if applicable) **and verify restore parity in `tc_backup_verify_tmp`**.
- [ ] **Real vs. Test Record Audit Signed Off:** Pharmacy Owner reviews anonymized record summary (`thulasiconnect_dev` + `thulasiconnect_prod`) and confirms which unverified customer/call/request records must remain untouched vs. test data cleanup.
- [ ] **Account-by-Account Role Mapping Signed Off:** Pharmacy Owner reviews every `system_admin` and `zonal_manager` account (`User #1`–`User #8` locally + any prod users) and specifies exact `owner` / `branch_manager` / `pharmacist` / deactivate assignments.
- [ ] **Active Deployment Configs Confirmed:** Confirm active Render blueprint (`render.yaml` vs `deployment/render.yaml`), active Vercel config (`vercel.json` vs `frontend/vercel.json`), and whether `.github/workflows/deploy.yml` is needed.
- [ ] **Sarvam AI Key Provisioned:** `SARVAM_API_KEY` supplied locally (backend env only) for Priority 4 live `saaras:v4` real-audio functional tests **prior** to removing `FasterWhisperProvider`.
- [ ] **Explicit Go-Ahead Given:** User explicitly approves starting Priority 1 implementation.
