# THULASICONNECT — ROLE-BASED ACCESS CONTROL (RBAC) ARCHITECTURE

**Document Identifier:** TC-ARCH-10  
**Category:** Security, Authorization & Multi-Branch Scoping  
**Roles Implemented:** 5 Roles (`pharmacist`, `branch_manager`, `zonal_manager`, `owner`, `system_admin`)  
**Permissions Implemented:** 50+ Granular Database Permissions across 10 Operational Modules  
**Target Audience:** Compliance Officers, Security Engineers, System Administrators  
**Implementation Status:** `VERIFIED AGAINST app/core/rbac.py`  

---

## 1. ROLE HIERARCHY & DATA SCOPING ARCHITECTURE

Security in ThulasiConnect operates on two independent dimensions:
1. **Functional Permissions:** What actions a user is allowed to perform (e.g. `calls:create`, `reports:org`).
2. **Data Scope Hierarchy:** What subset of rows the user is allowed to see or modify (`self` -> `branch` -> `zone` -> `org`).

```mermaid
flowchart TD
    %% Styling
    classDef l5 fill:#1E293B,stroke:#0F172A,stroke-width:2px,color:#FFFFFF;
    classDef l4 fill:#7C2D12,stroke:#431407,stroke-width:2px,color:#FFFFFF;
    classDef l3 fill:#1E3A8A,stroke:#0F172A,stroke-width:2px,color:#FFFFFF;
    classDef l2 fill:#065F46,stroke:#022C22,stroke-width:2px,color:#FFFFFF;
    classDef l1 fill:#374151,stroke:#111827,stroke-width:2px,color:#FFFFFF;

    subgraph HierarchyTree["Hierarchical Access Levels"]
        L5["Level 5: System Administrator\nScope: org (Platform Administration)"]:::l5
        L4["Level 4: Owner / Managing Director\nScope: org (Enterprise-Wide Operations)"]:::l4
        L3["Level 3: Zonal Manager\nScope: zone (Regional Multi-Branch Supervision)"]:::l3
        L2["Level 2: Branch Manager\nScope: branch (Store Supervision & SLA Resolution)"]:::l2
        L1["Level 1: Pharmacist / Counter Staff\nScope: self / branch (Call Desk & Request Execution)"]:::l1

        L5 --- L4
        L4 --> L3
        L3 --> L2
        L2 --> L1
    end
```

---

## 2. FUNCTIONAL PERMISSION MATRIX ACROSS 5 ROLES

