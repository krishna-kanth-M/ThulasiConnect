# THULASICONNECT — LIVE CALL MANAGEMENT WORKFLOW

**Document Identifier:** TC-ARCH-07  
**Category:** Operational Call Desk & Live AI Workflow  
**Primary User Interface:** `/live-call` (LiveCallDeskPage.tsx)  
**Strict Invariant:** Audio recordings are NEVER persisted to disk or cloud storage (`AUDIO_STORAGE_ENABLED=false`). In-memory volatile streaming only.  
**Target Audience:** Pharmacists, Branch Managers, Audio Engineers, AI Architects  
**Implementation Status:** `VERIFIED & PRODUCTION-READY`  

---

## 1. LIVE CALL MANAGEMENT WORKFLOW DIAGRAM

```mermaid
flowchart TD
    %% Styling
    classDef startNode fill:#1E3A8A,stroke:#0F172A,stroke-width:2px,color:#FFFFFF;
    classDef actionNode fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,color:#1E3A8A;
    classDef decisionNode fill:#FEFCE8,stroke:#CA8A04,stroke-width:2px,color:#713F12;
    classDef aiNode fill:#FAF5FF,stroke:#9333EA,stroke-width:2px,color:#581C87;
    classDef dbNode fill:#F0FDF4,stroke:#16A34A,stroke-width:2px,color:#14532D;
    classDef endNode fill:#F1F5F9,stroke:#475569,stroke-width:2px,color:#1E293B;

    %% Workflow Nodes
    StartCall(["1. Inbound Customer Phone Call Arrives at Branch"]):::startNode --> AnswerCall["2. Pharmacist Answers Phone & Opens Live Call Desk (/live-call)"]:::actionNode
    AnswerCall --> ConnectWS["3. Browser Connects WebSocket to /api/ws/transcription/live"]:::actionNode
    ConnectWS --> StreamAudio["4. Web Audio API Streams 16 kHz Mono PCM Chunks via WSS"]:::actionNode

    subgraph MemoryAI["In-Memory Streaming & AI Extraction (Volatile RAM)"]
        StreamAudio --> BufferAudio["5. Buffer in RAM (~4s / 128 KB Window)"]:::aiNode
        BufferAudio --> VADFilter["6. Voice Activity Detection (VAD Filter)"]:::aiNode
        VADFilter --> TranscribeChunk["7. Faster-Whisper CPU INT8 Transcription"]:::aiNode
        TranscribeChunk --> FlushBuffer["8. Flush RAM Buffer Immediately (0 Bytes Stored to Disk)"]:::aiNode
        TranscribeChunk --> StreamJSON["9. Push Transcript Segment JSON via WebSocket to UI"]:::aiNode
        StreamJSON --> AutoExtract["10. Deterministic Heuristic Regex Extraction (/api/transcription/extract)"]:::aiNode
    end

    AutoExtract --> DisplayExtracted["11. Live Call Desk Displays Detected Medicines, Strengths & Quantities"]:::actionNode
    DisplayExtracted --> HumanVerify["12. Pharmacist Verifies & Confirms Details with Customer"]:::decisionNode

    HumanVerify -->|"Medicine Name Unclear"| ClarifyPrompt["Pharmacist Clarifies Brand/Generic Name with Caller"]:::actionNode
    ClarifyPrompt --> HumanVerify

    HumanVerify -->|"Transcription Stalled / Degraded"| ManualType["Manual Fallback: Pharmacist Types Medicine Details Directly"]:::actionNode
    ManualType --> CheckInventory

    HumanVerify -->|"Details Verified"| CheckInventory["13. Inventory Check via ShopAid Catalog Lookup (/api/integrations/shopaid/catalog)"]:::actionNode

    CheckInventory --> StockDecision{"Stock Availability Check"}:::decisionNode

    StockDecision -->|"In Stock at Current Branch"| QuotedPrice["14A. Pharmacist Quotes Price & Registers Medicine Request (Status: in_progress)"]:::actionNode
    QuotedPrice --> OrderPlaced["15A. Customer Confirms Order -> Outcome: order_placed"]:::actionNode

    StockDecision -->|"Out of Stock - Available at Sister Branch"| InterBranch["14B. Locate Stock in Nearby Branch (e.g. RS Puram -> Gandhipuram)"]:::actionNode
    InterBranch --> TransferReq["15B. Create Request with Inter-Branch Transfer Flag -> Outcome: order_placed"]:::actionNode

    StockDecision -->|"Out of Stock Across Network"| DistributorCheck["14C. Check Distributor Lead Time"]:::actionNode
    DistributorCheck --> NeedFollowUp{"Customer Requires Callback?"}:::decisionNode

    NeedFollowUp -->|"Yes"| CreateFUp["15C. Create Follow-Up Task with SLA Due Date -> Outcome: followup_needed"]:::actionNode
    NeedFollowUp -->|"No"| EnquiryOnly["15D. Mark Outcome: enquiry_resolved or prescription_required"]:::actionNode

    OrderPlaced --> SaveCall["16. Save Call Record, Outcome & Verified Transcript to PostgreSQL"]:::dbNode
    TransferReq --> SaveCall
    CreateFUp --> SaveCall
    EnquiryOnly --> SaveCall

    SaveCall --> Supervise["17. Real-Time Activity Visible on Branch & Zonal Dashboards"]:::endNode
```

