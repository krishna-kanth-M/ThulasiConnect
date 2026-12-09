import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardList,
  Clock,
  PhoneCall,
  ShieldCheck,
  Users,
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Owner Organization Dashboard"
        subtitle="Saved multi-branch interactions, branch comparison, staff overview, and platform governance (read-only live access)"
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <PeriodSelector days={days} onChange={onDaysChange} />
            <Link to="/branches">
              <Button variant="outline" size="sm">
                Branches
              </Button>
            </Link>
            <Link to="/reports">
              <Button variant="secondary" size="sm">
                Reports & Exports
              </Button>
            </Link>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard
          label={`Saved Interactions (${days}d)`}
          value={kpis.telephone_calls_period}
          sublabel={`${kpis.calls_today} saved today`}
          icon={<PhoneCall className="h-4 w-4" />}
          tone="accent"
        />
        <StatCard
          label="Registration Coverage"
          value={`${kpis.registration_rate_pct ?? 100}%`}
          sublabel={`${kpis.registered_calls} linked interactions`}
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="success"
        />
        <StatCard
          label="Pending Requests"
          value={kpis.pending_requests}
          sublabel={`${kpis.resolved_requests} resolved • ${kpis.overdue_requests} overdue`}
          icon={<ClipboardList className="h-4 w-4" />}
          tone={kpis.overdue_requests > 0 ? 'warning' : 'default'}
        />
        <StatCard
          label="Follow-ups Due"
          value={kpis.upcoming_followups + kpis.overdue_followups}
          sublabel={`${kpis.overdue_followups} overdue callbacks`}
          icon={<Clock className="h-4 w-4" />}
          tone={kpis.overdue_followups > 0 ? 'warning' : 'default'}
        />
        <StatCard
          label="Open Escalations"
          value={kpis.open_escalations}
          sublabel={`Across ${data.branch_comparison.length} active branches`}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={kpis.open_escalations > 0 ? 'danger' : 'default'}
        />
      </div>

      {/* Branch Comparison Table & 7-Day Trend */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <SectionHeader
            title="Branch Comparison Summary"
            description="Saved interactions, request completion, follow-ups, and escalations per branch"
            right={
              <Link
                to="/branches"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#2F6BBA] hover:underline"
              >
                Manage Branches <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {data.branch_comparison.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#667085]">No branch metrics available.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E4E9F0] text-[11px] uppercase tracking-wider text-[#667085]">
                    <th className="py-2 pr-3">Branch</th>
                    <th className="py-2 px-3">Saved Calls</th>
                    <th className="py-2 px-3">Registered</th>
                    <th className="py-2 px-3">Pending Req.</th>
                    <th className="py-2 px-3">Resolved Req.</th>
                    <th className="py-2 px-3">Overdue F/U</th>
                    <th className="py-2 pl-3">Escalations</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E9F0]">
                  {data.branch_comparison.map((b) => (
                    <tr key={b.branch_id} className="hover:bg-[#F6F8FB]">
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-[#172B4D]">{b.branch_name}</div>
                        <div className="text-[11px] text-[#667085]">{b.city}</div>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[#172B4D]">
                        {b.verified_telephony_calls + b.manual_telephone_calls}
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge tone={(b.registration_rate_pct ?? 100) >= 85 ? 'green' : 'amber'}>
                          {b.registration_rate_pct ?? 100}%
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-[#172B4D]">{b.pending_requests}</td>
                      <td className="py-2.5 px-3 font-medium text-[#16845B]">{b.resolved_requests}</td>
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
        />
      </div>

      {/* Employee Overview & Open Escalations */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <SectionHeader
            title="Employee & Branch Overview"
            description="Staff workload and request resolution across branches"
            right={
              <Link
                to="/employees"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#2F6BBA] hover:underline"
              >
                Full Staff View <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {staffList.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#667085]">No staff metrics recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E4E9F0] text-[11px] uppercase tracking-wider text-[#667085]">
                    <th className="py-2 pr-3">Employee</th>
                    <th className="py-2 px-3">Branch</th>
                    <th className="py-2 px-3">Calls</th>
                    <th className="py-2 px-3">Resolved</th>
                    <th className="py-2 pl-3">Pending</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E9F0]">
                  {staffList.slice(0, 8).map((emp) => (
                    <tr key={emp.employee_id} className="hover:bg-[#F6F8FB]">
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-[#172B4D]">{emp.full_name}</div>
                        <div className="text-[11px] text-[#667085]">{emp.designation}</div>
                      </td>
                      <td className="py-2.5 px-3 text-[#667085]">{emp.branch_name || 'Unassigned'}</td>
                      <td className="py-2.5 px-3 font-medium text-[#172B4D]">{emp.calls_registered}</td>
                      <td className="py-2.5 px-3 font-medium text-[#16845B]">{emp.requests_resolved}</td>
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
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#2F6BBA] hover:underline"
              >
                All Escalations <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {openEscalations.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#667085]">All branches are clear of open escalations.</p>
          ) : (
            <div className="divide-y divide-[#E4E9F0]">
              {openEscalations.slice(0, 6).map((esc) => (
                <div key={esc.id} className="flex items-start justify-between gap-3 py-3">
                  <div>
                    <div className="text-sm font-semibold text-[#172B4D]">
                      {esc.branch_name || `Branch #${esc.branch_id}`} —{' '}
                      {esc.follow_up_title || 'Overdue Follow-up'}
                    </div>
                    <div className="mt-0.5 text-xs text-[#667085]">{esc.reason}</div>
                  </div>
                  <Badge tone="red">Level {esc.escalation_level}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Recent Saved Interactions Across All Branches */}
      <RecentInteractionsCard
        calls={recentCalls}
        showBranch
        title="Recent Saved Interactions Across Branches"
        description="Read-only audit of recent saved customer interactions and transcripts"
      />

      {/* Platform Administration & System Health Summary (Owner Supervisory Governance) */}
      {adminSummary && (
        <div className="space-y-6 border-t border-[#E4E9F0] pt-6">
          <SectionHeader
            title="Administration & System Supervision"
            description="User accounts, database & scheduler status, staffing warnings, and recent audit activity"
            right={
              <div className="flex items-center gap-2">
                <Link to="/administration">
                  <Button variant="outline" size="sm">
                    Administration
                  </Button>
                </Link>
                <Link to="/system-health">
                  <Button variant="secondary" size="sm">
                    System Health
                  </Button>
                </Link>
              </div>
            }
          />

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Active Staff Users"
              value={`${adminSummary.users_active} / ${adminSummary.users_total}`}
              sublabel={`${adminSummary.users_inactive} inactive accounts`}
              icon={<Users className="h-4 w-4" />}
              tone="accent"
            />
            <StatCard
              label="Active Branches"
              value={adminSummary.branches_total}
              sublabel="Multi-branch network"
              icon={<Building2 className="h-4 w-4" />}
              tone="default"
            />
            <StatCard
              label="Database & Scheduler"
              value={adminSummary.database_healthy ? 'Healthy' : 'Degraded'}
              sublabel={`Escalation worker: ${adminSummary.scheduler.running ? 'RUNNING' : 'STOPPED'}`}
              icon={<Activity className="h-4 w-4" />}
              tone={adminSummary.database_healthy && adminSummary.scheduler.running ? 'success' : 'danger'}
            />
            <StatCard
              label="Failed Logins (24h)"
              value={adminSummary.failed_logins_24h}
              sublabel="Security monitoring"
              icon={<ShieldCheck className="h-4 w-4" />}
              tone={adminSummary.failed_logins_24h >= 5 ? 'warning' : 'default'}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="p-5">
              <SectionHeader
                title="Branch Staffing & Integrity Warnings"
                description="Proactive checks across branch assignments"
              />
              {adminSummary.org_warnings.length === 0 ? (
                <p className="py-4 text-xs text-[#16845B]">No active organization warnings detected.</p>
              ) : (
                <div className="space-y-2.5">
                  {adminSummary.org_warnings.map((w, idx) => (
                    <div
                      key={`${w.branch_code}-${idx}`}
                      className="flex items-start justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-[#172B4D]">
                          {w.branch_name} ({w.branch_code})
                        </div>
                        <div className="mt-0.5 text-[#667085]">{w.message}</div>
                      </div>
                      <Badge tone={w.severity === 'critical' ? 'red' : 'amber'}>{w.severity}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="p-5">
              <SectionHeader
                title="Recent Security & Audit Events"
                description="Latest recorded system actions"
                right={
                  <Link
                    to="/administration"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#2F6BBA] hover:underline"
                  >
                    Audit Logs <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                }
              />
              <div className="divide-y divide-[#E4E9F0] text-xs">
                {adminSummary.recent_audit_logs.slice(0, 6).map((log) => (
                  <div key={log.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-[#172B4D]">{log.action}</span>
                      <div className="truncate text-[11px] text-[#667085]">
                        {log.actor_email || 'system'} • {log.entity_type}
                        {log.entity_id ? ` #${log.entity_id}` : ''}
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] text-[#667085]">
                      {new Date(log.created_at).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
