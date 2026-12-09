# THULASICONNECT — TARGET PRODUCT SPECIFICATION & IMPLEMENTATION BLUEPRINT

**Document Identifier:** TC-REDESIGN-03  
**Date:** 2026-11-27  
**Status:** `FINAL SPECIFICATION AWAITING EXECUTION APPROVAL`  

---

## 1. PRODUCT ARCHITECTURE & CORE PHILOSOPHY

ThulasiConnect is transformed into a streamlined, high-reliability pharmacy call management and operations platform built upon a single operational doctrine:
> **"Simplicity for employees. Visibility for management. Accountability throughout the organisation."**

Unnecessary middle-tier abstractions (such as the Zonal Manager role) are eliminated. The entire application operates around two primary working roles (Pharmacist and Branch Manager) backed by executive administrative governance (Owner / Director).

---

## 2. FINAL ROLE & ACCESS CONTROL ARCHITECTURE

```
┌────────────────────────────────────────────────────────────────────────┐
│                        EXECUTIVE LEADERSHIP (OWNER)                    │
│   Scope: Organization-Wide • Network KPIs • Branch Comparisons • L3    │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┐
│                        BRANCH MANAGER (STORE SUPERVISOR)               │
│   Scope: Assigned Branch • Staff Oversight • Task Assignment • L2      │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┐
│                        PHARMACIST (COUNTER OPERATOR)                   │
│   Scope: Self / Assigned Store • Inbound Calls • Live ASR • Requests   │
└────────────────────────────────────────────────────────────────────────┘
```

### 2.1 Role Definitions & Permission Matrix

| Permission Code | Description | Pharmacist | Branch Manager | Owner / Admin |
| :--- | :--- | :---: | :---: | :---: |
| `dashboard:view` | View role-specific dashboard | Yes | Yes | Yes |
| `live_call:use` | Access speech-to-text live call desk | Yes | Yes | Yes |
| `calls:read_own` | View calls handled by self | Yes | Yes | Yes |
| `calls:read_branch` | View all calls at assigned branch | No | Yes | Yes |
| `calls:read_org` | View all calls across entire chain | No | No | Yes |
| `calls:create` | Register inbound/outbound calls | Yes | Yes | Yes |
| `customers:read` | Search and view customer directory | Yes | Yes | Yes |
| `customers:write` | Create and update customer records | Yes | Yes | Yes |
| `requests:read_own` | View medicine requests assigned to self | Yes | Yes | Yes |
| `requests:read_branch` | View all medicine requests for branch | No | Yes | Yes |
| `requests:read_org` | View all medicine requests chain-wide | No | No | Yes |
| `requests:create` | Create new medicine requests | Yes | Yes | Yes |
| `requests:update_own` | Update progress on own requests | Yes | Yes | Yes |
| `requests:update_branch`| Update / transition branch requests | No | Yes | Yes |
| `requests:assign_branch`| Reassign requests among branch staff | No | Yes | Yes |
| `followups:read_own` | View personal scheduled callbacks | Yes | Yes | Yes |
| `followups:read_branch`| View all branch scheduled callbacks | No | Yes | Yes |
| `followups:read_org` | View all organization callbacks | No | No | Yes |
| `followups:create` | Schedule customer callback tasks | Yes | Yes | Yes |
| `followups:update_own` | Mark own callbacks completed | Yes | Yes | Yes |
| `followups:update_branch`| Reassign / reschedule branch callbacks| No | Yes | Yes |
| `escalations:read_branch`| View branch overdue escalations | No | Yes | Yes |
| `escalations:manage_branch`| Resolve / reassign branch escalations| No | Yes | Yes |
| `escalations:read_org` | View critical chain-wide escalations | No | No | Yes |
| `escalations:manage_org` | Intervene in executive escalations | No | No | Yes |
| `performance:read_branch`| Monitor branch staff turnaround time | No | Yes | Yes |
| `performance:read_org` | Monitor network-wide productivity | No | No | Yes |
| `branches:read` | View branch operational profile | No | Yes (Own Branch) | Yes (All Branches) |
| `branches:manage` | Configure branch operating hours | No | No | Yes |
| `reports:branch` | Download branch CSV operational reports| No | Yes | Yes |
| `reports:org` | Download chain-wide CSV export reports | No | No | Yes |
| `admin:users` | Provision accounts & assign roles | No | No | Yes |
| `admin:settings` | Configure SLA escalation thresholds | No | No | Yes |
| `admin:audit_logs` | Review immutable security audit trail | No | No | Yes |

---

## 3. STREAMLINED NAVIGATION SYSTEM

The navigation sidebar is consolidated from 14 items down to a clean, role-scoped **10-item menu**:

```
Role View: PHARMACIST (7 items)
  ├── 1. Overview         (/)
  ├── 2. Calls            (/calls)
  ├── 3. Customers        (/customers)
  ├── 4. Medicine Requests(/requests)
  ├── 5. Follow-ups       (/followups)
  ├── 6. Notifications    (/notifications)
  └── 7. Settings         (/settings)

Role View: BRANCH MANAGER (9 items)
  ├── 1. Overview         (/)
  ├── 2. Calls            (/calls)
  ├── 3. Customers        (/customers)
  ├── 4. Medicine Requests(/requests)
  ├── 5. Follow-ups       (/followups)
  ├── 6. Employees        (/employees)
  ├── 7. Reports          (/reports)
  ├── 8. Notifications    (/notifications)
  └── 9. Settings         (/settings)

Role View: OWNER / ADMIN (9 items)
  ├── 1. Organization Overview (/)
  ├── 2. Calls & Requests      (/calls, /requests)
  ├── 3. Branches              (/branches)
  ├── 4. Employees             (/employees)
  ├── 5. Reports               (/reports)
  ├── 6. Notifications         (/notifications)
  ├── 7. Administration        (/administration)
  └── 8. Settings              (/settings)
```

---

## 4. ROLE-TAILORED DASHBOARD SPECIFICATIONS

### 4.1 Pharmacist Operational Dashboard
*Objective: Tell the counter pharmacist exactly what to do next without cognitive clutter.*

1. **Contextual Welcome Header:**
   - Greeting ("Good morning / afternoon / evening, Priya!").
   - Branch badge ("RS Puram Branch — Counter 1").
   - Current date & shift time.
2. **Primary Action Area (One-Click Launchers):**
   - **`[ Start / Log Call ]`**: Instantly launches the call logger with real-time Faster-Whisper ASR.
   - **`[ New Customer ]`**: Opens quick customer creation modal.
   - **`[ Create Request ]`**: Pre-populates prescription request form.
   - **`[ Schedule Callback ]`**: Quick follow-up reminder picker.
3. **Daily Operational Stat Counters (4 Clean Cards):**
   - **Calls Handled Today** (e.g. `14 calls`)
   - **Pending Medicine Requests** (e.g. `3 pending`)
   - **Callbacks Due Today** (e.g. `2 callbacks`)
   - **Overdue Tasks** (Highlighted in red/amber if `> 0`)
4. **Actionable "Today's Work" Queue:**
   - Urgent callbacks scheduled for the next 2 hours.
   - Medicine requests awaiting customer collection or stock arrival.
   - Direct inline action buttons (`Call Now`, `Mark Collected`, `Complete`).
   - *NO historical analytics charts on this screen.*

### 4.2 Branch Manager Supervisory Dashboard
*Objective: Give the store manager instant visibility into store health and operational bottlenecks.*

1. **Branch Overview Header:**
   - Branch Name, active employee count, store hours.
2. **Operational Attention Banner (Action Required):**
   - Highlights overdue callbacks exceeding branch SLA.
   - Unassigned medicine requests requiring staff delegation.
   - Level 2 Escalations requiring manager intervention.
3. **Core Store Metric Cards (4 Cards):**
   - **Today's Call Volume** (Inbound vs Outbound breakdown)
   - **Open Medicine Requests** (Sourcing vs Awaiting Pickup)
   - **SLA Compliance Rate** (e.g. `96.4% on-time resolution`)
   - **Active Escalations** (Actionable alert badge)
4. **Staff Activity & Accountability Table:**
   - Employee name, active shift status, calls handled, requests created, follow-ups completed, and current pending task count.

### 4.3 Owner Executive Dashboard
*Objective: Strategic chain-wide decision making and critical exception management.*

1. **Chain-Wide KPI Summary (5 Metric Cards):**
   - Total Operational Branches.
   - Total Active Store Staff.
   - Today's Network Call Inquiries.
   - Total Active Prescription Requests.
   - Critical Level 3 Escalations (Breaches exceeding 24 hours).
2. **Branch Operational Comparison Table:**
   - Branch Name, Manager Name, Daily Calls, Request Volume, SLA Compliance %, Open Escalations.
3. **Critical Escalation Review Queue:**
   - Unresolved tasks escalated to executive level with direct branch phone numbers and re-dispatch buttons.

---

## 5. VISUAL DESIGN SYSTEM SPECIFICATION

### 5.1 Color Tokens & Semantic Hierarchy
- **Primary Navy (`#112D4E`):** Sidebar background, primary brand accents, high-contrast headings.
- **Primary Blue (`#3F72AF`):** Primary buttons, active navigation states, interactive hyperlinks.
- **Light Blue Accent (`#DBE2EF`):** Subtle borders, secondary badge fills, soft card accents.
- **Off-White Surface (`#F8FAFC`):** Main application canvas background.
- **Pure White (`#FFFFFF`):** Card surfaces, modal sheets, dropdown menus.
- **Primary Text (`#172B4D`):** 90% contrast dark slate for all readable copy.
- **Secondary Text (`#64748B`):** Muted slate for metadata, labels, and timestamps.
- **Semantic Status Colors:**
  - Success: `#15803D` (Resolved / Collected / Completed)
  - Warning: `#D97706` (Pending / Sourcing / Attention Needed)
  - Danger: `#DC2626` (Overdue / Critical Escalation / Cancelled)
  - Information: `#2563EB` (Active Call / In-Progress)

