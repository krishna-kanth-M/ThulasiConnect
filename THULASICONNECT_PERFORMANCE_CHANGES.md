# ThulasiConnect — Performance Optimization Changes

**Date:** December 3, 2026  
**Target Stack:** React 19 + Vite + TypeScript (Vercel) | FastAPI + Python 3.13 + Docker (Render Free) | PostgreSQL 16 (Render Free)

This document summarizes every optimization implemented across Phases B–F to reduce initial frontend load time, eliminate N+1 and cartesian SQL patterns, shift dashboard analytics into PostgreSQL, compress HTTP payloads, prevent synchronous AI/Faster-Whisper overhead on status probes, and minimize background scheduler load on Free-tier infrastructure.

---

## 1. Frontend Optimizations (Phase B)

| File | Change Summary | Purpose |
|---|---|---|
| [frontend/vite.config.ts](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/vite.config.ts) | Configured `build.rollupOptions.output.manualChunks` separating `vendor-react`, `vendor-router`, `vendor-query`, `vendor-icons`, and `vendor-charts` (`recharts`). | Enables long-term browser caching per vendor library and isolates heavy charting code from core app routes. |
| [frontend/src/App.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/App.tsx) | Converted `AppLayout` and all 14 authenticated route pages to `React.lazy(...)` wrapped in `<Suspense>`, keeping `LoginPage` eager. Set `QueryClient` defaults (`staleTime: 30_000`, `gcTime: 300_000`, `retry: 1`, `refetchOnWindowFocus: false`). | Cuts initial `/login` JS bundle by 61.1% (uncompressed) and avoids redundant refetch bursts across route switches. |
| [frontend/src/components/CallVolumeTrendChart.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/components/CallVolumeTrendChart.tsx) | Extracted the Recharts `BarChart` visualization from `DashboardPage.tsx` into a standalone lazy-loaded component. | Keeps `vendor-charts` (`395.55 kB` / `108.81 kB` gzip) out of `/login` and roles without trend charts. |
| [frontend/src/pages/DashboardPage.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/pages/DashboardPage.tsx) | Replaced static `recharts` imports with `React.lazy(() => import('../components/CallVolumeTrendChart'))` + `<Suspense>`. | Defers Recharts download and parse until trend chart rendering is needed. |
| [frontend/src/hooks/useDebouncedValue.ts](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/hooks/useDebouncedValue.ts) | Added reusable `useDebouncedValue<T>(value, delayMs = 300)` hook. | Prevents keystroke-by-keystroke search API storms on Render Free. |
| [frontend/src/pages/CallsPage.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/pages/CallsPage.tsx), [RequestsPage.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/pages/RequestsPage.tsx), [CustomersPage.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/pages/CustomersPage.tsx), [LiveCallDeskPage.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/pages/LiveCallDeskPage.tsx) | Applied search input debouncing (`300 ms`; `250 ms` timer debounce in `LiveCallDeskPage`) and `staleTime: 300_000` for static reference queries (`/api/branches`, `/api/employees`, `/api/call-outcomes`). | Reduces repeated metadata queries and typing-induced backend traffic. |
| [frontend/src/pages/FollowUpsPage.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/pages/FollowUpsPage.tsx), [ReportsPage.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/pages/ReportsPage.tsx) | Set `staleTime: 300_000` on static `/api/branches` reference queries. | Reuses cached branch list across navigation. |
| [frontend/src/layouts/AppLayout.tsx](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/src/layouts/AppLayout.tsx) | Configured `/api/notifications/unread-count` polling with `staleTime: 30_000`, `refetchInterval: 60_000`, `refetchOnWindowFocus: true`. | Halves passive background polling while refreshing immediately when the tab regains focus. |

---

## 2. Backend Core, Compression & Query Optimizations (Phase C)

