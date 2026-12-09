# ThulasiConnect v1 — System Architecture

**Status:** Finalized Design — Awaiting Approval Before Implementation  
**Aligned With:** [PRODUCT_REQUIREMENTS.md](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/rebuild/PRODUCT_REQUIREMENTS.md), [ROLE_PERMISSION_MATRIX.md](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/rebuild/ROLE_PERMISSION_MATRIX.md)

---

## 1. High-Level Architecture Diagram **[CONFIRMED + PROPOSED]**

```mermaid
flowchart TB
    subgraph Client["Frontend SPA (Vercel — React 19 + TS + Vite + Tailwind CSS)"]
        UI["Role-Adaptive UI\n(Pharmacist / Branch Manager / Owner)"]
        Audio["Browser Audio Engine\n(MediaDevices API + AudioWorklet 16kHz PCM)"]
    end

    subgraph Backend["Backend API Server (Render Docker — FastAPI + Python 3.13)"]
        REST["Modular REST Routers\n(GZip + Argon2id + JWT RBAC)"]
        WS["Live Transcription WebSocket Proxy\n(/api/ws/transcription/live)"]
        SarvamClient["SarvamSTTClient\n(Saaras v4 Realtime WS Bridge)"]
        Extractor["Medicine Extraction Service\n(Deterministic Pharmacy Parser)"]
        Sched["EscalationScheduler\n(AsyncIO + PG Advisory Lock)"]
    end

    subgraph External["External Services & Storage"]
        Sarvam["Sarvam AI Cloud\nwss://api.sarvam.ai/speech-to-text-realtime/ws\n(Saaras v4 + Keyterms)"]
        PG["PostgreSQL 16\n(Preserved Core Tables + Evolutionary Migrations)"]
    end

    UI -- "HTTPS JSON + Bearer JWT" --> REST
    Audio -- "WSS Binary PCM + First-Frame Auth" --> WS
    WS -- "RAM Bytes Only -> Base64 JSON Audio Frames" --> SarvamClient
    SarvamClient -- "API-Subscription-Key Header (Server-Only)" --> Sarvam
    Sarvam -- "Partial & Final Transcripts + Language" --> SarvamClient
    SarvamClient -- "Normalized Segments & Auto-Save" --> WS
    WS -- "Persist Transcripts / Interrupted State" --> PG
    REST -- "SQLAlchemy 2.0 Queries" --> PG
    REST --> Extractor
    Sched --> PG
```

---

## 2. Technology Stack & Deployment Topology **[CONFIRMED + PROPOSED]**

| Layer | Technology | Hosting / Runtime | Notes |
|---|---|---|---|
| **Frontend** | React 19 + TypeScript + Vite 6 + Tailwind CSS + TanStack Query + React Router | Vercel (`vercel.json` at root) | Route-level code splitting (`React.lazy`), custom clean UI primitives, **no** `mockData.ts` or unused form/UI packages. |
| **Backend** | Python 3.13 + FastAPI + Uvicorn + HTTPX + `websockets` + SQLAlchemy 2.0 + Alembic | Render (`render.yaml`, slim Docker) | **No** `faster-whisper`, `ctranslate2`, `onnxruntime`, `libgomp1`, `Ollama`, or `ShopAid`. |
| **Database** | PostgreSQL 16 (`psycopg[binary]`) | Render Managed PG 16 / Local Windows PG 16 | Preserved existing PostgreSQL schema evolved safely via non-destructive Alembic migrations after backup & approval; pool tuned (`pool_size=3`, `max_overflow=4`, `pool_recycle=300`). |
| **Speech AI** | **Sarvam AI `saaras:v4` Realtime Streaming** | `wss://api.sarvam.ai/speech-to-text-realtime/ws` | Backend-proxied WebSocket streaming (`SARVAM_API_KEY` server-only). Faster-Whisper stays temporarily until Sarvam passes functional verification, then removed cleanly. Speaker diarization excluded. |

---

## 3. Clean Codebase Directory Blueprint **[PROPOSED]**

