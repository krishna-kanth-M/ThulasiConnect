# THULASICONNECT — SYSTEM CONTEXT DIAGRAM

**Document Identifier:** TC-ARCH-01  
**Category:** Context & Scope Architecture  
**System Name:** ThulasiConnect Enterprise Call Desk & Multi-Branch Coordination Platform  
**Target Audience:** Executives, Solution Architects, Operations Heads, Developers, Evaluators  
**Implementation Status:** `IMPLEMENTED` (Core Platform & RBAC) / `PARTIALLY IMPLEMENTED` (External POS Sync)  

---

## 1. PURPOSE & BOUNDARIES

ThulasiConnect is a centralized multi-branch pharmacy call management, live speech-to-text transcription, medicine request tracking, and hierarchical escalation platform designed for retail pharmacy networks (e.g., Thulasi Pharmacies).

The system bridges customer telephony interactions with branch pharmacy counter workflows, maintaining accountability across individual pharmacists, branch managers, zonal directors, and corporate executive leadership.

### Primary Operational Boundaries:
- **Audio Privacy Invariant:** `AUDIO_STORAGE_ENABLED=false` is enforced at the platform boundary. Raw audio is streamed directly to volatile memory, transcribed in-flight, and immediately dropped. **No voice recordings are persisted to disk or cloud storage.**
- **Human-in-the-Loop Clinical Invariant:** AI extraction models provide *suggestions only*. A licensed pharmacy employee must confirm medicine name, dosage form, strength, and quantity prior to order creation.
- **Enterprise Multi-Tenancy Scope:** Access is partitioned into **Zones**, **Branches**, and **Employees**, enforced via database-backed Role-Based Access Control (RBAC).

---

## 2. SYSTEM CONTEXT DIAGRAM

```mermaid
flowchart TD
    %% Styling and Classes
    classDef actor fill:#EBF3FA,stroke:#1E3A8A,stroke-width:2px,color:#1E3A8A;
    classDef corePlatform fill:#1E3A8A,stroke:#0F172A,stroke-width:2px,color:#FFFFFF;
    classDef externalSystem fill:#F1F5F9,stroke:#64748B,stroke-width:2px,stroke-dasharray: 5 5,color:#334155;
    classDef storage fill:#EFF6FF,stroke:#3B82F6,stroke-width:2px,color:#1E3A8A;

    %% Human Actors
    Customer(["Customer / Patient\n(Inquires via Phone Call)"]):::actor
    Pharmacist(["Branch Pharmacist\n(Desk Operator / Counter Staff)"]):::actor
    BranchMgr(["Branch Manager\n(Branch Supervisor / SLA Owner)"]):::actor
    ZonalMgr(["Zonal Manager\n(Regional Operations Overseer)"]):::actor
    ExecutiveOwner(["Pharmacy Owner / MD\n(Executive Leadership)"]):::actor
    SysAdmin(["System Administrator\n(Security & Infrastructure Lead)"]):::actor

    %% Core System
    subgraph ThulasiConnectCore["ThulasiConnect Platform (Boundary)"]
        SPA["Frontend Web Application\n(React 18 + Vite SPA)"]:::corePlatform
        API["Backend API & Application Engine\n(FastAPI 0.115 ASGI Server)"]:::corePlatform
        LiveWS["Live Audio Stream Handler\n(WebSocket /api/ws/transcription/live)"]:::corePlatform
        EscScheduler["Escalation Scheduling Engine\n(PostgreSQL Advisory Locked Loop)"]:::corePlatform
    end

    %% Internal Data & AI Engines
    subgraph DataAndAILayer["Data Persistence & In-Memory AI"]
        MainDB[("PostgreSQL 16 Relational Database\n26 Tables (Identities, Operations, Audit)")]:::storage
        WhisperEngine["Faster-Whisper STT Engine\n(In-Memory CPU INT8 CTranslate2)"]:::corePlatform
        HeuristicAI["Deterministic Regex Extraction Engine\n(In-Process Medicine Extractor)"]:::corePlatform
    end

    %% External Systems & Dependencies
    subgraph ExternalEcosystem["External Systems & Integrations"]
        TelephonyPBX["PBX / Telephony Switchboard\n(Call Ingestion & Webhook Stream)"]:::externalSystem
        ShopAidERP["ShopAid Pharmacy POS / ERP\n(Inventory Catalog & Stock Status)"]:::externalSystem
        HostedLLM["External Cloud LLM Gateway (Optional)\n(OpenAI / vLLM API Format)"]:::externalSystem
    end

    %% Human Interactions
    Customer <-->|"1. Voice Call (Inbound/Outbound)"| Pharmacist
    Pharmacist <-->|"2. Live Call Desk, Medicine Requests, Transcripts"| SPA
    BranchMgr <-->|"3. Branch Performance, Escalations, SLA Approvals"| SPA
    ZonalMgr <-->|"4. Multi-Branch Comparisons, Regional Audits"| SPA
    ExecutiveOwner <-->|"5. Corporate KPIs, Turnaround Analytics, SLA Breaches"| SPA
    SysAdmin <-->|"6. User Provisioning, RBAC, Integrations, Audit Logs"| SPA

    %% Internal Communication Flows
    SPA <-->|"HTTPS REST Endpoints (58 API Routes)"| API
    SPA <-->|"WSS Binary 16kHz PCM Audio Stream"| LiveWS
    API <-->|"SQLAlchemy 2.0 / psycopg3 Connections"| MainDB
    LiveWS -->|"In-Memory Buffer (Discarded after processing)"| WhisperEngine
    WhisperEngine -->|"Real-time Transcript Segments"| LiveWS
    API -->|"Extract Medicines from Transcript"| HeuristicAI
    API -.->|"Optional Deep Semantic Reasoning"| HostedLLM
    EscScheduler <-->|"Periodic SLA Evaluation (Every 60s)"| MainDB

    %% External System Integrations
    TelephonyPBX -.->|"Call Metadata Webhook (Implemented)"| API
    API <-.->|"Catalog Sync & Stock Snapshot (Implemented Stub)"| ShopAidERP
```

