# THULASICONNECT — HIGH-LEVEL SYSTEM ARCHITECTURE

**Document Identifier:** TC-ARCH-02  
**Category:** Enterprise Architecture Specification  
**Architecture Pattern:** Layered Enterprise Service-Oriented Architecture (9-Tier Reference Model)  
**Target Audience:** Solution Architects, Lead Developers, Security Reviewers, Evaluators  
**Implementation Status:** `VERIFIED & PRODUCTION-READY`  

---

## 1. ARCHITECTURAL PRINCIPLES

ThulasiConnect follows a strict **Separation of Concerns (SoC)** enterprise architecture divided into nine distinct layers. Every layer communicates only through well-defined contracts and interfaces:

1. **Zero-Trust Audio Isolation:** No audio persistence layer exists. Audio flows through volatile memory buffers and is discarded after feature extraction.
2. **Deterministic Fallbacks:** AI services degrade gracefully into deterministic rule-based algorithms rather than halting operational counter workflows.
3. **Database-Driven Authorization:** Permissions are evaluated at the database query level (data scoping) in addition to API endpoint guards.
4. **Declarative State Machines:** Operational lifecycles (Calls, Requests, Follow-ups, Escalations) follow strict status transition invariants.

---

## 2. HIGH-LEVEL NINE-LAYER ARCHITECTURE DIAGRAM

```mermaid
flowchart TD
    %% Styling
    classDef l1 fill:#F8FAFC,stroke:#1E3A8A,stroke-width:2px,color:#0F172A;
    classDef l2 fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,color:#1E3A8A;
    classDef l3 fill:#F0FDF4,stroke:#16A34A,stroke-width:2px,color:#14532D;
    classDef l4 fill:#FEFCE8,stroke:#CA8A04,stroke-width:2px,color:#713F12;
    classDef l5 fill:#FAF5FF,stroke:#9333EA,stroke-width:2px,color:#581C87;
    classDef l6 fill:#FDF2F8,stroke:#DB2777,stroke-width:2px,color:#831843;
    classDef l7 fill:#ECFEFF,stroke:#0891B2,stroke-width:2px,color:#164E63;
    classDef l8 fill:#F1F5F9,stroke:#475569,stroke-width:2px,color:#1E293B;
    classDef l9 fill:#F3F4F6,stroke:#374151,stroke-width:2px,color:#111827;

    %% 1. Presentation Layer
    subgraph Layer1["1. Presentation Layer (Vite + React 18 SPA)"]
        UI_Pages["Page Views: LiveCallDesk, Dashboard, Requests, FollowUps, Reports, Admin"]:::l1
        UI_Context["State & Context: AuthContext, ToastProvider, TanStack QueryClient"]:::l1
        UI_API["Client Network Clients: apiRequest (Fetch), WebSocket Audio Client"]:::l1
    end

    %% 2. Authentication & Authorization Layer
    subgraph Layer2["2. Authentication & Authorization Layer"]
        Auth_JWT["JWT Token Handling (PyJWT HS256, 480m Expiration, Revocation Check)"]:::l2
        Auth_Argon["Password Verification Engine (Argon2id via argon2-cffi)"]:::l2
        Auth_RBAC["RBAC Engine (5 Roles, 50+ Permissions, Scope Hierarchy: self/branch/zone/org)"]:::l2
    end

    %% 3. API / Application Layer
    subgraph Layer3["3. API / Application Layer (FastAPI 0.115 ASGI)"]
        API_Routers["13 API Routers (Auth, Users, Org, Customers, Calls, Requests, FollowUps, Reports, etc.)"]:::l3
        API_Middleware["Middleware: CORSMiddleware, Request Logging, HTTP Exception Handlers"]:::l3
        API_Endpoints["58 REST Endpoints + 1 Live Streaming WebSocket Endpoint (/api/ws/transcription/live)"]:::l3
    end

    %% 4. Business Logic / Service Layer
    subgraph Layer4["4. Business Logic / Service Layer"]
        Svc_Call["Call Management Service (Outcome attribution, timing, attendance tracking)"]:::l4
        Svc_Request["Medicine Request Service (Item verification, branch status state machine)"]:::l4
        Svc_Escalation["Escalation Engine (Tier 1 BM, Tier 2 ZM, Tier 3 Owner SLA evaluation)"]:::l4
        Svc_Scheduler["EscalationScheduler (60s Asyncio Background Loop + PostgreSQL Advisory Lock)"]:::l4
        Svc_Audit["Audit Logging Service (Immutable security & workflow event recording)"]:::l4
    end

    %% 5. AI & Speech Processing Layer
    subgraph Layer5["5. AI & Speech Processing Layer (Volatile In-Memory Only)"]
        STT_Whisper["Faster-Whisper CPU INT8 Engine (CTranslate2 Base Model, In-Memory PCM Chunks)"]:::l5
        STT_Guard["Privacy Invariant Guard (AUDIO_STORAGE_ENABLED=false, 0 bytes saved)"]:::l5
        AI_Extractor["Medicine Extraction Engine (Deterministic Heuristic Regex + Optional LLM Gateway)"]:::l5
    end

    %% 6. Data Access Layer
    subgraph Layer6["6. Data Access Layer (SQLAlchemy 2.0 ORM)"]
        ORM_Engine["SQLAlchemy Engine (QueuePool pool_size=5, max_overflow=10, pre_ping=True)"]:::l6
        ORM_Session["SessionLocal Context & Scoped Query Builder (Row-level Branch/Zone Scoping)"]:::l6
        ORM_Migrations["Alembic Migration System (Version cc32ff675d54, Pre-Deploy Runner)"]:::l6
    end

    %% 7. Database Layer
    subgraph Layer7["7. Database Layer (PostgreSQL 16)"]
        DB_Identity["Identity & Access Tables (users, roles, permissions, role_permissions, revoked_tokens)"]:::l7
        DB_Org["Organizational Structure (zones, branches, branch_pharmacists, employees)"]:::l7
        DB_Ops["Operations & History (customers, calls, call_transcripts, transcript_segments, requests, items)"]:::l7
        DB_Workflow["Workflow & Control (follow_ups, escalations, notifications, audit_logs, app_settings)"]:::l7
    end

    %% 8. External Integration Layer
    subgraph Layer8["8. External Integration Layer"]
        Adapter_ShopAid["ShopAid POS Adapter (Catalog schema, CSV bulk import, catalog lookup API)"]:::l8
        Adapter_Telephony["Telephony PBX Webhook Adapter (Call start/end event parser, signature verification)"]:::l8
    end

    %% 9. Infrastructure & Deployment Layer
    subgraph Layer9["9. Infrastructure & Deployment Layer"]
        Infra_Frontend["Frontend: Vercel Edge Global CDN (HTTPS, Clean URL Routing)"]:::l9
        Infra_Backend["Backend: Render Web Service (Docker Linux, Python 3.13, Oregon Region)"]:::l9
        Infra_Database["Database: Render Managed PostgreSQL 16 (Private VPC Network, Daily Backups)"]:::l9
    end

    %% Inter-Layer Connectors
    Layer1 <-->|"HTTPS REST / WSS Audio"| Layer2
    Layer2 <-->|"Injected AuthContext"| Layer3
    Layer3 <-->|"Typed DTOs & Validation"| Layer4
    Layer4 <-->|"PCM Audio Chunks / Raw Text"| Layer5
    Layer4 <-->|"Session Transactions"| Layer6
    Layer6 <-->|"psycopg3 Driver Connection"| Layer7
    Layer4 <-->|"Catalog & Call Events"| Layer8
    Layer1 -.->|"Hosted On"| Infra_Frontend
    Layer3 -.->|"Hosted On"| Infra_Backend
    Layer7 -.->|"Hosted On"| Infra_Database
```

