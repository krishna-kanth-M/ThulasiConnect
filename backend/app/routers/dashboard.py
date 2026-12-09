"""Role-Adaptive Dashboards and Performance Analytics endpoints (100% real database data).

Prompt 3 corrections applied:
- `calls_today` counts operational telephone calls ONLY (`manual_telephone_call` + `verified_telephony_integration`);
  `microphone_tests_today` reports browser mic sessions separately so KPIs reconcile consistently.
- `requests_created` measures requests actually created by the employee (`created_by_user_id == emp.user_id`),
  while `requests_assigned` measures assigned workload (`assigned_employee_id == emp.id`).
- Pharmacist (`self`) dashboard request scope matches `GET /api/requests` (`assigned OR created_by`).
- `overdue_followups` is evaluated consistently across dashboard KPIs, employee metrics, and branch metrics.
- System Administrator receives a dedicated `system_admin_summary` payload (users, org warnings, scheduler,
  integrations, DB health, and recent audit activity).
"""

from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, case, func, or_, select, text
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.core.rbac import ROLE_SYSTEM_ADMIN, AuthContext, require_permissions
from app.models.identity import Employee, Role, User, UserRole
from app.models.operations import Call, CallTranscript
from app.models.organization import Branch, Zone
from app.models.requests import MedicineRequest
from app.models.workflow import AuditLog, Escalation, FollowUp, IntegrationConfig, Notification
from app.services.scheduler import escalation_scheduler

router = APIRouter(prefix="/api", tags=["Dashboards & Performance"])

OPEN_REQUEST_STATUSES = {"new", "in_progress", "waiting_for_info", "waiting_for_stock", "follow_up_required"}
OPERATIONAL_CALL_SOURCES = ("manual_telephone_call", "verified_telephony_integration")

METRIC_DEFINITIONS = {
    "calls_today": "Count of operational telephone calls (`manual_telephone_call` or `verified_telephony_integration`) started today (UTC). Browser microphone test sessions are counted separately in `microphone_tests_today`.",
    "calls_registered": "Count of operational telephone calls with `registration_status` in ('registered', 'completed'). Browser microphone test sessions are reported separately and NOT counted as verified telephone calls.",
    "microphone_test_sessions": "Count of calls recorded with `call_source_type = 'browser_microphone_test'`.",
    "requests_created": "Count of customer medicine requests actually created by the employee (`created_by_user_id == employee.user_id`) in the selected period.",
    "requests_assigned": "Count of customer medicine requests currently assigned to the employee (`assigned_employee_id == employee.id`) in the selected period.",
    "requests_resolved": "Count of assigned medicine requests with status in ('resolved', 'closed') in the selected period.",
    "overdue_followups": "Count of ALL currently active follow-ups (`status in ('pending', 'overdue')` and `due_at < now UTC`) assigned to the employee/branch.",
    "avg_resolution_hours": "Mean hours between `created_at` and `resolved_at` across resolved/closed assigned requests.",
    "registration_completeness_pct": "Percentage of employee's registered operational calls that include customer phone, outcome, and summary/transcript.",
    "followup_completion_rate_pct": "Percentage of non-cancelled follow-ups in the selected period marked 'completed'.",
}