```text
ThulasiConnect/
├── backend/
│   ├── alembic/versions/                         # Evolutionary migrations over cc32ff675d54 -> 9f4a2b8c1d7e
│   ├── app/
│   │   ├── main.py                               # FastAPI app, GZip, CORS, lifespan, /api/health
│   │   ├── core/
│   │   │   ├── config.py                         # Fail-closed prod validation, SARVAM_* settings
│   │   │   ├── database.py                       # SQLAlchemy 2.0 engine & SessionLocal
│   │   │   ├── security.py                       # Argon2id, HS256 JWT, SHA-256 reset tokens
│   │   │   ├── rbac.py                           # Strictly 3 roles + Owner live-desk block
│   │   │   ├── rate_limit.py                     # Login & password-reset IP/email throttle
│   │   │   └── audit.py                          # AuditLog helper
│   │   ├── models/                               # identity.py, operations.py, requests.py, workflow.py
│   │   ├── schemas/                              # Pydantic v2 IO models
│   │   ├── routers/
│   │   │   ├── auth.py                           # /api/auth/*
│   │   │   ├── admin.py                          # /api/admin/{users,branches,permissions,settings,audit-logs,system-health}
│   │   │   ├── interactions.py                   # /api/interactions/* & transcript save/autosave
│   │   │   ├── transcription.py                  # WS /api/ws/transcription/live & POST /api/ai/extract
│   │   │   ├── customers.py                      # /api/customers/*
│   │   │   ├── requests.py                       # /api/requests/*
│   │   │   ├── followups.py                      # /api/followups/* & /api/escalations/*
│   │   │   ├── dashboard.py                      # /api/dashboard/overview & /api/performance/*
│   │   │   ├── reports.py                        # /api/reports/{type} & export.csv
│   │   │   └── notifications.py                  # /api/notifications/*
│   │   ├── services/
│   │   │   ├── sarvam_stt_service.py             # Async Sarvam Saaras v4 Realtime WS bridge + keyterms
│   │   │   ├── medicine_extractor.py             # Deterministic English + Tanglish pharmacy parser
│   │   │   ├── interaction_service.py            # Auto-save & interrupted recovery transitions
│   │   │   ├── escalation_service.py             # Batch overdue evaluation & L1/L2 escalation
│   │   │   └── scheduler.py                      # AsyncIO 60s loop + PG advisory lock + token prune
│   │   └── cli/bootstrap_admin.py                # Clean 3-role seed CLI
│   └── requirements.txt & requirements-dev.txt
├── frontend/
│   └── src/
│       ├── features/
│       │   ├── auth/                             # AuthContext, ProtectedRoute
│       │   └── live-desk/                        # useMicrophoneStream, useTranscriptionSocket, LiveTranscriptPanel, MedicineReviewPanel
│       ├── layouts/AppLayout.tsx                 # Role-filtered sidebar & top bar
│       ├── pages/                                # 11 focused routes (no ZonesPage, no ShopAid, no .bak)
│       ├── services/api.ts                       # Clean fetch client & error handling
│       └── components/ui.tsx                     # Lightweight Tailwind primitives
├── deployment/                                   # Dockerfile.backend, entrypoint.sh, migrate.sh
├── docs/rebuild/                                 # Design & audit specifications
├── tests/                                        # Backend pytest + Playwright E2E
├── render.yaml                                   # Canonical Render Blueprint
└── vercel.json                                   # Canonical Vercel config
```

---

## 4. API & WebSocket Surface Overview **[PROPOSED]**

### 4.1 Focused Frontend Routes (`11` Routes)
- `/login` — Sign in & password reset (all roles)
- `/` — Role-adaptive Dashboard (Pharmacist | Branch Manager | Owner saved-record summary)
- `/live-desk` — Live Communication Desk (**Pharmacist & Branch Manager ONLY**; blocked for Owner)
- `/interactions`, `/interactions/:id` — Saved & Interrupted Customer Interactions history and detail review
- `/customers` — Branch Customer Directory
- `/requests` — Medicine Requests (`new`, `in_progress`, `waiting`, `completed`, `cancelled`)
- `/followups` — Follow-ups & Escalations
- `/reports` — Branch & Organization Reports + CSV Export (**Branch Manager & Owner** only)
- `/notifications` — In-app alerts & reminders
- `/admin` — Owner-only Administration (Users, Branches, 3-Role Permissions, Medical Keyterms, Escalation SLAs, Audit Logs, System Health)

### 4.2 Backend REST & WebSocket Endpoints
- **Auth:** `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/change-password`, `POST /api/auth/password-reset/request`, `POST /api/auth/password-reset/confirm`
- **Live Desk & Sarvam STT:**
  - `WS /api/ws/transcription/live` *(Pharmacist & Branch Manager only — Owner rejected with WS `1008`)*
  - `POST /api/interactions/live-start` *(creates initial `in_progress` interaction record with unique `INT-...` ID)*
  - `POST /api/ai/extract` *(runs structured medicine extraction strictly on transcript text)*
  - `GET /api/interactions/keyterms` *(returns active pharmacy keyterms count/status for Live Desk UI)*