### 5.2 Typography Scale
- **Page Titles:** `24px` to `28px`, Semi-bold (`font-semibold`), `#112D4E`.
- **Section Headers:** `16px` to `18px`, Semi-bold, `#172B4D`.
- **Card Titles:** `14px` to `16px`, Medium (`font-medium`).
- **Body Text:** `13px` to `14px`, Regular (`font-normal`), `#172B4D`, line-height `1.5`.
- **Metadata / Supporting Labels:** `12px` minimum (`text-xs`), Medium, `#64748B`.
- *Microscopic (< 12px) text is strictly forbidden.*

### 5.3 Reusable Card & Surface Standard
- Background: `#FFFFFF`.
- Border: `1px solid #E2E8F0`.
- Border Radius: `8px` (`rounded-lg`) to `12px` (`rounded-xl`).
- Padding: `16px` (`p-4`) or `20px` (`p-5`).
- Shadow: Subtle enterprise shadow (`shadow-xs` / `shadow-sm`), zero harsh drop shadows.

---

## 6. BUSINESS WORKFLOW & DOMAIN LIFECYCLES

### 6.1 Physical Pharmacy Medicine Request Lifecycle
The 8 legacy statuses are rationalized into real-world pharmacy workflow states:

```
[Customer Inquires via Call/Desk]
               │
               ▼
        1. REQUESTED (new inquiry logged)
               │
               ▼
        2. ACCEPTED (pharmacist verified prescription & inventory)
               │
               ├──► 3. SOURCING / TRANSFER IN PROGRESS (out of stock, transfer from sister branch)
               │         │
               │         ▼
               └──► 4. RECEIVED AT BRANCH (medicine physically on shelf)
                         │
                         ▼
                    5. CUSTOMER NOTIFIED (SMS / callback made)
                         │
                         ▼
                    6. COLLECTED (patient picked up & paid)

Valid Termination States:
  • CANCELLED (customer cancelled inquiry; mandatory reason logged)
  • UNABLE TO FULFIL (discontinued / no manufacturer availability)
```

### 6.2 Streamlined Follow-Up & Escalation Workflow
- **Staff Reminder (Level 1):** Triggered at `due_at`. In-app reminder dispatched to assigned Pharmacist.
- **Branch Manager Escalation (Level 2):** Triggered when `due_at` is exceeded by `+60 minutes` (`escalation_branch_manager_overdue_minutes`). Escalated to Branch Manager for store reassignment.
- **Critical Executive Alert (Level 3):** Triggered when `due_at` is exceeded by `+1440 minutes` (24 hours). Escalated directly to Executive Owner.
- **Zero Zonal Manager Step:** Eliminates delayed regional routing.

---

## 7. STEP-BY-STEP IMPLEMENTATION PLAN

1. **Step 1: Reusable Design System & Component Library:**
   - Update `frontend/src/components/ui/` with modern buttons, stat cards, clean tables, badges, modals, and unified notification cards following the `#112D4E` / `#3F72AF` palette.
2. **Step 2: Backend RBAC & Zonal Role Decommissioning:**
   - Retire `ROLE_ZONAL_MANAGER` in `backend/app/core/rbac.py`.
   - Update `AuthContext` to support scopes: `"self"`, `"branch"`, `"org"`.
   - Reassign test users 3 & 4 to Branch Managers or active administrative profiles without data deletion.
   - Update `backend/app/services/escalation_service.py` to collapse escalation levels to Staff -> Branch Manager -> Owner.
3. **Step 3: Database & Migration Safety:**
   - Keep `zones` table intact as administrative metadata.
   - Update database seeders and fixtures to ensure all future users and tests reflect the 3-tier structure.
4. **Step 4: Layout & Navigation Overhaul:**
   - Refactor `frontend/src/layouts/AppLayout.tsx` with the clean 10-item navigation.
   - Remove `/zones` route from `App.tsx`.
   - Consolidate system health diagnostics into `/settings` and `/administration`.
5. **Step 5: Role-Specific Dashboard Refactoring:**
   - Rewrite `frontend/src/pages/DashboardPage.tsx` with custom modular views for Pharmacist, Branch Manager, and Owner.
6. **Step 6: Unified Follow-Ups & Escalations Interface:**
   - Refactor `frontend/src/pages/FollowUpsPage.tsx` into a single unified queue with 5 status tabs.
7. **Step 7: Medicine Requests Page Refactoring:**
   - Update `frontend/src/pages/RequestsPage.tsx` to reflect the physical pharmacy lifecycle with visual progress indicators and transfer status.
8. **Step 8: Calls, Customers, Employees, Reports & Settings Refactoring:**
   - Apply the clean design system, increased typography size, and responsive table layouts across all remaining pages.
9. **Step 9: Complete Test Suite & Local Verification:**
   - Run `npm run build` (TypeScript + Vite).
   - Run `pytest tests/test_backend_api.py -v`.
   - Verify all 3 local services run cleanly.
