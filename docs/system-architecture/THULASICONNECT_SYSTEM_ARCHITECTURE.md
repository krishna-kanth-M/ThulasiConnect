# THULASICONNECT — ENTERPRISE SYSTEM ARCHITECTURE & WORKFLOW SPECIFICATION

**Document Identifier:** TC-ARCH-MASTER  
**Version:** 1.0.0 (Production Architecture Edition)  
**Date:** 2026-11-25  
**System Name:** ThulasiConnect Multi-Branch Pharmacy Call Desk & Governance Platform  
**Authors:** Senior Software Architect, Enterprise Solution Architect & Information Design Team  
**Status:** `VERIFIED AGAINST CODEBASE`  

---

## 1. EXECUTIVE OVERVIEW

**ThulasiConnect** is an enterprise-grade digital platform engineered for retail pharmacy chains (such as Thulasi Pharmacies) to modernize customer telephone inquiries, automate speech-to-text transcription, enforce Service Level Agreements (SLAs) on medicine orders, and provide real-time operational transparency from branch counters to the board of directors.

### Core Architectural Pillars:
1. **Privacy-Preserving Speech Intelligence:** Converts incoming phone call audio into real-time text in volatile memory without ever saving raw audio recordings to disk (`AUDIO_STORAGE_ENABLED=false`).
2. **Deterministic & Augmented Entity Extraction:** Automatically parses unstructured Tamil-English medical conversations into structured pharmaceutical entities (medicine brand name, strength, dosage form, quantity) with mandatory human-in-the-loop verification.
3. **Multi-Branch Coordination & Transfer:** Coordinates medicine stock across sister retail branches, eliminating lost sales when a single counter faces stockouts.
4. **Hierarchical Escalation Engine:** Prevents neglected customer inquiries through automated multi-tier supervisor escalations protected by PostgreSQL distributed advisory locks.
5. **Database-Enforced Multi-Tenancy (RBAC):** Guarantees strict row-level security across 5 organizational tiers (Pharmacists, Branch Managers, Zonal Managers, Executive Owners, System Administrators).

---

## 2. DOCUMENTATION PACKAGE DIRECTORY & READING PATHS

This master specification orchestrates 14 specialized architectural documents located in `docs/system-architecture/`:

| Document | Primary Focus | Best Suited For |
| :--- | :--- | :--- |
| **[01. System Context Diagram](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/SYSTEM_CONTEXT_DIAGRAM.md)** | System boundary, external systems, and stakeholder ecosystem | Owners, Directors, Evaluators |
| **[02. High-Level Architecture](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/HIGH_LEVEL_ARCHITECTURE.md)** | 9-tier enterprise reference architecture and layer contracts | Solution Architects, Lead Developers |
| **[03. Frontend Architecture](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/FRONTEND_ARCHITECTURE.md)** | React 18 SPA, routing, state caching, zero-mock security | Frontend Engineers, UI Architects |
| **[04. Backend Architecture](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/BACKEND_ARCHITECTURE.md)** | FastAPI ASGI, 13 routers, advisory locked scheduler | Backend Engineers, API Developers |
| **[05. Database Architecture & ER Diagram](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/DATABASE_ER_DIAGRAM.md)** | Complete 26-table relational schema and foreign keys | Database Administrators, Data Architects |
| **[06. Authentication & Security Flow](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/AUTHENTICATION_SECURITY_FLOW.md)** | Argon2id, JWT validation, token revocation, audit trails | Security Reviewers, Compliance Officers |
| **[07. Live Call Management Flow](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/LIVE_CALL_MANAGEMENT_FLOW.md)** | Live audio streaming, in-memory Faster-Whisper, call outcomes | Pharmacists, Store In-charges |
| **[08. Medicine Request Lifecycle](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/MEDICINE_REQUEST_WORKFLOW.md)** | 8-state finite state machine, item-level statuses, transfers | Counter Staff, Store Managers |
| **[09. Follow-Up & Escalation Workflow](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/FOLLOWUP_ESCALATION_WORKFLOW.md)** | SLA tracking, reminders, 3-tier hierarchical escalation | Branch Managers, Zonal Managers |
| **[10. Role-Based Access Control Architecture](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/RBAC_ACCESS_ARCHITECTURE.md)** | 5-tier role hierarchy, 50+ permissions, row-level scoping | Security Architects, System Admins |
| **[11. API & WebSocket Communication Flow](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/API_WEBSOCKET_FLOW.md)** | REST endpoints, WebSocket binary frames, network specs | Integration Specialists, Developers |
| **[12. Production Deployment Architecture](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/PRODUCTION_DEPLOYMENT_ARCHITECTURE.md)** | Vercel CDN, Render Web Service, Render PostgreSQL 16 | DevOps Engineers, Infrastructure Leads |
| **[13. End-to-End Data Flow](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/END_TO_END_DATA_FLOW.md)** | Complete pipeline from voice call to executive KPI metrics | Solution Architects, Mentors |
| **[14. Error Handling & Recovery Flow](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/ERROR_HANDLING_FLOW.md)** | Fault tolerance matrix, fallback parsers, retry policies | Site Reliability Engineers, Support Leads |
| **[15. Architecture Validation Report](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/ARCHITECTURE_VALIDATION_REPORT.md)** | Verification audit against actual codebase implementation | Evaluators, Project Mentors |

