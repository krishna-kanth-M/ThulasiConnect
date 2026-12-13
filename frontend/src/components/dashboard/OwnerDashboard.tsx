import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  ClipboardList,
  Clock,
  PhoneCall,
  PhoneMissed,
} from 'lucide-react';
import type { CallOut, DashboardOverview, EmployeeMetric, EscalationOut } from '../../types/api';
import { Badge, Button, Card, PageHeader, StatCard } from '../ui';
import { ActivityTrendCard, PeriodSelector, RecentInteractionsCard, SectionHeader } from './DashboardShared';

export function OwnerDashboard({
  data,
  days,
  onDaysChange,
  openEscalations,
  recentCalls,
  employeesOverview,
}: {
  data: DashboardOverview;
  days: number;
  onDaysChange: (days: number) => void;
  openEscalations: EscalationOut[];
  recentCalls: CallOut[];
  employeesOverview: EmployeeMetric[];
}) {
  const kpis = data.kpis;
  const adminSummary = data.system_admin_summary;
  const staffList = employeesOverview.length > 0 ? employeesOverview : data.employee_comparison;
  const followupsTotal = kpis.upcoming_followups + kpis.overdue_followups;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Owner Organization Dashboard"
        subtitle="Multi-branch interaction overview, branch performance, staff activity, and operational alerts (read-only saved records)"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <PeriodSelector days={days} onChange={onDaysChange} />
            <Link to="/branches">
              <Button variant="outline" size="sm">
                Branches
              </Button>
            </Link>
            <Link to="/administration">
              <Button variant="outline" size="sm">
                Administration
              </Button>
            </Link>
            <Link to="/system-health">
              <Button variant="outline" size="sm">
                System Health
              </Button>
            </Link>
            <Link to="/reports">
              <Button variant="secondary" size="sm">
                Reports
              </Button>
            </Link>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={`Total Interactions (${days}d)`}
          value={kpis.telephone_calls_period}
          sublabel={`${kpis.calls_today} today • ${kpis.registration_rate_pct ?? 100}% registered`}
          icon={<PhoneCall className="h-4 w-4" />}
          tone="accent"
        />
        <StatCard
          label="Missed Calls"
          value={kpis.missed_calls}
          sublabel={`${kpis.unregistered_calls} unregistered across ${data.branch_comparison.length} branches`}
          icon={<PhoneMissed className="h-4 w-4" />}
          tone={kpis.missed_calls > 0 ? 'danger' : 'default'}
        />
        <StatCard
          label="Pending Medicine Requests"
          value={kpis.pending_requests}
          sublabel={`${kpis.resolved_requests} completed • ${kpis.overdue_requests} overdue`}
          icon={<ClipboardList className="h-4 w-4" />}
          tone={kpis.overdue_requests > 0 ? 'danger' : kpis.pending_requests > 0 ? 'warning' : 'success'}
        />
        <StatCard
          label="Follow-ups & Escalations"
          value={`${followupsTotal} / ${kpis.open_escalations}`}
          sublabel={`${kpis.overdue_followups} overdue callbacks • ${kpis.open_escalations} open escalations`}
          icon={<Clock className="h-4 w-4" />}
          tone={kpis.open_escalations > 0 || kpis.overdue_followups > 0 ? 'danger' : 'success'}
        />
      </div>

      {/* Branch Comparison Table & 7-Day Activity */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <SectionHeader
            title="Branch Comparison Summary"
            description="Saved interactions, missed calls, requests, and escalations per branch"
            right={
              <Link
                to="/branches"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
              >
                Manage Branches <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {data.branch_comparison.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">No branch metrics available.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2 pr-3">Branch</th>
                    <th className="py-2 px-3">Saved Calls</th>
                    <th className="py-2 px-3">Missed</th>
                    <th className="py-2 px-3">Pending Req.</th>
                    <th className="py-2 px-3">Resolved</th>
                    <th className="py-2 px-3">Overdue F/U</th>
                    <th className="py-2 pl-3">Escalations</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {data.branch_comparison.map((b) => (
                    <tr key={b.branch_id} className="hover:bg-[#F4F7FB]">
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-[#172B4D]">{b.branch_name}</div>
                        <div className="text-[11px] text-slate-500">{b.city}</div>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[#172B4D]">
                        {b.verified_telephony_calls + b.manual_telephone_calls}
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge tone={b.missed_calls > 0 ? 'red' : 'neutral'}>{b.missed_calls}</Badge>
                      </td>
                      <td className="py-2.5 px-3 text-[#172B4D]">{b.pending_requests}</td>
                      <td className="py-2.5 px-3 font-medium text-[#16A34A]">{b.resolved_requests}</td>
                      <td className="py-2.5 px-3">
                        <Badge tone={b.overdue_followups > 0 ? 'red' : 'green'}>{b.overdue_followups}</Badge>
                      </td>
                      <td className="py-2.5 pl-3">
                        <Badge tone={b.open_escalations > 0 ? 'red' : 'green'}>{b.open_escalations}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <ActivityTrendCard
          trend={data.trend_7d}
          title="7-Day Organization Activity"
          description="Daily saved interaction records across all branches"
          footer={
            adminSummary ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-600">
                  <Activity className="h-3.5 w-3.5 text-[#1D4ED8]" />
                  <span>
                    {adminSummary.branches_total} branches • {adminSummary.users_active}/{adminSummary.users_total} active
                    staff
                  </span>
                </span>
                <Badge tone={adminSummary.database_healthy && adminSummary.scheduler.running ? 'green' : 'red'}>
                  {adminSummary.database_healthy ? 'Platform Healthy' : 'DB Degraded'}
                </Badge>
              </div>
            ) : undefined
          }
        />
      </div>

      {/* Employee Performance & Escalations */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <SectionHeader
            title="Employee & Branch Overview"
            description="Staff workload and request resolution across branches"
            right={
              <Link
                to="/employees"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
              >
                Full Staff View <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {staffList.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">No staff metrics recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2 pr-3">Employee</th>
                    <th className="py-2 px-3">Branch</th>
                    <th className="py-2 px-3">Calls</th>
                    <th className="py-2 px-3">Resolved</th>
                    <th className="py-2 pl-3">Pending</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {staffList.slice(0, 8).map((emp) => (
                    <tr key={emp.employee_id} className="hover:bg-[#F4F7FB]">
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-[#172B4D]">{emp.full_name}</div>
                        <div className="text-[11px] text-slate-500">{emp.designation}</div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{emp.branch_name || 'Unassigned'}</td>
                      <td className="py-2.5 px-3 font-medium text-[#172B4D]">{emp.calls_registered}</td>
                      <td className="py-2.5 px-3 font-medium text-[#16A34A]">{emp.requests_resolved}</td>
                      <td className="py-2.5 pl-3">
                        <Badge tone={emp.pending_workload > 4 ? 'amber' : 'neutral'}>{emp.pending_workload}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="p-5">
          <SectionHeader
            title="Organization Escalations"
            description="Open follow-up escalations requiring branch attention"
            right={
              <Link
                to="/followups"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
              >
                All Escalations <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {openEscalations.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">All branches are clear of open escalations.</p>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {openEscalations.slice(0, 6).map((esc) => (
                <div key={esc.id} className="flex items-start justify-between gap-3 py-2.5">
                  <div>
                    <div className="text-sm font-semibold text-[#172B4D]">
                      {esc.branch_name || `Branch #${esc.branch_id}`} —{' '}
                      {esc.follow_up_title || 'Overdue Follow-up'}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-600">{esc.reason}</div>
                  </div>
                  <Badge tone="red">Level {esc.escalation_level}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Important Operational Alerts & Governance Links */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <SectionHeader
            title="Important Operational Alerts"
            description="Branch staffing warnings, security alerts, and notifications"
            right={
              <Link
                to="/notifications"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
              >
                Notifications <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {(!adminSummary || adminSummary.org_warnings.length === 0) && data.recent_notifications.length === 0 ? (
            <p className="py-4 text-xs text-[#16A34A]">No active organization alerts detected.</p>
          ) : (
            <div className="space-y-2">
              {adminSummary?.org_warnings.map((w, idx) => (
                <div
                  key={`${w.branch_code}-${idx}`}
                  className="flex items-start justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-[#172B4D]">
                      {w.branch_name} ({w.branch_code})
                    </div>
                    <div className="mt-0.5 text-slate-600">{w.message}</div>
                  </div>
                  <Badge tone={w.severity === 'critical' ? 'red' : 'amber'}>{w.severity}</Badge>
                </div>
              ))}
              {data.recent_notifications.slice(0, 3).map((n) => (
                <div
                  key={n.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-[#F4F7FB] p-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[#172B4D]">{n.title}</div>
                    <div className="mt-0.5 truncate text-slate-600">{n.message}</div>
                  </div>
                  <Badge tone={n.severity === 'critical' ? 'red' : n.severity === 'warning' ? 'amber' : 'neutral'}>
                    {n.severity}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        {adminSummary && (
          <Card className="p-5">
            <SectionHeader
              title="Security & Audit Supervision"
              description={`Failed logins (24h): ${adminSummary.failed_logins_24h} • Scheduler: ${adminSummary.scheduler.running ? 'RUNNING' : 'STOPPED'}`}
              right={
                <div className="flex items-center gap-3 text-xs font-semibold">
                  <Link to="/system-health" className="text-[#1D4ED8] hover:underline">
                    Health
                  </Link>
                  <Link
                    to="/administration"
                    className="inline-flex items-center gap-1 text-[#1D4ED8] hover:underline"
                  >
                    Audit Logs <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              }
            />
            <div className="divide-y divide-[#E2E8F0] text-xs">
              {adminSummary.recent_audit_logs.slice(0, 5).map((log) => (
                <div key={log.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <span className="font-mono font-semibold text-[#172B4D]">{log.action}</span>
                    <div className="truncate text-[11px] text-slate-500">
                      {log.actor_email || 'system'} • {log.entity_type}
                      {log.entity_id ? ` #${log.entity_id}` : ''}
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] text-slate-500">
                    {new Date(log.created_at).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      <RecentInteractionsCard
        calls={recentCalls}
        showBranch
        title="Recent Saved Interactions Across Branches"
        description="Read-only audit of recent saved customer interactions and transcripts"
      />
    </div>
  );
}
