# ThulasiConnect — Keep / Remove / Rebuild Classification Matrix

**Target State:** Clean-slate rebuild with **Sarvam AI** (primary STT), **3 User Roles**, and **No ShopAid Integration**.

---

## Summary Matrix

| Category | Count | Architectural Direction |
|---|---:|---|
| **KEEP** | 13 | Proven domain data models, privacy invariant, security primitives, performance patterns, and core React/FastAPI stack. |
| **REMOVE** | 12 | ShopAid, IndiaSpeaksAI placeholder, Faster-Whisper ML bloat, Zone/Zonal hierarchy, unused libraries/files, duplicate configs. |
| **REBUILD** | 9 | 3-role RBAC model, Sarvam AI real-time WebSocket pipeline, AudioWorklet capture, modular Call Desk UI, WS auth, updated E2E tests. |
| **NEEDS VERIFICATION** | 5 | Sarvam AI API contract/pricing, 3-role permission split, medicine extraction engine choice, chart requirements, DB backup strategy. |

---

## 1. KEEP (Preserve Architecture, Patterns, or Modules)

| Component / Area | Current Location(s) | Reason to Keep |
|---|---|---|
| **Core Tech Stack** | React 19 + TS + Vite 6 + Tailwind v4 + TanStack Query; FastAPI + SQLAlchemy 2.0 + Alembic + PostgreSQL 16 | Fast, strongly typed, modern, zero licensing cost, and already verified on Vercel + Render + Postgres 16. |
| **Zero-Audio-Storage Privacy Architecture** | `operations.py`, `transcription.py` (`del raw_chunk`, RAM `bytearray` clear), `AUDIO_STORAGE_ENABLED=false` | Core regulatory/privacy differentiator: never writes or exposes call audio; stores verified transcripts + metadata only. |
| **Argon2id + HS256 JWT + Revocation Primitives** | `backend/app/core/security.py`, `RevokedToken`, `PasswordResetToken` | Cryptographically sound password hashing (`64 MiB` Argon2id), SHA-256 reset token hashing, and server-side logout revocation. |
| **Audit Logging (`AuditLog` & `write_audit_log`)** | `backend/app/core/audit.py`, `workflow.py` | Clean centralized audit trail for login, user changes, call/request edits, and scheduler actions. |
| **Core Pharmacy Domain Entities** | `Branch`, `Customer`, `Call`, `CallOutcome`, `CallTranscript`, `TranscriptSegment`, `MedicineRequest`, `MedicineRequestItem`, `RequestStatusHistory`, `FollowUp`, `Escalation`, `Notification` | Accurately models the pharmacy phone-intake-to-follow-up lifecycle with clear snapshots and status history. |
| **Call Source Provenance Separation** | `call_source_type` (`browser_microphone_test`, `manual_telephone_call`, `verified_telephony_integration`) | Prevents mic tests from polluting real customer telephone KPIs (`calls_today` vs `microphone_tests_today`). |
| **Deterministic Regex Medicine Extractor** | `_heuristic_extract()` in `ai_extraction_service.py` | Zero-latency, zero-cost, offline fallback for English & Tanglish medicine inquiries requiring human verification. |
| **Escalation & Reminder Engine** | `escalation_service.py` + `scheduler.py` (`pg_try_advisory_lock`) | Batch-optimized (`O(1)` idle / `~8` SQL active), deduplicated via `dedup_key`, safe across multi-worker startup via PG advisory lock. |
| **Dashboard SQL Aggregation & Batch Query Patterns** | `dashboard.py`, `calls.py`, `customers.py`, `organization.py`, `requests.py` | Eliminated `N+1` queries, cartesian joins, and Python loops over ORM rows. |
| **Non-Destructive Composite Indexes** | `9f4a2b8c1d7e` index pattern (`branch_id, created_at`, `branch_id, status, due_at`) | Essential for fast branch-scoped dashboards and overdue scheduler queries as call history grows. |
| **HTTP GZip & Conservative PG Pool** | `main.py` (`GZipMiddleware`), `database.py` (`pool_size=3, max_overflow=4, pool_recycle=300`) | Cuts JSON bandwidth by ~84–91% and protects Free PostgreSQL connection caps. |
| **Frontend Lazy Chunking, Debounce & Query Caching** | `App.tsx`, `vite.config.ts`, `useDebouncedValue.ts` | Keeps initial `/login` JS minimal and avoids keystroke API storms. |
| **Local Postgres Dev Workflow** | `scripts/start-postgres.ps1`, `stop-postgres.ps1`, `check-env.ps1`, `start_thulasiconnect.bat` | Reliable repeatable Windows PostgreSQL 16 + Uvicorn + Vite local startup. |

