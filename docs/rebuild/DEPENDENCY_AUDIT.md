# ThulasiConnect — Dependency Audit

**Scope:** Every package declared in [frontend/package.json](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/frontend/package.json), [backend/requirements.txt](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/backend/requirements.txt), [ai-services/requirements.txt](file:///c:/Users/KRISHNA%20KANTH%20M/Downloads/ThulasiConnect/ai-services/requirements.txt), and direct code imports observed across `frontend/src/`, `backend/app/`, and `tests/`.

---

## 1. Frontend Dependencies (`frontend/package.json`)

### 1.1 Runtime `dependencies`

| Package | Version | Actually Used? | Recommendation | Notes / Removal Risk |
|---|---|---|---|---|
| `react` | `^19.0.0` | Yes (core) | **KEEP** | Core UI library. |
| `react-dom` | `^19.0.0` | Yes (core) | **KEEP** | DOM renderer. |
| `react-router-dom` | `^7.1.0` | Yes (`App.tsx`, `AppLayout.tsx`, pages) | **KEEP** | Client-side routing. |
| `@tanstack/react-query` | `^5.62.0` | Yes (all data pages & layout) | **KEEP** | API caching, deduplication, background refresh. |
| `lucide-react` | `^0.468.0` | Yes (`ui.tsx`, pages) | **KEEP** | Tree-shaken SVG icon library (`~24.8 kB` chunk). |
| `clsx` | `^2.1.1` | Yes (`ui.tsx`, `AppLayout.tsx`) | **KEEP** | Lightweight conditional class helper. |
| `recharts` | `^2.15.0` | Yes — ONLY in `CallVolumeTrendChart.tsx` | **VERIFY** | Heavy (`vendor-charts` = `395.55 kB` / `108.81 kB` gzip). Keep lazy-loaded if executive bar charts remain, or replace with lightweight CSS/SVG chart in rebuild. |
| `react-hook-form` | `^7.54.0` | **NO (`0` imports)** | **REMOVE** | Never adopted; all forms use controlled React `useState`. Zero removal risk. |
| `@hookform/resolvers` | `^3.9.1` | **NO (`0` imports)** | **REMOVE** | Unused resolver bridge for `react-hook-form`. Zero removal risk. |
| `zod` | `^3.24.0` | **NO (`0` imports)** | **REMOVE** | Never imported in `frontend/src`. Zero removal risk (unless explicitly chosen for rebuilt form validation). |
| `class-variance-authority` | `^0.7.1` | **NO (`0` imports)** | **REMOVE** | Unused; `ui.tsx` uses plain variant object maps + `clsx`. Zero removal risk. |
| `tailwind-merge` | `^2.6.0` | **NO (`0` imports)** | **REMOVE** | Unused; `ui.tsx` uses `clsx` directly. Zero removal risk. |

### 1.2 Development `devDependencies`

| Package | Version | Actually Used? | Recommendation | Notes / Removal Risk |
|---|---|---|---|---|
| `vite`, `@vitejs/plugin-react` | `^6.0.5`, `^4.3.4` | Yes | **KEEP** | Build & dev server. |
| `typescript`, `@types/react`, `@types/react-dom` | `^5.7.2`, `^19.0.0` | Yes | **KEEP** | Strict TS compilation (`tsc --noEmit`). |
| `tailwindcss`, `@tailwindcss/vite` | `^4.0.0` | Yes (`index.css`, `vite.config.ts`) | **KEEP** | Tailwind CSS v4 styling. |
| `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-*`, `globals` | `^9.17.0` / `^8.18.0` / `^15.14.0` | Yes (`npm run lint`) | **KEEP** | Standard lint toolchain. |
| `@playwright/test` | `^1.49.0` | Yes (`frontend/e2e/app.spec.ts`) | **KEEP (Rebuild spec)** | Keep for E2E verification; rewrite `app.spec.ts` for rebuilt UI. |
| `shadcn` | `^2.1.8` | **NO** | **REMOVE** | Unused CLI tool; project uses custom `ui.tsx` components without `components.json`. Zero removal risk. |

---

## 2. Backend Python Dependencies (`backend/requirements.txt`)

| Package | Constraint | Actually Imported in `backend/app/`? | Recommendation | Notes / Removal Risk |
|---|---|---|---|---|
| `fastapi` | `>=0.115.0,<1.0.0` | Yes | **KEEP** | Core ASGI framework (`GZipMiddleware`, `CORSMiddleware`, `APIRouter`, `WebSocket`). |
| `uvicorn[standard]` | `>=0.32.0,<1.0.0` | Yes (CLI runtime) | **KEEP** | Production ASGI + WebSocket server (`uvloop`/`httptools`/`wsproto`/`websockets` extras). |
| `sqlalchemy` | `>=2.0.36,<3.0.0` | Yes | **KEEP** | ORM and PostgreSQL query builder. |
| `alembic` | `>=1.14.0,<2.0.0` | Yes (`backend/alembic`) | **KEEP** | Controlled database migrations. |
| `pydantic` | `>=2.10.0,<3.0.0` | Yes | **KEEP** | Request/response schemas & validators. |
| `pydantic-settings` | `>=2.6.0,<3.0.0` | Yes (`config.py`) | **KEEP** | Env settings & `.env` loading. |
| `email-validator` | `>=2.2.0,<3.0.0` | Indirect (via `EmailStr` in schemas) | **KEEP** | Required by Pydantic `EmailStr` (`auth.py`, `organization.py` schemas). |
| `psycopg[binary]` | `>=3.2.0,<4.0.0` | Yes (`postgresql+psycopg://`) | **KEEP** | PostgreSQL 16 C-binary driver. |
| `httpx` | `>=0.28.0,<1.0.0` | Yes (`ai_extraction_service.py`, `system_health.py`, `TestClient`) | **KEEP** | Async/sync HTTP client — will power **Sarvam AI REST API calls** + pytest `TestClient`. |
| `PyJWT` | `>=2.9.0,<3.0.0` | Yes (`security.py`, `rbac.py`) | **KEEP** | Access token signing & verification. |
| `argon2-cffi` | `>=23.1.0,<26.0.0` | Yes (`security.py`) | **KEEP** | Argon2id password hashing. |
| `python-multipart` | `>=0.0.18,<1.0.0` | Indirect (`UploadFile` ONLY in `integrations.py` ShopAid CSV import) | **REMOVE (in rebuild)** | **Risk if removed before removing ShopAid:** `/api/integrations/shopaid/import-csv` crashes on startup. Safe to remove once ShopAid upload endpoint is removed. |
| `websockets` | `>=14.0,<16.0` | **NO direct import in `backend/app/`** | **EVALUATE / CONDITIONAL** | Currently redundant with `uvicorn[standard]`, *unless* Sarvam AI streaming uses an outbound WebSocket client (`websockets.connect(...)`), in which case keep it cleanly. |
| `python-dotenv` | `>=1.0.1,<2.0.0` | **NO direct import in `backend/app/`** | **REMOVE** | Redundant because `pydantic-settings` already parses `.env` files natively. Verify `bootstrap_admin.py` / scripts don't rely on it before deletion (`bootstrap_admin.py` uses `get_settings()` -> `pydantic-settings`). |
| `pytest`, `pytest-asyncio`, `ruff` | dev/test | Yes (`tests/`, CI lint) | **MOVE TO `requirements-dev.txt`** | Separates test/lint packages from production Docker image to shrink container size further. |

---

## 3. AI & Speech Dependencies (`ai-services/requirements.txt` & Container OS Deps)

| Package / System Lib | Declared In | Actually Used? | Recommendation | Removal Impact & Risk |
|---|---|---|---|---|
| `faster-whisper` (`>=1.1.0,<2.0.0`) | `ai-services/requirements.txt` | Yes (`faster_whisper_provider.py`, `tests/test_transcription*.py`) | **REMOVE from Prod** | Pulls `ctranslate2`, `onnxruntime`, `huggingface-hub`, `tokenizers`, `av` (~300–500 MB+ installed + runtime RAM). Removing it when Sarvam AI is primary makes Render Free builds dramatically faster and lighter. |
| `numpy` (`>=1.26.0,<3.0.0`) | `ai-services/requirements.txt` | Yes (`faster_whisper_provider.py`, `tests/test_backend_api.py` synthetic audio tests) | **MOVE TO DEV/OPTIONAL** | Not needed by FastAPI backend once PCM audio bytes flow directly from browser -> FastAPI -> Sarvam AI (unless PCM RMS silence detection or WAV header wrapping is kept cleanly via Python stdlib `wave` + `audioop`/`struct`!). |
| `httpx` (`>=0.28.0,<1.0.0`) | Listed in **BOTH** `backend/requirements.txt` AND `ai-services/requirements.txt` | Yes | **DEDUPLICATE** | Keep single canonical entry in `backend/requirements.txt`. |
| `libgomp1` (Debian apt package) | `deployment/Dockerfile.backend` | Only required by `ctranslate2` / Faster-Whisper OpenMP | **REMOVE from Prod Docker** | Unneeded once `faster-whisper` leaves the production container. |
| `sounddevice` *(undeclared)* | Imported in `tests/test_live_microphone.py` & `tests/record_sample.py` | Local mic test scripts only | **REMOVE or document as local-only tool** | Breaks if run outside a developer machine with PortAudio/venv `sounddevice` installed. |

---

## 4. Duplicate & Redundant Dependency Risks Summary

1. **Duplicate Declarations:** `httpx` appears in both `backend/requirements.txt` and `ai-services/requirements.txt`. Consolidate into `backend/requirements.txt` (+ `requirements-dev.txt` for test/lint tools).
2. **Test Coupling Risk:** `tests/test_backend_api.py` imports `numpy` and executes WebSocket PCM tests against `FasterWhisperProvider`. When removing `faster-whisper` and `numpy` from the rebuild, tests must be rebuilt cleanly using mock/stub `SarvamSTTClient` transport + pure Python stdlib PCM fixtures.
3. **Production Image Shrink Estimate:** Removing `faster-whisper`, `ctranslate2`, `onnxruntime`, `huggingface-hub`, `av`, `numpy`, `libgomp1`, `pytest`, and `ruff` from the production Docker stage eliminates the entire ML/testing runtime from Render Free, reducing image layers, build duration, and idle/peak RSS memory safely within the 512 MB limit.
