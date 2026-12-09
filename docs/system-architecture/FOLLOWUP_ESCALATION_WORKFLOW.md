# THULASICONNECT — FOLLOW-UP & ESCALATION WORKFLOW

**Document Identifier:** TC-ARCH-09  
**Category:** SLA Enforcement & Hierarchical Escalation Architecture  
**Scheduling Mechanism:** Asyncio Loop (60s cadence) + PostgreSQL Advisory Lock (`84251293`)  
**Target Audience:** Branch Managers, Zonal Operations Directors, Executive Leadership, Backend Engineers  
**Implementation Status:** `VERIFIED & PRODUCTION-READY`  

---

## 1. SLA ENFORCEMENT & ESCALATION HIERARCHY

ThulasiConnect enforces strict Service Level Agreements (SLAs) on all customer follow-up commitments. If an employee promises a callback, the system tracks the due timestamp and automatically escalates when the task becomes overdue.

### Escalation Hierarchy Thresholds (Configurable via `app_settings`):
- **Level 1 — Branch Manager Escalation:** Due date exceeded by **+60 minutes** (`escalation_branch_manager_overdue_minutes`).
- **Level 2 — Zonal Manager Escalation:** Due date exceeded by **+240 minutes (4 hours)** (`escalation_zonal_manager_overdue_minutes`).
- **Level 3 — Executive Owner Escalation:** Due date exceeded by **+1440 minutes (24 hours)** (`escalation_owner_overdue_minutes`).

---

## 2. FOLLOW-UP LIFECYCLE & ESCALATION FLOWCHART

```mermaid
flowchart TD
    %% Styling
    classDef creation fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,color:#1E3A8A;
    classDef reminder fill:#F0FDF4,stroke:#16A34A,stroke-width:2px,color:#14532D;
    classDef l1 fill:#FEFCE8,stroke:#CA8A04,stroke-width:2px,color:#713F12;
    classDef l2 fill:#FFF7ED,stroke:#EA580C,stroke-width:2px,color:#9A3412;
    classDef l3 fill:#FEF2F2,stroke:#DC2626,stroke-width:2px,color:#991B1B;
    classDef lock fill:#FAF5FF,stroke:#9333EA,stroke-width:2px,color:#581C87;
    classDef complete fill:#F8FAFC,stroke:#475569,stroke-width:2px,color:#0F172A;

    %% Follow-up Creation
    StartFUp(["1. Pharmacist Creates Follow-Up Task (/api/followups)\n(due_at = Promised Customer Callback Time)"]):::creation --> StatePending["Status: pending"]:::creation

    %% Scheduler Loop
    subgraph SchedulerLoop["Automated Escalation Scheduler (Every 60 Seconds)"]
        Tick["Timer Fires (60s)"]:::lock --> TryLock{"pg_try_advisory_lock(84251293)"}:::lock
        TryLock -->|"Lock Busy (Held by Replica)"| SkipCycle["Skip Cycle in 0ms (Prevent Duplicate Alerts)"]:::lock
        TryLock -->|"Lock Acquired"| QueryOverdue["Query Overdue Follow-ups (due_at < NOW & status in ['pending', 'overdue'])"]:::lock
        QueryOverdue --> ReleaseLock["Release Advisory Lock in finally: block"]:::lock
    end

    StatePending -.->|"Evaluated by"| QueryOverdue

    %% Reminder vs Overdue
    QueryOverdue --> CheckTiming{"Evaluate Time Elapsed"}:::lock

    CheckTiming -->|"Now >= due_at & reminder not sent"| SendReminder["2. Normal Staff Reminder\nEmits in-app alert to Assigned Employee\nStatus remains 'pending' or moves to 'overdue'"]:::reminder

    CheckTiming -->|"Overdue >= +60 min (Level 1)"| L1_Alert["3. Level 1 Escalation\n- Status: overdue\n- Target Role: branch_manager\n- In-App Alert to Branch Manager\n- Audit Log Created"]:::l1

    CheckTiming -->|"Overdue >= +240 min (Level 2)"| L2_Alert["4. Level 2 Escalation\n- Target Role: zonal_manager\n- High-Priority Alert to Regional Zonal Manager\n- Performance Metric Penalized"]:::l2

    CheckTiming -->|"Overdue >= +1440 min (Level 3)"| L3_Alert["5. Level 3 Executive Escalation\n- Target Role: owner\n- Critical Alert to Managing Director / Owner\n- Organization-Wide Visibility"]:::l3

    %% Resolution Paths
    SendReminder --> StaffAction["Employee Calls Customer Back"]:::creation
    L1_Alert --> BM_Intervention["Branch Manager Steps In / Reassigns"]:::l1
    L2_Alert --> ZM_Investigation["Zonal Manager Conducts Store Audit"]:::l2
    L3_Alert --> ExecReview["Executive Operational Review"]:::l3

    StaffAction --> CompleteTask["6. Employee Marks Completed\n(Enters completion_notes, completed_at = NOW)"]:::complete
    BM_Intervention --> CompleteTask
    ZM_Investigation --> CompleteTask
    ExecReview --> CompleteTask

    CompleteTask --> FinalStatus["Status: completed\nLinked Escalations Resolved"]:::complete
```

---

## 3. REMINDER VS ESCALATION: CORE OPERATIONAL DISTINCTION

| Feature / Attribute | Normal Employee Reminder | Hierarchical SLA Escalation |
| :--- | :--- | :--- |
| **Trigger Point** | When `due_at` arrives or is approaching | When `due_at` has been exceeded past configured threshold (+60m, +240m, +1440m) |
| **Recipient** | The individual **Assigned Employee** | The supervising **Branch Manager**, **Zonal Manager**, or **Owner** |
| **Severity Level** | `info` / `warning` | `warning` (L1) / `critical` (L2, L3) |
| **Database Entity** | Updates `follow_ups.reminder_sent_at` | Creates immutable row in **`escalations`** table |
| **Executive Visibility** | Appears only in personal `/notifications` bell | Appears on executive **Dashboard KPI alerts** and audit reports |
| **Impact on Performance** | Standard workflow reminder; no penalty | Deducts points from branch SLA compliance rate |

---

## 4. DEDUPLICATION & CONFIGURATION WARNING SAFEGUARDS

In `backend/app/services/escalation_service.py`:
1. **Deduplication Key (`dedup_key`):**
   - Every escalation notification generates a deterministic key:
     `f"escalation:followup:{follow_up_id}:level:{escalation_level}:user:{recipient_id}"`
   - If a notification with this key already exists in `notifications`, the system skips insertion, preventing notification inbox spam across repeating 60-second scheduler ticks.
2. **Missing Supervisor Fallback (Zero Silent Failures):**
   - If an escalation triggers for a branch that currently lacks an active Branch Manager or Zonal Manager account, the engine **does not silently discard the alert**.
   - It automatically generates a deduplicated `config_warning` alert dispatched to all active **System Administrators**:
     `"Administrative Warning: Follow-up #{id} escalated to Level {level}, but no active manager account exists for branch {code}."`
