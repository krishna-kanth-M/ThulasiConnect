# ThulasiConnect v1 — PostgreSQL 16 Database Preservation, Backup, Dependency & Migration Plan

**Database Engine:** PostgreSQL 16 (`psycopg[binary]`) + SQLAlchemy 2.0 + Alembic (`current head: 9f4a2b8c1d7e`) **[CONFIRMED]**  
**Core Mandate:** **Preserve PostgreSQL and all unverified/genuine data.** Do **NOT** drop existing tables, delete rows, or create a replacement schema without verified backups, Pharmacy Owner record sign-off, and explicit implementation approval **[CONFIRMED]**.

---

## 1. Pre-Migration Backup & Verification Protocol **[CONFIRMED]**

Before **any** migration, role update, or cleanup executes on either development or production PostgreSQL:

```powershell
# 1. Create verified custom-format (.dump) + plain SQL backups
pg_dump -h 127.0.0.1 -p 5432 -U postgres -Fc -f "backups\thulasiconnect_dev_pre_v1.dump" thulasiconnect_dev
pg_dump "$env:PROD_DATABASE_URL" -Fc -f "backups\thulasiconnect_prod_pre_v1.dump"
```

### Mandatory Backup Verification (Scratch Database Restore Test)
A backup file is **not trusted** until restored and verified in an isolated scratch database:
1. `CREATE DATABASE tc_backup_verify_tmp;`
2. `pg_restore --no-owner --no-acl -d tc_backup_verify_tmp "backups\thulasiconnect_prod_pre_v1.dump"`
3. Run read-only row-count parity comparison across all `27` tables between source DB and `tc_backup_verify_tmp`.
4. Confirm `tc_backup_verify_tmp` restores cleanly with `0` fatal errors, then `DROP DATABASE tc_backup_verify_tmp;`.

---

## 2. Anonymized Database Record Audit & Classification Rules **[CONFIRMED]**

### 2.1 Strict Non-Assumption Principle
- **Do NOT classify any record as genuine or test/synthetic solely by its name, phone string, or reference prefix.**
- Operational staff or admins occasionally enter test-like names during real training, or real customer details during local UI trials.
- Therefore, **ALL records remain PRESERVED by default (`UNVERIFIED`) until explicitly reviewed and signed off by the Pharmacy Owner.**

### 2.2 Anonymized Baseline Evidence (`thulasiconnect_dev`)

Read-only aggregate audit grouped by structural creation patterns (source, timestamps, linkage, role assignment — zero PII):

| Entity / Group | Anonymized Pattern Breakdown | Total Rows | Current Status |
|---|---|---:|---|
| **`branches`** | `3` active branches (`1` per configured location group; linked to `2` legacy zones) | **3** | **PRESERVE** (Owner confirms active branch list) |
| **`users`** | `1` `system_admin` (logged in), `1` `owner` (logged in), `2` `zonal_manager` (`1` logged in, `1` never logged in), `2` `branch_manager` (both logged in), `2` `pharmacist` (both logged in); all created `2026-11-18` | **8** | **ACCOUNT-BY-ACCOUNT OWNER REVIEW REQUIRED** |
| **`customers`** | `2026-11-18`: `4` rows in Branch 1 (`24` linked `calls`), `2` rows in Branch 3 (`1` linked `call`, `0` requests) | **6** | **UNVERIFIED — PRESERVE ALL** until Owner confirms |
| **`calls`** | `2026-11-18`: `2` `browser_microphone_test`, `7` `manual_telephone_call` (`1` completed, `6` registered); `2026-11-27`: `4` mic + `4` manual; `2026-12-03`: `4` mic + `4` manual (all batches aligned with pytest run dates except `2026-11-18` earliest manual entries) | **25** | **UNVERIFIED — PRESERVE ALL** until Owner confirms |
| **`call_transcripts` / `transcript_segments` / `speakers`** | `14` transcripts (`1` segment + `1` speaker row each) | **14 / 14 / 14** | **UNVERIFIED — PRESERVE ALL** linked to `calls` |
| **`medicine_requests` / `items` / `history`** | `2026-11-18`: `7` reqs (`5` `in_progress`, `1` `resolved`, `1` `waiting_for_stock`); `2026-11-27`: `4` `in_progress`; `2026-12-03`: `4` `in_progress` | **15 / 28 / 29** | **UNVERIFIED — PRESERVE ALL** until Owner confirms |
| **`follow_ups` / `escalations` / `notifications`** | `14` `overdue` follow-ups (`6` on `11-18`, `4` on `11-27`, `4` on `12-03`), `38` escalations, `62` alerts | **14 / 38 / 62** | **PRESERVE** (scheduler backlog) |
| **`shopaid_catalog_items`** | `2` catalog items (`ShopAid` feature removed in v1) | **2** | **ARCHIVE / REMOVE IN STAGE 2 AFTER BACKUP** |
| **`integration_configs`** | `3` disconnected/fallback metadata config rows | **3** | **ARCHIVE / REMOVE IN STAGE 2 AFTER BACKUP** |
| **`zones`** | `2` legacy geographical zone groups | **2** | **ARCHIVE / REMOVE IN STAGE 2 AFTER BACKUP** |
| **`audit_logs`** | Historical audit log events | **508** | **PRESERVE** |
| **`revoked_tokens` / `password_reset_tokens`** | Historical auth tokens | **49 / 13** | Prune **expired** tokens only after approval |

