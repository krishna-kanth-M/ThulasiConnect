# ThulasiConnect — Stage 3 AI Failover & Translation Reliability Report

**Date:** 2026-12-11  
**Scope:** Stage 3 ONLY — Mid-stream Sarvam failure detection, safe Faster-Whisper chunked fallback, bounded RAM audio buffering, transcript sequence/deduplication preservation, isolated Mayura v1 translation reliability, and Live Call Desk provider state UI.  
**Database Schema / Deployment Changes:** None (zero Alembic migrations, zero production edits, zero commits/pushes).

---

## 1. Failure-Detection Architecture

Stage 3 distinguishes temporary recoverable Sarvam Realtime drops from permanent failures before deciding whether to exhaust reconnection or trigger fallback:

- **`backend/app/services/transcription/sarvam_client.py` (`SarvamRealtimeSession`):**
  - `_handle_upstream_message()`:
    - Detects upstream `error` payloads including `status_code == 429`, `"rate_limit"` in `code`, or `"429"` in `message` -> normalizes `code` to `"SARVAM_RATE_LIMIT"`.
    - Classifies fatal non-recoverable errors (`is_fatal = True`, `recoverable=False`) when `is_fatal` is flagged, `status_code` is in `(400, 401, 403, 422)`, or `code` matches any auth/credential failure token (`auth`, `subscription_key`, `api_key`, `unauthorized`, `forbidden`).
    - Non-fatal upstream errors raise `TranscriptionProviderError(..., recoverable=True)` so bounded reconnect backoff can execute.
  - `_pump_single_connection()`:
    - Runs `_sender_loop()` and `_receiver_loop()` concurrently with `asyncio.wait(..., return_when=asyncio.FIRST_EXCEPTION)`.
    - When `_receiver_loop()` ends unexpectedly (EOF without `session.end` and `not self._closing`), cancels `_sender_loop()` and raises `TranscriptionProviderError(code="SARVAM_UNEXPECTED_CLOSE", recoverable=True)`.
  - `_run_lifecycle()`:
    - Stores `self.last_error` whenever terminal errors occur (`401`/`403` `SARVAM_AUTH_FAILED`, `429` `SARVAM_RATE_LIMIT`, handshake timeout, or exhausted `SARVAM_RECONNECT_MAX_ATTEMPTS`).
    - During recoverable drops within `max_reconnect_attempts`, emits `{"type": "status", "state": "reconnecting", "attempt": attempt, "max_attempts": self._max_reconnect_attempts}` and waits `_BACKOFF_DELAYS_SECONDS` (`0.4s`, `1.2s`, `2.5s`) before reconnecting and replaying buffered unconfirmed PCM chunks.
    - Once non-recoverable or retries are exhausted, emits `error` and `status: error` and closes `_session_end_event`.

---

## 2. Provider Switching Workflow

Implemented in `backend/app/routers/transcription.py` (`websocket_live_transcription`) with an explicit sticky mid-call failover policy:

1. **Startup Failure Fallback:** If `active_provider_id == "sarvam"` fails inside `await sarvam_session.start()` with `TranscriptionProviderError` and `fallback_can_run` is `True` (`TRANSCRIPTION_FALLBACK_ENABLED=true` with `faster_whisper` registered), `sarvam_session` is closed cleanly, `provider_override` becomes `"faster_whisper"`, `ready` reports `supports_streaming: false` / `processing_mode: "delayed_batch"`, and a `provider_warning` event is sent immediately.
2. **Mid-Stream Failure Interception:**
   - `_on_sarvam_event()` intercepts `type == "error"` and `type == "status"` with `state == "error"` when `fallback_can_run` is `True` and `not sarvam_session._closing`, captures `sarvam_terminal_error`, and sets `failover_event`.
   - Recoverable `reconnecting` status updates and partial/final transcript events are still forwarded immediately to the browser without switching provider.
   - The client WebSocket loop concurrently waits on `asyncio.wait({recv_task, fail_task}, return_when=asyncio.FIRST_COMPLETED)`.
3. **Clean Handover (Sticky for Remainder of Call):**
   - When `failover_event` fires, the failed `SarvamRealtimeSession` is closed via `await sarvam_session.close()`, `provider_override` is locked to `"faster_whisper"` for the remainder of the WebSocket session (no mid-call oscillation back to Sarvam), unconfirmed PCM is transferred into `pcm_buffer`, and `"provider_warning"` is emitted with:
     - `message`: `"Sarvam unavailable — Faster-Whisper fallback active. Transcription may be delayed."`
     - `processing_mode`: `"delayed_batch"`
     - `supports_streaming`: `False`
   - Followed by `{"type": "status", "state": "listening", "provider": "faster_whisper", "provider_state": "Faster-Whisper Fallback Active", "supports_streaming": False, "processing_mode": "delayed_batch"}`.
   - Remaining audio (plus carried-over unconfirmed tail audio when `>= CHUNK_THRESHOLD_BYTES`) is processed through `transcription_service.transcribe_pcm_int16(..., provider_name="faster_whisper")` in `asyncio.to_thread`.

