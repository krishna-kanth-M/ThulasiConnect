# THULASICONNECT — BACKEND ARCHITECTURE

**Document Identifier:** TC-ARCH-04  
**Category:** Backend Engine Specification  
**Framework:** FastAPI 0.115 / Uvicorn 0.32 / Python 3.13 / SQLAlchemy 2.0  
**Target Audience:** Backend Engineers, System Architects, DevOps Specialists  
**Implementation Status:** `VERIFIED & PRODUCTION-READY`  

---

## 1. BACKEND ARCHITECTURE OVERVIEW

The ThulasiConnect backend is an asynchronous, high-throughput **ASGI application** engineered for low-latency call desk operations, relational data persistence, in-memory speech-to-text transcription, and automated SLA escalation tracking.

```mermaid
flowchart TD
    %% Styling
    classDef client fill:#F8FAFC,stroke:#1E293B,stroke-width:2px,color:#0F172A;
    classDef entry fill:#1E3A8A,stroke:#0F172A,stroke-width:2px,color:#FFFFFF;
    classDef security fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,color:#1E3A8A;
    classDef router fill:#F0FDF4,stroke:#16A34A,stroke-width:2px,color:#14532D;
    classDef service fill:#FEFCE8,stroke:#CA8A04,stroke-width:2px,color:#713F12;
    classDef db fill:#ECFEFF,stroke:#0891B2,stroke-width:2px,color:#164E63;
    classDef ai fill:#FAF5FF,stroke:#9333EA,stroke-width:2px,color:#581C87;

    %% Inbound Traffic
    HTTP_In["Client HTTPS Requests"]:::client --> ASGI["Uvicorn ASGI Server\n(Port 8000 / Dynamic $PORT)"]:::entry
    WS_In["Client WSS Audio Stream"]:::client --> ASGI

    %% FastAPI Application Root
    subgraph FastAPICore["FastAPI Core Application (app/main.py)"]
        ASGI --> AppInstance["FastAPI App Instance\n(Lifespan: Seed Metadata & Scheduler Lifecycle)"]:::entry
        AppInstance --> CORS["CORSMiddleware\n(Explicit Origins: Vercel Domains)"]:::entry
    end

    %% Security & Dependency Injection
    subgraph SecurityPipeline["Security & Scope Resolution (app/core/rbac.py)"]
        CORS --> BearerAuth["HTTPBearer Header Extraction"]:::security
        BearerAuth --> TokenVerify["JWT Verification & JTI Revocation Check\n(app/models/identity.py: revoked_tokens)"]:::security
        TokenVerify --> ScopeResolver["Scope Resolver: Resolve Data Scope\n('self' | 'branch' | 'zone' | 'org')"]:::security
        ScopeResolver --> InjectedContext["Injected AuthContext Dataclass"]:::security
    end

    %% Router Layer (13 Modular Routers)
    subgraph RouterLayer["Modular API Routers (app/routers/)"]
        InjectedContext --> R_Auth["auth.py (/api/auth)"]:::router
        InjectedContext --> R_Users["users.py (/api/users)"]:::router
        InjectedContext --> R_Org["organization.py (/api/organization, /api/branches, /api/zones)"]:::router
        InjectedContext --> R_Cust["customers.py (/api/customers)"]:::router
        InjectedContext --> R_Calls["calls.py (/api/calls, /api/call-outcomes)"]:::router
        InjectedContext --> R_Trans["transcription.py (/api/transcription, /api/ws/transcription/live)"]:::router
        InjectedContext --> R_Req["requests.py (/api/requests)"]:::router
        InjectedContext --> R_FUp["followups.py (/api/followups, /api/escalations)"]:::router
        InjectedContext --> R_Dash["dashboard.py (/api/dashboard)"]:::router
        InjectedContext --> R_Notif["notifications.py (/api/notifications)"]:::router
        InjectedContext --> R_Rep["reports.py (/api/reports)"]:::router
        InjectedContext --> R_Integ["integrations.py (/api/integrations)"]:::router
        InjectedContext --> R_Health["system_health.py (/api/health, /api/admin/system-health)"]:::router
    end

    %% Business Services & Background Engine
    subgraph ServicesDomain["Business Logic & Scheduling Engine (app/services/)"]
        R_Calls --> Svc_Trans["transcription_service.py"]:::service
        R_Trans --> Svc_Trans
        R_Calls --> Svc_Extract["ai_extraction_service.py"]:::service
        R_Req --> Svc_Extract
        R_Integ --> Svc_ShopAid["shopaid_adapter.py"]:::service
        R_Calls --> Svc_PBX["telephony_adapter.py"]:::service
        R_FUp --> Svc_Esc["escalation_service.py"]:::service
        
        AppInstance --> Svc_Sched["scheduler.py (EscalationScheduler)"]:::service
        Svc_Sched -->|"Non-blocking Lock Check"| PG_Lock["PostgreSQL Session Advisory Lock\n(Key: 84251293)"]:::service
        PG_Lock -->|"If Lock Acquired"| Svc_Esc
    end

    %% In-Memory AI Processing
    subgraph InProcessAI["In-Memory AI Engine"]
        Svc_Trans --> Whisper["Faster-Whisper (CTranslate2 Base INT8)\nRAM Only: 350 - 500 MB"]:::ai
        Svc_Extract --> HeuristicRegex["Deterministic Regex Extractor\n0 MB Extra RAM, < 2ms Latency"]:::ai
    end

    %% Data Access & Persistence Layer
    subgraph DataPersistenceLayer["Data Access & Storage (SQLAlchemy 2.0 / PostgreSQL 16)"]
        ServicesDomain --> SessionFactory["SessionLocal (app/core/database.py)"]:::db
        SessionFactory --> EnginePool["SQLAlchemy QueuePool (5 active, 10 overflow)"]:::db
        EnginePool --> DB[("PostgreSQL 16 Database\n26 Relational Tables")]:::db
        ServicesDomain --> AuditLogger["Audit Logger (app/core/audit.py)\nWrites Immutable audit_logs Records"]:::db
        AuditLogger --> DB
    end
```

