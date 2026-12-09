# THULASICONNECT — MEDICINE REQUEST LIFECYCLE WORKFLOW

**Document Identifier:** TC-ARCH-08  
**Category:** Order Fulfillment & Request State Machine  
**Database Entities:** `medicine_requests`, `medicine_request_items`, `request_status_history`  
**Target Audience:** Pharmacists, Store In-charges, Inventory Managers, Software Developers  
**Implementation Status:** `VERIFIED & PRODUCTION-READY`  

---

## 1. MEDICINE REQUEST FINITE STATE MACHINE (FSM)

Every customer medicine inquiry or order is tracked through an immutable state machine recorded in `request_status_history`. Every transition records the timestamp, actor user ID, previous status, next status, and operational notes.

```mermaid
stateDiagram-v2
    [*] --> new : Created from Call Desk or Customer Entry

    state "New Request (new)" as new
    state "In Progress (in_progress)" as in_progress
    state "Waiting for Information (waiting_for_info)" as waiting_for_info
    state "Waiting for Stock (waiting_for_stock)" as waiting_for_stock
    state "Follow-up Required (follow_up_required)" as follow_up_required
    state "Resolved / Ready (resolved)" as resolved
    state "Closed (closed)" as closed
    state "Cancelled (cancelled)" as cancelled

    new --> in_progress : Pharmacist accepts & begins fulfillment
    new --> cancelled : Customer cancels inquiry immediately

    in_progress --> waiting_for_info : Customer needs to provide prescription or dosage clarity
    waiting_for_info --> in_progress : Customer provides required prescription/details
    waiting_for_info --> cancelled : Customer fails to provide required Rx

    in_progress --> waiting_for_stock : Medicine out of stock; ordered from distributor / sister branch
    waiting_for_stock --> in_progress : Stock arrives at branch counter
    waiting_for_stock --> follow_up_required : Stock delayed; callback required

    in_progress --> follow_up_required : Pharmacist promises callback on pricing/availability
    follow_up_required --> in_progress : Pharmacist calls customer back & updates request

    in_progress --> resolved : Medicine packed & customer notified for pickup/delivery
    waiting_for_stock --> resolved : Special order received and packed
    
    resolved --> closed : Customer collects medicine / delivery completed
    
    in_progress --> cancelled : Customer declines quoted price or timeline
    waiting_for_stock --> cancelled : Stock unavailable at distributor
    follow_up_required --> cancelled : Customer sourced from elsewhere

    closed --> [*]
    cancelled --> [*]
```

---

## 2. MEDICINE REQUEST LIFECYCLE STEP-BY-STEP SEQUENCE

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Customer / Patient
    actor Pharmacist as Attending Pharmacist (Branch A)
    actor SisterPharm as Sister Branch Pharmacist (Branch B)
    participant UI as Requests UI (/requests)
    participant API as FastAPI Requests Router (/api/requests)
    participant DB as PostgreSQL 16 (medicine_requests & history)
    participant Notif as Notifications Engine

    %% Step 1: Request Creation
    Customer->>Pharmacist: Inquires for Dolo 650 & Telma 40
    Pharmacist->>UI: Submits Request Form (Customer, Items, Branch A)
    UI->>API: POST /api/requests {customer_id, branch_id, items, priority}
    API->>DB: INSERT INTO medicine_requests (status='new', ref='REQ-...')
    API->>DB: INSERT INTO medicine_request_items (dolo_650, telma_40)
    API->>DB: INSERT INTO request_status_history (from=NULL, to='new')
    API-->>UI: Returns MedicineRequestOut (Status: new)

    %% Step 2: In-Progress & Stock Verification
    Pharmacist->>UI: Clicks "Accept Request"
    UI->>API: PATCH /api/requests/{id} {status: 'in_progress'}
    API->>DB: UPDATE status='in_progress', INSERT history
    Pharmacist->>Pharmacist: Checks Branch A Counter Stock
    Note over Pharmacist: Dolo 650: In Stock<br/>Telma 40: Out of Stock at Branch A

    %% Step 3: Inter-Branch Stock Coordination
    Pharmacist->>UI: Queries Sister Branch Catalog (Branch B)
    UI->>API: GET /api/integrations/shopaid/catalog?query=Telma+40
    API-->>UI: Branch B has 10 strips in stock
    Pharmacist->>UI: Flag Telma 40 status='transferred' (Source: Branch B)
    Pharmacist->>UI: Update status='waiting_for_stock' (Transfer Note: "From Branch B")
    UI->>API: PATCH /api/requests/{id} {status: 'waiting_for_stock'}
    API->>DB: UPDATE status='waiting_for_stock', INSERT history
    API->>Notif: Create in-app alert for Branch B pharmacists
    Notif-->>SisterPharm: "Branch A requested transfer of 1 strip Telma 40"

    %% Step 4: Stock Receipt & Resolution
    SisterPharm-->>Pharmacist: Sends stock via internal delivery runner
    Pharmacist->>UI: Acknowledges stock receipt -> Updates status='resolved'
    UI->>API: PATCH /api/requests/{id} {status: 'resolved'}
    API->>DB: UPDATE status='resolved', resolved_at=NOW(), INSERT history
    Pharmacist->>Customer: Phone Call / SMS: "Medicines ready for collection"

    %% Step 5: Collection & Closure
    Customer->>Pharmacist: Arrives at counter, pays & collects medicine
    Pharmacist->>UI: Clicks "Close Request"
    UI->>API: PATCH /api/requests/{id} {status: 'closed'}
    API->>DB: UPDATE status='closed', closed_at=NOW(), INSERT history
    API-->>UI: Request Closed Successfully
```

---

## 3. STATUS FIELD DEFINITIONS & ACCESS POLICIES

| Status Code | Operational Meaning | Allowed Next Transitions | Responsible Role |
| :--- | :--- | :--- | :--- |
| `new` | Request freshly created; pending counter acceptance | `in_progress`, `cancelled` | Branch Pharmacist / Counter Staff |
| `in_progress` | Pharmacist actively processing items, packaging, or coordinating stock | `waiting_for_info`, `waiting_for_stock`, `follow_up_required`, `resolved`, `cancelled` | Assigned Employee |
| `waiting_for_info` | Customer clarification or physical prescription required | `in_progress`, `cancelled` | Assigned Employee |
| `waiting_for_stock` | Medicine ordered from distributor or transferred from sister branch | `in_progress`, `follow_up_required`, `resolved`, `cancelled` | Assigned Employee / Store In-charge |
| `follow_up_required` | Callback required at a specific future timestamp | `in_progress`, `cancelled` | Assigned Employee |
| `resolved` | All medicines assembled and verified; customer alerted for pickup | `closed`, `in_progress` (if customer requests change) | Branch Pharmacist |
| `closed` | Transaction completed; customer collected medicines | *Terminal State* | Branch Pharmacist / Manager |
| `cancelled` | Order abandoned, customer declined, or stock unobtainable | *Terminal State* (Requires cancellation reason) | Pharmacist / Manager |