---

## 3. ECOSYSTEM ACTORS & STAKEHOLDER MATRIX

| Stakeholder / Actor | System Interface | Primary Responsibilities | Data Scope | Implementation Status |
| :--- | :--- | :--- | :--- | :--- |
| **Customer / Patient** | Telephony (Phone) | Inquires regarding medicine availability, price, dosage, or prescription refill | Personal interactions only | `EXTERNAL DEPENDENCY` |
| **Pharmacist / Counter Staff** | Web UI (`/live-call`, `/requests`, `/followups`) | Attends calls, reviews live transcription, validates medicine extraction, creates requests | Own branch / assigned requests (`self`) | `IMPLEMENTED` |
| **Branch Manager** | Web UI (`/dashboard`, `/branches`, `/employees`) | Monitors branch call queues, resolves Level 1 escalations (+60m overdue), reassigns staff | Assigned branch only (`branch`) | `IMPLEMENTED` |
| **Zonal Manager** | Web UI (`/dashboard`, `/zones`, `/reports`) | Evaluates regional branch SLAs, tracks Level 2 escalations (+240m overdue), compares branch TAT | All branches within zone (`zone`) | `IMPLEMENTED` |
| **Pharmacy Owner / MD** | Web UI (`/dashboard`, `/reports`) | Corporate executive oversight, monitors Level 3 escalations (+1440m overdue), revenue analytics | Entire network (`org`) | `IMPLEMENTED` |
| **System Administrator** | Web UI (`/administration`, `/system-health`) | User provisioning, role & permission mapping, integration monitoring, audit log reviews | Organization-wide administration (`org`) | `IMPLEMENTED` |

---

## 4. EXTERNAL SYSTEM DEPENDENCIES & STATUS

1. **Telephony PBX Integration (`app/services/telephony_adapter.py`):**
   - **Status:** `IMPLEMENTED` (Config storage, webhook signature verification stub, call reference linking).
   - **Role:** Supplies call metadata (`call_reference`, caller phone, start/end timestamps, duration).
2. **ShopAid ERP / POS Integration (`app/services/shopaid_adapter.py`):**
   - **Status:** `PARTIALLY IMPLEMENTED` (Catalog schema `shopaid_catalog_items`, CSV bulk import, catalog search API, adapter configuration interface; live REST sync requires customer POS API keys).
   - **Role:** Provides SKU catalog, MRP pricing, packaging details, and inventory availability indicators.
3. **Speech-to-Text Processing Engine (`app/services/transcription_service.py`):**
   - **Status:** `IMPLEMENTED` (Faster-Whisper `base` INT8 local CPU engine, in-memory chunking, VAD filter).
   - **Role:** Converts streamed raw audio into structured transcript segments without writing audio files.
4. **AI Prescription Extraction (`app/services/ai_extraction_service.py`):**
   - **Status:** `IMPLEMENTED` (Deterministic heuristic regex parser for brand names, strengths, quantities, dosage forms; optional Ollama/cloud LLM connector).
   - **Role:** Auto-extracts pharmaceutical request items for counter verification.