| File | Change Summary | Purpose |
|---|---|---|
| [backend/app/core/database.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/core/database.py) | Tuned SQLAlchemy engine pool to `pool_size=3`, `max_overflow=4`, `pool_recycle=300` (with existing `pool_pre_ping=True` and `connect_timeout=5`). | Fits conservatively within Render Free PostgreSQL connection caps and recycles stale connections every 5 min. |
| [backend/app/main.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/main.py) | Added `GZipMiddleware(minimum_size=500)`. | Compresses JSON payloads >= 500 B by ~84–91% over the wire while passing WebSockets (`/api/ws/transcription/live`) cleanly. |
| [backend/app/core/rbac.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/core/rbac.py) | Switched `User.user_roles` and `Role.role_permissions` in `load_user_with_rbac` from cartesian `joinedload` to `selectinload`. Combined `Branch.id` and `Branch.zone_id` lookups in `resolve_auth_context` for `branch` scope and reused loaded `user.branch` for `self` scope. | Eliminates multi-collection row multiplication and reduces redundant scope queries without changing permissions or RBAC guarantees. |
| [backend/app/routers/calls.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/calls.py) | Replaced per-row N+1 counts (`3N`) with `_serialize_calls_batch` using grouped `IN (...)` queries for `MedicineRequest`, `FollowUp`, and `CallTranscript`. Added optional `offset: int = Query(default=0, ge=0)` to `list_calls`. | Cuts `GET /api/calls` SQL queries from `74` (`3N + 4`) to a constant `10` SQL regardless of row count. |
| [backend/app/routers/customers.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/customers.py) | Replaced per-customer `COUNT(Call.id)` loop with `_customers_out_batch` grouped `IN (...)` query and added optional `offset: int = Query(default=0, ge=0)`. | Cuts `GET /api/customers` from `1 + N` (`11` SQL) to constant `8` SQL. |
| [backend/app/routers/organization.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/organization.py) | Replaced per-zone and `3N` per-branch loops with `_zones_out_batch` and `_branches_out_batch` batch `GROUP BY` queries (`employee_count`, `pharmacist_count`, shared `branch_manager_user_id` counts). | Eliminates `3N` N+1 queries on `/api/branches` (`14` -> `10` SQL constant). |
| [backend/app/routers/requests.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/requests.py) | Replaced cartesian `joinedload(items)` + `joinedload(status_history)` with `selectinload`, and added optional `offset: int = Query(default=0, ge=0)` to `list_requests`. | Eliminates `items x status_history` row multiplication across request lists while keeping response schemas identical. |
| [backend/app/routers/dashboard.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/dashboard.py) | Rewrote `get_dashboard_overview` KPIs + `trend_7d`, `_compute_branch_metrics`, `_compute_employee_metrics`, and `_build_system_admin_summary` pharmacist counts to execute PostgreSQL `COUNT`/`CASE`/`GROUP BY` aggregations instead of fetching full ORM rows and running Python `O(branches * rows)` loops. Uses `timezone('UTC', started_at)::date` for exact UTC day buckets and SQL `EXTRACT(EPOCH FROM ...)` for `avg_resolution_hours`. | Keeps Render 512 MB memory footprint flat regardless of historical call/request volume and preserves exact metric parity. |

---

## 3. Database Indexes & Alembic Migration (Phase D)

| File | Change Summary | Purpose |
|---|---|---|
| [backend/app/models/requests.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/models/requests.py), [backend/app/models/workflow.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/models/workflow.py) | Declared `ix_medicine_requests_created_by_user_id`, `ix_med_requests_branch_created`, and `ix_followups_branch_status_due` in SQLAlchemy model metadata. | Keeps ORM metadata synchronized with the new migration. |
| [backend/alembic/versions/9f4a2b8c1d7e_add_performance_indexes.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/alembic/versions/9f4a2b8c1d7e_add_performance_indexes.py) | Non-destructive Alembic revision chained on `cc32ff675d54` creating the 3 approved indexes with `if_not_exists=True` (`downgrade()` drops only those 3 indexes). | Accelerates pharmacist request scope (`created_by_user_id`), period-filtered branch request dashboards (`branch_id, created_at`), and branch overdue follow-up scans (`branch_id, status, due_at`). |

---

## 4. AI / Transcription Status & Background Scheduler (Phases E & F)

| File | Change Summary | Purpose |
|---|---|---|
| [backend/app/services/transcription/faster_whisper_provider.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/transcription/faster_whisper_provider.py) | Replaced eager `import faster_whisper` inside `get_status()` with `importlib.util.find_spec("faster_whisper") is not None` (checking `sys.modules` too). | Drops `transcription_service.get_status()` from `405.16 ms` to `1.75 ms` and avoids loading `faster_whisper`/`ctranslate2` into RAM during health checks while keeping `IndiaSpeaksProvider` untouched. |
| [backend/app/services/ai_extraction_service.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/ai_extraction_service.py) | Reduced local `check_ollama_health()` HTTPX probe timeout from `3.0 s` to `httpx.Timeout(0.8, connect=0.4)`. | Cuts offline local Ollama wait time while preserving instant heuristic mode when `app_env == "production"`. |
| [backend/app/routers/transcription.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/routers/transcription.py) | Converted `get_transcription_and_ai_status` to `async def` and offloaded `check_ollama_health()` to `await asyncio.to_thread(check_ollama_health)`. | Prevents local Ollama health checks from blocking FastAPI's asyncio event loop (and live WebSockets). |
| [backend/app/services/escalation_service.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/escalation_service.py) | Added fast early exit when `overdue_items` is empty (`1` SQL query total). Combined Owner and System Admin role queries into `_active_users_by_roles`. Batch-preloaded branch manager `User`s, existing `Escalation`s, and candidate `Notification.dedup_key`s in bulk `IN` queries before the loop. | Cuts scheduler cycle SQL queries from `66` (`13` overdue) to `8` (`14` overdue), and `1` SQL query when idle. |
| [backend/app/services/scheduler.py](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/app/services/scheduler.py) | Increased initial scheduler startup delay in `_loop` from `2.0 s` to `15.0 s`. | Eliminates scheduler/API contention immediately after Render Free container wake-up. |
