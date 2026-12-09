# THULASICONNECT — PRODUCTION DEPLOYMENT ARCHITECTURE

**Document Identifier:** TC-ARCH-12  
**Category:** Cloud Topology, Infrastructure & Deployment Architecture  
**Target Cloud Providers:** Vercel (Frontend CDN) / Render (Backend Docker & PostgreSQL 16)  
**Primary Region:** Oregon, USA (US-West)  
**Target Audience:** DevOps Engineers, Cloud Infrastructure Architects, Evaluators  
**Status Audit:** `FRONTEND DEPLOYED (VERCEL)` / `BACKEND CODE READY ON GITHUB (RENDER BLUEPRINT PENDING USER TRIGGER)`  

---

## 1. PRODUCTION DEPLOYMENT TOPOLOGY DIAGRAM

```mermaid
flowchart TD
    %% Styling
    classDef deployed fill:#F0FDF4,stroke:#16A34A,stroke-width:2px,color:#14532D;
    classDef prepared fill:#FEFCE8,stroke:#CA8A04,stroke-width:2px,color:#713F12;
    classDef cloud fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,color:#1E3A8A;
    classDef client fill:#F8FAFC,stroke:#1E293B,stroke-width:2px,color:#0F172A;

    UserDevice["User Browser (Desktop / Counter Tablet)\nLocation: Pharmacy Branch"]:::client

    subgraph VercelEdge["Vercel Edge Network (Global CDN) — STATUS: DEPLOYED"]
        VercelCDN["Vercel Static Hosting\nURL: https://thulasiconnect.vercel.app\nLinked Project: prj_6LlXqBb6rVBopIEAy7PYNoK1x7bI\nRuntime: Node 22.x / Vite Build Output\nCustom Domain & Automatic TLS 1.3"]:::deployed
    end

    subgraph RenderOregon["Render Cloud Platform (Oregon US-West) — STATUS: BLUEPRINT PREPARED"]
        subgraph RenderVPC["Private Isolated VPC Network (Sub-ms Latency)"]
            
            subgraph WebContainer["Render Web Service (Starter Plan: $7/mo)"]
                PreDeploy["preDeployCommand: alembic upgrade head\n(Isolated Pre-Boot Migration Runner)"]:::prepared
                UvicornEngine["Uvicorn ASGI Server\nHost: 0.0.0.0, Port: ${PORT:-8000}\nProxy Headers & TLS Offloading"]:::prepared
                FastAPIApp["FastAPI 0.115 Application\n13 Routers / 58 Endpoints"]:::prepared
                SchedulerProcess["EscalationScheduler\n(Asyncio Loop + Advisory Lock 84251293)"]:::prepared
                WhisperProcess["Faster-Whisper CPU INT8\n(Volatile In-Memory Audio Processing)"]:::prepared
            end

            subgraph ManagedDB["Render Managed PostgreSQL 16 (Starter Plan: $7/mo)"]
                PG_Instance[("PostgreSQL 16 Engine\nDB Name: thulasiconnect_prod\nStorage: 10 GB Disk / 1 GB RAM\nDaily Backups (7-Day Retention)\nConnection: Direct VPC Private Link")]:::prepared
            end

        end
    end

    %% Network Connections
    UserDevice -->|"1. HTTPS: Fetch React Static Assets (HTML, CSS, JS)"| VercelCDN
    UserDevice -->|"2. HTTPS: REST API Calls (/api/*)"| UvicornEngine
    UserDevice -->|"3. WSS: Live PCM Audio Stream (/api/ws/transcription/live)"| UvicornEngine

    PreDeploy -->|"Runs Migrations Before App Launch"| PG_Instance
    FastAPIApp -->|"SQLAlchemy Pool (QueuePool 5 conns)"| PG_Instance
    SchedulerProcess -->|"Advisory Lock & SLA Check (Every 60s)"| PG_Instance
    UvicornEngine --> FastAPIApp
    FastAPIApp --> WhisperProcess
```

---

## 2. COMPONENT DEPLOYMENT STATUS AUDIT

To ensure complete engineering honesty and transparency, the table below documents the exact verified state of every architectural component:

| Component | Target Host | Plan / Specs | Exact Production URL / Identifier | Current Operational Status |
| :--- | :--- | :--- | :--- | :--- |
| **Frontend SPA** | Vercel | Hobby ($0/mo) | `https://thulasiconnect.vercel.app` | **DEPLOYED & ACTIVE** (Zero mock auth code paths in production bundle) |
| **Backend Repository** | GitHub | Git Source | `https://github.com/krishna-kanth-M/ThulasiConnect.git` (`main` branch) | **COMMITTED & PUSHED** (Commit `644a89f` with root `render.yaml`) |
| **Backend Container** | Render | Starter ($7/mo, 512 MB) | `https://thulasiconnect-backend.onrender.com` | **BLUEPRINT PREPARED** (Awaiting blueprint apply on Render dashboard) |
| **Database** | Render | Starter ($7/mo, 1 GB RAM, 10 GB) | `thulasiconnect-db` (Postgres 16, Oregon) | **BLUEPRINT PREPARED** (Awaiting blueprint apply on Render dashboard) |
| **Database Migrations** | Render Pre-Deploy | `alembic upgrade head` | Defined in `render.yaml` and `deployment/migrate.sh` | **CONFIGURED** (Executes in isolated container prior to web container boot) |
| **Speech-to-Text (STT)**| Render Container | Faster-Whisper Base INT8 | In-process `/api/ws/transcription/live` | **CONTAINERIZED** (`libgomp1` and whisper dependencies baked into Docker image) |
| **Prescription LLM** | Render Container | Deterministic Heuristic Regex | In-process fallback (`_heuristic_extract`) | **ACTIVE IN-PROCESS** (Zero network timeouts; external cloud LLM optional post-launch) |

---

## 3. INFRASTRUCTURE-AS-CODE SPECIFICATION (`render.yaml`)

The deployment is managed declaratively via the verified Blueprint file committed to the repository root:

```yaml
services:
  - type: web
    name: thulasiconnect-backend
    env: docker
    dockerfilePath: deployment/Dockerfile.backend
    dockerContext: .
    plan: starter
    region: oregon
    healthCheckPath: /api/health
    preDeployCommand: alembic upgrade head
    envVars:
      - key: APP_NAME
        value: ThulasiConnect
      - key: APP_ENV
        value: production
      - key: APP_DEBUG
        value: "false"
      - key: APP_SECRET_KEY
        generateValue: true
      - key: JWT_SECRET_KEY
        generateValue: true
      - key: JWT_ALGORITHM
        value: HS256
      - key: JWT_ACCESS_TOKEN_EXPIRE_MINUTES
        value: "480"
      - key: DATABASE_URL
        fromDatabase:
          name: thulasiconnect-db
          property: connectionString
      - key: CORS_ALLOWED_ORIGINS
        value: "https://thulasiconnect.vercel.app,https://thulasiconnect-krishna-kanth-m.vercel.app"
      - key: AUDIO_STORAGE_ENABLED
        value: "false"
      - key: OLLAMA_BASE_URL
        value: ""

databases:
  - name: thulasiconnect-db
    databaseName: thulasiconnect_prod
    user: thulasi_admin
    plan: starter
    region: oregon
    postgresMajorVersion: "16"
```

---

## 4. RECALCULATED INFRASTRUCTURE BUDGET

| Provider & Resource | Plan Name | Specifications | Monthly Cost |
| :--- | :--- | :--- | :--- |
| **Vercel** (Frontend) | Hobby Plan | Global CDN, Automated SSL, Edge Network | **$0.00 / month** |
| **Render** (FastAPI Backend) | Starter Plan | 512 MB RAM, 0.5 vCPU, Docker Linux | **$7.00 / month** |
| **Render** (PostgreSQL 16) | Starter Plan | 1 GB RAM, 10 GB Storage, Automated Daily Backups | **$7.00 / month** |
| **AI Extraction & STT** | In-Process | Faster-Whisper Base INT8 + Heuristic Regex | **$0.00 / month** |
| **Total Monthly Infrastructure Budget** | | | **$14.00 / month** |
