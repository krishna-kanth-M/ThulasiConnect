# ThulasiConnect — Localhost Demonstration Readiness Report

**Date:** 2026-12-11  
**Environment:** Localhost (Windows)  
**Database:** PostgreSQL 16 (`thulasiconnect_dev`) — Alembic head `d8e4a1c2b3f5`

---

## 1. Service Status & Localhost URLs

| Service | URL / Address | Status | Notes |
|---|---|---|---|
| **Frontend (React 19 + Vite 6)** | http://127.0.0.1:5173 | Running (`HTTP 200`) | Vite dev server |
| **Backend (FastAPI + Uvicorn)** | http://127.0.0.1:8000 | Running (`HTTP 200`) | Background scheduler active |
| **Backend Health** | http://127.0.0.1:8000/api/health | Healthy (`HTTP 200`) | `database_connected: true`, `audio_storage_enabled: false` |
| **Database (PostgreSQL 16)** | `127.0.0.1:5432` | Running | `thulasiconnect_dev` at revision `d8e4a1c2b3f5` |

### Health Endpoint Response (`/api/health`)
```json
{
  "status": "ok",
  "application": "ThulasiConnect",
  "database_connected": true,
  "audio_storage_enabled": false,
  "scheduler": {
    "running": true,
    "interval_seconds": 60,
    "last_status": "ok"
  }
}
```

---

## 2. Login & Role-Based Verification

All three Version 1 roles were verified against the live local backend (`POST /api/auth/login`) using existing development accounts:

| Role | Account | Login | Dashboard | Customers / Requests / Follow-ups | Branch Performance | Live Transcription Status |
|---|---|---|---|---|---|---|
| **Pharmacist** | `pharmacist.rspuram@thulasipharmacy.local` | `200 OK` | `200 OK` | `200 OK` | `403 Forbidden` | `200 OK` |
| **Branch Manager** | `manager.rspuram@thulasipharmacy.local` | `200 OK` | `200 OK` | `200 OK` | `200 OK` | `200 OK` |
| **Owner** | `owner@thulasipharmacy.local` | `200 OK` | `200 OK` | `200 OK` | `200 OK` | `403 Forbidden` |

- **Owner Isolation Confirmed:** Owner cannot access `/api/transcription/status` (`403 Forbidden`) or initiate live calls/microphone sessions.
- **Pharmacist Isolation Confirmed:** Pharmacist cannot access organization/branch performance reports (`403 Forbidden`).

---

## 3. Speech, AI, Microphone & Medicine Extraction Status

| Capability | Status | Details |
|---|---|---|
| **Sarvam AI Saaras v4 Realtime** | Configured & Ready | `wss://api.sarvam.ai/speech-to-text-realtime/ws`, `saaras:v4`, `16000 Hz` mono `linear16` PCM, `SARVAM_API_KEY` stored on backend only. Live speech-to-text requires an active browser microphone session during the demo. |
| **Faster-Whisper Fallback** | Ready | `faster-whisper-base-cpu-int8` cached locally (`fallback_enabled: true`). |
| **Sarvam Mayura v1 Translation** | Configured | `mayura:v1` -> `en-IN` for finalized non-English segments. |
| **Medicine Extraction & Catalogue** | Verified (`200 OK`) | Tested `POST /api/transcription/extract` with `"I need two strips of Paracetamol 500 mg."`: matched `Paracetamol` `500 mg` `tablet`, `2` `Strip` @ `₹15.00` = `₹30.00`, `requires_confirmation: true`. |
| **Local Ollama (`qwen2.5:1.5b`)** | Offline (Optional) | Reports `deterministic_extractor_active`; deterministic parser handles extraction without Ollama. |
| **Privacy Mode** | Active | `audio_recording_storage: false`, `in_memory_ephemeral_only`. |

---

## 4. Live Demonstration Workflow

1. Open http://127.0.0.1:5173 in Chrome/Edge.
2. **Pharmacist:** Sign in as `pharmacist.rspuram@thulasipharmacy.local`.
3. Inspect the **Dashboard**, then open **Live Calls** (Live Call Desk).
4. Select a microphone (or use **Test Microphone** mode for local waveform/RMS verification).
5. Start live transcription (Sarvam Saaras v4 Realtime) and speak a medicine request (e.g., *"I need two strips of Paracetamol 500 mg"*).
6. Review the auto-populated **Customer Requirements & Confirmation** card (`₹15.00/strip`, `₹30.00` total) and confirm/save.
7. Navigate to **Customers**, **Medicine Requests**, and **Follow-ups**.
8. Sign out and sign in as **Branch Manager** (`manager.rspuram@thulasipharmacy.local`) to inspect branch monitoring and **Reports**.
9. Sign out and sign in as **Owner** (`owner@thulasipharmacy.local`) to inspect organization-wide **Reports** and confirm **Live Calls** is hidden/blocked.

---

## 5. Known Limitations

- **Development Test Catalogue:** The 10 seeded items in `medicine_catalog` use fictional test pricing (`is_test_seed = true`) for software demonstration only.
- **Live Microphone & Sarvam WS:** Browser microphone capture and live Sarvam WebSocket streaming must be demonstrated interactively in the browser with microphone permission granted.
- **Optional Ollama:** Local Ollama (`127.0.0.1:11434`) is offline; deterministic extraction is active and functioning.

---

## 6. Startup & Shutdown Instructions

### Startup Order
1. **PostgreSQL 16:**
   ```powershell
   $pgBin = Join-Path $env:LOCALAPPDATA "Programs\PostgreSQL\16\bin"
   $pgData = Join-Path $env:LOCALAPPDATA "ThulasiConnect\pgdata"
   & "$pgBin\postgres.exe" -D $pgData -h 127.0.0.1 -p 5432
   ```
2. **FastAPI Backend:**
   ```powershell
   cd backend
   & "..\.venv\Scripts\python.exe" -m uvicorn app.main:app --host 127.0.0.1 --port 8000
   ```
3. **React Frontend:**
   ```powershell
   cd frontend
   npm run dev
   ```

### Shutdown
- Stop Vite (`Ctrl+C` in frontend terminal), stop Uvicorn (`Ctrl+C` in backend terminal), then stop PostgreSQL (`pg_ctl -D $pgData stop` or `Ctrl+C`).
