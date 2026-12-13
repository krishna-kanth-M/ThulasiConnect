import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  ClipboardList,
  PhoneCall,
  PhoneMissed,
} from 'lucide-react';
import type { CallOut, DashboardOverview, EscalationOut, UserSummary } from '../../types/api';
import { Badge, Button, Card, PageHeader, StatCard } from '../ui';
import {
  ActivityTrendCard,
  AlertsPanelCard,
  PeriodSelector,
  RecentInteractionsCard,
  SectionHeader,
} from './DashboardShared';

export function BranchManagerDashboard({
  user,
  data,
  days,
  onDaysChange,
  openEscalations,
  recentCalls,
}: {
  user: UserSummary | null;
  data: DashboardOverview;
  days: number;
  onDaysChange: (days: number) => void;
  openEscalations: EscalationOut[];
  recentCalls: CallOut[];
}) {
  const kpis = data.kpis;
  const urgentAlertsTotal = kpis.overdue_followups + kpis.open_escalations;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Branch Supervision Dashboard"
        subtitle={`${user?.branch_name || 'Assigned Branch'} • Branch interaction summary, pharmacist workload, and escalations`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <PeriodSelector days={days} onChange={onDaysChange} />
            <Link to="/branches">
              <Button variant="outline" size="sm">
                Branch Details
              </Button>
            </Link>
            <Link to="/reports">
              <Button variant="outline" size="sm">
                Branch Reports
              </Button>
            </Link>
            <Link to="/followups">
              <Button variant="secondary" size="sm">
                Manage Escalations
              </Button>
            </Link>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Branch Interactions Today"
          value={kpis.calls_today}
          sublabel={`${kpis.telephone_calls_period} saved in ${days}d • ${kpis.registration_rate_pct ?? 100}% registered`}
          icon={<PhoneCall className="h-4 w-4" />}
          tone="accent"
        />
        <StatCard
          label="Missed Calls"
          value={kpis.missed_calls}
          sublabel={`${kpis.unregistered_calls} unregistered calls in window`}
          icon={<PhoneMissed className="h-4 w-4" />}
          tone={kpis.missed_calls > 0 ? 'danger' : 'default'}
        />
        <StatCard
          label="Pending Requests"
          value={kpis.pending_requests}
          sublabel={`${kpis.resolved_requests} completed • ${kpis.overdue_requests} overdue`}
          icon={<ClipboardList className="h-4 w-4" />}
          tone={kpis.overdue_requests > 0 ? 'danger' : kpis.pending_requests > 0 ? 'warning' : 'success'}
        />
        <StatCard
          label="Overdue & Escalations"
          value={urgentAlertsTotal}
          sublabel={`${kpis.overdue_followups} overdue follow-ups • ${kpis.open_escalations} open escalations`}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={urgentAlertsTotal > 0 ? 'danger' : 'success'}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <SectionHeader
            title="Pharmacist Activity & Workload"
            description="Staff execution inside your assigned branch"
            right={
              <Link
                to="/employees"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
              >
                Staff Performance <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {data.employee_comparison.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">No staff activity recorded in this period.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2 pr-3">Pharmacist / Staff</th>
                    <th className="py-2 px-3">Registered Calls</th>
                    <th className="py-2 px-3">Created</th>
                    <th className="py-2 px-3">Resolved</th>
                    <th className="py-2 px-3">Pending</th>
                    <th className="py-2 pl-3">Overdue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {data.employee_comparison.map((emp) => (
                    <tr key={emp.employee_id} className="hover:bg-[#F4F7FB]">
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-[#172B4D]">{emp.full_name}</div>
                        <div className="text-[11px] text-slate-500">{emp.designation}</div>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-[#172B4D]">{emp.calls_registered}</td>
                      <td className="py-2.5 px-3 text-[#172B4D]">{emp.requests_created}</td>
                      <td className="py-2.5 px-3 font-medium text-[#16A34A]">{emp.requests_resolved}</td>
                      <td className="py-2.5 px-3">
                        <Badge tone={emp.pending_workload > 4 ? 'amber' : 'neutral'}>{emp.pending_workload}</Badge>
                      </td>
                      <td className="py-2.5 pl-3">
                        <Badge tone={emp.overdue_followups > 0 ? 'red' : 'green'}>{emp.overdue_followups}</Badge>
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
          title="Branch Performance (7d)"
          description="Daily saved interactions in your branch"
          footer={
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600">Registration completeness</span>
              <Badge tone={(kpis.registration_rate_pct ?? 100) >= 85 ? 'green' : 'amber'}>
                {kpis.registration_rate_pct ?? 100}%
              </Badge>
            </div>
          }
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <SectionHeader
            title="Open Branch Escalations"
            description="Overdue follow-ups awaiting manager resolution or reassignment"
            right={
              <Link
                to="/followups"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
              >
                Open Queue <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {openEscalations.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">No open escalations in your branch.</p>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {openEscalations.map((esc) => (
                <div key={esc.id} className="flex items-start justify-between gap-3 py-2.5">
                  <div>
                    <div className="text-sm font-semibold text-[#172B4D]">
                      {esc.follow_up_title || 'Overdue Customer Follow-up'}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-600">{esc.reason}</div>
                  </div>
                  <Badge tone="red">Level {esc.escalation_level}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <AlertsPanelCard
          notifications={data.recent_notifications}
          title="Branch Alerts & Reminders"
          description="Recent system and escalation notifications"
        />
      </div>

      <RecentInteractionsCard
        calls={recentCalls}
        title="Recent Branch Interactions"
        description="Saved interactions and transcripts logged by your branch staff"
      />
    </div>
  );
}