---

## 2. CALL OUTCOME ATTRIBUTION & TRANSITION MATRIX

At the conclusion of every call, the attending pharmacist assigns an outcome code mapped to `call_outcomes` in the database:

| Outcome Code | Display Label | Operational Definition | Automatically Requires Follow-up? |
| :--- | :--- | :--- | :--- |
| `order_placed` | Order Confirmed & Placed | Customer confirmed medicine purchase for pickup or delivery | No (Handled via Request workflow) |
| `enquiry_resolved` | General Enquiry Resolved | Customer inquired regarding price, store timings, or directions; no action required | No |
| `followup_needed` | Follow-up Required | Stock unavailable or callback required; triggers mandatory SLA task | **Yes (`requires_followup = true`)** |
| `prescription_required` | Prescription Needed | Scheduled / Rx medicine requires customer to upload/show physical doctor prescription | Optional (If customer promised to provide) |
| `escalated` | Escalated to Supervisor | Customer complaint, billing issue, or severe shortage requiring manager intervention | **Yes (Immediately notifies Branch Manager)** |
| `dropped` | Call Dropped / Inaudible | Technical disconnect or silence before interaction could complete | No |
| `cancelled` | Customer Cancelled Inquiry | Customer declined purchase after price quote or stock timeline | No |

---

## 3. ALTERNATIVE BRANCH OPERATIONAL FLOWS

### Scenario A: Unclear Medicine Name / Low Transcription Confidence
1. Faster-Whisper segment confidence drops below 0.65 or transcription fails to identify a pharmaceutical entity.
2. Live Call Desk flags the segment as `ai_suggested: unverified`.
3. The pharmacist verbally asks the customer to spell the brand name or state the prescribing doctor/indication.
4. Pharmacist searches the built-in ShopAid catalog using the manual search input (`GET /api/integrations/shopaid/catalog?query=...`).
5. Extracted item is manually updated and locked before submitting the call.

### Scenario B: Inter-Branch Stock Coordination
1. The requested medicine is out of stock at Branch A (e.g., Coimbatore RS Puram).
2. The pharmacist queries the multi-branch network inventory.
3. If Branch B (e.g., Gandhipuram Central) holds stock, the pharmacist informs the customer of counter pickup availability or branch-to-branch courier transfer.
4. The medicine request is created under Branch A with note: `Transfer requested from Branch B`.
5. An automated notification is emitted to Branch B pharmacists.

### Scenario C: Stock Shortage with Customer Callback Request
1. Neither current branch nor sister branches hold stock.
2. Customer requests a restock confirmation callback.
3. Attending employee toggles `Create Follow-up` in Live Call Desk.
4. Sets priority (`normal`, `high`, `urgent`) and due date (e.g., +4 hours or next morning).
5. The system creates a linked record in `follow_ups` bound to `calls.id` and `customers.id`.
6. If the assigned employee fails to complete the follow-up within the branch's SLA window (+60 min overdue), the automated escalation engine triggers a Level 1 notification to the Branch Manager.
