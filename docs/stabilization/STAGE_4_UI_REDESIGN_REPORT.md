# ThulasiConnect — Stage 4 Horizontal Navigation & UI Redesign Report

**Date:** 2026-12-11  
**Scope:** Stage 4 ONLY — Removal of the left vertical sidebar, implementation of a clean two-band horizontal top navigation bar, role-based horizontal menu scoping across Pharmacist / Branch Manager / Owner, dashboard simplification, visual palette alignment, and responsive desktop/tablet/mobile verification.  
**Database / Deployment / RBAC Changes:** None (zero Alembic migrations, zero backend RBAC weakening, zero production deployments, zero Git commits or pushes).

---

## 1. Old vs New Layout

| Aspect | Previous Layout | Stage 4 Redesigned Layout |
|---|---|---|
| **Shell Structure** | Fixed 256 px dark-navy vertical left `<aside>` sidebar + right column header & main workspace | Full-width flex column (`flex-col min-h-screen`) with sticky two-band `<header>` above full-width `max-w-[1440px]` `<main>` |
| **Header Band 1 (Top Bar)** | Breadcrumb, compliance badge, branch badge, `"Start / Log Call"` button, static profile link, notification bell | Left: ThulasiConnect logo + app name (`Pharmacy Communication Desk`) + mobile toggle; Right: branch badge (`All Branches` for Owner), notification bell + unread badge, Profile Dropdown (`User profile`, `Role badge`, secondary links, `Sign Out`), and desktop `Sign Out` button |
| **Header Band 2 (Navigation)** | None (all 13 routes stacked vertically in left sidebar) | Horizontal left-to-right navigation row (`Dashboard`, `Live Calls`, `Customers`, `Medicine Requests`, `Follow-ups`, `Employees`, `Reports`, `Settings`) with active bottom-accent indicator and zero duplication |
| **Visual Palette** | Mixed `#17365D` / `#2F6BBA` / `#F6F8FB` / `#EAF1F8` | Standardized palette: Navy `#112D4E`, Blue `#3F72AF`, Background `#F9F7F7`, White `#FFFFFF`, Light Blue `#DBE2EF`, Green completed, Amber pending, Red failed/missed/overdue |

---

## 2. Sidebar Removal

- Removed `<aside>` desktop sidebar and left slide-over sidebar markup completely from `frontend/src/layouts/AppLayout.tsx`.
- Verified `page.locator('aside')` count is `0` across Playwright tests for all roles and viewports (`desktop`, `tablet`, `mobile`), reclaiming full horizontal workspace width for Live Call Desk, dashboards, and tables.

---

## 3. Two-Band Horizontal Navigation Implementation

Implemented in `frontend/src/layouts/AppLayout.tsx`:

- **Band 1 (Top Header Bar):**
  - **Left:** ThulasiConnect brand mark + title (`ThulasiConnect`) + compact subtitle, plus touch-friendly hamburger toggle (`md:hidden`) for mobile dropdown navigation.
  - **Right:**
    - Branch indicator (`user.branch_name` or `"All Branches"` for Owner).
    - Notification bell linking to `/notifications` with live unread counter (`data-testid="unread-notification-count"`).
    - **Profile Dropdown** (`aria-haspopup="menu"`, dismisses on outside click, `Escape`, and navigation) showing user identity, role badge, permission-filtered **Secondary Navigation** (`Calls`, `Branches`, `Notifications`, `Administration`, `System Health`, and non-Owner `Settings`), and `Sign Out`.
    - Desktop `Sign Out` quick button.
- **Band 2 (Horizontal Navigation Row):**
  - Left-to-right ordered items: `Dashboard` (`/`), `Live Calls` (`/live-call`), `Customers` (`/customers`), `Medicine Requests` (`/requests`), `Follow-ups` (`/followups`), `Employees` (`/employees`), `Reports` (`/reports`), `Settings` (`/settings`).
  - Active page highlighted with `#3F72AF` bottom border + subtle `#DBE2EF/35` background (`NavLink` `aria-current="page"`).
  - Tablet (`md` to `<lg`): `no-scrollbar overflow-x-auto` single horizontal scrollable strip so items remain compact without wrapping.
  - Mobile (`<md`): Touch-friendly dropdown menu directly below Band 1 containing primary and secondary role items plus `Sign Out` (zero vertical left sidebar).
