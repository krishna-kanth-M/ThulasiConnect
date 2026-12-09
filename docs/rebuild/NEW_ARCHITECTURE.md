# ThulasiConnect — Proposed New Architecture (Sarvam AI Rebuild)

**Design Goals:** Radical simplicity, zero ML runtime bloat in the API container, **Sarvam AI** as primary speech-to-text, **3 unambiguous user roles**, **zero ShopAid/Zone legacy baggage**, and privacy-first in-memory audio handling optimized for Vercel + Render + PostgreSQL 16.

---

## 1. System Architecture Overview

```mermaid
flowchart LR
    Browser["React 19 + TS + Vite SPA\n(AudioWorklet 16kHz PCM)\nHosted on Vercel"]
    FastAPI["FastAPI + Python 3.13\n(ASGI + WebSocket + Scheduler)\nHosted on Render (Slim Docker)"]
    Sarvam["Sarvam AI Speech-to-Text API\n(Tamil / English / Tanglish + Optional Diarization)"]
    PG["PostgreSQL 16\n(15 Core Tables + Composite Indexes)"]

    Browser -- "HTTPS JSON (GZip) + JWT" --> FastAPI
    Browser -- "WSS Binary PCM Audio + First-Frame Auth" --> FastAPI
    FastAPI -- "HTTPS/WSS Stream (In-Memory Bytes Only)\nImmediate Buffer Disposal" --> Sarvam
    Sarvam -- "Transcript Segments + Language + Confidence" --> FastAPI
    FastAPI -- "Text Transcript + Entities Only\n(Zero Audio Stored)" --> PG
```

### Key Architectural Shifts vs. Current System
1. **Cloud-Native STT via Sarvam AI:** No `faster-whisper`, `ctranslate2`, `onnxruntime`, `numpy`, or `libgomp1` inside `Dockerfile.backend`. Container image shrinks dramatically, startup RAM drops below ~100 MB, and cold starts become fast and predictable.
2. **Three First-Class Roles:** Eliminates `zonal_manager`, `zones`, and overly complex dynamic `role_permissions` UI sprawl (while keeping clean server-side permission helpers).
3. **No ShopAid & No Premature Integration Stubs:** Removes CSV upload endpoints (`python-multipart`), `shopaid_catalog_items`, and fake `telephony_pbx`/`notification_channels` config screens.
4. **Decoupled Frontend Modules:** Breaks up `LiveCallDeskPage` into clean hooks/components, uses modern `AudioWorkletNode`, and drops `mockData.ts`, `.bak` files, and 6 unused npm libraries.

---

## 2. Three-Role RBAC Design

Consolidating the legacy 5 roles into **3 crisp roles**:

| Role Code | Display Name | Scope Level | Core Capabilities |
|---|---|---|---|
| `pharmacist` | **Pharmacist** | `self` (Assigned / Created in Own Branch) | Access **Live Call Desk** (Sarvam AI mic capture & intake), register calls, lookup/create branch customers, create/update own medicine requests & follow-ups, view own dashboard/KPIs & notifications. |
| `branch_manager` | **Branch Manager** | `branch` (Assigned Branch) | Supervise branch calls, requests, and follow-ups; trigger/resolve Level 1 escalations; manage branch staff assignments/performance; view branch reports & CSV exports; optionally use Live Call Desk if staffing coverage requires. |
| `owner_admin` | **Owner / Admin** | `org` (All Branches) | Executive multi-branch KPIs & comparison, Level 2 escalations, SLA escalation threshold configuration, branch & user account management, audit logs, and live system health diagnostics (incl. Sarvam AI health probe). |

*(Permissions remain enforced cleanly in FastAPI dependencies via role-to-capability sets in `rbac.py` rather than requiring a 53-row dynamic DB join-table editor in UI — or keep minimal read-only audit clarity.)*

---

## 3. Simplified PostgreSQL 16 Schema (`15` Tables vs. `27`)

Eliminates: `zones`, `shopaid_catalog_items`, `speakers`, `integration_configs`, and bloated `permissions` / `role_permissions` / `user_roles` indirection (unless multi-role per user is needed — a single `users.role` column or simple `role` enum cuts 4 join tables cleanly!).

| Group | Tables | Simplifications Made |
|---|---|---|
| **Identity & Org** | `branches`, `users` (with `role`, `branch_id`, `employee_code`, `designation`), `password_reset_tokens`, `revoked_tokens` | Drops `zones`, `roles`, `permissions`, `role_permissions`, `user_roles`, and merges `Employee` profile fields or keeps optional `employees` if non-user staff exist. Simplifies user load to **1 indexed PK query** instead of 4-level joins. |
| **Calls & Transcripts** | `customers`, `call_outcomes`, `calls`, `call_transcripts`, `transcript_segments` | Drops `speakers` table (`speaker_label` stays directly on `transcript_segments`); keeps `call_source_type` (`browser_microphone` \| `manual_telephone`). |
| **Requests & Workflow** | `medicine_requests`, `medicine_request_items`, `request_status_history`, `follow_ups`, `escalations`, `notifications` | Retained intact with composite indexes pre-created in `0001_initial_schema.py`. |
| **System & Audit** | `audit_logs`, `app_settings` | Drops `integration_configs` & `shopaid_catalog_items`; `app_settings` stores escalation SLAs. |