---

## 3. LAYER DEFINITIONS & RESPONSIBILITY MAPPING

### Layer 1: Presentation Layer
- **Tech Stack:** React 18.3, Vite 6.4, TypeScript, TailwindCSS, TanStack Query v5, React Router DOM v6, Lucide React.
- **Responsibilities:** Renders responsive desktop and tablet interfaces for counter operators, branch supervisors, and corporate executives. Handles optimistic UI updates, toast notifications, client-side permission-gated navigation, and live audio recording via Web Audio API.

### Layer 2: Authentication & Authorization Layer
- **Tech Stack:** `argon2-cffi`, `PyJWT`, FastAPI `Security(HTTPBearer)`.
- **Responsibilities:** Authenticates employee credentials against cryptographic Argon2id hashes; generates signed, expirable HS256 JWT tokens; validates tokens against the database `revoked_tokens` table on every request; resolves hierarchical data access scopes (`self`, `branch`, `zone`, `org`).

### Layer 3: API / Application Layer
- **Tech Stack:** FastAPI 0.115, Uvicorn 0.32, Pydantic v2 Settings.
- **Responsibilities:** Exposes 58 REST endpoints and 1 bidirectional WebSocket endpoint; validates JSON payloads against strict Pydantic schemas; enforces CORS policies; maps domain exceptions to standard HTTP status codes (`400`, `401`, `403`, `404`, `422`, `503`).

### Layer 4: Business Logic / Service Layer
- **Tech Stack:** Python 3.13, Asyncio, Native Service Modules.
- **Responsibilities:** Executes operational domain logic: call outcome recording, medicine request state machine transitions, follow-up scheduling, tiered escalation evaluations, and notification dispatching.

### Layer 5: AI & Speech Processing Layer
- **Tech Stack:** Faster-Whisper (CTranslate2), PyAnnote VAD, Python Regular Expressions.
- **Responsibilities:** Consumes binary 16 kHz PCM frames in RAM, executes speech-to-text inference with INT8 quantization, and parses transcript text for pharmaceutical entities (brand names, strengths, quantities) without storing audio.

### Layer 6: Data Access Layer
- **Tech Stack:** SQLAlchemy 2.0 (Declarative Mapping), `psycopg[binary] 3.2`, Alembic 1.14.
- **Responsibilities:** Manages database connection pooling (`pool_pre_ping=True`, `pool_size=5`), transactional isolation, query generation, foreign key constraints, and database migration execution.

### Layer 7: Database Layer
- **Tech Stack:** PostgreSQL 16 (Relational DB Engine).
- **Responsibilities:** Persists 26 relational tables, enforces relational referential integrity, indexes high-frequency search paths, and arbitrates cluster-wide scheduler execution via session advisory locks.

### Layer 8: External Integration Layer
- **Tech Stack:** HTTPX Client, JSON/CSV Adapters.
- **Responsibilities:** Interfaces with external retail software (ShopAid ERP) for inventory catalog ingestion and PBX telephony servers for inbound/outbound call signaling.

### Layer 9: Infrastructure & Deployment Layer
- **Tech Stack:** Docker (Debian 12 slim), Render Web Service, Render Managed PostgreSQL, Vercel Edge.
- **Responsibilities:** Provides isolated container execution, automated zero-downtime pre-deploy migrations, TLS 1.3 termination, private VPC inter-service communication, and daily automated backups.
