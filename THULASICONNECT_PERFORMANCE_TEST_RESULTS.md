# ThulasiConnect — Performance Verification & Test Results

**Verification Date:** December 3, 2026  
**Database Verified Against:** Local PostgreSQL 16 (`thulasiconnect_dev`: `8` users, `23` calls; temporary migration DB `tc_mig_test_tmp`)  
**Alembic Head Revision:** `9f4a2b8c1d7e` (chained cleanly onto `cc32ff675d54`)

---

## 1. Before vs. After Benchmark Summary

### 1.1 Frontend Production Build (`frontend/dist/assets`)

| Asset / Metric | Baseline (Before) | Optimized (After) | Change |
|---|---:|---:|---|
| Monolithic initial JS (`index-*.js`) | `923,824 B` (`252.02 kB` gzip) | Split into entry + vendor chunks | Route & chart code split |
| Initial `/login` JS downloaded (`index` + `vendor-react/router/query/icons`) | `923,824 B` (`252.02 kB` gzip) | `359,084 B` (`99.37 kB` gzip) | **-61.1% raw / -60.6% gzip** |
| Deferred chart chunk (`vendor-charts` + `CallVolumeTrendChart`) | Included in `/login` bundle | `396,267 B` (`109.22 kB` gzip) | **0 B downloaded until dashboard chart renders** |
| Lazy route chunk range (`NotificationsPage` – `LiveCallDeskPage`) | Included in `/login` bundle | `2,531 B` – `25,856 B` each (`1.23` – `7.48 kB` gzip) | Loaded on demand |
| Shared CSS (`index-*.css`) | `32,638 B` (`6.65 kB` gzip) | `32,638 B` (`6.65 kB` gzip) | Unchanged |

### 1.2 Backend SQL Count, Wire Payload & AI Probe Overhead

*Note on timing variability:* Local Windows `TestClient` wall-clock timings reflect host CPU/Defender variance during process startup (`GET /api/health` is unchanged `SELECT 1` and ranged `43.27 ms` at baseline vs `835.11 ms` on post-start run). Structural efficiency is shown cleanly by exact SQL counts, compressed HTTP byte sizes (`Accept-Encoding: gzip`), and isolated provider/Ollama timings (`measure_imports.py`):

| Endpoint / Operation | SQL Before | SQL After | Wire Payload Before (Raw) | Wire Payload After (`gzip` Wire / Decoded) | Structural Improvement |
|---|---:|---:|---:|---:|---|
| `GET /api/calls` | **74** | **10** | `17,501 B` | **`1,541 B`** (`19,005 B` decoded) | **-86.5% SQL queries**, **-91.2% wire bytes** |
| `GET /api/requests` | 5 (cartesian join) | 9 (`selectinload`) | `22,048 B` | **`2,121 B`** (`23,673 B` decoded) | Eliminated `items x status_history` row explosion, **-90.4% wire bytes** |
| `GET /api/followups` | 5 | 7 | `8,760 B` | **`1,214 B`** (`9,433 B` decoded) | **-86.1% wire bytes** |
| `GET /api/dashboard/overview` (owner, 30d) | 15 (full ORM scans + N+1 admin) | 18 (SQL aggregates, 0 full-row scans) | `7,494 B` | **`1,196 B`** (`7,496 B` decoded) | Zero full-row Python loops; **-84.0% wire bytes**; +2 `selectinload` RBAC queries, +1 Call trend `GROUP BY` |
| `GET /api/dashboard/overview` (pharmacist, 30d) | 13 | 15 | `5,925 B` | Compressed (`5,928 B` decoded) | Zero full-row Python loops |
| `GET /api/customers` | **11** | **8** | `1,161 B` | `1,162 B` | `1 + N` -> `O(1)` batch count |
| `GET /api/branches` | **14** | **10** | `1,652 B` | `1,652 B` | `3N` -> `O(1)` batch counts & manager checks |
| `Scheduler._run_once_sync` | **66** (`13` overdue) | **8** (`14` overdue) | — | — | **-87.9% SQL queries** (`73.62 ms`); **`1` query** when `0` overdue |
| `transcription_service.get_status()` | — | — | — | — | **`405.16 ms` -> `1.75 ms`** (`faster_whisper` & `ctranslate2` NOT imported into `sys.modules`) |
| `check_ollama_health()` (offline local loopback) | — | — | — | — | **`2,588.13 ms` -> `1,492.69 ms`** (`-42.3%`), non-blocking via `asyncio.to_thread` in `/api/transcription/status` (`6` SQL after vs `70` scheduler-race SQL before) |