---

## 4. Sarvam AI Real-Time Speech-to-Text Pipeline

```mermaid
sequenceDiagram
    autonumber
    participant UI as Browser (AudioWorklet 16kHz PCM)
    participant WS as FastAPI WS (/api/ws/transcription/live)
    participant STT as SarvamSTTClient (httpx / websockets)
    participant AI as Sarvam AI Cloud API
    participant DB as PostgreSQL (Text Only)

    UI->>WS: Connect WebSocket (First-Frame JWT Auth + Config: language=auto|ta-IN|en-IN)
    WS-->>UI: {"type": "ready", "provider": "sarvam_ai", "audio_retained": false}
    loop Live Microphone Frames
        UI->>WS: Binary PCM / WAV-wrapped 16kHz Mono Int16 Chunks
        Note over WS: Buffer in RAM bytearray -> snapshot -> clear buffer
        WS->>STT: Async forward audio chunk (zero disk writes)
        STT->>AI: Send audio chunk with API-Subscription-Key
        AI-->>STT: JSON / Stream Transcript + Language Code + Diarized Speaker (if enabled)
        STT-->>WS: NormalizedTranscriptResult
        Note over STT,WS: del audio_bytes immediately
        WS-->>UI: {"type": "segments", "segments": [...], "audio_retained": false}
    end
    UI->>WS: {"type": "stop"} -> Flush & Close
    UI->>DB: POST /api/calls/{id}/transcript (Confirmed Text + Segments Only)
```

### Sarvam AI Design Principles
1. **Strict In-Memory Ephemeral Audio:** Audio buffers stay strictly in Python RAM (`bytearray`) and are cleared immediately before/after dispatching to Sarvam AI (`audio_storage_enabled = False` hardcoded invariant).
2. **Configurable Language Support:** `ta-IN` (Tamil), `en-IN` (Indian English), and `unknown`/auto code-mixed Tanglish handling via Sarvam's speech models (`SARVAM_API_KEY`, `SARVAM_STT_MODEL`, `SARVAM_STT_MODE`).
3. **Structured Extraction Without Ollama:**
   - **Baseline (Zero Extra Cost/Latency):** Enhanced deterministic pharmacy regex/lexicon extractor for medicine names, strengths (`mg`/`ml`), quantities, and availability/price keywords in English + Tanglish.
   - **Optional Phase 2 Upgrade:** Clean pluggable interface to call Sarvam Chat/Text API (or approved LLM gateway) strictly on text transcripts when enabled via env flag (`AI_EXTRACTION_PROVIDER=heuristic|sarvam_chat`).

---

## 5. Simplified Frontend Architecture

- **Framework:** React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + `@tanstack/react-query` + `react-router-dom`.
- **Modular Live Call Desk (`src/features/live-call/`):**
  - `useMicrophoneStream.ts` — `AudioWorkletNode` capture + clean teardown on unmount/stop (replaces deprecated `ScriptProcessorNode`).
  - `useTranscriptionSocket.ts` — manages WS lifecycle, first-frame auth message, reconnect/error states, and config updates.
  - `LiveTranscriptPanel.tsx` — live segments, inline edit, speaker label tags, detected language badge.
  - `MedicineExtractionPanel.tsx` — AI-suggested medicine items + mandatory `employee_confirmed` verification controls (no ShopAid catalog widget).
- **Clean Page Set (`10`–`12` focused routes):**
  - `/login`
  - `/` (`DashboardPage` — role-adaptive for Pharmacist, Branch Manager, Owner/Admin)
  - `/live-call` (`LiveCallDeskPage`)
  - `/calls`, `/calls/:id` (`CallsPage`, `CallDetailPage`)
  - `/customers` (`CustomersPage`)
  - `/requests` (`RequestsPage`)
  - `/followups` (`FollowUpsPage` + Escalations tab)
  - `/team` (`EmployeesPage` + `BranchesPage` combined or crisp tabs for Managers & Owner/Admin)
  - `/reports` (`ReportsPage` JSON + CSV)
  - `/notifications` (`NotificationsPage`)
  - `/admin` (`AdministrationPage`: Users, Branches, SLA Settings, Audit Logs & Sarvam System Health)

---

## 6. Security & Deployment Improvements in Rebuild

| Area | Improvement |
|---|---|
| **WS Auth** | Move JWT out of `?token=` query string into first WebSocket JSON auth message (`{"type": "auth", "token": "..."}`) before accepting audio frames. |
| **Production Fail-Closed Secrets** | Enforce startup validation error if `APP_ENV=production` and `JWT_SECRET_KEY` or `SARVAM_API_KEY` is missing or matches dev defaults. |
| **Rate Limiting & Token Pruning** | Add simple in-memory/IP rate limit on `/api/auth/login` and `/api/auth/password-reset/*`; prune expired rows in `revoked_tokens` & `password_reset_tokens` daily in scheduler. |
| **Canonical Deployment Files** | Single `render.yaml` at repo root, single `vercel.json` at repo root, slim `Dockerfile.backend` (no `libgomp1`, no `ai-services/requirements.txt`), and automated `pg_dump` backup guide/script. |
