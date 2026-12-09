# ThulasiConnect v1 — Role Migration, Security & Permission Matrix

**Roles Allowed:** Strictly **3 Roles** (`pharmacist`, `branch_manager`, `owner`) **[CONFIRMED]**  
**Removed Roles:** `zonal_manager` and separate `system_admin` **[CONFIRMED]**  
**Enforcement Standard:** Independent verification of **both** FastAPI REST endpoints (`HTTP 403`) **and** WebSocket handlers (`WS 1008`) **[CONFIRMED]**

---

## 1. Three-Role Architecture & Scope Boundaries **[CONFIRMED]**

| Role Code | Display Name | Scope Level | Branch Isolation Rule | Live Communication Access? |
|---|---|---|---|---|
| `pharmacist` | **Pharmacist** | `self` (within assigned `branch_id`) | **Strictly isolated to own `branch_id`.** Cannot read/modify customers, calls, requests, or follow-ups from any other branch. | **YES** (`live_desk:use`) |
| `branch_manager` | **Branch Manager** | `branch` (within assigned `branch_id`) | **Strictly isolated to assigned `branch_id`.** Views branch-wide interactions, staff activity, requests, follow-ups, and branch reports. Cannot view other branches. | **YES** (`live_desk:use`) |
| `owner` | **Owner** | `org` (all branches) | All-branch supervisory & administrative access (`users`, `branches`, `permissions`, `settings`, `audit_logs`, `reports`, saved interactions/requests/follow-ups/escalations). | **NEVER (Hard Blocked)** — Cannot initiate interactions, select/access microphones, or view live conversations/transcriptions. |

---

## 2. Explicit Account-by-Account Role Migration Mapping (Requires Owner Review) **[CONFIRMED]**

**Policy:** **Do NOT blindly convert every `system_admin` account into an `owner` account.** Review and verify every account individually with the Pharmacy Owner before applying any role update.

### Local Database (`thulasiconnect_dev`) Observed Accounts Audit

| User ID | Current Role | Branch / Zone | Active | Last Login Recorded | Proposed v1 Action | Verification Required |
|---|---|---|---|---|---|---|
| `User #1` | `system_admin` | None / None | Yes | Yes | **CANDIDATE: Convert to `owner` OR Deactivate** (if duplicate admin) | **Require Owner verification** before granting `owner` role (`thulasiconnect_prod` must be audited identically). |
| `User #2` | `owner` | None / None | Yes | Yes | **KEEP as `owner`** | Confirm active primary owner identity. |
| `User #3` | `zonal_manager` | None / Zone 1 | Yes | Yes | **DEACTIVATE / Reassign** (`branch_manager` or inactive) | Confirm with Owner whether historical staff user needs branch reassignment or deactivation. |
| `User #4` | `zonal_manager` | None / Zone 2 | Yes | **No** *(never logged in)* | **DEACTIVATE (`is_active = false`)** | Confirm removal/deactivation of unused legacy account. |
| `User #5` | `branch_manager` | Branch 1 / Zone 1 | Yes | Yes | **KEEP as `branch_manager` (Branch 1)** | Confirm branch assignment (`CBE-RSP`). |
| `User #6` | `branch_manager` | Branch 3 / Zone 2 | Yes | Yes | **KEEP as `branch_manager` (Branch 3)** | Confirm branch assignment (`MDU-KKN`). |
| `User #7` | `pharmacist` | Branch 1 / Zone 1 | Yes | Yes | **KEEP as `pharmacist` (Branch 1)** | Confirm branch assignment (`CBE-RSP`). |
| `User #8` | `pharmacist` | Branch 3 / Zone 2 | Yes | Yes | **KEEP as `pharmacist` (Branch 3)** | Confirm branch assignment (`MDU-KKN`). |

*(Any real production database `thulasiconnect_prod` must generate an identical pre-migration account table for explicit Owner sign-off before Stage 1 role migration executes.)*

---

## 3. Complete Permission Matrix (Default v1 Baseline) **[CONFIRMED + PROPOSED]**