| Module / Area | Granular Permission Code | Pharmacist (L1) | Branch Manager (L2) | Zonal Manager (L3) | Owner / MD (L4) | System Admin (L5) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **Dashboard** | `dashboard:view` | Yes | Yes | Yes | Yes | Yes |
| **Live Call Desk** | `live_call:use` | **Yes** | **Yes** | No | No | No |
| **Calls** | `calls:create` | **Yes** | **Yes** | No | No | No |
| | `calls:read_own` | **Yes** | Yes | Yes | Yes | Yes |
| | `calls:read_branch` | No | **Yes** | Yes | Yes | Yes |
| | `calls:read_zone` | No | No | **Yes** | Yes | Yes |
| | `calls:read_org` | No | No | No | **Yes** | **Yes** |
| | `calls:update_own` | **Yes** | Yes | No | No | No |
| | `calls:update_branch` | No | **Yes** | No | No | No |
| **Customers** | `customers:read` | **Yes** | **Yes** | **Yes** | **Yes** | **Yes** |
| | `customers:write` | **Yes** | **Yes** | No | No | No |
| **Requests** | `requests:create` | **Yes** | **Yes** | No | No | No |
| | `requests:read_own` | **Yes** | Yes | Yes | Yes | Yes |
| | `requests:read_branch` | No | **Yes** | Yes | Yes | Yes |
| | `requests:read_zone` | No | No | **Yes** | Yes | Yes |
| | `requests:read_org` | No | No | No | **Yes** | **Yes** |
| | `requests:update_own` | **Yes** | Yes | No | No | No |
| | `requests:update_branch`| No | **Yes** | No | No | No |
| | `requests:assign_branch`| No | **Yes** | No | No | No |
| **Follow-ups** | `followups:create` | **Yes** | **Yes** | No | No | No |
| | `followups:read_own` | **Yes** | Yes | Yes | Yes | Yes |
| | `followups:read_branch` | No | **Yes** | Yes | Yes | Yes |
| | `followups:read_zone` | No | No | **Yes** | Yes | Yes |
| | `followups:read_org` | No | No | No | **Yes** | **Yes** |
| | `followups:update_own` | **Yes** | Yes | No | No | No |
| | `followups:update_branch`| No | **Yes** | No | No | No |
| **Escalations** | `escalations:read_branch`| No | **Yes** | Yes | Yes | Yes |
| | `escalations:read_zone` | No | No | **Yes** | Yes | Yes |
| | `escalations:read_org` | No | No | No | **Yes** | **Yes** |
| | `escalations:manage_branch`| No | **Yes** | No | No | No |
| | `escalations:manage_zone` | No | No | **Yes** | No | No |
| | `escalations:manage_org` | No | No | No | **Yes** | No |
| **Performance** | `performance:read_own` | **Yes** | Yes | Yes | Yes | Yes |
| | `performance:read_branch`| No | **Yes** | Yes | Yes | Yes |
| | `performance:read_zone` | No | No | **Yes** | Yes | Yes |
| | `performance:read_org` | No | No | No | **Yes** | **Yes** |
| **Reports** | `reports:branch` | No | **Yes** | Yes | Yes | Yes |
| | `reports:zone` | No | No | **Yes** | Yes | Yes |
| | `reports:org` | No | No | No | **Yes** | **Yes** |
| **Organization** | `branches:read` | No | **Yes** | **Yes** | **Yes** | **Yes** |
| | `zones:read` | No | No | **Yes** | **Yes** | **Yes** |
| | `branches:manage_settings`| No | **Yes** | No | No | No |
| **Administration**| `admin:users` | No | No | No | No | **Yes** |
| | `admin:roles` | No | No | No | No | **Yes** |
| | `admin:branches` | No | No | No | No | **Yes** |
| | `admin:zones` | No | No | No | No | **Yes** |
| | `admin:settings` | No | No | No | No | **Yes** |
| | `admin:integrations` | No | No | No | No | **Yes** |
| | `admin:audit_logs` | No | No | No | No | **Yes** |
| **Notifications** | `notifications:read` | **Yes** | **Yes** | **Yes** | **Yes** | **Yes** |
| **Catalog** | `integrations:lookup_catalog`| **Yes** | **Yes** | No | No | **Yes** |

---

## 3. ROW-LEVEL DATA SCOPING INVARIANTS

### Crucial Principle: Frontend Visibility != System Security
Hiding a navigation button or tab in the React frontend does **not** protect corporate pharmacy data. An attacker can craft a direct HTTP request to `/api/calls` or `/api/requests`.

### The Backend Enforcement Engine (`app/core/rbac.py`):
Every protected API request passes through FastAPI's dependency injection to construct an `AuthContext`:
1. **Self Scope (`self`):** Attaching to an employee:
   `query.filter(MedicineRequest.assigned_employee_id == auth.employee_id)`
2. **Branch Scope (`branch`):** Attaching to a branch manager:
   `query.filter(MedicineRequest.branch_id.in_(auth.allowed_branch_ids))`
3. **Zone Scope (`zone`):** Attaching to a zonal manager:
   `query.join(Branch).filter(Branch.zone_id == user.zone_id)`
4. **Organization Scope (`org`):** Executive Owner & System Admin:
   `query` (Unrestricted row access across all branches)