- **Interactions (Saved Records):** `GET /api/interactions`, `GET /api/interactions/{id}`, `PATCH /api/interactions/{id}`, `POST /api/interactions/{id}/transcript`, `POST /api/interactions/{id}/complete`
- **Customers:** `GET /api/customers`, `POST /api/customers`, `PATCH /api/customers/{id}`
- **Medicine Requests:** `GET /api/requests`, `POST /api/requests`, `GET /api/requests/{id}`, `PATCH /api/requests/{id}`
- **Follow-ups & Escalations:** `GET /api/followups`, `POST /api/followups`, `PATCH /api/followups/{id}`, `GET /api/escalations`, `PATCH /api/escalations/{id}`, `POST /api/followups/evaluate-escalations`
- **Dashboards & Reports:** `GET /api/dashboard/overview`, `GET /api/performance/employees`, `GET /api/performance/branches`, `GET /api/reports/{type}`, `GET /api/reports/{type}/export.csv`
- **Notifications:** `GET /api/notifications`, `GET /api/notifications/unread-count`, `PATCH /api/notifications/{id}/read`, `POST /api/notifications/mark-all-read`
- **Owner Admin (`owner` role):** `/api/admin/users`, `/api/admin/branches`, `/api/admin/permissions`, `/api/admin/settings`, `/api/admin/audit-logs`, `/api/admin/system-health`
- **Health:** `GET /api/health`

---

## 5. Crash-Safe Interaction Auto-Save Lifecycle **[CONFIRMED + PROPOSED]**

1. **Start:** Clicking **Start Transcription** calls `POST /api/interactions/live-start` -> creates DB row in preserved `calls` table (`lifecycle_status='in_progress'`, `call_reference='INT-...'`, `branch_id`, `employee_id`, `started_at`) and opens the WebSocket.
2. **Incremental Auto-Save **[PROPOSED]**:** As Sarvam AI emits finalized utterance segments (`is_final=true`), the backend appends/upserts `call_transcripts` and `transcript_segments` in PostgreSQL automatically every finalized turn (or every `5s` debounce).
3. **Graceful Stop:** Clicking **Stop & Save** flushes final speech, runs deterministic medicine extraction on the transcript, lets the employee review/confirm medicines, and calls `POST /api/interactions/{id}/complete` -> marks `lifecycle_status='completed'`, `ended_at=now()`.
4. **Unexpected Drop (`interrupted`):** If browser crashes, Bluetooth disconnects permanently, or WebSocket drops before completion, the backend `finally` cleanup leaves `calls.lifecycle_status='interrupted'`, `ended_at=now()` with all finalized transcript segments already saved so zero conversation context is lost and staff can resume/review/complete it from `/interactions`.

---

## 6. Security & Privacy Architecture **[CONFIRMED + PROPOSED]**

- **Zero Audio Persistence:** No S3/Blob bucket, no temporary `.wav` files on disk, no `BYTEA` audio column in PostgreSQL. Audio frames pass from browser -> volatile FastAPI RAM -> Sarvam AI WSS -> `del` immediately.
- **API Key Isolation:** `SARVAM_API_KEY` exists solely in backend environment variables (`render.yaml` secret / local `.env`) and is sent via WebSocket upgrade HTTP headers (`Api-Subscription-Key`) from FastAPI to Sarvam AI — never bundled into Vite or returned in any API payload.
- **WebSocket First-Frame Auth **[PROPOSED]**:** Browser opens WebSocket without `?token=` in the URL and sends `{"type": "auth", "token": "<JWT>"}` as frame #1; backend verifies JWT, checks `RevokedToken`, verifies `live_desk:use` and `role != "owner"` before accepting binary audio or opening the Sarvam upstream socket.
- **Fail-Closed Startup Validation **[PROPOSED]**:** When `APP_ENV=production`, app refuses to boot if `JWT_SECRET_KEY` / `APP_SECRET_KEY` use placeholder defaults.
- **Role & Branch Isolation:** Pharmacists see own interactions/follow-ups and branch requests/customers; Branch Managers see their assigned `branch_id` only; Owner sees all branches' saved records only. Every sensitive mutation writes to `audit_logs`.

---

## 7. Confirmed Decisions vs. Items Requiring Verification **[CONFIRMED / NEEDS VERIFICATION]**

- **[CONFIRMED] Deterministic Medicine Extraction Only:** `Ollama`/`Qwen` and external LLMs are excluded in Version 1; retained `_heuristic_extract()` deterministic parser will be evaluated and expanded for English + Tanglish pharmacy patterns.
- **[CONFIRMED] Zero Speaker Diarization in Version 1:** Speaker identification/diarization UI & `speakers` table are excluded.
- **[CONFIRMED] Evolutionary Database Safety:** No existing PostgreSQL tables will be dropped before verified `pg_dump` backups, production real-vs-test row audits, and explicit user approval.
- **[NEEDS VERIFICATION] Sarvam AI Live Sandbox Check:** Exact query param casing, JSON chunk wrapper schema, and live keyterm prompting response payloads must be tested against a live `SARVAM_API_KEY` before deleting `FasterWhisperProvider`.
- **[NEEDS VERIFICATION] Production PostgreSQL Backups:** Confirm scheduled `pg_dump` export or Render Starter DB backup policy prior to live production launch.
