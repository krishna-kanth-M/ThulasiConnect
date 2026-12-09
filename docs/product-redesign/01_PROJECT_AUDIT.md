# THULASICONNECT — COMPLETE PROJECT & CODEBASE AUDIT

**Document Identifier:** TC-REDESIGN-01  
**Audit Date:** 2026-11-27  
**Auditors:** Principal Software Architect, Senior Full-Stack Engineer, Pharmacy Product Designer  
**Scope:** Complete Codebase Inspection (Frontend, Backend, Database, Auth, APIs, Workflows)  
**Status:** `AUDIT COMPLETE — READY FOR REDESIGN SPECIFICATION`  

---

## 1. ARCHITECTURAL TOPOLOGY

The ThulasiConnect platform operates as an integrated 3-tier enterprise architecture:

```
┌────────────────────────────────────────────────────────┐
│             REACT 19 SPA (Vite 6 / Tailwind)           │
│  Port 5173 • 14 Protected Pages • Zero-Mock Security    │
└──────────────────────────┬─────────────────────────────┘
                           │ (HTTP REST / WebSocket /api/*)
┌──────────────────────────▼─────────────────────────────┐
│               FASTAPI ASGI RUNTIME (Python 3.13)       │
│  Port 8000 • 13 APIRouters • 58 REST + 1 WS Endpoint   │
│  Advisory Locked Scheduler (Lock ID: 84251293)         │
│  Faster-Whisper Base INT8 (In-Memory CPU Inference)    │
└──────────────────────────┬─────────────────────────────┘
                           │ (postgresql+psycopg Connection Pool)
┌──────────────────────────▼─────────────────────────────┐
│               POSTGRESQL 16 CLUSTER                    │
│  Port 5432 • 26 Application Tables + alembic_version   │
│  Current Migration Revision: cc32ff675d54              │
└────────────────────────────────────────────────────────┘
```

---

## 2. FRONTEND PAGES & USER EXPERIENCE AUDIT

### 2.1 Current Page Inventory (14 Pages in `frontend/src/pages/`)
1. **`LoginPage.tsx`**: Clean, zero-mock authentication form requiring real Argon2id validation.
2. **`DashboardPage.tsx`**: Multi-role dashboard showing metric cards, telephony status notice, and Recharts bar charts.
   - *Friction:* Pharmacists are shown complex charts and organization metrics rather than actionable daily call queues and callback reminders.
3. **`LiveCallDeskPage.tsx`**: Browser microphone live audio streaming via WebSocket with real-time text segment transcription and AI extraction drawer.
4. **`CallsPage.tsx`**: Call log directory with date and status filters.
5. **`CallDetailPage.tsx`**: Deep view of a single call session, transcript segments, and linked medicine requests.
6. **`CustomersPage.tsx`**: Customer directory with phone search and call history.
7. **`RequestsPage.tsx`**: Medicine request lifecycle management table with status progression and item breakdown.
8. **`FollowUpsPage.tsx`**: Callback task list and supervisor escalations.
   - *Friction:* Follow-ups and escalations are split across multiple disparate modals and sub-tabs.
9. **`EmployeesPage.tsx`**: Employee list and performance metrics (calls attended, requests handled, TAT).
10. **`BranchesPage.tsx`**: Multi-branch listing and metadata configuration.
11. **`ZonesPage.tsx`**: Regional zone and zonal manager configuration.
    - *Decision:* **REDUNDANT.** Operational Zonal Manager role is being decommissioned.
12. **`ReportsPage.tsx`**: Filterable reporting engine with signed CSV exports.
13. **`NotificationsPage.tsx`**: In-app alert inbox for reminders and escalations.
14. **`AdministrationPage.tsx` & `SystemHealthPage.tsx`**: User provisioning, role assignment, and system diagnostics.

### 2.2 Navigation Menu Audit (`frontend/src/layouts/AppLayout.tsx`)
- Currently contains **14 navigation items**, creating unnecessary visual clutter for store pharmacists who only need to handle calls, customers, requests, and follow-ups.
- Navigation lacks role-specific operational prioritization.

---

## 3. BACKEND SUBSYSTEMS & API INVENTORY

### 3.1 Router & Endpoint Inventory (13 Routers, 59 Endpoints in `backend/app/routers/`)

| Router Module | Prefix | Endpoints | Responsibilities & Data Handled |
| :--- | :--- | :---: | :--- |
| **`auth.py`** | `/api/auth` | 4 | Employee login (`/login`), profile (`/me`), logout (`/logout`), token refresh. |
| **`users.py`** | `/api/users` | 5 | User CRUD, password management, role mapping, account deactivation. |
| **`organization.py`** | `/api/branches`, `/api/zones` | 8 | Branch and zone metadata, operating hours, manager linkages. |
| **`customers.py`** | `/api/customers` | 4 | Customer search, create, update, and telephone deduplication. |
| **`calls.py`** | `/api/calls` | 5 | Inbound call registration, status updates, outcome attribution. |
| **`transcription.py`** | `/api/transcription`, `/api/ws` | 3 | Real-time PCM audio streaming (WebSocket) + transcript persistence. |
| **`requests.py`** | `/api/requests` | 4 | 8-state medicine request lifecycle, item pricing, status transitions. |
| **`followups.py`** | `/api/followups`, `/api/escalations`| 6 | Callback scheduling, manual evaluation trigger, supervisor escalations. |
| **`dashboard.py`** | `/api/dashboard` | 1 | RBAC-scoped KPI metric calculation (`/overview?days=X`). |
| **`notifications.py`** | `/api/notifications` | 4 | In-app user notifications, unread counters, mark-read operations. |
| **`reports.py`** | `/api/reports` | 4 | Aggregated operational reports + streaming CSV export downloads. |
| **`integrations.py`** | `/api/integrations` | 4 | Shopaid ERP catalog search, CSV fallback ingestion, status checks. |
| **`system_health.py`**| `/api/health`, `/api/admin` | 7 | Health diagnostics, DB latency ping, advisory scheduler status. |