- **Preserved Routes:** All existing routes in `frontend/src/App.tsx` (`/`, `/live-call`, `/calls`, `/calls/:id`, `/customers`, `/requests`, `/followups`, `/employees`, `/branches`, `/reports`, `/notifications`, `/administration`, `/system-health`, `/settings`) remain intact and accessible via Band 2, Profile Dropdown, or dashboard links.

---

## 4. Role-Based Navigation & Owner Restrictions

| Role | Band 2 Horizontal Menu | Profile Dropdown Secondary Access | Restrictions Preserved |
|---|---|---|---|
| **Pharmacist** (5 items) | `Dashboard`, `Live Calls`, `Customers`, `Medicine Requests`, `Follow-ups` | `Calls`, `Notifications`, `Settings`, `Sign Out` | No `Employees`, `Reports`, `Branches`, `Administration`, `System Health`; branch-scoped |
| **Branch Manager** (7 items) | `Dashboard`, `Live Calls`, `Customers`, `Medicine Requests`, `Follow-ups`, `Employees`, `Reports` | `Calls`, `Branches`, `Notifications`, `Settings`, `Sign Out` | No `Administration` or `System Health`; branch-scoped supervision |
| **Owner** (7 items) | `Dashboard`, `Customers`, `Medicine Requests`, `Follow-ups`, `Employees`, `Reports`, `Settings` | `Calls`, `Branches`, `Notifications`, `Administration`, `System Health`, `Sign Out` | **Zero** access to `Live Calls`, `/live-call` (redirects to `/`), microphone controls, or call initiation |

Backend RBAC guards and WebSocket Owner rejection remain unchanged and verified via `pytest`.

---

## 5. Dashboard Simplifications

- **`frontend/src/components/dashboard/DashboardShared.tsx`:** Updated shared headers, period selector, trend chart, and `RecentInteractionsCard` to the `#112D4E` / `#3F72AF` / `#DBE2EF` / `#F9F7F7` palette; added reusable `AlertsPanelCard` (`green` completed/resolved, `amber` pending, `red` missed/overdue/critical, grey neutral).
- **`frontend/src/components/dashboard/PharmacistDashboard.tsx`:** Replaced duplicate bottom 4-card `"Your Activity Summary"` grid with focused operational panels: 4 top KPIs (`Today's Interactions`, `Missed Calls`, `Pending Medicine Requests`, `Follow-ups Due Today`), action queues (`Follow-ups Due & Callbacks`, `Pending Medicine Requests`), `Important Alerts`, and `Recent Saved Interactions`.
- **`frontend/src/components/dashboard/BranchManagerDashboard.tsx`:** Focused on 4 core KPIs (`Branch Interactions Today`, `Missed Calls`, `Pending Requests`, `Overdue & Escalations`), `Pharmacist Activity & Workload`, `Branch Performance (7d)` with registration completeness, `Open Branch Escalations`, `Branch Alerts & Reminders`, and `Recent Branch Interactions`.
- **`frontend/src/components/dashboard/OwnerDashboard.tsx`:** Consolidated 9 scattered stat cards down to 4 clear organization KPIs (`Total Interactions`, `Missed Calls`, `Pending Medicine Requests`, `Follow-ups & Escalations`), keeping `Branch Comparison Summary` (now surfacing missed calls per branch), `7-Day Organization Activity` (with compact active branch/staff & DB health status), `Employee & Branch Overview`, `Organization Escalations`, consolidated `Important Operational Alerts`, `Security & Audit Supervision`, and `Recent Saved Interactions Across Branches` — with zero live call or mic controls.

---

## 6. Stage 3 AI Provider Status Preservation

- `frontend/src/pages/LiveCallDeskPage.tsx` and backend WebSocket failover (`sarvam_client.py`, `transcription.py`) remain intact: `Sarvam Active`, `Sarvam Reconnecting`, `Faster-Whisper Fallback Active`, `Delayed Batch Processing`, and `Transcription Error` states, plus Mayura v1 translation retry/outdated flows, are verified passing in Playwright and pytest.