---

## 2. API ROUTER & ENDPOINT DIRECTORY (58 REST + 1 WEBSOCKET)

| Router File | Path Prefix | Endpoints | Key Functions & Operations |
| :--- | :--- | :--- | :--- |
| `auth.py` | `/api/auth` | 6 REST | User login (Argon2id), logout (token revocation), profile lookup (`/me`), password reset request & confirmation, password change |
| `users.py` | `/api/users` | 3 REST | User account CRUD, role assignments, activation status toggling |
| `organization.py` | `/api/branches`, `/api/zones` | 6 REST | Branch CRUD, Zone CRUD, operational hours, SLA threshold assignments |
| `customers.py` | `/api/customers` | 3 REST | Customer creation, phone indexing, interaction history, preferred branch |
| `calls.py` | `/api/calls`, `/api/call-outcomes` | 6 REST | Call registration, outcome attribution, transcript linkage, summary editing |
| `transcription.py` | `/api/transcription`, `/api/ws` | 2 REST + 1 WS | Live 16 kHz PCM WebSocket (`/api/ws/transcription/live`), extract entities (`/extract`), Whisper health check |
| `requests.py` | `/api/requests` | 4 REST | Medicine request state machine, item addition, availability & pricing quotes, status history |
| `followups.py` | `/api/followups`, `/api/escalations` | 6 REST | SLA-tracked follow-up tasks, completion notes, escalation resolution, manual trigger |
| `dashboard.py` | `/api/dashboard` | 1 REST | Aggregated KPI counts, branch comparisons, SLA compliance rates, recent activity |
| `notifications.py` | `/api/notifications` | 4 REST | In-app alerts, unread counter, single/batch mark as read |
| `reports.py` | `/api/reports` | 4 REST | Call volume reports, SLA performance, CSV download endpoint (`/export.csv`) |
| `integrations.py` | `/api/integrations` | 4 REST | ShopAid POS status, catalog lookup, CSV bulk catalog ingestion, telephony config |
| `system_health.py` | `/api/health`, `/api/admin` | 2 REST | Docker/Render liveness probe (`/api/health`), detailed database pool diagnostic |

---

## 3. CORE BACKEND INVARIANTS

### 3.1 Strict Audio Storage Proscription
- File `backend/app/core/config.py` specifies `audio_storage_enabled: bool = False`.
- In `backend/app/routers/transcription.py`, incoming PCM audio chunks over `/api/ws/transcription/live` are passed directly into an in-memory `bytearray`.
- Once the chunk is decoded and processed by Faster-Whisper, the buffer is explicitly cleared (`buffer.clear()`).
- No WAV, MP3, or raw audio files are written to the filesystem.

### 3.2 Single-Instance Distributed Scheduler Guard
- In `backend/app/services/scheduler.py`, `_run_once_sync()` connects to PostgreSQL and invokes `SELECT pg_try_advisory_lock(84251293)`.
- If `False` is returned (meaning another Uvicorn worker or container replica is currently running the 60-second evaluation cycle), the cycle exits in `0 ms` without database contention.
- Upon completion, `SELECT pg_advisory_unlock(84251293)` releases the lock cleanly in a `finally:` block.