def _compute_employee_metrics(
    db: Session,
    employees: list[Employee],
    *,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
) -> list[dict[str, Any]]:
    if not employees:
        return []
    now = datetime.now(UTC)
    emp_ids = [e.id for e in employees]
    user_ids = list({e.user_id for e in employees})

    tel_reg_cond = and_(
        Call.call_source_type.in_(OPERATIONAL_CALL_SOURCES),
        Call.registration_status.in_(("registered", "completed")),
    )
    complete_call_cond = and_(
        tel_reg_cond,
        Call.customer_phone_snapshot.is_not(None),
        Call.customer_phone_snapshot != "",
        Call.outcome_id.is_not(None),
        or_(and_(Call.summary.is_not(None), Call.summary != ""), CallTranscript.id.is_not(None)),
    )
    calls_agg_stmt = (
        select(
            Call.employee_id,
            func.count(case((tel_reg_cond, 1))).label("tel_calls"),
            func.count(case((Call.call_source_type == "browser_microphone_test", 1))).label("mic_sessions"),
            func.count(case((complete_call_cond, 1))).label("complete_calls"),
        )
        .outerjoin(CallTranscript, CallTranscript.call_id == Call.id)
        .where(Call.employee_id.in_(emp_ids))
        .group_by(Call.employee_id)
    )

    resolved_req_cond = MedicineRequest.status.in_(("resolved", "closed"))
    res_valid_cond = and_(
        resolved_req_cond,
        MedicineRequest.resolved_at.is_not(None),
        MedicineRequest.resolved_at >= MedicineRequest.created_at,
    )
    assigned_agg_stmt = (
        select(
            MedicineRequest.assigned_employee_id,
            func.count(MedicineRequest.id).label("total_assigned"),
            func.count(case((resolved_req_cond, 1))).label("resolved_count"),
            func.count(case((MedicineRequest.status.in_(OPEN_REQUEST_STATUSES), 1))).label("pending_count"),
            func.sum(
                case((res_valid_cond, func.extract("epoch", MedicineRequest.resolved_at - MedicineRequest.created_at)))
            ).label("res_seconds_sum"),
            func.count(case((res_valid_cond, 1))).label("res_hours_count"),
        )
        .where(MedicineRequest.assigned_employee_id.in_(emp_ids))
        .group_by(MedicineRequest.assigned_employee_id)
    )

    created_agg_stmt = (
        select(MedicineRequest.created_by_user_id, func.count(MedicineRequest.id))
        .where(MedicineRequest.created_by_user_id.in_(user_ids))
        .group_by(MedicineRequest.created_by_user_id)
    )

    fus_period_agg_stmt = (
        select(
            FollowUp.assigned_employee_id,
            func.count(case((FollowUp.status != "cancelled", 1))).label("active_fus"),
            func.count(case((FollowUp.status == "completed", 1))).label("completed_fus"),
        )
        .where(FollowUp.assigned_employee_id.in_(emp_ids))
        .group_by(FollowUp.assigned_employee_id)
    )

    fus_overdue_agg_stmt = (
        select(FollowUp.assigned_employee_id, func.count(FollowUp.id))
        .where(
            FollowUp.assigned_employee_id.in_(emp_ids),
            FollowUp.status.in_(["pending", "overdue"]),
            FollowUp.due_at < now,
        )
        .group_by(FollowUp.assigned_employee_id)
    )

    if date_from:
        calls_agg_stmt = calls_agg_stmt.where(Call.started_at >= date_from)
        assigned_agg_stmt = assigned_agg_stmt.where(MedicineRequest.created_at >= date_from)
        created_agg_stmt = created_agg_stmt.where(MedicineRequest.created_at >= date_from)
        fus_period_agg_stmt = fus_period_agg_stmt.where(FollowUp.created_at >= date_from)
    if date_to:
        calls_agg_stmt = calls_agg_stmt.where(Call.started_at <= date_to)
        assigned_agg_stmt = assigned_agg_stmt.where(MedicineRequest.created_at <= date_to)
        created_agg_stmt = created_agg_stmt.where(MedicineRequest.created_at <= date_to)
        fus_period_agg_stmt = fus_period_agg_stmt.where(FollowUp.created_at <= date_to)

    calls_map = {
        row.employee_id: row for row in db.execute(calls_agg_stmt).all() if row.employee_id is not None
    }
    assigned_map = {
        row.assigned_employee_id: row
        for row in db.execute(assigned_agg_stmt).all()
        if row.assigned_employee_id is not None
    }
    created_map = {uid: int(cnt) for uid, cnt in db.execute(created_agg_stmt).all() if uid is not None}
    fus_period_map = {row.assigned_employee_id: row for row in db.execute(fus_period_agg_stmt).all()}
    overdue_by_emp = {eid: int(cnt) for eid, cnt in db.execute(fus_overdue_agg_stmt).all()}

    out: list[dict[str, Any]] = []
    for emp in employees:
        c_row = calls_map.get(emp.id)
        tel_calls_cnt = int(c_row.tel_calls) if c_row else 0
        mic_sessions_cnt = int(c_row.mic_sessions) if c_row else 0
        complete_calls_cnt = int(c_row.complete_calls) if c_row else 0
        reg_completeness = round((complete_calls_cnt / tel_calls_cnt) * 100.0, 1) if tel_calls_cnt else None

        a_row = assigned_map.get(emp.id)
        total_assigned = int(a_row.total_assigned) if a_row else 0
        resolved_cnt = int(a_row.resolved_count) if a_row else 0
        pending_cnt = int(a_row.pending_count) if a_row else 0
        res_sec_sum = float(a_row.res_seconds_sum) if (a_row and a_row.res_seconds_sum is not None) else 0.0
        res_hours_cnt = int(a_row.res_hours_count) if a_row else 0
        avg_res_hours = round((res_sec_sum / 3600.0) / res_hours_cnt, 2) if res_hours_cnt else None

        f_row = fus_period_map.get(emp.id)
        active_fus_cnt = int(f_row.active_fus) if f_row else 0
        completed_fus_cnt = int(f_row.completed_fus) if f_row else 0
        fu_completion_rate = round((completed_fus_cnt / active_fus_cnt) * 100.0, 1) if active_fus_cnt else None

        out.append(
            {
                "employee_id": emp.id,
                "employee_code": emp.employee_code,
                "full_name": emp.user.full_name if emp.user else f"Employee #{emp.id}",
                "designation": emp.designation,
                "branch_id": emp.branch_id,
                "branch_name": emp.branch.name if emp.branch else None,
                "calls_registered": tel_calls_cnt,
                "microphone_test_sessions": mic_sessions_cnt,
                "requests_created": created_map.get(emp.user_id, 0),
                "requests_assigned": total_assigned,
                "requests_resolved": resolved_cnt,
                "pending_workload": pending_cnt,
                "overdue_followups": overdue_by_emp.get(emp.id, 0),
                "avg_resolution_hours": avg_res_hours,
                "registration_completeness_pct": reg_completeness,
                "followup_completion_rate_pct": fu_completion_rate,
            }
        )
    return out