---

## 2. REMOVE (Eliminate Completely in Rebuild)

| Component / Area | Current Location(s) | Reason to Remove |
|---|---|---|
| **ShopAid Integration & CSV Fallback** | `shopaid_adapter.py`, `ShopAidCatalogItem` table, `/integrations/shopaid/*` routes, catalog UI in `LiveCallDeskPage.tsx` | Explicitly out of scope for rebuild; vendor API was blocked and CSV workaround adds unused table/upload (`python-multipart`) bloat. |
| **IndiaSpeaksAI Placeholder** | `backend/app/services/transcription/indiaspeaks_provider.py`, `IND*` config literals | Never configured or documented; **Sarvam AI** replaces it completely. |
| **Faster-Whisper & Heavy ML Stack in Prod Docker** | `faster_whisper_provider.py`, `ai-services/requirements.txt`, `libgomp1` in `Dockerfile.backend`, `WHISPER_*` envs | Sarvam AI external API removes the need to ship `ctranslate2`, `onnxruntime`, `numpy`, and ~500 MB+ container overhead on 512 MB Render Free. |
| **Zone Hierarchy & Legacy `zonal_manager` Role** | `Zone` model/table, `user.zone_id`, `/api/zones` routes, `ZonesPage.tsx`, `/zones` redirect, `scope_level="zone"` | Requirement reduces system to **3 roles** without a Zonal tier; removing Zones simplifies schema, RBAC, and every router. |
| **`speakers` Separate DB Table** | `Speaker` model in `operations.py` (`speakers` table) | Single-channel calls only tag `speaker_label` (`Speaker 1` / `Speaker 2` / `Unknown`); storing label on `TranscriptSegment` removes an extra join/table. |
| **Static Showcase `mockData.ts`** | `frontend/src/services/mockData.ts` (1,636 lines) | Adds dead demo code imported by `api.ts`; clean rebuild should rely solely on real PostgreSQL seeded data (`bootstrap_admin`). |
| **Stale `.bak` Files & MCP Artifacts** | `*.bak` in `frontend/src/`, `.playwright-mcp/`, `frontend/test-results/` | Dead backup clutter in the repository. |
| **Premature Disconnected `IntegrationConfig` UI Rows** | `telephony_pbx`, `notification_channels` stub rows in `integrations.py` | Displays permanently red/disconnected placeholders to users with no active integration behind them. |
| **Unused Frontend NPM Packages** | `react-hook-form`, `@hookform/resolvers`, `zod`, `class-variance-authority`, `tailwind-merge`, `shadcn` | Zero imports in `frontend/src`; dead dependencies. |
| **Redundant Backend Packages** | `python-dotenv`, `websockets`, `python-multipart` | `pydantic-settings` loads `.env`; FastAPI/Uvicorn includes WS; `python-multipart` was only for ShopAid CSV uploads. |
| **Duplicate Deployment Manifests & GitHub Pages Workflow** | `deployment/render.yaml`, `frontend/vercel.json`, `.github/workflows/deploy.yml` | Causes config drift (`render.yaml` vs `deployment/render.yaml`; Vercel vs GitHub Pages). Keep a single canonical `render.yaml` + single `vercel.json`. |
| **Backward-Compat Facade Module** | `backend/app/services/transcription_service.py` | Only re-exported `app.services.transcription`; rebuild needs only one clean `sarvam_stt_service.py`. |

---

## 3. REBUILD (Redesign Cleanly From Scratch)

