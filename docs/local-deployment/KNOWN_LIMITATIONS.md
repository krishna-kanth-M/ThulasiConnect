# THULASICONNECT — KNOWN LIMITATIONS & EXTERNAL DEPENDENCIES

**Document Identifier:** TC-LOCAL-LIMITS-v1.0  
**Context:** Local Development & Evaluation on 8 GB RAM Hardware  
**Last Updated:** 2026-11-27  

---

## 1. HARDWARE-BOUND CONSTRAINTS (8 GB RAM / INTEL CORE i3)

### 1.1 Local Ollama Daemon (Disabled by Design)
- **Constraint:** Running an Ollama server locally with models like `qwen2.5:1.5b` requires ~1.8 to 2.5 GB of dedicated physical memory. With the host machine running Windows 11, background services, PostgreSQL, and IDEs, available physical RAM hovers between 750 MB and 1.2 GB.
- **System Safeguard:** The application is architected with a deterministic heuristic regex extraction engine (`backend/app/services/ai_extraction_service.py:_heuristic_extract`). This extracts medicine brands, strengths, dosage forms, and quantities in < 2ms with 0 MB extra RAM.
- **Recommendation:** Keep `OLLAMA_BASE_URL` disabled or pointed to an external cloud GPU instance when running on 8 GB developer laptops.

### 1.2 Faster-Whisper Model Sizing
- **Configured Model:** `base` model running INT8 quantized inference on CPU (`whisper_compute_type="int8"`, `whisper_device="cpu"`).
- **Behavior:** Operates comfortably within 350-450 MB RAM, processing ~4-second chunks with ~1.2s latency.
- **Recommendation:** Do not switch `WHISPER_MODEL_SIZE` to `medium` or `large-v3` on this machine as it will trigger physical memory thrashing.

---

## 2. EXTERNAL DEPENDENCIES & PARTIAL INTEGRATIONS

### 2.1 Shopaid ERP Integration
- **Status:** `PARTIAL` (Tested Local Catalog & CSV Fallback Mode).
- **Details:** The backend contains a full Shopaid integration adapter (`backend/app/services/shopaid_service.py`) supporting both live REST calls and static CSV catalog imports. Because live Shopaid API credentials, mutual TLS certificates, and carrier endpoint URLs are external proprietary assets, the system runs locally using seeded catalog items in `shopaid_catalog_items` and `data/shopaid_catalog.csv`.
- **Production Path:** Once valid credentials (`SHOPAID_API_KEY`, `SHOPAID_BASE_URL`) are populated in `integration_configs`, the live adapter activates automatically without code changes.

### 2.2 Telephony / PBX Carrier Ingress
- **Status:** `PARTIAL` (Manual Logging & Browser Web Audio Mode).
- **Details:** In production, ThulasiConnect receives telephony metadata via carrier SIP/PBX webhooks (e.g., Exotel, Tata Tele, Twilio). In the local developer environment, calls are registered via the manual desk interface (`call_source_type="manual_telephone_call"`) and live audio streaming is captured directly from the local workstation microphone (`call_source_type="browser_microphone_test"`).
- **Integrity Guarantee:** The database models, call state transitions, and audio streaming protocols are identical across both modes.