---

## 2. Automated Verification Checks Run After Final Edits

### 2.1 Frontend Typecheck, Lint & Production Build

- Command: `npm run typecheck; npm run lint; npm run build` inside `frontend/`
- Result:
  - `tsc --noEmit`: **0 errors**
  - `eslint .`: **0 errors** (`2` pre-existing `react-refresh/only-export-components` warnings in `ui.tsx` and `AuthContext.tsx`)
  - `vite build`: **Passed** (`2074 modules transformed`, built cleanly in `11.34s`)

### 2.2 Python Linter (`ruff check`)

- Command: `python -m ruff check` on all 16 modified/added Python backend & Alembic files
- Result: **Passed** (`All checks passed!`)

### 2.3 PostgreSQL 16 Alembic Migration Verification

- Temporary DB round-trip (`tc_mig_test_tmp`):
  - `alembic upgrade head` (`"" -> cc32ff675d54 -> 9f4a2b8c1d7e`): **Passed**
  - `alembic downgrade -1` (`9f4a2b8c1d7e -> cc32ff675d54`): **Passed**
  - `alembic upgrade head` (`cc32ff675d54 -> 9f4a2b8c1d7e`): **Passed**
- Development DB (`thulasiconnect_dev`):
  - `alembic current`: **`9f4a2b8c1d7e (head)`**
  - `pg_indexes` check confirmed all 3 new non-destructive indexes exist on `public`:
    - `ix_medicine_requests_created_by_user_id` on `medicine_requests`
    - `ix_med_requests_branch_created` on `medicine_requests`
    - `ix_followups_branch_status_due` on `follow_ups`

### 2.4 Backend API, RBAC, Metrics Reconciliation, Transcription & WebSocket Tests

- Command: `pytest tests/test_backend_api.py tests/test_transcription_providers.py -v`
- Result: **17 passed in 22.12s** (0 failures, 0 skipped):
  - `test_health_endpoint` — PASSED
  - `test_authentication_login_invalid_logout_and_reset` — PASSED
  - `test_rbac_hierarchical_isolation_enforced_in_backend` — PASSED
  - `test_call_registration_transcript_requests_and_followups_lifecycle` — PASSED
  - `test_transcription_websocket_in_memory_and_ollama_extraction` — PASSED
  - `test_shopaid_csv_fallback_and_reports_csv_export` — PASSED
  - `test_rbac_permission_revocation_and_self_role_guard` — PASSED
  - `test_metrics_reconciliation_admin_dashboard_and_customer_crud` — PASSED
  - `test_admin_system_health_endpoint_rbac_and_live_checks` — PASSED
  - `test_provider_selection_and_status` — PASSED
  - `test_unknown_provider_raises_clear_error` — PASSED
  - `test_indiaspeaks_placeholder_fails_clearly_without_network` — PASSED
  - `test_non_silent_fallback_behaviour` — PASSED
  - `test_normalizer_does_not_fabricate_missing_fields` — PASSED
  - `test_faster_whisper_provider_still_transcribes_real_sample_wav` — PASSED
  - `test_normalized_transcript_feeds_medicine_extraction_unchanged` — PASSED
  - `test_websocket_and_status_provider_contract_and_indiaspeaks_failure` — PASSED
- Command: `python tests/test_transcription.py`
- Result: **Passed** (exited cleanly with code 0; verified Faster-Whisper sample WAV transcription).

---

## 3. Production Deployment & Residual Notes

1. **Production Database Migration:** Before deploying updated backend code to Render Free, ensure the Render deployment command executes `alembic upgrade head` (already configured in `deployment/migrate.sh`) so `9f4a2b8c1d7e` creates the 3 new indexes cleanly without touching existing rows.
2. **Expected Platform Constraint (Render Free Sleep):** Render Free containers still spin down after 15 minutes of zero inbound traffic (~30–60 s platform cold boot). Per constraints, no keep-alive pinging was added; once awake, lower RAM usage (zero eager `faster_whisper`/`ctranslate2` load), `15 s` scheduler boot delay, `GZipMiddleware`, and SQL-aggregated dashboards improve responsiveness on the Free container.
3. **Working Tree State:** Changes are left uncommitted in the local workspace (no `git commit` or `git push` executed).
