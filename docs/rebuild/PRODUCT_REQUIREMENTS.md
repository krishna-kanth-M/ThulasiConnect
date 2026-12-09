# ThulasiConnect v1 — Product Requirements Document (PRD)

**Version:** 1.0 (Clean Rebuild Specification)  
**Status:** Finalized Design — Awaiting Approval Before Implementation  
**References:** [REPOSITORY_AUDIT.md](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/rebuild/REPOSITORY_AUDIT.md), [KEEP_REMOVE_REBUILD.md](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/rebuild/KEEP_REMOVE_REBUILD.md)

---

## Legend Used Across All v1 Design Documents

- **[CONFIRMED]:** Explicitly mandated by Product Requirements.
- **[PROPOSED]:** Engineering & UX design choice proposed to implement confirmed requirements cleanly.
- **[NEEDS VERIFICATION]:** Requires credential/API/business confirmation prior to coding that specific capability.

---

## 1. Product Vision & Scope **[CONFIRMED]**

ThulasiConnect v1 is a focused, AI-powered pharmacy customer communication and request-tracking platform designed for multi-branch pharmacy operations:

- Pharmacy staff handle customer conversations using an intuitive **microphone-first Live Communication Desk**.
- Live speech is streamed securely to **Sarvam AI Saaras v4 Realtime Streaming** via the FastAPI backend with **Tamil**, **English**, and **Tamil-English (Tanglish)** recognition and medical keyterm prompting.
- Customer interactions are **automatically preserved** (including incomplete/interrupted sessions), medicine names and quantities are extracted for **human review and confirmation**, and **medicine requests + follow-ups** are tracked end-to-end.
- **Branch Managers** supervise their assigned branch, while the **Owner** supervises all branches strictly through **saved records and reports** (zero live monitoring).

---

## 2. Target User Roles (Exactly Three Roles) **[CONFIRMED]**

| Role | Scope | Core Purpose |
|---|---|---|
| **1. Pharmacist** (`pharmacist`) | Own records in assigned branch | Conduct live customer interactions via microphone, review Sarvam AI live transcript, capture customer/medicine details, create medicine requests, and manage own follow-ups. |
| **2. Branch Manager** (`branch_manager`) | Assigned branch | Full Pharmacist capabilities plus branch-wide interaction visibility, pharmacist activity supervision, pending request triage, follow-up assignment, escalations, and branch reports. |
| **3. Owner** (`owner`) | Organization (all branches) | Executive oversight over saved interactions, employee activity, branch performance, requests, follow-ups/escalations, reports, users, branches, and role permissions. **Strictly prohibited from live microphone/live monitoring.** |

---

## 3. Core Functional Requirements

### 3.1 Live Communication Desk & Microphone UX **[CONFIRMED]**
- **Supported Audio Devices:** Laptop built-in microphone, Bluetooth TWS headset microphone, and connected phone microphone exposed to OS/browser as an audio input device.
- **Device Handling Rules:** Use standard browser `MediaDevices` APIs (`enumerateDevices`, `getUserMedia`, `devicechange`). Display **exact OS-reported device labels** without assuming device type from naming strings, and allow manual device selection & quick switching.
- **Microphone UX Controls:**
  - Permission prompt & clear error recovery if browser mic permission is denied.
  - Available input device dropdown + refresh/hot-plug detection.
  - **"Test Microphone" mode** (local RMS volume meter + waveform without starting a customer interaction).
  - Real-time input volume meter and animated audio waveform during live capture.
  - Explicit visual recording/transcription state banner (`Idle` / `Connecting` / `Listening` / `Reconnecting` / `Interrupted` / `Completed`).
  - Start, Stop, and Device Disconnection warning (handles Bluetooth disconnect mid-conversation cleanly).
- **[NEEDS VERIFICATION]:** Phone-as-microphone companion bridge (e.g., if an Android/iOS phone is connected over USB/Wi-Fi without OS virtual mic exposure) will be evaluated separately as an optional utility if needed.