| Component / Area | Current Problem | How to Rebuild |
|---|---|---|
| **3-Role RBAC & Simplified Auth Model** | 5 roles (`zonal_manager` legacy + separate `owner` & `system_admin`) + `53` permission strings across 5 tables (`roles`, `permissions`, `role_permissions`, `user_roles`, `employees`). | Consolidate cleanly to **3 roles** (`pharmacist`, `branch_manager`, `owner_admin` — see verification note below) with concise role/permission enum mapping in code or minimal table, removing `zones` and `role_permissions` over-engineering. |
| **Sarvam AI Speech-to-Text Integration** | Built around local 4s PCM chunks for Whisper + `IndiaSpeaksProvider` stub + sync `transcribe_pcm_int16`. | Build a dedicated async `SarvamSTTClient` (`httpx` / `websockets`) supporting Tamil/English/Tanglish (`ta-IN`, `en-IN`), Sarvam streaming or chunked REST transcription, optional Sarvam speaker diarization if supported, and clear error surfacing. |
| **Browser Audio Capture (`AudioWorklet` / `MediaRecorder`)** | Uses deprecated main-thread `AudioContext.createScriptProcessor(4096, 1, 1)` with manual resampling inside `LiveCallDeskPage.tsx`. | Extract a standalone `useMicrophoneStream` hook using `AudioWorkletNode` (or `MediaRecorder` / `16kHz` PCM worklet matching Sarvam AI's exact expected codec/sample rate). |
| **Modular Live Call Desk UI** | `LiveCallDeskPage.tsx` is a `1,174`-line single file containing audio, WS, AI extraction, ShopAid lookup, and forms. | Split into focused components: `CallIntakeForm`, `LiveTranscriptPanel`, `AudioStreamControls`, `MedicineExtractionReview`, and `FollowUpQuickForm` — without ShopAid widgets. |
| **WebSocket Authentication & Security Hardening** | JWT passed in URL query param (`?token=`) + static fallback secret defaults + zero `/login` rate limiting + never-cleaned token tables. | Authenticate WebSocket via first-frame JSON auth handshake (or short-lived single-use WS ticket); fail closed on missing secrets when `APP_ENV=production`; add basic login rate limiting and scheduled expired-token pruning. |
| **AI Medicine Extraction Service** | Split between local `Ollama` (`localhost:11434`, offline in cloud) and basic regex `_heuristic_extract`. | Define clean cloud-friendly extraction interface: deterministic pharmaceutical regex + optional Sarvam AI Chat / LLM completion when configured (zero Docker `Ollama` localhost hangs). |
| **Alembic Baseline Schema Migration** | `cc32ff675d54` creates 26 tables including `zones`, `shopaid_catalog_items`, `speakers`, and 5-role tables. | Start the rebuilt repo with one clean initial Alembic migration (`~14–16` tables) pre-loaded with optimal composite indexes. |
| **E2E & Integration Test Suite** | `frontend/e2e/app.spec.ts` asserts removed Zonal journeys & old Whisper headings; `test_live_microphone.py` imports unlisted `sounddevice`. | Rebuild clean pytest suites mocking/verifying Sarvam AI contract + 3-role RBAC isolation, plus Playwright E2E aligned to the 3 roles and new Live Call Desk. |
| **Database Seed CLI (`bootstrap_admin.py`)** | Seeds `5` roles, `2` zones, `3` disconnected integrations, ShopAid CSV test items, and legacy zonal managers. | Clean CLI seeding strictly `3` roles, branches, call outcomes, and realistic non-zonal demo users. |

---

## 4. NEEDS VERIFICATION (Confirm Before Coding Rebuild)

| Item | Open Question to Clarify |
|---|---|
| **1. Exact Definition of the 3 User Roles** | Existing system has `pharmacist`, `branch_manager`, `owner`, `system_admin` (plus legacy `zonal_manager`). Which combination forms the 3 target roles? Most likely: **1. Pharmacist** (Branch intake & requests), **2. Branch Manager** (Branch supervision, follow-ups, staff KPIs, reports), **3. Owner / Admin** (Multi-branch oversight + user/branch/system management). Must confirm before locking RBAC. |
| **2. Sarvam AI API Credentials, Endpoint Mode & Billing Limits** | Need Sarvam AI API key, chosen model (`saarika:v2.5` vs `saaras:v2` translate/transcribe), WebSocket streaming vs REST chunking latency (`< 5s`), exact audio format (`wav`/`pcm_s16le`/`opus` + sample rate), native speaker diarization support, and Tamil/Tanglish accuracy on pharmacy terms. |
| **3. Medicine Extraction Provider in Production** | Since local Ollama is absent on Render Free, confirm whether medicine extraction should use **Sarvam LLM / chat API** (paid/free credits?), **deterministic regex-only**, or another API alongside Sarvam STT. |
| **4. Recharts Charting Dependency** | `recharts` adds `~395 kB` JS (`vendor-charts`) purely for 1 bar chart on `DashboardPage`. Confirm whether to keep Recharts, swap to lightweight CSS/SVG bars, or defer cleanly. |
| **5. Production Database Backup Strategy** | Render Free PostgreSQL does not provide long-term automated snapshots. Decide on scheduled `pg_dump` export or upgrade to Render Starter PG (`$7/mo`) for production go-live. |