---

### 2.1 Master Visual Presentation Package (PDF, SVG & PNG)

For executive meetings, stakeholder pitches, and visual architecture reviews, the presentation package is rendered in vector SVG (1920×1080), high-resolution PNG (1920×1080), and a consolidated landscape master PDF located in `docs/system-architecture/presentation/`:

* **Consolidated Master Presentation PDF:**
  - **[ThulasiConnect_System_Architecture_and_Process_Design.pdf](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/presentation/ThulasiConnect_System_Architecture_and_Process_Design.pdf)** (6-page presentation deck, 615 KB)

* **Individual Architecture Plates (Vector SVG & High-Res PNG):**
  1. **Plate 00 — Executive Title Deck:**
     - [00_cover_page.svg](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/presentation/00_cover_page.svg) | [00_cover_page.png](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/presentation/00_cover_page.png)
  2. **Plate 01 — High-Level System Architecture (9-Tier Reference Model):**
     - [01_high_level_system_architecture.svg](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/presentation/01_high_level_system_architecture.svg) | [01_high_level_system_architecture.png](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/presentation/01_high_level_system_architecture.png)
  3. **Plate 02 — End-to-End Operational Workflow (Customer Voice to Executive KPI):**
     - [02_end_to_end_business_workflow.svg](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/presentation/02_end_to_end_business_workflow.svg) | [02_end_to_end_business_workflow.png](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/presentation/02_end_to_end_business_workflow.png)
  4. **Plate 03 — Technical Application Architecture (Ingress, Security & Engine Internals):**
     - [03_technical_application_architecture.svg](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/presentation/03_technical_application_architecture.svg) | [03_technical_application_architecture.png](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/presentation/03_technical_application_architecture.png)
  5. **Plate 04 — Database Architecture & Entity-Relationship Schema (26 Tables):**
     - [04_database_relationship_diagram.svg](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/presentation/04_database_relationship_diagram.svg) | [04_database_relationship_diagram.png](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/presentation/04_database_relationship_diagram.png)
  6. **Plate 05 — Production Cloud Deployment Topology (Vercel + Render Oregon):**
     - [05_production_deployment_architecture.svg](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/presentation/05_production_deployment_architecture.svg) | [05_production_deployment_architecture.png](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/system-architecture/presentation/05_production_deployment_architecture.png)

---

## 3. TAILORED STAKEHOLDER READING PATHS

```mermaid
flowchart TD
    %% Styling
    classDef persona fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,color:#1E3A8A;
    classDef path fill:#F8FAFC,stroke:#64748B,stroke-width:1px,color:#0F172A;

    P_Exec["Pharmacy Owners & Directors"]:::persona --> D_Context["01. Context Diagram"]:::path
    P_Exec --> D_Follow["09. Follow-Up & Escalation"]:::path
    P_Exec --> D_Deploy["12. Deployment Architecture"]:::path

    P_Ops["Branch & Zonal Managers"]:::persona --> D_Live["07. Live Call Desk"]:::path
    P_Ops --> D_Req["08. Request Lifecycle"]:::path
    P_Ops --> D_Esc["09. Escalations & SLAs"]:::path

    P_Staff["Pharmacists & Counter Staff"]:::persona --> D_Call["07. Live Call Workflow"]:::path
    P_Staff --> D_Order["08. Medicine Requests"]:::path

    P_Dev["Software Developers & DevOps"]:::persona --> D_High["02. High-Level Architecture"]:::path
    P_Dev --> D_Front["03. Frontend Architecture"]:::path
    P_Dev --> D_Back["04. Backend Architecture"]:::path
    P_Dev --> D_ER["05. Database ER Diagram"]:::path
    P_Dev --> D_API["11. API & WebSocket Flow"]:::path

    P_Eval["Evaluators & Project Mentors"]:::persona --> D_All["01. Context + 13. Data Flow + 15. Validation Report"]:::path
```