---

## 7. Files Modified

- `frontend/src/index.css`: Palette tokens (`#F9F7F7`, `#FFFFFF`, `#DBE2EF`, `#3F72AF`, `#112D4E`) and `.no-scrollbar` helper.
- `frontend/src/components/ui.tsx`: Standardized `Button`, `Card`, `Badge`, `StatCard`, `PageHeader`, `LoadingState`, `EmptyState`, and `inputClass` to Stage 4 palette and semantic tones.
- `frontend/src/layouts/AppLayout.tsx`: Removed `<aside>` sidebar; implemented two-band sticky top header, profile dropdown with secondary navigation & logout, horizontal desktop/tablet Band 2 navigation, and touch-friendly mobile dropdown menu.
- `frontend/src/components/dashboard/DashboardShared.tsx`: Palette update + `AlertsPanelCard` shared helper.
- `frontend/src/components/dashboard/PharmacistDashboard.tsx`: Removed repetitive activity KPI grid; surfaced Missed Calls, Follow-ups Due Today, Important Alerts, and Saved Interactions.
- `frontend/src/components/dashboard/BranchManagerDashboard.tsx`: Streamlined 4 KPIs (`Missed Calls`, `Overdue & Escalations`) + branch performance footer + escalation & alert queues.
- `frontend/src/components/dashboard/OwnerDashboard.tsx`: Consolidated 9 cards down to 4 top KPIs + unified operational alerts, audit links, and read-only multi-branch/employee tables.
- `frontend/e2e/app.spec.ts`: Updated role navigation, profile dropdown, Owner checks, and added Test 5 covering tablet (`820x1024`) and mobile (`390x844`) layouts.
- `frontend/e2e/audio-pipeline.spec.ts`: Updated nav link selector (`Live Calls`) and strict reconnect badge check.
- `frontend/e2e/priority3-mic.spec.ts`: Updated nav link selector (`Live Calls`).

---

## 8. Verification Results (Latest Runs)

| Check | Command | Result |
|---|---|---|
| AudioWorklet Unit Tests | `node --test tests/pcm-resampler.test.mjs` | **5/5 passed** |
| TypeScript Check | `npm run typecheck` | **0 errors** |
| ESLint | `npm run lint` | **0 errors** (2 pre-existing `react-refresh` warnings in `ui.tsx` and `AuthContext.tsx`) |
| Vite Production Build | `npm run build` | **Succeeded** in 8.51s (`1667` modules transformed) |
| Playwright E2E Suite (Desktop, Tablet, Mobile) | `npx playwright test --reporter=list` | **13/13 passed** in 26.5s (includes Pharmacist/Manager/Owner journeys, zero `<aside>` checks, Profile Dropdown, Tablet `820x1024`, Mobile `390x844`, Live Call Desk Stage 3 failover/multilingual/AudioWorklet tests) |
| Backend Regression Pytest (Mocked) | `pytest tests/test_stage3_failover.py tests/test_multilingual_translation.py tests/test_priority1_auth_rbac.py tests/test_priority3_audio_input.py tests/test_sarvam_contract.py tests/test_transcription_providers.py tests/test_backend_api.py -v` | **48/48 passed** in 36.89s |

*(Live Sarvam API verification `tests/test_sarvam_multilingual_live.py` was not re-run after Stage 4 because zero backend/Sarvam code changed in Stage 4; its latest Stage 3 run passed 19/19.)*

---

## 9. Remaining Issues / Notes

- **Pre-existing ESLint warnings (2):** `react-refresh/only-export-components` on `useToast` (`ui.tsx`) and `useAuth` (`AuthContext.tsx`) existed prior to Stage 4 and do not affect production bundling or runtime.
- **Secondary pages palette:** Core shell, UI primitives, dashboards, and `LiveCallDeskPage` follow the `#112D4E` / `#3F72AF` / `#F9F7F7` / `#DBE2EF` palette; legacy hex shades may still remain inside minor secondary tables without impacting layout or readability.
- Local PostgreSQL, FastAPI, and Vite servers were cleanly shut down after verification. No commits, pushes, schema changes, or deployments were executed.