| Permission Code | Module | Description | Pharmacist | Branch Manager | Owner |
|---|---|---|:---:|:---:|:---:|
| `live_desk:use` | Live Desk | Access mic selector/test, stream live Sarvam audio, start/stop live transcription | ✅ | ✅ | ❌ **BLOCKED** |
| `dashboard:view` | Dashboard | View role-appropriate KPI dashboard | ✅ (Own) | ✅ (Branch) | ✅ (Saved Org) |
| `interactions:create` | Interactions | Initiate/auto-save live or manual customer interactions | ✅ | ✅ | ❌ **BLOCKED** |
| `interactions:read_own` | Interactions | View own saved & interrupted interactions | ✅ | ✅ | — |
| `interactions:read_branch` | Interactions | View all branch interactions | ❌ | ✅ | — |
| `interactions:read_org` | Interactions | View all **saved** (`completed`/`interrupted`) interactions across branches | ❌ | ❌ | ✅ |
| `interactions:update_own` | Interactions | Correct transcript/notes on own interactions | ✅ | ✅ | ❌ |
| `interactions:update_branch` | Interactions | Review/correct branch interaction transcripts & notes | ❌ | ✅ | ❌ |
| `customers:read` | Customers | View customer records within allowed scope | ✅ | ✅ | ✅ |
| `customers:write` | Customers | Create & update branch customers | ✅ | ✅ | ❌ **[PROPOSED]** |
| `requests:create` | Requests | Create medicine requests | ✅ | ✅ | ❌ **[PROPOSED]** |
| `requests:read_own` | Requests | View requests created by or assigned to self | ✅ | ✅ | — |
| `requests:read_branch` | Requests | View all pending & completed requests in branch | ❌ | ✅ | — |
| `requests:read_org` | Requests | View all pending & completed requests across branches | ❌ | ❌ | ✅ |
| `requests:update_own` | Requests | Update own medicine request status/items/notes | ✅ | ✅ | ❌ |
| `requests:update_branch` | Requests | Manage & complete branch medicine requests | ❌ | ✅ | ❌ |
| `followups:create` | Follow-ups | Schedule follow-ups | ✅ | ✅ | ❌ |
| `followups:read_own` | Follow-ups | View & complete own follow-ups | ✅ | ✅ | — |
| `followups:manage_branch` | Follow-ups | Assign, manage & resolve branch follow-ups & L1 escalations | ❌ | ✅ | ❌ |
| `followups:read_org` | Follow-ups | View all follow-ups & escalations across branches (resolve L2) | ❌ | ❌ | ✅ |
| `reports:branch` | Reports | View & export branch reports (CSV) | ❌ | ✅ | ✅ |
| `reports:org` | Reports | View & export multi-branch overall reports | ❌ | ❌ | ✅ |
| `notifications:read` | Notifications | View & acknowledge own in-app alerts | ✅ | ✅ | ✅ |
| `admin:users` | Admin | Manage users across all branches | ❌ | ❌ | ✅ |
| `admin:branches` | Admin | Manage pharmacy branches & managers | ❌ | ❌ | ✅ |
| `admin:permissions` | Admin | Configure permissions for `pharmacist` & `branch_manager` (locked guardrail against Owner live-desk assignment) | ❌ | ❌ | ✅ |
| `admin:settings` | Admin | Configure medical keyterms, SLA thresholds, view audit logs & system health | ❌ | ❌ | ✅ |

---

## 4. Mandatory Security Controls & Independent Verification Plan **[CONFIRMED]**

### 4.1 Security Hardening Requirements
1. **Production Secret Validation (Fail-Closed):** On startup when `APP_ENV=production`, FastAPI refuses to start if `JWT_SECRET_KEY`, `APP_SECRET_KEY`, or `SARVAM_API_KEY` is empty, missing, or equal to dev placeholder values.
2. **Login & Reset Rate Limiting:** Protect `POST /api/auth/login` and `POST /api/auth/password-reset/request` with sliding-window per-IP + per-email rate limits (returning `HTTP 429` + audit log on abuse).
3. **Token Lifecycle Management:**
   - Issue HS256 JWTs with `jti` claim (`JWT_ACCESS_TOKEN_EXPIRE_MINUTES=480`).
   - Check `RevokedToken` on every REST request and WebSocket auth handshake.
   - Run daily cleanup inside `EscalationScheduler` deleting expired rows from `revoked_tokens` (`expires_at < now`) and `password_reset_tokens` (`expires_at < now - 24h`).
   - Never log JWTs in URL paths (WS first-frame JSON auth replaces `?token=` query params).

### 4.2 Independent REST & WebSocket Permission Verification Tests
Both layers must be tested independently (`pytest` cannot rely solely on UI hiding):
1. **Pharmacist Isolation Test:** Pharmacist A (Branch 1) receives `HTTP 403` when requesting Branch 2 customers, calls, requests, follow-ups, reports, or `/api/admin/*`.
2. **Branch Manager Isolation Test:** Branch Manager (Branch 1) receives `HTTP 403` when querying Branch 3 (`branch_id=3`) interactions, requests, follow-ups, employee performance, or Admin routes.
3. **Owner Live Restriction Test (REST + WS Independently):**
   - `POST /api/calls` / `POST /api/interactions/live-start` as `owner` -> **`HTTP 403 Forbidden`**.
   - `POST /api/ai/extract` / live stream control as `owner` -> **`HTTP 403 Forbidden`** (unless saved-record read; live trigger blocked).
   - `WS /api/ws/transcription/live` authenticated as `owner` -> **closed immediately with `WS 1008 Policy Violation`** before upstream Sarvam socket opens.
   - `PUT /api/admin/permissions` attempting to grant `live_desk:use` or `interactions:create` to `owner` -> rejected **`HTTP 400 / 403`**.
4. **Revoked Token Test:** Logging out revokes `jti` -> subsequent REST requests (`HTTP 401`) AND subsequent WebSocket auth frames (`WS 1008`) are both rejected.