---

## 4. HUMAN-READABLE BUSINESS WORKFLOW SPECIFICATIONS

Below is the verified operational explanation for the 10 core business workflows powering ThulasiConnect:

### Workflow 1: A Customer Calls a Pharmacy
- **Who initiates it?** The customer places an inbound phone call to a Thulasi Pharmacy branch phone number.
- **What happens?** The branch telephone rings; the attending pharmacist answers the phone and opens the **Live Call Desk** (`/live-call`) in the browser. The system starts recording session metrics, establishes a secure WebSocket connection, and streams microphone audio in-memory to the transcription engine.
- **Which module handles it?** `LiveCallDeskPage.tsx` (Frontend), `telephony_adapter.py`, and `transcription.py` (Backend).
- **What information is stored?** A record in `calls` is initialized with start timestamp, branch ID, attending employee ID, and caller phone snapshot. **Zero audio files are stored.**
- **Who is responsible for the next action?** The attending pharmacist listening to the caller's request.
- **Expected final outcome?** Live voice interaction is established, and live speech-to-text text segments begin appearing on the pharmacist's screen.

### Workflow 2: An Employee Handles the Customer Request
- **Who initiates it?** The attending branch pharmacist.
- **What happens?** As the customer speaks (e.g. asking for *"Dolo 650 two strips and Telma 40"*), Faster-Whisper transcribes the speech in real time. The deterministic heuristic parser immediately detects the medicine names, strengths, and quantities, presenting them as pre-filled suggested items. The pharmacist reviews the suggestions, clarifies any doubts with the customer, and clicks *"Verify"*.
- **Which module handles it?** `ai_extraction_service.py` and `LiveCallDeskPage.tsx`.
- **What information is stored?** Transcript text is saved to `call_transcripts` and segmented into `transcript_segments` with speaker labels and confidence scores.
- **Who is responsible for the next action?** The pharmacist, who proceeds to check stock availability.
- **Expected final outcome?** A verified, structured list of medicine inquiry items ready for inventory cross-checking.

### Workflow 3: A Medicine is Searched in Inventory
- **Who initiates it?** The attending pharmacist.
- **What happens?** The pharmacist searches the built-in catalog search (`/api/integrations/shopaid/catalog?query=...`) or inspects the physical counter shelves. The system checks SKU, manufacturer, MRP, and stock availability snapshot.
- **Which module handles it?** `shopaid_adapter.py` and `integrations.py`.
- **What information is stored?** Quoted prices and availability indicators (`in_stock`, `out_of_stock`) are recorded on `medicine_request_items`.
- **Who is responsible for the next action?** Pharmacist communicates the price and stock status verbally to the customer.
- **Expected final outcome?** Customer receives immediate, accurate price and stock information.

### Workflow 4: Medicine is Unavailable at the Current Branch
- **Who initiates it?** The attending pharmacist upon detecting an out-of-stock item.
- **What happens?** The pharmacist queries the multi-branch network view. The system displays stock levels across nearby sister branches (e.g. RS Puram vs. Gandhipuram vs. KK Nagar).
- **Which module handles it?** `organization.py` and `shopaid_adapter.py`.
- **What information is stored?** Item is flagged as `availability_status = 'out_of_stock'`.
- **Who is responsible for the next action?** The pharmacist, who offers the customer either counter pickup at the sister branch or inter-branch transfer.
- **Expected final outcome?** The customer is prevented from walking to a competing pharmacy network.