---

## 3. Audio Buffering Design and Limits

- **Zero Disk Storage:** Audio frames stay strictly in ephemeral in-memory `bytearray` objects (`unconfirmed_pcm` during Sarvam Realtime streaming and `pcm_buffer` during Faster-Whisper chunked processing) plus `SarvamRealtimeSession._replay_chunks` (`buffer_max_seconds` config, default 4s). No WAV/MP3 files or DB blobs are written.
- **Strict Bounded Cap:**
  - `CHUNK_THRESHOLD_BYTES = 16000 * 2 * 4` (128,000 bytes / 4 seconds).
  - `MAX_BUFFER_BYTES = 16000 * 2 * 12` (384,000 bytes / 12 seconds hard RAM cap).
  - `_append_bounded_pcm()` trims the oldest bytes if capacity is exceeded and emits one `buffer_warning` (`code: "AUDIO_BUFFER_OVERFLOW"`) instead of growing unbounded or silently dropping unnotified audio.
- **Confirmed Audio Pruning & Disposal:**
  - `unconfirmed_pcm.clear()` and `self._clear_replay_buffer()` run whenever `transcript.final` confirms spoken segments from Sarvam, avoiding replay of finalized audio.
  - `_process_and_clear_buffer()` copies `raw_chunk = bytes(pcm_buffer)` and clears `pcm_buffer.clear()` before invoking inference, releasing `raw_chunk` in `finally:`.
  - Both buffers are `.clear()`ed on employee `stop`, `WebSocketDisconnect`, exception, or handler exit in `finally:`.

---

## 4. Transcript Preservation and Deduplication

- **Monotonic Continuity Across Failover:** `websocket_live_transcription` maintains a single monotonic session-wide `segment_counter` inside `_ws_send_and_schedule_translation()`, assigning `seg["sequence_index"]` continuously across Sarvam finals and post-failover Faster-Whisper segments (`0, 1, 2, ...`).
- **Duplicate Prevention:**
  - `SarvamRealtimeSession._seen_final_utterances` tracks `(utterance_idx, text.strip())` tuples so repeated or replayed upstream finals are suppressed.
  - `LiveCallDeskPage.tsx` suppresses partial captions once finalized segments arrive and deduplicates incoming segments by `(sequence_index, provider)` or matching normalized text + timestamp (`< 0.05s`).
  - Partial captions (`type: "partial"`) are never added to permanent `segments` and never sent to translation.

---

## 5. Translation Reliability Improvements

Inspected and verified `backend/app/services/transcription/sarvam_translation_service.py`:

- **Asynchronous Non-Blocking Execution:** `LiveTranslationCoordinator` schedules finalized non-English segments via `asyncio.create_task` bounded by `asyncio.Semaphore(4)` so translation never stalls audio forwarding.
- **Dedup & Stale Generation Guard:** Uses per-segment `sha256` content hashing (`_inflight_hashes`) and monotonically increasing generation counters (`_latest_generation`); edits or retries increment the generation and discard superseded results. `LiveCallDeskPage.tsx` additionally ignores `translation_update` frames whose `source_text` no longer matches edited segment text and resets manual edits to `translation_status: 'outdated'`.
- **Clean Cancellation & Isolation:** On WS `stop`, `await translation_coordinator.drain(timeout_seconds=3.0)` drains cleanly; on disconnect or exit, `await translation_coordinator.close()` cancels pending translation tasks and awaits cleanup. Upstream Mayura v1 exceptions return structured `translation_status="failed"` results without disrupting transcription or WebSocket streaming.
- **Owner & Permission Enforcement:** Preserved `ROLE_OWNER` block and branch/ownership checks across `/api/calls`, `/api/transcription/status`, `/api/transcription/translate`, and `/api/ws/transcription/live`.

---

## 6. Frontend Changes (`frontend/src/pages/LiveCallDeskPage.tsx`)

- Added explicit `providerState` state machine:
  - `'Sarvam Connecting'`
  - `'Sarvam Active'`
  - `'Sarvam Reconnecting'`
  - `'Faster-Whisper Fallback Active'`
  - `'Transcription Error'`
  - `'Stopped'`
- Added `isRealtimeStreaming` badge (`Realtime Streaming` in blue vs `Delayed Batch Processing` in amber when Faster-Whisper fallback activates), `reconnectInfo` counter (`Attempt X/Y`), non-blocking inline `Provider Fallback Notice` banner (`providerWarning`), and dismissible `bufferWarning` alert.
- Handled `provider_warning`, `buffer_warning`, `status`, `partial`, `segments`, `translation_update`, `stopped`, and unexpected disconnect states without wiping captured transcript segments, medicine extraction drafts, or manual correction controls.

---