*(An identical anonymized aggregate report **MUST** be generated from `thulasiconnect_prod` before any production migration or cleanup.)*

---

## 3. Foreign Key Dependencies & Code References for Proposed Table Removals

Every table proposed for future removal was audited across **PostgreSQL FKs** and **all application files**:

| Proposed Removal Target | PostgreSQL Foreign-Key Dependencies | Observed Application References (Must Refactor BEFORE Removal) | Data-Preservation Strategy Before Drop |
|---|---|---|---|
| **`shopaid_catalog_items`** | None (orphan lookup table, `0` inbound FKs). | **4 backend files** (`models/__init__.py`, `workflow.py`, `system_health.py`, `shopaid_adapter.py`) + **5 frontend/API refs** (`AdministrationPage.tsx`, `LiveCallDeskPage.tsx`, `integrations.py`, `api.ts`, `mockData.ts`). | Full `.dump` backup preserves CSV snapshot history if ever needed externally; zero clinical/call FK loss. |
| **`integration_configs`** | Outbound FK only: `updated_by_user_id -> users.id (SET NULL)`. `0` inbound FKs. | **7 backend files** (`models/__init__.py`, `workflow.py`, `dashboard.py`, `integrations.py`, `system_health.py`, `shopaid_adapter.py`, `telephony_adapter.py`) + frontend Admin/Health tabs. | Export JSON snapshot to `backups/` archive alongside `.dump`; move Sarvam keyterms & SLA values into `app_settings`. |
| **`zones`** | **2 inbound FKs:** `branches.zone_id (RESTRICT)` and `users.zone_id (SET NULL)`. | **25+ code refs** (`identity.py`, `organization.py`, `rbac.py`, `auth.py`, `users.py`, `calls.py`, `requests.py`, `followups.py`, `dashboard.py`, `reports.py`, `escalation_service.py`, `bootstrap_admin.py`, `ZonesPage.tsx`, `BranchesPage.tsx`, `AdministrationPage.tsx`, `SettingsPage.tsx`, `app.spec.ts`, tests/scripts). | Archive `zones` rows (`id, code, name`) + `branches.zone_id` mapping CSV inside `backups/` + `.dump`; drop `branches.zone_id` & `users.zone_id` constraints only after ALL code refs are removed cleanly. |
| **`speakers`** | Inbound FK from `transcript_segments.speaker_id (SET NULL)`. Outbound FK `transcript_id -> call_transcripts (CASCADE)`. | **17 refs** (`operations.py`, `calls.py`, `transcription.py`, `schemas/operations.py`, `bootstrap_admin.py`, `LiveCallDeskPage.tsx`, `transcription/` package, tests). | Before dropping `speakers`, backfill any non-default `speakers.display_name` / `speaker_label` onto `transcript_segments.speaker_label` (already denormalized there) or leave plain transcript text intact inside `call_transcripts.full_text`. |
| **`zonal_manager` & `system_admin` rows in `roles`** | `user_roles.role_id (CASCADE)`, `role_permissions.role_id (CASCADE)`. | `rbac.py`, `users.py`, `bootstrap_admin.py`, frontend login/admin/E2E files. | **Account-by-account Owner verification required first:** migrate verified primary admin user(s) to `owner`; deactivate/reassign `zonal_manager` users; keep historical `audit_logs.actor_email` immutable. |

