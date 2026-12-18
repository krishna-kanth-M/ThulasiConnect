# ThulasiConnect — Multi-Tenant Database Isolation and Permission Architecture Assessment (Revised)

**Date:** 2026-12-11  
**Status:** Assessment & Design Only — Stage 1 NOT YET Authorised (No code, schema, migrations, or data modified)  
**Current Alembic Head:** `d8e4a1c2b3f5` (28 tables in `public` schema)

---

## 1. Current Architecture Findings

ThulasiConnect is currently a **single-tenant, multi-branch** application:
- **No `organizations` table exists.** All 28 tables in `public` assume a single pharmacy business (Thulasi Pharmacy).
- **Branch-level isolation only:** `users` and `employees` link to `branches` (and `zones`), and RBAC enforces branch boundaries for `pharmacist` and `branch_manager`, while `owner` has cross-branch supervisory access across the entire database.
- **Global singletons:** `app_settings`, `integration_configs`, `medicine_catalog`, `customers`, `calls`, `medicine_requests`, `follow_ups`, `escalations`, `notifications`, and `audit_logs` have no `organization_id` column.
- **Background Scheduler:** `app/main.py` runs a single periodic scheduler evaluating overdue follow-ups and escalations globally across all rows.
- **WebSocket:** `/api/ws/transcription/live` authenticates via first-frame JWT and enforces `live_call:use` (excluding `owner`), but has no `organization_id` context.

---

## 2. Confirmed Architectural Decisions

1. **User Email Uniqueness:** `users.email` remains **globally unique** across all organisations (simple login without requiring an organisation slug).
2. **Customer Phone Uniqueness:** `customers` phone uniqueness is **organisation-scoped** using normalised phone numbers: `UNIQUE (organization_id, normalized_phone)`.
3. **Zones Retention:** `zones` is **retained temporarily** and scoped to `organization_id` until existing usage is fully audited.

---

## 3. Composite Relationship Integrity (Cross-Tenant FK Prevention)

To prevent a record in Organisation A from ever referencing a parent record in Organisation B:
- Parent tenant tables (`zones`, `branches`, `users`, `employees`, `customers`, `calls`, `call_transcripts`, `medicine_requests`) add a composite unique constraint: `UNIQUE (organization_id, id)`.
- Child tenant tables enforce **composite foreign keys** `(organization_id, <parent>_id) REFERENCES <parent>(organization_id, id)`:
  - `branches(organization_id, zone_id) -> zones(organization_id, id)` (when `zone_id IS NOT NULL`)
  - `employees(organization_id, branch_id) -> branches(organization_id, id)`
  - `calls(organization_id, branch_id) -> branches(organization_id, id)` and `(organization_id, customer_id) -> customers(organization_id, id)`
  - `call_transcripts(organization_id, call_id) -> calls(organization_id, id)`
  - `transcript_segments(organization_id, transcript_id) -> call_transcripts(organization_id, id)`
  - `speakers(organization_id, call_id) -> calls(organization_id, id)`
  - `medicine_requests(organization_id, branch_id) -> branches(organization_id, id)`, `(organization_id, customer_id) -> customers(organization_id, id)`, and `(organization_id, call_id) -> calls(organization_id, id)`
  - `medicine_request_items(organization_id, request_id) -> medicine_requests(organization_id, id)`
  - `request_status_history(organization_id, request_id) -> medicine_requests(organization_id, id)`
  - `follow_ups(organization_id, branch_id) -> branches(organization_id, id)` and `(organization_id, request_id) -> medicine_requests(organization_id, id)`
  - `escalations(organization_id, branch_id) -> branches(organization_id, id)` and `(organization_id, follow_up_id) -> follow_ups(organization_id, id)`

---

## 4. Table-by-Table Organisation Ownership Matrix (All 28 Existing Tables)