### 3.2 Sarvam AI Saaras v4 Realtime Streaming **[CONFIRMED]**
- Real-time streaming transcription over WebSocket via secure backend proxy (`Sarvam API Key` stored strictly server-side).
- Live partial transcripts + finalized utterances displayed incrementally in the UI.
- Multilingual support: Tamil (`ta-IN`), English (`en-IN`), mixed Tamil-English (`auto` language detection where supported).
- Pharmacy vocabulary biasing via curated **medical keyterms** (up to Sarvam's keyterm limit).
- Automatic reconnection handling for transient network/WebSocket drops without crashing the active interaction.
- Zero permanent audio storage: audio bytes remain strictly in volatile RAM during streaming and are discarded immediately.
- **Speaker Diarization Excluded **[CONFIRMED]**:** Version 1 focuses on clean transcript capture without automated multi-speaker diarization.
- **Staged Transition Rule **[CONFIRMED]**:** Existing Faster-Whisper transcription remains intact during initial rollout until Sarvam AI Saaras v4 passes functional tests; once verified, Faster-Whisper and `IndiaSpeaksAI` are removed so Sarvam AI is the sole STT provider.

### 3.3 Customer Interactions & Crash-Safe Persistence **[CONFIRMED + PROPOSED]**
- **Tracked Fields per Interaction:**
  - Unique interaction reference (`INT-...`) & primary ID
  - `branch_id` and `employee_user_id`
  - Timestamp (`started_at`, `ended_at`)
  - Customer name & phone number (optional / captured when available)
  - Live/confirmed transcript (`full_text`, ordered segments, detected language)
  - Extracted medicine names & quantities + customer request summary
  - Interaction status: `in_progress` | `completed` | `interrupted` | `cancelled`
  - Linked medicine requests & follow-ups
- **Auto-Save & Interrupted Recovery:**
  - **[PROPOSED]:** As soon as transcription starts (or periodically every 5s / on finalized utterance), the backend creates/updates an `in_progress` interaction record and incrementally persists transcript text. If WebSocket disconnects or a mic drops unexpectedly without clean completion, the session transitions cleanly to `interrupted` rather than discarding captured conversation text.
  - Employees can always review, edit transcript text, correct extracted medicine names/quantities, and save/complete the interaction.

### 3.4 Medicine Request Extraction & Tracking **[CONFIRMED]**
- Keep request tracking clean and practical (zero ShopAid / zero stock-sync / zero billing):
  - Identify medicine names, strengths, dosage forms, and quantities mentioned by customers.
  - **Extraction Engine **[CONFIRMED]**:** Retain and improve the existing deterministic English + Tanglish pharmacy extraction logic (`_heuristic_extract()`). **Do NOT introduce Ollama, Qwen, or any external LLM in Version 1.**
  - Pipeline flow: `Speech → Sarvam transcription → Medicine and quantity extraction → Employee review → Interaction saving`.
  - Human-in-the-loop verification: AI-extracted items are marked `ai_suggested` and confirmed/edited (`employee_confirmed`) by the pharmacist/manager before/when saving; manual employee correction is always supported.
  - Request lifecycle statuses: `new`, `in_progress`, `waiting_for_info`, `waiting_for_stock`, `follow_up_required`, `resolved`, `closed`, `cancelled` (or simplified clean status workflow), plus follow-up due dates and notes.

### 3.5 Follow-ups & Branch Supervision **[CONFIRMED]**
- Pharmacists manage their own follow-ups; Branch Managers view/assign/reassign follow-ups across branch staff.
- Background scheduler flags overdue follow-ups and triggers deduplicated in-app reminders and escalations (`Level 1 -> Branch Manager`, `Level 2 -> Owner`).

### 3.6 Owner Supervision & Administration **[CONFIRMED]**
- **Saved-Only Supervision Dashboard:**
  - Total saved interactions (`completed` & `interrupted`)
  - Branch-wise interaction breakdown
  - Employee-wise saved activity summary
  - Pending requests vs. completed requests
  - Overdue follow-ups & escalations
  - Searchable saved interaction history & branch performance reports (with CSV export)
- **Administration Capabilities:** Manage branches, manage users (Pharmacists, Branch Managers, Owners), manage role permissions, configure curated medical keyterms, and inspect audit logs.
- **Hard Restriction:** Zero UI links, API endpoints, or WebSocket access for Owner to access microphone capture, start interactions, or monitor live streams.

---

## 4. Explicitly Excluded From Version 1 **[CONFIRMED]**

ThulasiConnect v1 will **NOT** build or bundle:
- ShopAid POS/inventory integration or CSV catalog lookups
- Stock/inventory synchronization or pharmacy billing/invoicing
- Local LLMs (`Ollama`, `Qwen 2.5`) or local STT engines (`Faster-Whisper`, `CTranslate2`, `onnxruntime`)
- `IndiaSpeaksAI` or multi-provider STT switching abstractions
- Permanent call audio recording or audio file storage/playback
- Zone / Zonal Manager hierarchy (`zones` table eliminated)
- Autonomous AI agents, speaker diarization, external SMS/WhatsApp/Email gateways, or unrelated analytics bloat

---

## 5. Non-Functional Requirements **[CONFIRMED + PROPOSED]**

- **Privacy:** Zero audio persisted to disk, object storage, or PostgreSQL. Clear UI badge whenever mic streaming is active.
- **Security:** Argon2id password hashing, HS256 JWT with server-side logout revocation, backend-only `SARVAM_API_KEY`, branch-scoped RBAC, and WebSocket auth handshake (`first-frame token` instead of URL query string **[PROPOSED]**).
- **Performance:** Lightweight Docker image without ML libraries, GZip HTTP compression, SQL-aggregated dashboards, debounced UI searches, and PostgreSQL composite indexes.
- **Accessibility & UX:** Clean, responsive Tailwind CSS UI usable comfortably by busy pharmacy counter staff on laptops/desktops.
