# ThulasiConnect — Performance Optimization Audit (Phase A)

**Audit Date:** December 3, 2026  
**Deployment Target:** Vercel (Frontend SPA) + Render Free Docker Web Service (FastAPI / Python 3.13) + Render Free PostgreSQL 16  
**Baseline Methodology:** Actual Vite production build inspection (`frontend/dist/assets`) and live local SQLAlchemy query/latency instrumentation (`before_cursor_execute`, `perf_counter`) against PostgreSQL 16 (`thulasiconnect_dev`).

---

## 1. Cold-Start vs. Warm Request Separation

| Metric | Measured Baseline | Notes |
|---|---|---|
| **Backend Cold Module Import (`app.main`)** | **1968.48 ms – 3113.36 ms** | Python 3.13 module imports + SQLAlchemy engine creation. Higher (`~3.1 s`) on first OS cache cold import. |
| **Backend Startup `lifespan()` Boot** | **229.94 ms** (`5` SQL queries) | Idempotent seeding checks (`roles`, `permissions`, `call_outcomes`, `shopaid`, `telephony`) + `EscalationScheduler.start()`. |
| **Cold Render Free Wake-up (Platform)** | **~30–60 s** *(Render Free sleep policy)* | External Render Free sleep cold start occurs after 15 min inactivity; minimizing container import memory and eliminating heavy AI startup keeps warm boot minimal within the 512 MB RAM budget. |
| **Frontend `/login` Cold First Load** | **923,824 bytes JS** (`252.02 kB` gzip) + **32,638 bytes CSS** (`6.65 kB` gzip) | Single monolithic JS chunk loads all 15 routes + `recharts` before rendering `/login`. |
| **STT First Inspection (`GET /api/transcription/status`)** | **2,789.93 ms** | Blocked synchronously by `check_ollama_health()` TCP timeout (`2,588.13 ms` when local Ollama is offline) + eager `import faster_whisper` (`405.16 ms` loading `ctranslate2` + `onnxruntime`). |

---

## 2. Measured Baseline API Latency, SQL Query Count & Payload Sizes

Measured on warm PostgreSQL 16 (`thulasiconnect_dev` seeded dataset):

| Endpoint / Operation | Measured Latency (ms) | SQL Queries | Payload Bytes | Primary Root Cause |
|---|---:|---:|---:|---|
| `POST /api/auth/login` (owner) | 168.80 | 6 | 1,080 | Argon2id CPU verify (~120 ms intentional security cost) + RBAC/scope queries. |
| `GET /api/health` | 43.27 | 1 | 308 | Lightweight `SELECT 1`. |
| `GET /api/auth/me` | 15.87 | 4 | 710 | 7-table cartesian RBAC join + duplicate `Zone`/`Branch` ID queries in `resolve_auth_context`. |
| `GET /api/notifications/unread-count` | 25.77 | 5 | 19 | Runs 4 auth/scope SQL queries every 30 s per open tab even in background tabs. |
| `GET /api/dashboard/overview` (owner, 30d) | 109.17 | 15 | 7,494 | Fetches ALL full ORM rows (`Call`, `MedicineRequest`, `FollowUp`, `Escalation`), loops in Python `O(branches * rows)`, plus `N+1` branch query in `_build_system_admin_summary`. |
| `GET /api/dashboard/overview` (pharmacist, 30d) | 27.88 | 13 | 5,925 | Same full-row fetch pattern; degrades rapidly as call volume grows. |
| `GET /api/calls` | 61.33 | **74** | 17,501 | Severe `3N + 4` N+1 in `_serialize_call()` (`req_count`, `fu_count`, `has_transcript` per call). Uncompressed JSON. |
| `GET /api/requests` | 87.29 | 5 | **22,048** | Cartesian `joinedload(items)` + `joinedload(status_history)` duplicates parent columns; uncompressed JSON. |
| `GET /api/followups` | 23.83 | 5 | 8,760 | Multiple `joinedload`s; uncompressed JSON. |
| `GET /api/customers` | 13.92 | **11** | 1,161 | `1 + N` N+1 query (`COUNT(Call.id)` per customer row). |
| `GET /api/branches` | 22.82 | **14** | 1,652 | `3N` N+1 queries inside `_branch_out()` (`employee_count`, `pharmacist_count`, `shared_manager`). |
| `GET /api/performance/employees` | 23.11 | 10 | 4,182 | Full row hydration for period calls/requests/followups into Python memory. |
| `GET /api/performance/branches` | 17.23 | 9 | 1,338 | Full row hydration + `O(branches * rows)` scans. |
| `GET /api/transcription/status` | **2,789.93** | 70 *(scheduler race)* | 2,484 | Synchronous Ollama 3 s TCP wait (`2,588 ms`) + eager `import faster_whisper` (`405 ms`, loads `ctranslate2`). |
| `EscalationScheduler._run_once_sync` (13 overdue) | 38.35 | **66** | — | Runs `db.get(User)`, `Escalation` check x2, and `Notification` dedup check per follow-up (`~5N` SQL queries every 60 s). |