| Current Table | Ownership Scope | Proposed Schema Change | Foreign Key / Unique / Index | Migration Dependency |
|---|---|---|---|---|
| `organizations` *(new)* | **Organization** | New table (`id`, `name`, `slug`, `is_active`, `created_at`, `updated_at`) | `UNIQUE(slug)` | Step 1 |
| `organization_settings` *(new)* | **Organization** | New table (`id`, `organization_id`, `key`, `value`, `updated_at`) | `FK -> organizations(id)`, `UNIQUE(organization_id, key)` | After `organizations` |
| `user_branch_assignments` *(new)* | **Branch** | New join table (`id`, `organization_id`, `user_id`, `branch_id`, `is_primary`) | Composite FKs to `users(organization_id, id)` & `branches(organization_id, id)`, `UNIQUE(user_id, branch_id)` | After `users`, `branches` |
| `zones` | **Organization** | Add `organization_id` (temporary retention) | `FK -> organizations(id)`, `UNIQUE(organization_id, id)`, `IX(organization_id)` | After `organizations` |
| `branches` | **Organization** | Add `organization_id` | `FK -> organizations(id)`, `UNIQUE(organization_id, id)`, `UNIQUE(organization_id, code)`, composite FK to `zones` | After `zones` |
| `users` | **Organization** | Add `organization_id` | `FK -> organizations(id)`, `UNIQUE(organization_id, id)`, global `UNIQUE(email)`, `IX(organization_id)` | After `organizations` |
| `employees` | **Organization / Branch** | Add `organization_id` | Composite FK to `branches(organization_id, id)`, `UNIQUE(organization_id, id)` | After `branches` |
| `customers` | **Organization** | Add `organization_id`, `normalized_phone` | `FK -> organizations(id)`, `UNIQUE(organization_id, id)`, `UNIQUE(organization_id, normalized_phone)` | After `organizations` |
| `calls` | **Organization / Branch** | Add `organization_id` | Composite FKs to `branches`, `customers`, `UNIQUE(organization_id, id)`, `IX(organization_id, branch_id, created_at)` | After `branches`, `customers` |
| `call_transcripts` | **Organization** | Add `organization_id` | Composite FK to `calls(organization_id, id)`, `UNIQUE(organization_id, id)` | After `calls` |
| `transcript_segments` | **Organization** | Add `organization_id` | Composite FK to `call_transcripts(organization_id, id)`, `IX(organization_id, transcript_id)` | After `call_transcripts` |
| `speakers` | **Organization** | Add `organization_id` | Composite FK to `calls(organization_id, id)` | After `calls` |
| `medicine_requests` | **Organization / Branch** | Add `organization_id` | Composite FKs to `branches`, `customers`, `calls`, `UNIQUE(organization_id, id)` | After `calls` |
| `medicine_request_items` | **Organization** | Add `organization_id` | Composite FK to `medicine_requests(organization_id, id)` | After `medicine_requests` |
| `request_status_history` | **Organization** | Add `organization_id` | Composite FK to `medicine_requests(organization_id, id)` | After `medicine_requests` |
| `follow_ups` | **Organization / Branch** | Add `organization_id` | Composite FKs to `branches`, `medicine_requests`, `UNIQUE(organization_id, id)` | After `medicine_requests` |
| `escalations` | **Organization / Branch** | Add `organization_id` | Composite FKs to `branches`, `follow_ups` | After `follow_ups` |
| `notifications` | **Organization** | Add `organization_id` | Composite FK to `users(organization_id, id)`, `IX(organization_id, user_id, is_read)` | After `users` |
| `audit_logs` | **Organization** | Add `organization_id` (nullable for system-level events) | `FK -> organizations(id)`, `IX(organization_id, created_at)` | After `organizations` |
| `integration_configs` | **Organization** | Add `organization_id` | `FK -> organizations(id)`, `UNIQUE(organization_id, provider)` | After `organizations` |
| `app_settings` | **Organization** | Add `organization_id` (or migrate into `organization_settings`) | `FK -> organizations(id)`, `UNIQUE(organization_id, key)` | After `organizations` |
| `medicine_catalog` | **Split: Global + Org** | Keep global reference vs org-custom/priced (see Section 5) | Nullable `organization_id` (`NULL` = global reference) | After `organizations` |
| `shopaid_catalog_items` | **Organization** | Legacy table; add `organization_id` if retained | `FK -> organizations(id)` | After `organizations` |
| `roles`, `permissions`, `role_permissions` | **Global** | No `organization_id` | Unchanged | None |
| `user_roles` | **Global / User-scoped** | No `organization_id` (inherits from `users`) | Unchanged | None |
| `call_outcomes` | **Global** | No `organization_id` | Unchanged | None |
| `revoked_tokens`, `password_reset_tokens` | **Global / User-scoped** | No `organization_id` | Unchanged | None |
| `alembic_version` | **Global** | System table | Unchanged | None |

---

## 5. Medicine Catalogue Separation

1. **Global Medicine Reference Information (`medicine_master` / `organization_id IS NULL`):**
   - Verified generic names, active ingredients, strengths, dosage forms, and manufacturers. No prices or stock.
2. **Organisation-Specific Medicine Catalogue Entries (`org_medicine_catalog`):**
   - Custom medicines added by a specific pharmacy (`organization_id NOT NULL`).
3. **Organisation-Specific Pricing:**
   - `price_per_pack` (`Decimal`) scoped to `organization_id`, editable only with `catalog:manage_prices` and audited.
4. **Branch-Level Stock (`pharmacy_stock`):**
   - `stock_quantity`, `stock_status`, `batch_number`, `expiry_date` scoped to `(organization_id, branch_id)`.
5. **Organisation-Specific Aliases (`medicine_aliases`):**
   - Global verified aliases (`organization_id IS NULL`) plus organisation-approved aliases (`organization_id NOT NULL`).

---

## 6. Authentication & RBAC

