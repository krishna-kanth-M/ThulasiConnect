# ThulasiConnect — Provider-Based Live Transcription & Privacy Architecture (Phase 2)

## 1. Strict Transcription-Only Provider Pipeline (Zero Audio Storage)

```text
Authorized Browser Microphone (explicit getUserMedia permission + pulsing UI badge + Stop button)
   │
   ▼ Web Audio API (downsampled in-memory to 16 kHz mono Int16 PCM)
WebSocket (/api/ws/transcription/live, authenticated via JWT)
   │
   ▼ Ephemeral Python bytearray (hard cap: 12s; flushed every ~4s)
TranscriptionService (Provider Registry & Non-Silent Fallback Policy)
   ├── Abstract Interface: TranscriptionProvider + TranscriptNormalizer
   ├── Primary / Fallback Provider: FasterWhisperProvider (CPU INT8, RAM-only, ai-services/models/)
   └── Future Primary Placeholder: IndiaSpeaksProvider (NOT CONFIGURED — awaits Phase 3 API docs)
   │   • Raw PCM bytes immediately cleared & deleted in memory on completion or error
   │   • Never switches providers silently (`fallback_used`, `primary_provider`, `provider_warning`)
   ▼ NormalizedTimestamped Segments (`start_seconds`, `end_seconds`, `text`, `language`, `confidence`, `provider`, `is_final`)
Live Call Desk UI (Active provider badge + explicit warning/error alerts + inline editing)
   │
   ▼ Optional Text-Only Request to Local Ollama (`qwen2.5:1.5b` on 127.0.0.1:11434)
AI-Suggested Medicine Requirements (strictly tagged `ai_suggested` / `missing_info`)
   │
   ▼ Mandatory Employee Confirmation
PostgreSQL 16 (stores ONLY text transcript & confirmed request metadata — ZERO audio)
```

## 2. Phase 2 Provider Abstraction & Fallback Behaviour
1. **Provider Selection (`TRANSCRIPTION_PROVIDER`):** Configured via backend environment variables (`faster_whisper` default while Phase 3 docs are pending, or `indiaspeaks` placeholder).
2. **`IndiaSpeaksProvider` (Phase 2 Placeholder):** Reports `NOT CONFIGURED` in `/api/transcription/status` and `/api/admin/system-health` and raises `TranscriptionProviderNotConfiguredError` without inventing endpoints, schemas, or network calls.
3. **Explicit Fallback (`TRANSCRIPTION_FALLBACK_ENABLED`, default `false`):** When `false`, primary provider errors surface directly in WebSocket `error` events. Only when explicitly set to `true` will failures fall back to `FasterWhisperProvider`, emitting a `provider_warning` frame and tagging `segments` metadata (`fallback_used: true`, `primary_provider`, `fallback_reason`).

## 3. Audio Input Modes
1. **Browser Microphone Prototype (`browser_microphone_test`):** Implemented and functional via WebSocket. Clearly labeled as a microphone test session and excluded from verified telephone call counts.
2. **Manual Telephone Call Registration (`manual_telephone_call`):** Always-available fallback for phone calls received on existing pharmacy handsets.
3. **Verified Telephony Integration (`verified_telephony_integration`):** Modular adapter stub (`backend/app/services/telephony_adapter.py`) currently marked **Disconnected** until an authorized SIP/PBX/IP-telephony audio stream is connected.

## 4. Speaker Labeling, Language Support & Privacy Scope
- **Speaker Labels:** Supports `Speaker 1`, `Speaker 2`, and `Unknown speaker` tagged as `unverified` unless an employee or dual-channel telephony stream provides verified speaker identity. Ordinary single-channel microphone capture does not perform biometric identity verification.
- **Languages:** Configured for `auto`, `en` (English), and `ta` (Tamil) to evaluate English, Tamil, and Tanglish speech. Accuracy on real pharmacy conversations must be validated during controlled branch evaluation; inline editing is provided on every segment so pharmacists can immediately fix recognition errors.
- **External Audio Privacy Note:** Currently (`TRANSCRIPTION_PROVIDER=faster_whisper`), speech audio stays strictly in local RAM with zero external API transmission. Before enabling any future cloud API (`indiaspeaks` in Phase 3), IndiaSpeaksAI encryption, data-retention, and external processing terms must be documented and approved.
