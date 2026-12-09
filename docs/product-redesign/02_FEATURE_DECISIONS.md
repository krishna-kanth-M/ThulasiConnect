# THULASICONNECT — FEATURE DECISIONS & SCOPE RATIONALIZATION

**Document Identifier:** TC-REDESIGN-02  
**Date:** 2026-11-27  
**Guiding Principle:** *"Simplicity for employees. Visibility for management. Accountability throughout the organisation."*  
**Classification Categories:**
- **KEEP:** Essential to daily retail pharmacy operations.
- **SIMPLIFY:** Valuable, but currently over-engineered or fragmented across too many screens.
- **REMOVE:** Redundant, misaligned with the simplified operating model, or adds administrative friction.
- **DEFER:** Useful in future enterprise phases, but unnecessary for the immediate core operational workflow.

---

## 1. COMPREHENSIVE FEATURE DECISION MATRIX

| Feature / Subsystem | Current State | Decision | Architectural Rationale & Simplification Plan |
| :--- | :--- | :---: | :--- |
| **Zonal Manager Role** | Active operational role in RBAC, permissions, dashboard, escalation | **REMOVE** | Eliminates middle-tier management friction. Store pharmacists report to Branch Managers, and Branch Managers report directly to Executive Leadership (Owner). |
| **Pharmacist Role** | Branch call desk operator with self-scoped data access | **KEEP** | Core operational worker role. Streamlined to focus on calls, customers, requests, callbacks, and notifications. |
| **Branch Manager Role** | Branch supervisor with branch-scoped data access | **KEEP** | Core supervisory role. Expanded to handle all store escalations and staff reassignment directly. |
| **Owner / Director Role** | Executive authority with organization-wide visibility | **KEEP** | Essential for pharmacy chain directors to monitor network performance, branch comparisons, and critical escalations. |
| **Zone Management Page (`/zones`)** | Standalone CRUD page for geographic zones | **REMOVE** | Standalone page removed. Zone names retained in DB strictly as optional organizational tags on branches. |
| **Pharmacist Dashboard** | Shows complex aggregate Recharts bar charts and period selectors | **SIMPLIFY** | Remove historical charts. Replace with daily welcome header, primary action buttons, 4 real-time stat counters, and actionable "Today's Work" task queue. |
| **Branch Manager Dashboard** | Generic charts and metrics | **SIMPLIFY** | Focus on branch bottleneck identification: overdue callbacks, unassigned requests, open escalations, and employee activity. |
| **Navigation Sidebar** | 14 separate menu items causing visual clutter | **SIMPLIFY** | Consolidate to clean 10-item navigation. Only display authorized pages for the active role. Remove standalone `/zones` and `/system-health` items. |
| **Live Call Desk & ASR** | Standalone `/live-call` page + modal | **SIMPLIFY** | Integrate "Start / Manage Call" workflow directly into the Calls dashboard and header quick-action, keeping Faster-Whisper Base INT8 active in memory. |
| **Audio Privacy Invariant** | Transient memory streaming only (`AUDIO_STORAGE_ENABLED=false`) | **KEEP** | Zero audio files stored on disk. Mandatory legal and privacy compliance for customer patient calls. |
| **Customer Directory** | Search by phone, create, deduplicate, call history | **KEEP** | Essential CRM capability for retail pharmacy repeat customers. |
| **Medicine Request Lifecycle** | 8 arbitrary statuses with loose transitions | **SIMPLIFY** | Align strictly with physical pharmacy prescription fulfillment: `Requested` → `Accepted` → `Sourcing / Transfer in progress` → `Received at branch` → `Customer notified` → `Collected` (plus `Cancelled` / `Unable to fulfil`). |
| **Follow-ups & Escalations** | Split across disparate modals, tabs, and duplicate views | **SIMPLIFY** | Unify into one coherent management view with 5 status tabs: `Due Today`, `Upcoming`, `Overdue`, `Escalated`, `Completed`. |
| **3-Tier Escalation Engine** | L1 (+60m BM), L2 (+240m ZM), L3 (+1440m Owner) | **SIMPLIFY** | Collapse out Zonal Manager: L1 = Staff Reminder; L2 = Branch Manager Escalation; Critical = Owner Executive Alert. |
| **Advisory Lock Concurrency** | PostgreSQL `pg_try_advisory_lock(84251293)` | **KEEP** | Protects multi-container background worker execution with zero duplicate runs. |
| **Reports & CSV Exports** | 4 streaming CSV reports with role scoping | **SIMPLIFY** | Preserve daily/weekly/monthly call, medicine request, and branch SLA exports. Remove zone filter parameters. |
| **Shopaid ERP Integration** | Local catalog item table + CSV fallback | **KEEP** | Operates cleanly on local catalog + CSV fallback. Keep live API connection deferred until production API keys are provided. |
| **Telephony / PBX Webhooks** | Manual phone logging + browser microphone test mode | **KEEP** | Local manual call logging and browser audio work without external PBX contracts. Carrier SIP webhooks deferred to cloud production. |
| **Local Ollama Daemon** | Offline local LLM instance | **DEFER** | Kept disabled on 8 GB RAM laptop to prevent OOM thrashing. Deterministic heuristic extraction engine remains active (< 2ms, 0 MB overhead). |
| **System Health Diagnostics** | Standalone `/system-health` page | **SIMPLIFY** | Consolidate into Administration / Settings tab for Owner and Administrator roles. |

---

## 2. DEPENDENCIES & MIGRATION IMPLICATIONS

### 2.1 Database & Data Safety Guarantees
- **No Dropped Tables:** The `zones` table will **NOT** be dropped. It will be preserved as passive administrative metadata to ensure all historical foreign keys `branches.zone_id` remain intact.
- **User Role Migration:** Users currently assigned role `zonal_manager` will be safely updated in `user_roles` to either `branch_manager` (assigned to their home branch) or retained in deactivated state. No user accounts or audit logs will be deleted.
- **Escalation Table Safety:** Existing records in `escalations` with `escalation_level=2` and `target_role='zonal_manager'` remain in the database for historical audit trails. Future Level 2 escalations will directly target `branch_manager`, and Critical escalations will target `owner`.

### 2.2 API Contract Compatibility
- Endpoints supporting `scope_level in ("branch", "zone")` will have zone branching gracefully collapsed into branch/org scopes. Existing API routes will return backwards-compatible response structures so no frontend breakages occur.
