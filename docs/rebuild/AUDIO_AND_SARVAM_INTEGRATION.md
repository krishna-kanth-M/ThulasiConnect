# ThulasiConnect v1 — Audio Interface & Sarvam AI Saaras v4 Integration Design

**Primary Speech-to-Text Engine:** Sarvam AI **Saaras v4 Realtime Streaming** (`saaras:v4`) **[CONFIRMED]**  
**WebSocket Endpoint:** `wss://api.sarvam.ai/speech-to-text-realtime/ws` **[CONFIRMED]**  
**Audio Format Requirement:** Mono, `16 kHz`, 16-bit Signed Little-Endian PCM (`linear16` / `pcm_s16le`) **[CONFIRMED]**  
**Audio Storage Policy:** Strictly **in-memory ephemeral streaming only** — zero audio files or audio blobs persisted; full OS microphone device names are **NOT persisted by default** **[CONFIRMED]**

---

## 1. Browser Microphone & Audio Conversion Pipeline **[CONFIRMED + PROPOSED]**

### 1.1 Supported Audio Inputs
1. **Laptop built-in microphone**
2. **Bluetooth TWS / headset microphone** (e.g., Hands-Free HFP audio input)
3. **Connected phone microphone** (when exposed to the computer OS as an audio input device)
4. **[NEEDS VERIFICATION] Optional Companion Utility:** Dedicated phone-as-mic companion bridge can be scoped separately if a phone is not exposed as an OS audio input.

### 1.2 Device Selection UX & Privacy Rules **[CONFIRMED]**
- **Display Actual OS Labels:** Query `navigator.mediaDevices.enumerateDevices()` (`kind === 'audioinput'`) after mic permission grant and display **exact browser-reported `device.label` strings** in the UI selector so staff can distinguish laptop mics, Bluetooth earbuds, and OS-exposed phones manually. Never guess device category purely from string heuristics.
- **Hot-Plug & Switching:** Subscribe to `devicechange` and `MediaStreamTrack.onended` to detect Bluetooth disconnects mid-conversation immediately, alert the staff member clearly, keep captured transcript intact (`interrupted` safety), and allow hot-switching to another mic cleanly.
- **Privacy Guarantee on Device Labels:** **Do NOT persist full OS microphone hardware/driver labels (`device.label` or `deviceId`) to PostgreSQL by default.** Persist ONLY a generic user-selected or generic category (`laptop_builtin` | `bluetooth_headset` | `external_mic` | `unspecified`), or an explicit admin-approved generic label, ensuring zero hardware fingerprinting in DB rows.
- **Local Microphone Test Mode:** Clicking **Test Microphone** opens a local browser `AudioContext` + `AnalyserNode` driving a real-time **RMS Input Volume Meter** and **Animated Waveform Canvas** strictly on-device with **zero** network calls or Sarvam streaming.

### 1.3 Required Audio Conversion (`AudioWorkletNode` — No Raw MediaRecorder WebM) **[CONFIRMED]**
Browsers capture microphone audio at hardware sample rates (`44.1 kHz` or `48 kHz` `Float32Array`), and `MediaRecorder` typically outputs compressed `WebM/Opus` containers.
- **Explicit Prohibition:** **Do NOT send `MediaRecorder` WebM/Opus chunks directly to the Sarvam Realtime API.**
- **Conversion Pipeline (Browser → Backend):**
  1. `navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact }, channelCount: 1, echoCancellation: true, noiseSuppression: true } })`
  2. Route `MediaStreamAudioSourceNode` into a dedicated `AudioWorkletNode` (`pcm-resampler.worklet.js`) running off the main UI thread (replacing the legacy deprecated `ScriptProcessorNode`).
  3. Inside the AudioWorklet:
     - Mix/verify single-channel **mono**.
     - Resample from native `AudioContext.sampleRate` (`44100`/`48000` Hz) down to **`16000 Hz`** using proper anti-aliased linear interpolation/FIR decimation.
     - Quantize `Float32 [-1.0, 1.0]` samples cleanly to signed 16-bit little-endian integer PCM (**`Int16Array` / `linear16` / `pcm_s16le`**).
     - Emit fixed-duration frames (e.g., `200 ms` = `3,200` samples = `6,400` bytes per binary WebSocket frame) to FastAPI.

---

## 2. Sarvam AI Saaras v4 Realtime Streaming Architecture

### 2.1 Backend Proxy Protocol **[CONFIRMED + PROPOSED]**
The browser **NEVER** connects directly to `api.sarvam.ai` and **NEVER** sees `SARVAM_API_KEY`. All audio flows Browser → FastAPI → Sarvam AI over TLS WebSockets:

1. **Client → Backend WS (`/api/ws/transcription/live`):**
   - Connection opens cleanly **without** JWT in query parameters.
   - Frame #1 (JSON Auth Handshake): `{"type": "auth", "token": "<JWT>", "interaction_id": 123, "language": "auto"}` (`auto` | `ta-IN` | `en-IN`).
   - Backend validates JWT, `RevokedToken` table, `live_desk:use` permission, and confirms `role != "owner"` (otherwise closes immediately with `WS 1008 Policy Violation`).