- **Preserve Exact V1 Roles:** `pharmacist`, `branch_manager`, `owner` (no `zonal_manager`).
- **Authoritative Tenant Context:** Derive `organization_id` exclusively from the validated JWT / `users` record; never trust client-supplied `organization_id`.
- **Branch Isolation:** `pharmacist` (assigned branch), `branch_manager` (`user_branch_assignments`), `owner` (all branches in own organisation; still blocked from `live_call:use`, microphone, and live transcription).
- **Future `platform_admin`:** Evaluated as out-of-band provisioning role with **no** default access to pharmacy business/transcript data.

---

## 7. PostgreSQL RLS & Connection-Pooling Architecture

- **Transaction-Scoped Context:** Every request/job transaction executes:
  ```sql
  SELECT set_config('app.current_organization_id', :org_id, true);
  ```
  (`is_local = true` binds the setting strictly to the current transaction.)
- **Fail-Closed Policy:**
  ```sql
  CREATE POLICY tenant_isolation ON <table>
    USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::int)
    WITH CHECK (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::int);
  ```
  If `app.current_organization_id` is unset or empty, `NULLIF` returns `NULL`, so **all reads return 0 rows and all writes fail**.
- **FORCE ROW LEVEL SECURITY:** Enable `ALTER TABLE <table> ENABLE ROW LEVEL SECURITY;` and `ALTER TABLE <table> FORCE ROW LEVEL SECURITY;` on all tenant-owned tables.
- **Privilege Separation:**
  - **Application DB Role (`thulasi_app`):** No `SUPERUSER`, no `BYPASSRLS`, DML only (`SELECT, INSERT, UPDATE, DELETE`).
  - **Migration DB Role (`thulasi_migrator`):** Owns tables and runs Alembic DDL migrations.
- **SQLAlchemy `QueuePool` & Supabase Session Pooler (`:5432`):** Because `set_config(..., true)` is transaction-scoped, pooled connections never leak tenant context between requests.
- **Background Jobs:** The scheduler iterates over active `organizations`, opening a fresh transaction per organisation and calling `set_config('app.current_organization_id', str(org.id), true)` before querying `follow_ups`, `escalations`, or `notifications`.

---

## 8. Safe Migration Sequence & Rollback

1. **Backup & Verify:** Create `pg_dump -Fc` backup of `thulasiconnect_dev` and verify by restoring into a scratch database.
2. **Create `organizations`:** Insert `Thulasi Pharmacy` (`id = 1`).
3. **Add Nullable `organization_id`:** Add `organization_id INTEGER NULL` to all tenant-owned tables.
4. **Backfill:** Populate `organization_id = 1` for all existing records (preserving all PKs, FKs, transcripts, requests, follow-ups, escalations, and audit history).
5. **Validate:** Verify row counts and run parent-child `organization_id` consistency checks (`child.organization_id = parent.organization_id`).
6. **Enforce Constraints:** Add composite `UNIQUE(organization_id, id)`, composite FKs, indexes, and `NOT NULL` (leaving `audit_logs.organization_id` and global reference rows nullable).
7. **Rollback Strategy:** Rely primarily on the **verified `pg_dump` backup** for full restoration; do not rely on `alembic downgrade` alone.

---

## 9. Mandatory Security Test Plan (Two Synthetic Organisations)

1. Cross-org isolation: Org A cannot read Org B's `customers`, `calls`, `call_transcripts`, `medicine_requests`, `medicine_catalog` pricing/stock, `follow_ups`, or `escalations`.
2. Client-supplied `organization_id` in body/query is ignored or rejected (`403`/`404`).
3. **Cross-org Foreign-Key Violation Test:** Attempting to insert a `medicine_request` or `call` in Org A referencing a `branch_id` or `customer_id` from Org B fails at the PostgreSQL composite FK level.
4. **Missing RLS Context (Fail-Closed) Test:** Querying a tenant table without `set_config('app.current_organization_id', ...)` returns 0 rows and rejects inserts.
5. **Connection-Pool Context Isolation Test:** Sequential requests on the same `QueuePool` connection for Org A then Org B never leak Org A's `app.current_organization_id`.
6. **WebSocket Isolation:** Org A JWT cannot attach to Org B's call/transcript.
7. **Background Job Isolation:** Scheduler processes Org A and Org B in separate transactions without cross-org notifications.
8. **Branch & Role Restrictions:** `branch_manager` cannot access unassigned branches; `owner` supervises all branches in own org but receives `403` on live calls.

---

## 10. Estimated Implementation Stages

1. **Stage 1:** Verified backup + additive Alembic migration (`organizations`, `organization_settings`, `user_branch_assignments`, `organization_id` backfill, composite FKs).
2. **Stage 2:** Auth/JWT `organization_id` context + SQLAlchemy service/endpoint tenant filtering.
3. **Stage 3:** WebSocket, background scheduler, reports, and CSV export isolation.
4. **Stage 4:** PostgreSQL RLS (`FORCE ROW LEVEL SECURITY`, `thulasi_app` role, `set_config(..., true)`) + full security test suite.
ru