### 3.2 Security, Password Hashing & Tokens
- **Password Hashing:** Argon2id (`argon2-cffi`) using high-memory, multi-pass cryptographic hashing with secure salts.
- **JWT Lifespan:** 480 minutes (8 hours) using HS256 signatures with unique cryptographic JWT IDs (`jti`).
- **Revocation:** Logout writes the `jti` to `revoked_tokens` table. Every authenticated request verifies against this blocklist.

---

## 4. DATABASE SCHEMA AUDIT (26 APPLICATION TABLES)

```
[Identity & Access]
  ├── users (8 rows)
  ├── roles (5 rows: pharmacist, branch_manager, zonal_manager, owner, system_admin)
  ├── permissions (51 rows)
  ├── user_roles (8 rows)
  ├── role_permissions (81 rows)
  ├── employees (6 rows)
  ├── revoked_tokens (34 rows)
  └── password_reset_tokens (5 rows)

[Organization & Territory]
  ├── zones (2 rows: TN-WEST, TN-SOUTH)
  └── branches (3 rows: CBE-RSP, CBE-GP, MDU-KKN)

[Operations & Telephony]
  ├── customers (6 rows)
  ├── calls (9 rows)
  └── call_outcomes (8 rows)

[Prescription & Requests]
  ├── medicine_requests (7 rows)
  ├── medicine_request_items (12 rows)
  └── request_status_history (13 rows)

[Workflow, SLAs & Escalations]
  ├── follow_ups (6 rows)
  ├── escalations (11 rows)
  ├── notifications (26 rows)
  └── audit_logs (219 rows)

[Intelligence & Integrations]
  ├── call_transcripts (6 rows)
  ├── transcript_segments (6 rows)
  ├── speakers (6 rows)
  ├── shopaid_catalog_items (2 rows)
  ├── integration_configs (3 rows)
  └── app_settings (0 rows, fallback to config defaults)
```

---

## 5. ZONAL MANAGER ROLE DETAILED AUDIT

### 5.1 Touchpoints Discovered
1. **RBAC Definition (`backend/app/core/rbac.py`):**
   - Constant: `ROLE_ZONAL_MANAGER = "zonal_manager"`
   - Hierarchy level: `3` (sandwiched between `branch_manager` and `owner`).
   - Permissions assigned: `calls:read_zone`, `requests:read_zone`, `followups:read_zone`, `escalations:read_zone`, `escalations:manage_zone`, `performance:read_zone`, `zones:read`, `reports:zone`.
   - Data scope: `DATA_SCOPE_ZONE = "zone"`.
2. **Escalation Service (`backend/app/services/escalation_service.py`):**
   - Escalation Level 2 targets `zonal_manager` at threshold `+240 minutes` (`escalation_zonal_manager_overdue_minutes`).
   - Queries `zone.zonal_manager_user_id` to deliver Level 2 notifications.
3. **Database Records (`thulasiconnect_dev`):**
   - 2 existing users hold this role:
     - User 3: `zonal.west@thulasipharmacy.local` (Karthik Subramanian)
     - User 4: `zonal.south@thulasipharmacy.local` (Meenakshi Sundaram)
   - `zones.zonal_manager_user_id` foreign keys exist pointing to these users.
4. **Frontend Navigation & Pages:**
   - Sidebar item `/zones` (`ZonesPage.tsx`).
   - Dashboard role view: `Zonal Supervision Dashboard`.

### 5.2 Decommissioning Strategy
- Remove `zonal_manager` as an assignable, authenticable operational user role.
- Retain `zones` table strictly as **optional administrative metadata** (regional tagging for branches) so existing foreign keys `branches.zone_id` and historical audit logs remain 100% intact.
- Collapse the escalation hierarchy:
  - **Level 1:** Assigned Pharmacist callback reminder.
  - **Level 2:** Branch Manager escalation (task overdue past configured threshold).
  - **Critical Escalation:** Owner / Director alert (severe SLA breach requiring chain-wide intervention).

---

## 6. WORKFLOW & INTEGRATION REALITY

1. **Audio Privacy Guard (`AUDIO_STORAGE_ENABLED=false`):**
   - Confirmed in code and tests. Audio buffers exist solely in transient memory for chunked Faster-Whisper transcription. Zero WAV/MP3 files are written to disk.
2. **AI Inference & Hardware Sizing:**
   - Faster-Whisper Base INT8 CPU runs stably (~390 MB RAM, ~1.2s latency per 4s chunk).
   - Local Ollama is kept offline on this 8 GB machine to prevent physical memory thrashing; regex heuristic extraction is used locally with 0 MB memory overhead.
3. **Shopaid ERP Integration:**
   - Real REST adapter is architected, but currently operates in local catalog / CSV fallback mode due to unconfigured live enterprise credentials.
4. **Telephony Carrier Webhooks:**
   - Real carrier webhook format is supported, but operates locally via manual call registration and browser microphone test mode.