2. **Backend → Sarvam AI WS (`wss://api.sarvam.ai/speech-to-text-realtime/ws`):**
   - Upgrade HTTP Header: `Api-Subscription-Key: <SARVAM_API_KEY>` (read exclusively from backend env).
   - Handshake Query Params:
     - `model=saaras:v4`
     - `language_code=auto` (or user-selected `ta-IN` / `en-IN` for Tamil, English, or Tamil-English mixed speech)
     - `sample_rate=16000`
     - `input_audio_codec=pcm_s16le` *(verify exact query parameter spelling against Sarvam Python SDK/sandbox prior to live cutover)*
     - `keyterms=<JSON array of medical terms>` (up to **50 distinct pharmacy terms**, `<= 64` chars each, loaded from `app_settings`)
3. **Streaming & Event Handling:**
   - **Uplink:** FastAPI receives `6,400`-byte `linear16` PCM binary frames from Browser, validates frame byte alignment (`len % 2 == 0`), wraps into Sarvam realtime JSON audio frame (`base64`-encoded PCM payload), sends immediately over Sarvam WS, and immediately drops references (`del raw_bytes`).
   - **Downlink:** FastAPI reads Sarvam realtime events continuously:
     - `partial` transcripts -> forwarded immediately to UI as `{"type": "partial", "text": "...", "language": "..."}` for real-time live captions.
     - `final` transcripts -> saved incrementally to `call_transcripts` / `transcript_segments` in PostgreSQL and forwarded to UI as `{"type": "final", "segment": {...}, "language": "..."}`.
     - **No Speaker Diarization **[CONFIRMED]**:** Version 1 excludes speaker diarization controls and `speakers` UI tagging.

> **[NEEDS VERIFICATION — Live Sarvam Sandbox Validation Gate]:**
> Before replacing Faster-Whisper in production or deleting `faster_whisper_provider.py`, test live against `wss://api.sarvam.ai/speech-to-text-realtime/ws` using a real `SARVAM_API_KEY` to confirm exact JSON field names (`audio_input` / `transcript.partial` / `speech_final`), query param names (`language_code` vs `language-code`), VAD sensitivity behavior, and real-world Tanglish medicine accuracy.

### 2.2 Reconnection, Error Handling & Session Termination **[CONFIRMED]**
- **Upstream Sarvam Error / Disconnect:**
  - Emit `{"type": "status", "state": "reconnecting"}` to browser.
  - Perform bounded exponential backoff retries (`0.5s`, `1.5s`, `3.0s`, max `3` attempts) while buffering at most `<= 4 seconds` in volatile RAM (discarding oldest if capped; never spilling to disk).
  - If reconnection fails completely, notify UI (`state: "error"` with safe message), **transition the interaction to `status="interrupted"`**, keep all finalized transcripts in PostgreSQL, and allow manual editing/continuation.
- **Session Termination:**
  - Client sends `{"type": "stop"}` -> Backend sends flush/end-of-stream signal to Sarvam, waits briefly (`<= 2s`) for trailing final transcript, closes Sarvam WS cleanly, clears volatile buffers (`AUDIO_STORAGE_ENABLED=false`), and returns `{"type": "stopped", "audio_retained": false}`.
  - Unexpected client drop triggers `finally:` cleanup disposing Sarvam WS & RAM buffers and saving `calls.lifecycle_status = "interrupted"`.

---

## 3. Functional Testing Requirements (Actual Audio Streaming, Not Mocks Only) **[CONFIRMED]**

Per Version 1 verification policy, Sarvam AI integration is **NOT** considered verified on mocked responses alone:
1. **Mocked Contract Tests (`pytest` CI):** Validate WS auth rejection (`owner` blocked `1008`, revoked JWT blocked), invalid/WebM header rejection, PCM alignment checks, reconnection state machine, zero disk writes, and `interrupted` DB preservation.
2. **Real Audio Streaming Functional Tests (`tests/test_sarvam_live_stream.py` with `SARVAM_API_KEY`):**
   - Stream actual **`16 kHz` mono `linear16` PCM WAV fixtures** (converted/loaded in memory) through FastAPI `/api/ws/transcription/live` → Sarvam `wss://api.sarvam.ai/speech-to-text-realtime/ws` across **3 independent test cases**:
     1. **Pure Tamil speech** (`ta-IN` / `auto`)
     2. **Pure English speech** (`en-IN` / `auto`)
     3. **Tamil-English mixed (Tanglish) pharmacy speech** containing medical keyterms (e.g., *"Dolo 650 2 strips irukka"*, *"Azithromycin 500mg 5 tablets"*)
   - Assert reception of `partial` events (when utterance > threshold), `final` transcript text accuracy, detected language metadata, and zero temp audio files created.
3. **Browser Hardware Test Matrix (Chrome/Edge):** Verify `AudioWorklet` conversion output (`16000 Hz`, mono, `Int16`), real mic volume/waveform meters, Bluetooth TWS mid-call disconnect warning, and mic device switching without losing the active interaction.
4. **Cutover Gate:** Existing `FasterWhisperProvider` stays intact until all live Sarvam streaming tests pass cleanly.

---

## 4. Medicine Extraction Pipeline **[CONFIRMED]**

- **Exact Workflow:** `Speech → Sarvam transcription → Medicine and quantity extraction → Employee review → Interaction saving`.
- **Retained Engine:** Deterministic English + Tanglish extractor (`_heuristic_extract()` refactored cleanly into `medicine_extractor.py`) with **zero Ollama, Qwen, or other LLM in Version 1**.
- **Human Correction:** Every extracted medicine/quantity starts as `ai_suggested` and supports full inline editing, addition, and deletion before final save (`employee_confirmed`).