## 7. Files Created / Modified in Stage 3

- `backend/app/services/transcription/sarvam_client.py` (Modified): Rate-limit/auth/subscription-key fatal classification, unexpected EOF detection, `last_error` tracking.
- `backend/app/routers/transcription.py` (Modified): Mid-stream failover race loop, bounded `unconfirmed_pcm`/`pcm_buffer` (`MAX_BUFFER_BYTES = 384,000`), `_append_bounded_pcm`, `provider_warning`/`buffer_warning` emission, continuous `segment_counter`, guaranteed buffer/translation cleanup.
- `frontend/src/pages/LiveCallDeskPage.tsx` (Modified): 6-state `providerState` badge, realtime vs delayed-batch processing indicator, non-blocking `providerWarning` & `bufferWarning` banners, reconnect counter.
- `tests/test_stage3_failover.py` (Created): 5 mocked failover, recovery, buffer overflow, and translation cancellation/isolation tests.
- `frontend/e2e/audio-pipeline.spec.ts` (Modified): Added Playwright Stage 3 failover UI E2E test verifying `Sarvam Active -> Reconnecting -> Faster-Whisper Fallback Active` transitions, delayed processing badge, warning banner, and transcript preservation.

---

## 8. Verification Results (Latest Runs After Final Edit)

| Check | Scope / Command | Result |
|---|---|---|
| Stage 3 Failover Pytest (Mocked) | `pytest tests/test_stage3_failover.py -v` | **5/5 passed** (`recover_once`, `midstream_drop_exhaust`, `midstream_auth_error`, `midstream_rate_limit`, `buffer_overflow + translation_isolated`) |
| Full Mocked Backend Regression | `pytest tests/test_stage3_failover.py tests/test_multilingual_translation.py tests/test_priority1_auth_rbac.py tests/test_priority3_audio_input.py tests/test_sarvam_contract.py tests/test_transcription_providers.py tests/test_backend_api.py -v` | **48/48 passed** in 24.46s (0 failed) |
| Live Sarvam API Suite (**Real Upstream**) | `pytest tests/test_sarvam_multilingual_live.py -v` | **19/19 passed** in 55.35s (9 Mayura v1 translations + 10 synthetic Saaras v4 WS streams) |
| Backend Linter | `ruff check backend/app tests/test_multilingual_translation.py tests/test_stage3_failover.py` | **All checks passed** (0 errors) |
| Frontend AudioWorklet Unit Tests | `node --test tests/pcm-resampler.test.mjs` | **5/5 passed** |
| TypeScript Check | `npm run typecheck` | **0 errors** |
| ESLint | `npm run lint` | **0 errors** (2 pre-existing `react-refresh` warnings in `ui.tsx` and `AuthContext.tsx`) |
| Production Build | `npm run build` | **Succeeded** in 4.79s (`1667` modules transformed) |
| Playwright E2E Suite | `npx playwright test --reporter=list` | **12/12 passed** in 23.2s (includes Stage 3 failover UI test + P1/P2/P3/multilingual E2E) |

---

## 9. Real Sarvam Tests vs Mocked Tests

- **Real Sarvam API Calls Verified (19 tests in `tests/test_sarvam_multilingual_live.py`):**
  - 9 live Sarvam `mayura:v1` translations across Tamil, Telugu, Kannada, Malayalam, Hindi, and code-mixed inputs.
  - 10 live Sarvam `saaras:v4` Realtime WebSocket transcriptions over `wss://api.sarvam.ai/speech-to-text-realtime/ws` using non-patient synthetic test WAVs + async translation updates.
- **Mocked / Scripted Tests (Failure Injection):**
  - All mid-stream disconnect/reconnect (`_ScriptedSarvamWS`), `401` auth error injection, `429` rate-limit injection, 12s buffer overflow stress test, Faster-Whisper batch fallback invocation, and Playwright WebSocket failover state UI tests used deterministic mocks/stubs because upstream outages, invalid tokens mid-call, and account rate limits cannot be safely triggered against live production APIs.

---

## 10. Remaining Issues / Limitations

- Local Faster-Whisper transcription performance during fallback depends on local CPU latency (first inference loads `faster-whisper-base` INT8 lazily) and processes in 4-second delayed chunks rather than sub-second token streaming.
- If a user switches audio or drops Sarvam **before** any spoken PCM arrives (`unconfirmed_pcm` empty), only post-failover audio is processed by Faster-Whisper; any audio lost in transit inside TCP buffers prior to OS socket error detection cannot be recovered beyond the bounded 12s `unconfirmed_pcm` buffer.
- Hardware microphone failover under physical USB/Bluetooth disconnect during an active live Sarvam call was verified with Playwright synthetic device mocks rather than manual physical headset tests on Chrome/Edge.
- **Stage 4 (Horizontal Top Navigation & UI Redesign) has NOT been started** and awaits explicit user review and approval of this Stage 3 report.