### Workflow 5: A Medicine Request is Transferred Between Branches
- **Who initiates it?** Attending pharmacist at Branch A with customer consent.
- **What happens?** Pharmacist creates a medicine request flagged for inter-branch transfer from Branch B. The system sets request status to `waiting_for_stock` and emits an automated notification to Branch B pharmacists. Branch B packs the items and hands them to the internal delivery runner. Upon physical arrival at Branch A, the pharmacist acknowledges receipt and updates status to `resolved`.
- **Which module handles it?** `requests.py` and `notifications.py`.
- **What information is stored?** `medicine_requests` status history updated with transfer notes; notification logged in `notifications`.
- **Who is responsible for the next action?** Branch A pharmacist notifies the customer that the order is assembled.
- **Expected final outcome?** Multi-branch stock successfully consolidated to fulfill the patient's prescription.

### Workflow 6: A Customer Requires a Follow-up
- **Who initiates it?** Attending pharmacist when an order requires restock confirmation or callback.
- **What happens?** Pharmacist checks *"Requires Follow-up"* on the call completion form, selects priority (`normal`, `high`, `urgent`), and sets a specific promised callback timestamp (`due_at`).
- **Which module handles it?** `followups.py` and `calls.py`.
- **What information is stored?** A record in `follow_ups` bound to `calls.id`, `customers.id`, and `assigned_employee_id` with `status = 'pending'`.
- **Who is responsible for the next action?** The assigned employee, who must call the customer back before `due_at`.
- **Expected final outcome?** An auditable SLA task is created on the employee's follow-up workbench.

### Workflow 7: A Follow-up Becomes Overdue
- **Who initiates it?** The automated `EscalationScheduler` (runs every 60 seconds).
- **What happens?** The scheduler acquires a PostgreSQL advisory lock (`84251293`), queries all `due_at < NOW()` follow-ups, and compares the elapsed delay against branch thresholds:
  - If overdue > 60m: Generates **Level 1 Escalation** to Branch Manager.
  - If overdue > 240m: Generates **Level 2 Escalation** to Zonal Manager.
  - If overdue > 1440m: Generates **Level 3 Escalation** to Executive Owner.
- **Which module handles it?** `scheduler.py` and `escalation_service.py`.
- **What information is stored?** New row in `escalations`, in-app alert in `notifications` (deduplicated), and security entry in `audit_logs`.
- **Who is responsible for the next action?** The escalated supervisor (Branch Manager, Zonal Manager, or Owner).
- **Expected final outcome?** Supervisors step in, reassign the task, or contact the customer, ensuring zero abandoned patients.

### Workflow 8: A Manager Reviews Branch Performance
- **Who initiates it?** Branch Manager or Zonal Manager logging into ThulasiConnect.
- **What happens?** Manager opens `/dashboard` or `/employees`. The backend evaluates the manager's RBAC scope (`branch` or `zone`) and aggregates metrics: total calls attended, medicine requests resolved, overdue tasks, and employee response turnaround times (TAT).
- **Which module handles it?** `dashboard.py` and `reports.py`.
- **What information is stored?** Query reads; export actions logged in `audit_logs`.
- **Who is responsible for the next action?** Manager uses the data for staff shifts, incentive tracking, and training.
- **Expected final outcome?** High staff accountability and operational efficiency.

### Workflow 9: The Owner Monitors Overall Operations
- **Who initiates it?** Managing Director or Pharmacy Chain Owner.
- **What happens?** Owner opens executive dashboard with `org` scope. Views network-wide metrics: total prescription volume across all branches, branch-by-branch SLA compliance comparisons, and any critical Level 3 escalations requiring executive intervention. Can export comprehensive CSV reports across any date range.
- **Which module handles it?** `dashboard.py` and `reports.py` (filtered by `calls:read_org`, `reports:org`).
- **What information is stored?** Audit log of executive report generation.
- **Who is responsible for the next action?** Executive leadership directing zonal operations.
- **Expected final outcome?** Complete data-driven visibility into retail pharmacy network performance.

### Workflow 10: An Administrator Manages the Application
- **Who initiates it?** System Administrator accessing `/administration`.
- **What happens?** Administrator creates user accounts, assigns roles (`pharmacist`, `branch_manager`, etc.), configures branch operational hours, updates escalation threshold policies (`app_settings`), inspects integration health (`/api/admin/system-health`), and reviews immutable system security audit logs.
- **Which module handles it?** `users.py`, `organization.py`, `integrations.py`, and `system_health.py`.
- **What information is stored?** Immutable records in `audit_logs` capturing actor ID, IP address, timestamp, and modified JSON delta.
- **Who is responsible for the next action?** Administrator maintaining platform uptime and governance.
- **Expected final outcome?** Secure, compliant, and continuously available enterprise platform.