def _compute_branch_metrics(
    db: Session,
    branches: list[Branch],
    *,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
) -> list[dict[str, Any]]:
    if not branches:
        return []
    now = datetime.now(UTC)
    b_ids = [b.id for b in branches]

    reg_cond = and_(
        Call.call_source_type.in_(OPERATIONAL_CALL_SOURCES),
        Call.registration_status.in_(("registered", "completed")),
    )
    unreg_cond = or_(Call.registration_status == "unregistered", Call.attendance_status == "unregistered")
    calls_agg_stmt = (
        select(
            Call.branch_id,
            func.count(case((Call.call_source_type == "verified_telephony_integration", 1))).label("verified_calls"),
            func.count(case((Call.call_source_type == "manual_telephone_call", 1))).label("manual_calls"),
            func.count(case((Call.call_source_type == "browser_microphone_test", 1))).label("mic_tests"),
            func.count(case((reg_cond, 1))).label("registered_calls"),
            func.count(case((Call.attendance_status == "missed", 1))).label("missed_calls"),
            func.count(case((unreg_cond, 1))).label("unregistered_calls"),
        )
        .where(Call.branch_id.in_(b_ids))
        .group_by(Call.branch_id)
    )

    reqs_agg_stmt = (
        select(
            MedicineRequest.branch_id,
            func.count(MedicineRequest.id).label("total_requests"),
            func.count(case((MedicineRequest.status.in_(OPEN_REQUEST_STATUSES), 1))).label("pending_requests"),
            func.count(case((MedicineRequest.status.in_(("resolved", "closed")), 1))).label("resolved_requests"),
        )
        .where(MedicineRequest.branch_id.in_(b_ids))
        .group_by(MedicineRequest.branch_id)
    )

    # Overdue follow-ups & open escalations represent current operational backlog (all-time)
    fus_overdue_agg_stmt = (
        select(FollowUp.branch_id, func.count(FollowUp.id))
        .where(
            FollowUp.branch_id.in_(b_ids),
            FollowUp.status.in_(["pending", "overdue"]),
            FollowUp.due_at < now,
        )
        .group_by(FollowUp.branch_id)
    )
    esc_open_agg_stmt = (
        select(Escalation.branch_id, func.count(Escalation.id))
        .where(
            Escalation.branch_id.in_(b_ids),
            Escalation.status != "resolved",
        )
        .group_by(Escalation.branch_id)
    )

    if date_from:
        calls_agg_stmt = calls_agg_stmt.where(Call.started_at >= date_from)
        reqs_agg_stmt = reqs_agg_stmt.where(MedicineRequest.created_at >= date_from)
    if date_to:
        calls_agg_stmt = calls_agg_stmt.where(Call.started_at <= date_to)
        reqs_agg_stmt = reqs_agg_stmt.where(MedicineRequest.created_at <= date_to)

    calls_map = {row.branch_id: row for row in db.execute(calls_agg_stmt).all()}
    reqs_map = {row.branch_id: row for row in db.execute(reqs_agg_stmt).all()}
    fus_overdue_map = {bid: int(cnt) for bid, cnt in db.execute(fus_overdue_agg_stmt).all()}
    esc_open_map = {bid: int(cnt) for bid, cnt in db.execute(esc_open_agg_stmt).all()}

    out: list[dict[str, Any]] = []
    for b in branches:
        c_row = calls_map.get(b.id)
        verified_cnt = int(c_row.verified_calls) if c_row else 0
        manual_cnt = int(c_row.manual_calls) if c_row else 0
        mic_cnt = int(c_row.mic_tests) if c_row else 0
        registered_cnt = int(c_row.registered_calls) if c_row else 0
        missed_cnt = int(c_row.missed_calls) if c_row else 0
        unreg_cnt = int(c_row.unregistered_calls) if c_row else 0

        r_row = reqs_map.get(b.id)
        total_reqs = int(r_row.total_requests) if r_row else 0
        pending_reqs = int(r_row.pending_requests) if r_row else 0
        resolved_reqs = int(r_row.resolved_requests) if r_row else 0

        total_phone_calls = verified_cnt + manual_cnt
        reg_rate = round((registered_cnt / total_phone_calls) * 100.0, 1) if total_phone_calls else None

        out.append(
            {
                "branch_id": b.id,
                "branch_code": b.code,
                "branch_name": b.name,
                "city": b.city,
                "zone_id": b.zone_id,
                "zone_name": b.zone.name if b.zone else None,
                "verified_telephony_calls": verified_cnt,
                "manual_telephone_calls": manual_cnt,
                "microphone_test_sessions": mic_cnt,
                "registered_calls": registered_cnt,
                "missed_calls": missed_cnt,
                "unregistered_calls": unreg_cnt,
                "registration_rate_pct": reg_rate,
                "total_requests": total_reqs,
                "pending_requests": pending_reqs,
                "resolved_requests": resolved_reqs,
                "overdue_followups": fus_overdue_map.get(b.id, 0),
                "open_escalations": esc_open_map.get(b.id, 0),
            }
        )
    return out


