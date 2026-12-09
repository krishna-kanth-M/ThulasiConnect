# ThulasiConnect v1 — Ordered Implementation Roadmap

**Sequencing Mandate:** Follows the 10-step build priorities cleanly while enforcing non-destructive backup, verification, and cutover gates.  
**Pre-Implementation Restriction:** No code edits, dependency deletions, file removals, or DB migrations begin until the **Pre-Implementation Approval Checklist** in [COMPONENT_IMPLEMENTATION_PLAN.md](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/docs/rebuild/COMPONENT_IMPLEMENTATION_PLAN.md#pre-implementation-approval-checklist) is signed off.

---

## Pre-Build Verification Gate (Before Priority 1 Writes)
1. Take verified `pg_dump` backups (`thulasiconnect_dev` + `thulasiconnect_prod`) and test-restore into `tc_backup_verify_tmp`.
2. Obtain Pharmacy Owner verification on:
   - Per-account role mapping (`system_admin` -> `owner` vs. deactivate; `zonal_manager` accounts).
   - Active branch records & preservation of unverified DB records.
   - Canonical active Render (`render.yaml` vs `deployment/render.yaml`) & Vercel (`vercel.json` vs `frontend/vercel.json`) deployment files.

---

## Step-by-Step Build Priorities **[CONFIRMED]**

1. **Priority 1 — Simplified Authentication & 3-Role Permissions**
   - Update `rbac.py` to enforce strictly `pharmacist`, `branch_manager`, and `owner` (removing `zonal_manager` and separate `system_admin` paths once DB mapping is ready).
   - Implement Owner live-desk restriction independently on REST (`HTTP 403`) & WS (`WS 1008`).
   - Add production fail-closed secret checks (`JWT_SECRET_KEY`, `APP_SECRET_KEY`, `SARVAM_API_KEY`), login/reset rate limiting (`HTTP 429`), WebSocket first-frame JSON auth, and scheduled cleanup of expired `revoked_tokens` / `password_reset_tokens`.

2. **Priority 2 — New Application UI & Role-Adaptive Dashboards**
   - Build clean 3-role navigation shell & pages (`AppLayout.tsx`, `LoginPage.tsx`, `DashboardPage.tsx`, `AdministrationPage.tsx`), completely hiding Live Desk from `owner`.
   - Remove unused files/packages ONLY after confirming `0` remaining imports/references and running build/lint checks.

3. **Priority 3 — Microphone Selection & Testing UX**
   - Implement `useMicrophoneStream` using `MediaDevices` (`enumerateDevices` + `devicechange`) and an `AudioWorkletNode` converting browser `Float32` mic audio cleanly into **mono, `16 kHz`, 16-bit PCM (`linear16`)** frames (explicitly **never** streaming `MediaRecorder` WebM directly).
   - Display **actual OS device names** in the selector while storing **only** generic `audio_input_type` (`laptop_builtin` | `bluetooth_headset` | `external_mic` | `unspecified`) or approved generic labels in DB.
   - Provide local Test Microphone mode, RMS volume meter, animated waveform, active status banner, and mid-session disconnect warning.

4. **Priority 4 — Sarvam AI Saaras v4 Realtime Integration**
   - Implement `SarvamSTTClient` bridging FastAPI `/api/ws/transcription/live` ↔ `wss://api.sarvam.ai/speech-to-text-realtime/ws` (`model=saaras:v4`, backend-only `Api-Subscription-Key`, `linear16` `16 kHz` mono audio, medical keyterms, volatile RAM streaming, reconnect backoff).
   - **Mandatory Functional Test Gate:** Keep existing `FasterWhisperProvider` intact until real audio streaming functional tests (`Tamil`, `English`, `Tamil-English mixed`) pass against `wss://api.sarvam.ai/speech-to-text-realtime/ws`.

5. **Priority 5 — Live Transcription Interface**
   - Build modular `LiveTranscriptPanel` & `useTranscriptionSocket` rendering `partial` & `final` transcripts, detected language, error/reconnect alerts, and inline text correction (zero speaker diarization controls).

6. **Priority 6 — Medicine Extraction & Employee Correction**
   - Retain and evaluate `_heuristic_extract()` deterministic extraction logic (`medicine_extractor.py`) for `Speech → Sarvam transcription → Medicine and quantity extraction → Employee review → Interaction saving` (no Ollama, Qwen, or LLM).

7. **Priority 7 — Automatic Interaction Saving & Interrupted Recovery**
   - Auto-create `in_progress` interactions on start, persist finalized transcript text incrementally, mark `completed` on clean finish, and preserve `interrupted` interactions cleanly on drop.

8. **Priority 8 — Medicine Request Management**
   - Save and manage medicines, quantities, statuses, notes, and follow-up dates cleanly without ShopAid.

9. **Priority 9 — Follow-ups & Escalation**
   - Preserve branch-scoped follow-up assignment, batch scheduler (`pg_try_advisory_lock`), deduplicated reminders, Level 1 (`branch_manager`) / Level 2 (`owner`) escalations, and in-app notifications.

10. **Priority 10 — Owner & Branch Manager Supervision Dashboards + Final Cleanup**
    - Deliver SQL-aggregated Owner supervision dashboard (saved records only) and Branch Manager supervision dashboard + CSV reports.
    - Only after Sarvam functional tests pass AND Stage 2 DB backup/approval completes: decommission `FasterWhisperProvider`, `IndiaSpeaksProvider`, ShopAid modules/tables, and verified-unused deployment files.
