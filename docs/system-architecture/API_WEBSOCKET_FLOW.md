# THULASICONNECT — API & WEBSOCKET COMMUNICATION FLOW

**Document Identifier:** TC-ARCH-11  
**Category:** Protocol & Network Interface Specification  
**Protocols:** HTTPS (REST) / WSS (Binary WebSocket) / TCP (PostgreSQL 16)  
**Endpoints Implemented:** 58 REST Endpoints + 1 Live Audio WebSocket Endpoint  
**Target Audience:** API Developers, Integration Specialists, Frontend Engineers  
**Implementation Status:** `VERIFIED & PRODUCTION-READY`  

---

## 1. COMMUNICATION TOPOLOGY & PROTOCOL MATRIX

ThulasiConnect isolates user interaction traffic into two distinct network channels:
1. **Asynchronous REST Channel (HTTPS):** Handles state management, authentication, and CRUD transactions.
2. **Real-Time Streaming Channel (WSS):** Handles high-frequency binary PCM audio frame ingestion and live transcript broadcast.

```mermaid
flowchart LR
    %% Styling
    classDef client fill:#F8FAFC,stroke:#1E293B,stroke-width:2px,color:#0F172A;
    classDef edge fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,color:#1E3A8A;
    classDef backend fill:#1E3A8A,stroke:#0F172A,stroke-width:2px,color:#FFFFFF;
    classDef data fill:#ECFEFF,stroke:#0891B2,stroke-width:2px,color:#164E63;
    classDef external fill:#F1F5F9,stroke:#64748B,stroke-width:2px,stroke-dasharray: 5 5,color:#334155;

    Browser["User Browser\n(React 18 SPA)"]:::client

    subgraph EdgeLayer["Edge / Ingress Layer"]
        VercelCDN["Vercel Global Edge\n(Static Assets & SPA Routing)"]:::edge
        RenderLB["Render Cloud Proxy\n(TLS 1.3 HTTPS & WSS Termination)"]:::edge
    end

    subgraph AppService["Render Web Service (FastAPI Container)"]
        REST_Engine["FastAPI REST Engine\n(58 Endpoints / JSON Payloads)"]:::backend
        WS_Engine["WebSocket Live Stream Engine\n(/api/ws/transcription/live)"]:::backend
        InMemWhisper["Faster-Whisper CPU INT8\n(Volatile RAM Buffer)"]:::backend
    end

    subgraph Persistence["Managed Database"]
        PG[("PostgreSQL 16 Database\n(Port 5432 / SSL Mode)")]:::data
    end

    subgraph ExternalServices["External Systems"]
        ShopAidAPI["ShopAid POS Server\n(Catalog & Stock)"]:::external
        PBXSwitch["Telephony PBX Server\n(Webhooks)"]:::external
    end

    %% Network Flows
    Browser -->|"1. HTTPS Static Requests"| VercelCDN
    Browser -->|"2. HTTPS REST API (Header: Bearer JWT)"| RenderLB
    Browser -->|"3. WSS Binary Audio (16 kHz PCM Chunks)"| RenderLB

    RenderLB -->|"Proxy HTTP (X-Forwarded-For)"| REST_Engine
    RenderLB -->|"Proxy WebSocket Stream"| WS_Engine

    WS_Engine <-->|"In-Memory Buffer"| InMemWhisper
    REST_Engine <-->|"SQLAlchemy Connection Pool"| PG
    REST_Engine <-.->|"Optional REST Sync"| ShopAidAPI
    PBXSwitch -.->|"Inbound Call Webhook"| REST_Engine
```

---

## 2. DETAILED COMMUNICATION FLOWS BY CATEGORY

### 2.1 Public Authentication Flow (HTTPS REST)
- **`POST /api/auth/login`**: Receives `{email, password}`. Returns `{access_token, token_type: "bearer", expires_at, user}`.
- **`POST /api/auth/password-reset/request`**: Submits email to initiate password recovery.
- **`POST /api/auth/password-reset/confirm`**: Submits `{token, new_password}`.
- **Security:** Strict Argon2id password verification; public rate-limiting recommended; zero mock credentials allowed.

### 2.2 Protected CRUD & Query Flows (HTTPS REST)
- **`GET /api/dashboard/overview`**: Aggregates KPI statistics across user's authorized scope (`self`, `branch`, `zone`, `org`).
- **`GET /api/requests`**: Retrieves filtered lists of medicine requests with status, priority, and branch parameters.
- **`POST /api/requests`**: Creates a customer medicine request with item-level details.
- **`PATCH /api/requests/{id}`**: Updates request lifecycle status (`in_progress`, `resolved`, `closed`, etc.).
- **`GET /api/followups`**: Lists SLA-tracked follow-ups ordered by `due_at`.
- **`PATCH /api/escalations/{id}`**: Resolves or acknowledges a supervisor escalation alert.
- **`GET /api/reports/{type}/export.csv`**: Streams dynamically generated CSV report exports with permission checks.

### 2.3 Live Speech-to-Text WebSocket Stream (WSS)
```mermaid
sequenceDiagram
    autonumber
    actor Staff as Pharmacist
    participant UI as Browser Live Call Desk
    participant WS as WebSocket Handler (/api/ws/transcription/live)
    participant STT as Faster-Whisper CPU INT8 Engine

    Staff->>UI: Clicks "Start Live Audio Desk"
    UI->>WS: WSS Handshake (/api/ws/transcription/live?token=...)
    activate WS
    WS-->>UI: 101 Switching Protocols (Connection Established)

    loop While Call is Active (Every 250 - 500ms)
        UI->>WS: Binary Frame (16 kHz, 16-bit Mono PCM Audio Chunk)
        WS->>WS: Append chunk to in-memory ring buffer (~4s window)
        WS->>STT: Pass buffer to CTranslate2 model
        activate STT
        STT-->>WS: Return Decoded Transcript Segment
        deactivate STT
        WS->>WS: buffer.clear() (Erase Raw Audio from RAM)
        WS-->>UI: Text Frame JSON {"speaker": "customer", "text": "...", "is_final": false}
        UI->>UI: Append segment to live transcript display
    end

    Staff->>UI: Clicks "End Call"
    UI->>WS: Send Close Frame (1000 Normal Closure)
    WS-->>UI: Close Ack
    deactivate WS
```

---

## 3. NETWORK PROTOCOL SPECIFICATIONS

| Endpoint / Stream | Protocol | Payload Type | Typical Latency | Rate / Frequency |
| :--- | :--- | :--- | :--- | :--- |
| `/api/auth/login` | HTTPS | JSON (`email`, `password`) | ~120 ms (Argon2id hashing) | On user login |
| `/api/dashboard/overview` | HTTPS | JSON (Aggregated metrics) | ~25–45 ms | On page load / refresh |
| `/api/requests` | HTTPS | JSON (Request objects) | ~20–35 ms | On counter interaction |
| `/api/ws/transcription/live` | **WSS** | **Binary (Raw 16-bit PCM)** | **~350–650 ms per chunk** | Continuous 2–4 chunks / sec |
| `/api/reports/export.csv` | HTTPS | Streaming `text/csv` | ~50–150 ms | On demand export |
| `/api/health` | HTTPS | JSON (`status: "ok"`) | **< 5 ms** | Every 30s (Docker healthcheck) |