def _build_system_admin_summary(db: Session) -> dict[str, Any]:
    user_counts = db.execute(
        select(
            func.count(User.id).label("total_users"),
            func.count(case((User.is_active.is_(True), 1))).label("active_users"),
        )
    ).one()
    total_users = int(user_counts.total_users or 0)
    active_users = int(user_counts.active_users or 0)
    total_zones = db.scalar(select(func.count(Zone.id))) or 0
    total_branches = db.scalar(select(func.count(Branch.id))) or 0

    branches = db.scalars(select(Branch).where(Branch.is_active.is_(True)).order_by(Branch.name.asc())).all()
    org_warnings: list[dict[str, Any]] = []
    manager_counts: dict[int, int] = {}
    for b in branches:
        if b.branch_manager_user_id:
            manager_counts[b.branch_manager_user_id] = manager_counts.get(b.branch_manager_user_id, 0) + 1

    ph_counts: dict[int, int] = {}
    if branches:
        branch_ids = [b.id for b in branches]
        ph_rows = db.execute(
            select(Employee.branch_id, func.count(Employee.id))
            .join(User, User.id == Employee.user_id)
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                Employee.branch_id.in_(branch_ids),
                Employee.is_active.is_(True),
                User.is_active.is_(True),
                Role.code == "pharmacist",
            )
            .group_by(Employee.branch_id)
        ).all()
        ph_counts = {bid: int(cnt) for bid, cnt in ph_rows}

    for b in branches:
        ph_count = ph_counts.get(b.id, 0)
        if ph_count == 0:
            org_warnings.append(
                {
                    "severity": "warning",
                    "branch_code": b.code,
                    "branch_name": b.name,
                    "message": "No active pharmacists assigned to this branch.",
                }
            )
        if b.branch_manager_user_id is None:
            org_warnings.append(
                {
                    "severity": "warning",
                    "branch_code": b.code,
                    "branch_name": b.name,
                    "message": "No branch manager assigned to this branch.",
                }
            )
        elif manager_counts.get(b.branch_manager_user_id, 0) > 1:
            org_warnings.append(
                {
                    "severity": "info",
                    "branch_code": b.code,
                    "branch_name": b.name,
                    "message": (
                        f"Branch manager is shared across {manager_counts[b.branch_manager_user_id]} active branches "
                        "(confirm if intentional)."
                    ),
                }
            )

    db_ok = False
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
    except Exception:
        db_ok = False

    integrations = db.scalars(select(IntegrationConfig).order_by(IntegrationConfig.id.asc())).all()
    recent_audits = db.scalars(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(10)).all()
    failed_logins_24h = (
        db.scalar(
            select(func.count(AuditLog.id)).where(
                AuditLog.action == "auth.login_failed",
                AuditLog.created_at >= datetime.now(UTC) - timedelta(hours=24),
            )
        )
        or 0
    )

    return {
        "users_total": total_users,
        "users_active": active_users,
        "users_inactive": total_users - active_users,
        "zones_total": total_zones,
        "branches_total": total_branches,
        "database_healthy": db_ok,
        "failed_logins_24h": failed_logins_24h,
        "scheduler": escalation_scheduler.get_status(),
        "org_warnings": org_warnings,
        "integrations": [
            {
                "integration_key": i.integration_key,
                "display_name": i.display_name,
                "status": i.status,
                "mode": i.mode,
                "last_synced_at": i.last_synced_at,
            }
            for i in integrations
        ],
        "recent_audit_logs": [
            {
                "id": a.id,
                "actor_email": a.actor_email,
                "action": a.action,
                "entity_type": a.entity_type,
                "entity_id": a.entity_id,
                "created_at": a.created_at,
            }
            for a in recent_audits
        ],
    }