### Full Foreign-Key Dependency Summary (Tables Kept Permanently)
- `branches` <- referenced by `users`, `employees`, `customers`, `calls (RESTRICT)`, `medicine_requests (RESTRICT)`, `follow_ups (RESTRICT)`, `escalations (RESTRICT)`
- `users` <- referenced by `employees (CASCADE)`, `user_roles (CASCADE)`, `notifications (CASCADE)`, `password_reset_tokens (CASCADE)`, `audit_logs / app_settings / request_status_history / escalations (SET NULL)`
- `calls` <- `call_transcripts (CASCADE)` -> `transcript_segments (CASCADE)`; `calls` <- `medicine_requests / follow_ups / escalations (SET NULL)`
- `medicine_requests` <- `medicine_request_items (CASCADE)`, `request_status_history (CASCADE)`, `follow_ups / escalations (SET NULL)`
- `follow_ups` <- `escalations (CASCADE)`

---

## 4. Evolutionary Alembic Plan & Rollback Scope **[CONFIRMED + PROPOSED]**

### Stage 1 — Non-Destructive Additive Migration (`rev: v1_01_additive_roles_and_audio`)
1. Add nullable privacy-safe columns on `calls`:
   - `audio_input_type VARCHAR(32) NULL` (`laptop_builtin` | `bluetooth_headset` | `external_mic` | `unspecified` — **never full OS device names by default**)
   - `lifecycle_status VARCHAR(24) NULL` (`in_progress` | `completed` | `interrupted` | `cancelled`)
2. Seed v1 `permissions` updates (including `live_desk:use` denied for `owner`) and `app_settings` (`sarvam_medical_keyterms_json`).
3. Execute **Owner-verified account mapping** only on approved user IDs (never auto-promote all `system_admin` users blindly).

### Stage 2 — Schema Cleanup Migration (`rev: v1_02_cleanup_legacy_tables` — ONLY AFTER Backup + Sarvam Verification + Approval)
1. Remove `shopaid_catalog_items`, `integration_configs`.
2. Drop `branches.zone_id` & `users.zone_id` -> drop `zones`.
3. Drop `transcript_segments.speaker_id` -> drop `speakers`.
4. Delete obsolete `zonal_manager` / `system_admin` role bindings once verified zero active users depend on them.

### Rollback Capabilities vs. Full Database Restore Required **[CONFIRMED]**

| Migration Operation | Rollback Method | Why |
|---|---|---|
| **Stage 1 DDL (`ADD COLUMN`, new permissions, `app_settings`)** | `alembic downgrade -1` | Purely additive schema changes drop cleanly without data loss. |
| **Role reassignments (`user_roles`, `is_active` flags)** | **SQL restore / Pre-migration mapping script OR `pg_restore`** | Original per-user role state cannot be inferred from schema DDL alone once updated. |
| **Stage 2 Table Drops (`shopaid_catalog_items`, `integration_configs`, `zones`, `speakers`) & `zone_id` / `speaker_id` Drops** | **FULL DATABASE RESTORE (`pg_restore --clean --if-exists`) REQUIRED** | **An Alembic `downgrade` can recreate empty table structures/columns, NOT deleted rows or historical FKs (`branches.zone_id`, `speakers.display_name`, `integration_configs` JSON). Only restoring the verified pre-migration `.dump` backup guarantees 100% lossless rollback.** |
