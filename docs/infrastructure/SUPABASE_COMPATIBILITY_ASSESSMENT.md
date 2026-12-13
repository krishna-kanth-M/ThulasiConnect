# ThulasiConnect — Supabase Compatibility Assessment

**Date:** 2026-12-11  
**Target Architecture:** React Frontend → Existing FastAPI Backend → Supabase PostgreSQL  
**Status:** Assessment Only (No source files, local database, or migrations modified)

---

## 1. Executive Summary

ThulasiConnect is **fully compatible** with Supabase PostgreSQL as a drop-in cloud PostgreSQL 16 database. Because the React frontend communicates exclusively with the FastAPI backend, and FastAPI is the sole application layer accessing PostgreSQL via SQLAlchemy 2.0 + `psycopg` v3 + Alembic, **no architectural changes, no Supabase Auth, and no frontend changes are required**.

---

## 2. Existing Backend Database Architecture

| Component | Current Implementation | File Reference |
|---|---|---|
| **ORM & Driver** | `sqlalchemy>=2.0.36,<3.0.0`, `psycopg[binary]>=3.2.0,<4.0.0` (psycopg v3) | `backend/requirements.txt` |
| **Migrations** | `alembic>=1.14.0,<2.0.0` (current head: `d8e4a1c2b3f5`) | `backend/alembic/env.py` |
| **URL Normalization** | `normalize_database_url()` converts `postgres://` and `postgresql://` to `postgresql+psycopg://` | `backend/app/core/config.py` |
| **Engine & Pooling** | `pool_pre_ping=True`, `pool_size=3`, `max_overflow=4`, `pool_recycle=300`, `connect_args={"connect_timeout": 5}` | `backend/app/core/database.py` |
| **Alembic Pooling** | `pool.NullPool`, `connect_args={"connect_timeout": 10}` | `backend/alembic/env.py` |
| **Schema** | 28 tables in `public` schema (`users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `revoked_tokens`, `password_reset_tokens`, `zones`, `branches`, `employees`, `customers`, `calls`, `call_transcripts`, `transcript_segments`, `speakers`, `call_outcomes`, `medicine_requests`, `medicine_request_items`, `request_status_history`, `follow_ups`, `escalations`, `notifications`, `audit_logs`, `medicine_catalog`, `shopaid_catalog_items`, `integration_configs`, `app_settings`, `alembic_version`) | `backend/app/models/*.py` |

---

## 3. Compatibility Findings

1. **PostgreSQL 16 Parity:** Supabase runs standard PostgreSQL 15/16. All 28 tables, foreign keys, indexes, and Alembic migrations in `public` are standard SQL and compatible without schema changes.
2. **psycopg v3 (`postgresql+psycopg://`):** Supported natively by Supabase. `config.py` already normalizes `postgresql://` URLs to `postgresql+psycopg://`.
3. **Alembic Migrations:** `alembic/env.py` uses `NullPool`, which is ideal for running migrations against Supabase's **Session Pooler** or **Direct** connection (port `5432`).
4. **JWT Authentication & RBAC:** Unchanged. `PyJWT`, `argon2-cffi`, `users`, `roles`, `permissions`, and `revoked_tokens` remain 100% managed by FastAPI. Supabase Auth and Row-Level Security (RLS) are not needed because the frontend never connects directly to Supabase.

---

## 4. Recommended Connection Pooling & Configuration

Supabase provides two pooling modes via Supavisor:

| Mode | Port | Recommended Use in ThulasiConnect | Notes |
|---|---|---|---|
| **Session Pooler** | `5432` | **Recommended for both FastAPI (`DATABASE_URL`) and Alembic** | Supports prepared statements, `QueuePool` (`pool_size=3, max_overflow=4`), and `alembic upgrade head` without driver changes. Also works over IPv4 (unlike Direct connection which may require IPv6). |
| **Transaction Pooler** | `6543` | Optional for high-concurrency serverless | **Limitation:** Does not support `psycopg` v3 server-side prepared statements unless `prepare_threshold=None` is passed in `connect_args`, and cannot be used for Alembic DDL migrations. |

### Recommended `DATABASE_URL` Format
```text
postgresql+psycopg://<db_user>:<db_password>@<supabase-pooler-host>:5432/postgres?sslmode=require
```
- **SSL/TLS:** `?sslmode=require` is mandatory for cloud connections to Supabase.
- **Conservative Pool Limits:** Existing `pool_size=3`, `max_overflow=4`, `pool_pre_ping=True`, `pool_recycle=300` in `backend/app/core/database.py` are already well-suited for Supabase Free/Pro connection limits.

---

## 5. Security Considerations

1. **Keep FastAPI as Sole DB Client:** Never expose `DATABASE_URL` or Supabase keys to `frontend/`.
2. **Enforce TLS:** Always include `sslmode=require` in `DATABASE_URL`.
3. **Environment Variables:** Store `DATABASE_URL` only in `.env` (local) or Render/host secret environment variables (production). Never commit credentials.
4. **Auth & RBAC:** Existing JWT secret validation, login rate limiting, token revocation (`revoked_tokens`), and Owner live-call restrictions remain intact.

---

## 6. Safe Data Migration Plan (Local `thulasiconnect_dev` → Supabase)

1. **Create Verified Backup:** Run `pg_dump -Fc` on local `thulasiconnect_dev`.
2. **Apply Schema via Alembic (Preferred) or Restore:**
   - Option A (Cleanest): Point `DATABASE_URL` to Supabase Session Pooler (`:5432`, `?sslmode=require`), run `alembic upgrade head` to create all 28 tables cleanly, then import data-only (`pg_restore --data-only --disable-triggers`) or selective seed/business tables.
   - Option B (Full Clone): `pg_restore --no-owner --no-acl` into Supabase `postgres` database.
3. **Verify:** Confirm row counts across all 28 tables, verify `alembic current` equals `d8e4a1c2b3f5`, and test `/api/health` + all three role logins.

---

## 7. Supabase-Specific Limitations

- **Free Tier Pausing:** Supabase Free projects pause after 7 days of inactivity (waking takes ~10–30s).
- **IPv4 vs IPv6:** Direct `db.<ref>.supabase.co:5432` endpoints are IPv6-only on newer projects; use the **Session Pooler** (`aws-0-<region>.pooler.supabase.com:5432`) for IPv4 compatibility (e.g., Render Free / local Windows).
- **Connection Limits:** Free tier has limited concurrent connections; keep `pool_size=3, max_overflow=4`.

---

## 8. Implementation Steps (Awaiting Approval)

1. Create Supabase project manually in Supabase dashboard and obtain the **Session Pooler** connection string (`port 5432`).
2. Update `DATABASE_URL` in `.env` (with `?sslmode=require`).
3. Run `alembic upgrade head` against Supabase.
4. Migrate/verify development data if desired.
5. Run FastAPI `/api/health` and role-based verification tests.