@router.get("/dashboard/overview")
def get_dashboard_overview(
    branch_id: int | None = Query(default=None),
    zone_id: int | None = Query(default=None),
    days: int = Query(default=30, ge=1, le=365),
    ctx: AuthContext = Depends(require_permissions("dashboard:view")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    now = datetime.now(UTC)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    period_start = now - timedelta(days=days)

    target_branch_ids = set(ctx.allowed_branch_ids)
    if zone_id is not None:
        if not ctx.can_access_zone(zone_id):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized zone.")
        z_branch_ids = set(db.scalars(select(Branch.id).where(Branch.zone_id == zone_id)).all())
        target_branch_ids = target_branch_ids.intersection(z_branch_ids)
    if branch_id is not None:
        if not ctx.can_access_branch(branch_id):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized branch.")
        target_branch_ids = {branch_id}

    trend_days = min(days, 30)
    trend_window_start = (now - timedelta(days=trend_days - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
    trend_effective_start = max(period_start, trend_window_start)

    empty_scope = (ctx.scope_level == "self" and ctx.employee_id is None) or (
        ctx.scope_level != "self" and not target_branch_ids
    )

    if empty_scope:
        calls_today_cnt = 0
        mic_tests_today_cnt = 0
        phone_calls_cnt = 0
        verified_calls_cnt = 0
        mic_sessions_cnt = 0
        registered_calls_cnt = 0
        missed_calls_cnt = 0
        unregistered_calls_cnt = 0
        pending_reqs_cnt = 0
        overdue_reqs_cnt = 0
        resolved_reqs_cnt = 0
        overdue_fus_cnt = 0
        upcoming_fus_cnt = 0
        open_escs_cnt = 0
        trend_by_day: dict[str, tuple[int, int, int]] = {}
    else:
        if ctx.scope_level == "self":
            call_scope = Call.employee_id == ctx.employee_id
            req_scope = or_(
                MedicineRequest.assigned_employee_id == ctx.employee_id,
                MedicineRequest.created_by_user_id == ctx.user.id,
            )
            fu_scope = FollowUp.assigned_employee_id == ctx.employee_id
            esc_scope = None
        else:
            call_scope = Call.branch_id.in_(target_branch_ids)
            req_scope = MedicineRequest.branch_id.in_(target_branch_ids)
            fu_scope = FollowUp.branch_id.in_(target_branch_ids)
            esc_scope = Escalation.branch_id.in_(target_branch_ids)

        is_phone = Call.call_source_type.in_(OPERATIONAL_CALL_SOURCES)
        is_mic = Call.call_source_type == "browser_microphone_test"
        calls_kpi_row = db.execute(
            select(
                func.count(case((and_(is_phone, Call.started_at >= today_start), 1))).label("calls_today"),
                func.count(case((and_(is_mic, Call.started_at >= today_start), 1))).label("mic_tests_today"),
                func.count(case((is_phone, 1))).label("phone_calls"),
                func.count(case((Call.call_source_type == "verified_telephony_integration", 1))).label(
                    "verified_calls"
                ),
                func.count(case((is_mic, 1))).label("mic_sessions"),
                func.count(
                    case((and_(is_phone, Call.registration_status.in_(("registered", "completed"))), 1))
                ).label("registered_calls"),
                func.count(case((and_(is_phone, Call.attendance_status == "missed"), 1))).label("missed_calls"),
                func.count(
                    case(
                        (
                            and_(
                                is_phone,
                                or_(
                                    Call.registration_status == "unregistered",
                                    Call.attendance_status == "unregistered",
                                ),
                            ),
                            1,
                        )
                    )
                ).label("unregistered_calls"),
            ).where(Call.started_at >= period_start, call_scope)
        ).one()

        calls_today_cnt = int(calls_kpi_row.calls_today or 0)
        mic_tests_today_cnt = int(calls_kpi_row.mic_tests_today or 0)
        phone_calls_cnt = int(calls_kpi_row.phone_calls or 0)
        verified_calls_cnt = int(calls_kpi_row.verified_calls or 0)
        mic_sessions_cnt = int(calls_kpi_row.mic_sessions or 0)
        registered_calls_cnt = int(calls_kpi_row.registered_calls or 0)
        missed_calls_cnt = int(calls_kpi_row.missed_calls or 0)
        unregistered_calls_cnt = int(calls_kpi_row.unregistered_calls or 0)

        utc_day_expr = func.date(func.timezone("UTC", Call.started_at))
        trend_rows = db.execute(
            select(
                utc_day_expr.label("day"),
                func.count(case((is_phone, 1))).label("telephone_calls"),
                func.count(case((is_mic, 1))).label("microphone_tests"),
                func.count(case((and_(is_phone, Call.attendance_status == "missed"), 1))).label("missed_calls"),
            )
            .where(Call.started_at >= trend_effective_start, call_scope)
            .group_by(utc_day_expr)
        ).all()
        trend_by_day = {
            r.day.strftime("%Y-%m-%d"): (int(r.telephone_calls or 0), int(r.microphone_tests or 0), int(r.missed_calls or 0))
            for r in trend_rows
            if r.day is not None
        }

        is_pending_req = MedicineRequest.status.in_(OPEN_REQUEST_STATUSES)
        reqs_kpi_row = db.execute(
            select(
                func.count(case((is_pending_req, 1))).label("pending_reqs"),
                func.count(
                    case(
                        (
                            and_(
                                is_pending_req,
                                MedicineRequest.required_followup_at.is_not(None),
                                MedicineRequest.required_followup_at < now,
                            ),
                            1,
                        )
                    )
                ).label("overdue_reqs"),
                func.count(case((MedicineRequest.status.in_(("resolved", "closed")), 1))).label("resolved_reqs"),
            ).where(MedicineRequest.created_at >= period_start, req_scope)
        ).one()
        pending_reqs_cnt = int(reqs_kpi_row.pending_reqs or 0)
        overdue_reqs_cnt = int(reqs_kpi_row.overdue_reqs or 0)
        resolved_reqs_cnt = int(reqs_kpi_row.resolved_reqs or 0)

        fus_kpi_row = db.execute(
            select(
                func.count(
                    case((and_(FollowUp.status.in_(["pending", "overdue"]), FollowUp.due_at < now), 1))
                ).label("overdue_fus"),
                func.count(case((and_(FollowUp.status == "pending", FollowUp.due_at >= now), 1))).label(
                    "upcoming_fus"
                ),
            ).where(fu_scope)
        ).one()
        overdue_fus_cnt = int(fus_kpi_row.overdue_fus or 0)
        upcoming_fus_cnt = int(fus_kpi_row.upcoming_fus or 0)

        if esc_scope is not None:
            open_escs_cnt = (
                db.scalar(select(func.count(Escalation.id)).where(Escalation.status != "resolved", esc_scope)) or 0
            )
        else:
            open_escs_cnt = 0

    unread_notifications = (
        db.scalars(
            select(Notification)
            .where(Notification.recipient_user_id == ctx.user.id, Notification.is_read.is_(False))
            .order_by(Notification.created_at.desc())
            .limit(8)
        ).all()
    )

    trend_7d: list[dict[str, Any]] = []
    for i in range(trend_days - 1, -1, -1):
        day_str = (now - timedelta(days=i)).strftime("%Y-%m-%d")
        tel_cnt, mic_cnt, miss_cnt = trend_by_day.get(day_str, (0, 0, 0))
        trend_7d.append(
            {
                "date": day_str,
                "telephone_calls": tel_cnt,
                "microphone_tests": mic_cnt,
                "missed_calls": miss_cnt,
            }
        )

    branch_comparison: list[dict[str, Any]] = []
    zone_comparison: list[dict[str, Any]] = []
    employee_comparison: list[dict[str, Any]] = []

    if ctx.scope_level == "branch" and target_branch_ids:
        emps = (
            db.scalars(
                select(Employee)
                .options(joinedload(Employee.user), joinedload(Employee.branch))
                .where(Employee.branch_id.in_(target_branch_ids), Employee.is_active.is_(True))
            )
            .unique()
            .all()
        )
        employee_comparison = _compute_employee_metrics(db, emps, date_from=period_start)

    if ctx.scope_level in ("zone", "org") and target_branch_ids:
        branches = (
            db.scalars(
                select(Branch)
                .options(joinedload(Branch.zone))
                .where(Branch.id.in_(target_branch_ids))
                .order_by(Branch.name.asc())
            )
            .unique()
            .all()
        )
        branch_comparison = _compute_branch_metrics(db, branches, date_from=period_start)

    if ctx.scope_level == "org":
        zones = db.scalars(select(Zone).order_by(Zone.name.asc())).all()
        for z in zones:
            zb = [b for b in branch_comparison if b["zone_id"] == z.id]
            z_tel = sum(b["verified_telephony_calls"] + b["manual_telephone_calls"] for b in zb)
            z_reg = sum(b["registered_calls"] for b in zb)
            zone_comparison.append(
                {
                    "zone_id": z.id,
                    "zone_code": z.code,
                    "zone_name": z.name,
                    "branch_count": len(zb),
                    "telephone_calls": z_tel,
                    "registered_calls": z_reg,
                    "registration_rate_pct": round((z_reg / z_tel) * 100.0, 1) if z_tel else None,
                    "pending_requests": sum(b["pending_requests"] for b in zb),
                    "overdue_followups": sum(b["overdue_followups"] for b in zb),
                    "open_escalations": sum(b["open_escalations"] for b in zb),
                }
            )

    personal_performance = None
    if ctx.employee_id is not None:
        me_emp = (
            db.scalars(
                select(Employee)
                .options(joinedload(Employee.user), joinedload(Employee.branch))
                .where(Employee.id == ctx.employee_id)
            )
            .unique()
            .first()
        )
        if me_emp:
            personal_performance = _compute_employee_metrics(db, [me_emp], date_from=period_start)[0]

    system_admin_summary = (
        _build_system_admin_summary(db)
        if ctx.has_role(ROLE_SYSTEM_ADMIN) or ctx.has_permission("admin:users")
        else None
    )

    return {
        "view_role": ctx.primary_role,
        "scope_level": ctx.scope_level,
        "period_days": days,
        "telephony_connected": verified_calls_cnt > 0,
        "telephony_note": (
            "Verified PBX/SIP telephony integration is NOT CONFIGURED; answered/missed counts reflect "
            "manually registered telephone calls only. Browser microphone prototype sessions are reported separately."
            if verified_calls_cnt == 0
            else "Verified telephony data active."
        ),
        "kpis": {
            "calls_today": calls_today_cnt,
            "microphone_tests_today": mic_tests_today_cnt,
            "telephone_calls_period": phone_calls_cnt,
            "verified_telephony_calls": verified_calls_cnt,
            "microphone_test_sessions": mic_sessions_cnt,
            "registered_calls": registered_calls_cnt,
            "missed_calls": missed_calls_cnt,
            "unregistered_calls": unregistered_calls_cnt,
            "registration_rate_pct": round((registered_calls_cnt / phone_calls_cnt) * 100.0, 1)
            if phone_calls_cnt
            else None,
            "pending_requests": pending_reqs_cnt,
            "overdue_requests": overdue_reqs_cnt,
            "resolved_requests": resolved_reqs_cnt,
            "upcoming_followups": upcoming_fus_cnt,
            "overdue_followups": overdue_fus_cnt,
            "open_escalations": open_escs_cnt,
        },
        "trend_7d": trend_7d,
        "personal_performance": personal_performance,
        "employee_comparison": employee_comparison,
        "branch_comparison": branch_comparison,
        "zone_comparison": zone_comparison,
        "system_admin_summary": system_admin_summary,
        "recent_notifications": [
            {
                "id": n.id,
                "category": n.category,
                "severity": n.severity,
                "title": n.title,
                "message": n.message,
                "created_at": n.created_at,
            }
            for n in unread_notifications
        ],
    }


@router.get("/performance/employees")
def get_employee_performance(
    branch_id: int | None = Query(default=None),
    days: int = Query(default=30, ge=1, le=365),
    ctx: AuthContext = Depends(
        require_permissions("performance:read_own", "performance:read_branch", "performance:read_zone", "performance:read_org")
    ),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    date_from = datetime.now(UTC) - timedelta(days=days)
    stmt = (
        select(Employee)
        .options(joinedload(Employee.user), joinedload(Employee.branch))
        .where(Employee.is_active.is_(True))
        .order_by(Employee.employee_code.asc())
    )
    if ctx.scope_level == "self":
        if ctx.employee_id is None:
            return {"period_days": days, "metric_definitions": METRIC_DEFINITIONS, "employees": []}
        stmt = stmt.where(Employee.id == ctx.employee_id)
    elif ctx.scope_level in ("branch", "zone"):
        if not ctx.allowed_branch_ids:
            return {"period_days": days, "metric_definitions": METRIC_DEFINITIONS, "employees": []}
        stmt = stmt.where(Employee.branch_id.in_(ctx.allowed_branch_ids))

    if branch_id is not None:
        if not ctx.can_access_branch(branch_id):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized branch.")
        stmt = stmt.where(Employee.branch_id == branch_id)

    emps = db.scalars(stmt).unique().all()
    return {
        "period_days": days,
        "metric_definitions": METRIC_DEFINITIONS,
        "employees": _compute_employee_metrics(db, emps, date_from=date_from),
    }


@router.get("/performance/branches")
def get_branch_performance(
    zone_id: int | None = Query(default=None),
    days: int = Query(default=30, ge=1, le=365),
    ctx: AuthContext = Depends(
        require_permissions("performance:read_branch", "performance:read_zone", "performance:read_org")
    ),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    date_from = datetime.now(UTC) - timedelta(days=days)
    stmt = select(Branch).options(joinedload(Branch.zone)).order_by(Branch.name.asc())
    if ctx.scope_level != "org":
        if not ctx.allowed_branch_ids:
            return {"period_days": days, "branches": []}
        stmt = stmt.where(Branch.id.in_(ctx.allowed_branch_ids))
    if zone_id is not None:
        if not ctx.can_access_zone(zone_id):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized zone.")
        stmt = stmt.where(Branch.zone_id == zone_id)

    branches = db.scalars(stmt).unique().all()
    return {"period_days": days, "branches": _compute_branch_metrics(db, branches, date_from=date_from)}