---

## 3. Detailed Issue-by-Issue Audit

### 3.1 Frontend Performance Issues

1. **Monolithic JS Bundle & Zero Route Lazy Loading**
   - **Location:** [frontend/src/App.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/App.tsx#L7-L22), [frontend/vite.config.ts](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/vite.config.ts#L5-L8)
   - **Why it hurts:** All 15 page components and `recharts` (`BarChart`) are bundled into one `923.82 kB` JS asset (`252.02 kB` gzip). Users opening `/login` must download dashboard analytics and admin code before rendering the sign-in screen.
   - **Proposed Fix:** Convert route pages (keeping `LoginPage` light and fast, or lazy-loading all routes cleanly with `<Suspense>`) and configure Vite `build.rollupOptions.output.manualChunks` (`vendor-react`, `vendor-query`, `vendor-icons`, `vendor-charts`).
   - **Expected Benefit:** Shrinks initial `/login` JS download by >65% and improves first-load parse/TBT on low-end mobile/branch PCs.
   - **Risk:** Low — route transitions show a brief `LoadingState` fallback on first navigation to a new page.

2. **`recharts` Bundled Into Initial App & Non-Chart Roles**
   - **Location:** [frontend/src/pages/DashboardPage.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/pages/DashboardPage.tsx#L17-L26)
   - **Why it hurts:** `recharts` is only used by `DashboardPage` (and only rendered when Branch Manager or Owner trends exist), never for `/login`, Pharmacists, or System Admins.
   - **Proposed Fix:** Extract the chart block into a lazy-loaded `CallVolumeTrendChart.tsx` component imported via `React.lazy()`.
   - **Expected Benefit:** Removes ~350 KB+ unparsed chart code from `/login` and pharmacist workspaces.
   - **Risk:** Low.

3. **Zero Search Debouncing & Duplicate Reference Metadata Calls**
   - **Location:** [CallsPage.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/pages/CallsPage.tsx#L62-L80), [RequestsPage.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/pages/RequestsPage.tsx#L113-L120), [CustomersPage.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/pages/CustomersPage.tsx#L42-L50), [LiveCallDeskPage.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/pages/LiveCallDeskPage.tsx#L151-L165), [App.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/App.tsx#L23-L30)
   - **Why it hurts:** Typing triggers an immediate API call on every character; `staleTime: 0` re-fetches static lists (`/api/branches`, `/api/employees`, `/api/call-outcomes`) on every navigation.
   - **Proposed Fix:** Add reusable `useDebouncedValue(value, 300)`, configure `QueryClient` defaults (`staleTime: 30_000`, `gcTime: 300_000`), and set `staleTime: 300_000` on reference metadata hooks. Also add lightweight page controls (`offset`/`limit`) to `CallsPage`, `RequestsPage`, and `CustomersPage` using backwards-compatible query params.
   - **Expected Benefit:** Cuts redundant API requests during typing and page navigation by ~70–85%.
   - **Risk:** Low.

4. **Background Notification Polling Waste**
   - **Location:** [AppLayout.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/layouts/AppLayout.tsx#L63-L68)
   - **Why it hurts:** Polls `/api/notifications/unread-count` every 30 s regardless of whether the tab is visible (`refetchIntervalInBackground` defaults cleanly when false, but 60 s + `staleTime: 25_000` further cuts Free-tier request load without hurting alerts).
   - **Proposed Fix:** Use `refetchInterval: 60_000`, `staleTime: 30_000`, `refetchOnWindowFocus: true`, and avoid blocking layout rendering while `unreadData` loads.
   - **Expected Benefit:** Halves passive polling requests on Render Free.
   - **Risk:** Minimal (max 30 s additional delay for badge passive update; immediate on focus/action).

### 3.2 Backend & Database Query Issues

5. **N+1 Queries in `calls.py`, `customers.py`, `organization.py`**
   - **Locations:** [calls.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/calls.py#L69-L99), [customers.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/customers.py#L16-L53), [organization.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/organization.py#L25-L115)
   - **Why it hurts:** List endpoints fire 1–3 SQL round-trips *per returned item* (`74` queries for 22 calls; scales linearly to `300+` queries at `limit=100`). Over network TLS between Render Web and Render Postgres, extra round-trips multiply latency.
   - **Proposed Fix:** Add batch lookup helpers (`_serialize_calls_batch`, `_customers_out_batch`, `_branches_out_batch`, `_zones_out_batch`) executing single `GROUP BY` `COUNT(...)` queries across `IN (...)` ID lists. Also add optional `offset: int = Query(default=0, ge=0)` to `list_calls`, `list_requests`, and `list_customers`.
   - **Expected Benefit:** Drops `GET /api/calls` from `74` SQL queries to `~5–8` constant queries regardless of row count.
   - **Risk:** Low — output schemas stay 100% identical.

6. **Over-Fetching & Python Loops in `dashboard.py`**
   - **Location:** [dashboard.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/dashboard.py#L49-L535)
   - **Why it hurts:** `get_dashboard_overview`, `_compute_employee_metrics`, `_compute_branch_metrics`, and `_build_system_admin_summary` download full ORM rows (`Call`, `MedicineRequest`, `FollowUp`, `Escalation`) into 512 MB RAM and run nested Python list comprehensions (`O(branches * calls)`), plus per-branch pharmacist `COUNT` queries.
   - **Proposed Fix:** Replace full row scans with SQL `func.count`, `case(...)`, and `GROUP BY` aggregations computed directly in PostgreSQL 16 (and `select` only needed columns for `avg_resolution_hours`), plus a single `GROUP BY` query in `_build_system_admin_summary`.
   - **Expected Benefit:** Constant memory footprint on 512 MB Render Free and 3–10x speedup as call volume scales.
   - **Risk:** Low–Medium — requires careful parity verification against existing `test_metrics_reconciliation_admin_dashboard_and_customer_crud`.

7. **Cartesian Join Eager-Loading in `requests.py` & `rbac.py`**
   - **Locations:** [requests.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/requests.py#L130-L141), [rbac.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/core/rbac.py#L211-L270)
   - **Why it hurts:** `joinedload` on multiple 1-to-many collections (`items` x `status_history`, `user_roles` x `role_permissions`) multiplies SQL result rows. `resolve_auth_context` runs 2–3 separate topology queries (`Zone.id`, `Branch.id`, `Branch.zone_id`) per HTTP request.
   - **Proposed Fix:** Use `selectinload` for collection relationships (`items`, `status_history`, `user_roles -> ...`); combine `Zone`/`Branch` scope lookup in `resolve_auth_context` cleanly (single `select(Branch.id, Branch.zone_id)` query when needed; avoid redundant queries for `self`/`branch` scopes).
   - **Expected Benefit:** Smaller Postgres wire payloads and fewer SQL queries on every authenticated API call.
   - **Risk:** Low.

8. **PostgreSQL Pool Sizing & Missing HTTP Compression**
   - **Locations:** [database.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/core/database.py#L12-L19), [main.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/main.py#L64-L70)
   - **Why it hurts:** Default `pool_size=5, max_overflow=10` permits up to 15 DB connections (excessive for single-worker Render Free); responses (`22 KB` JSON) lack `GZipMiddleware` compression.
   - **Proposed Fix:** Configure conservative pooling (`pool_size=3, max_overflow=4, pool_recycle=300`) and enable `GZipMiddleware(minimum_size=500)`.
   - **Expected Benefit:** Protects Free PostgreSQL connection limits and cuts JSON network payload bytes by ~70–85%.
   - **Risk:** Very low.

### 3.3 AI / Transcription & Background Scheduler Issues

9. **Synchronous `import faster_whisper` & Blocking `check_ollama_health()`**
   - **Locations:** [faster_whisper_provider.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/transcription/faster_whisper_provider.py#L43-L47), [ai_extraction_service.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/ai_extraction_service.py#L61-L97), [transcription.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/transcription.py#L44-L57)
   - **Why it hurts:** `get_status()` took **405 ms** importing `faster_whisper` + `ctranslate2` into RAM just to check availability; `check_ollama_health()` waited **2,588 ms** synchronously on an unreachable port.
   - **Proposed Fix:** Use `importlib.util.find_spec("faster_whisper")` in `get_status()` (0 MB / <1 ms, model/package loaded ONLY on actual Faster-Whisper inference), make `GET /api/transcription/status` `async def` executing `check_ollama_health()` in `asyncio.to_thread` with a fast `timeout=1.0` for local probes (and reuse an `httpx.Client` cleanly for Ollama calls). Preserve `IndiaSpeaksProvider` as configured/primary architecture cleanly without replacing or breaking it.
   - **Expected Benefit:** Drops `/api/transcription/status` from **~2,790 ms -> ~15–20 ms** (production/cloud) or **< 1,050 ms** (local offline Ollama) and saves ~100 MB+ RAM when Faster-Whisper isn't invoked.
   - **Risk:** Very low.

10. **Scheduler N+1 Burst Queries (`66` queries for 13 overdue items)**
    - **Locations:** [escalation_service.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/escalation_service.py#L91-L247), [scheduler.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/scheduler.py#L111-L127)
    - **Why it hurts:** Executes per-item queries for `Escalation`, `User` (`db.get`), and `Notification.dedup_key` inside the loop (`~5N` SQL queries), plus loads `owners`, `admins`, and `AppSetting` even when zero overdue items exist.
    - **Proposed Fix:** Early-exit after fetching `overdue_items`: if `not overdue_items`, skip policy/owners/admins/dedup queries (`1` lightweight query total!). When overdue items exist, preload all existing `Escalation`s, branch manager `User`s, and existing `Notification.dedup_key`s in **3 bulk `IN` queries** before the loop. Also delay initial startup tick from `2.0s` to `15.0s` so initial HTTP health/boot requests never contend with the first scheduler cycle.
    - **Expected Benefit:** Drops scheduler SQL count from `66` queries -> `~7` queries (when overdue items exist) or `1` query (when idle), and removes boot contention.
    - **Risk:** Low — deduplication keys and state transitions remain identical.

---

## 4. Proposed Database Changes (Phase D — Review List Before Implementation)

All schema changes below are **strictly non-destructive `CREATE INDEX` additions** delivered via a single new Alembic revision chained cleanly onto `cc32ff675d54` (no table/column drops, no duplicate indexes):

| Proposed Index Name | Table & Columns | Query Justification |
|---|---|---|
| `ix_medicine_requests_created_by_user_id` | `medicine_requests (created_by_user_id)` | Used in `list_requests` (`self` scope `OR` clause), `get_dashboard_overview` (`self`), and `_compute_employee_metrics` (`IN (user_ids)`). Currently unindexed. |
| `ix_med_requests_branch_created` | `medicine_requests (branch_id, created_at)` | Covers period-filtered branch queries in `get_dashboard_overview`, `reports.py`, and `_compute_branch_metrics`. |
| `ix_followups_branch_status_due` | `follow_ups (branch_id, status, due_at)` | Covers overdue backlog scans per branch in `get_dashboard_overview` and `_compute_branch_metrics`. |

*(Existing indexes already cover `calls(branch_id, started_at)`, `calls(employee_id, started_at)`, `follow_ups(status, due_at)`, `notifications(recipient_user_id, is_read, created_at)`, and `escalations(branch_id, status)` — those will NOT be duplicated.)*
