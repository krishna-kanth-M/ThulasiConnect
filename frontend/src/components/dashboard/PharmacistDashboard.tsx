import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  Headphones,
  PhoneCall,
} from 'lucide-react';
import type { CallOut, DashboardOverview, FollowUpOut, MedicineRequestOut, UserSummary } from '../../types/api';
import { Badge, Button, Card, PageHeader, StatCard } from '../ui';
import { PeriodSelector, RecentInteractionsCard, SectionHeader } from './DashboardShared';

export function PharmacistDashboard({
  user,
  data,
  days,
  onDaysChange,
  myFollowups,
  myRequests,
  recentCalls,
}: {
  user: UserSummary | null;
  data: DashboardOverview;
  days: number;
  onDaysChange: (days: number) => void;
  myFollowups: FollowUpOut[];
  myRequests: MedicineRequestOut[];
  recentCalls: CallOut[];
}) {
  const kpis = data.kpis;
  const completedCount = data.personal_performance?.requests_resolved ?? kpis.resolved_requests;
  const followupsDueCount = kpis.upcoming_followups + kpis.overdue_followups;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pharmacist Operational Dashboard"
        subtitle={`${user?.branch_name || 'Assigned Branch'} • Active medicine enquiries, callbacks, and saved interactions`}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <PeriodSelector days={days} onChange={onDaysChange} />
            <Link to="/live-call">
              <Button size="sm">
                <Headphones className="h-4 w-4" />
                Open Live Call Desk
              </Button>
            </Link>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Today's Interactions"
          value={kpis.calls_today}
          sublabel={`${kpis.registered_calls} registered in last ${days}d`}
          icon={<PhoneCall className="h-4 w-4" />}
          tone="accent"
        />
        <StatCard
          label="Completed Requests"
          value={completedCount}
          sublabel={`${kpis.resolved_requests} branch requests resolved`}
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="success"
        />
        <StatCard
          label="Pending Medicine Requests"
          value={kpis.pending_requests}
          sublabel={`${kpis.overdue_requests} overdue follow-through`}
          icon={<ClipboardList className="h-4 w-4" />}
          tone={kpis.overdue_requests > 0 ? 'warning' : 'default'}
        />
        <StatCard
          label="Follow-ups Due"
          value={followupsDueCount}
          sublabel={`${kpis.overdue_followups} overdue callbacks`}
          icon={<Clock className="h-4 w-4" />}
          tone={kpis.overdue_followups > 0 ? 'danger' : 'default'}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <SectionHeader
            title="Follow-ups Due & Callbacks"
            description="Pending and overdue customer callbacks in your queue"
            right={
              <Link
                to="/followups"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#2F6BBA] hover:underline"
              >
                Manage All <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {myFollowups.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#667085]">No pending callbacks right now.</p>
          ) : (
            <div className="divide-y divide-[#E4E9F0]">
              {myFollowups.map((f) => (
                <div key={f.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[#172B4D]">{f.title}</div>
                    <div className="text-xs text-[#667085]">
                      {f.customer_name || 'Walk-in / Call Customer'} • Due {new Date(f.due_at).toLocaleString()}
                    </div>
                  </div>
                  <Badge tone={f.is_overdue ? 'red' : f.priority === 'urgent' ? 'amber' : 'blue'}>
                    {f.is_overdue ? 'OVERDUE' : f.priority.toUpperCase()}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <SectionHeader
            title="Pending Medicine Requests"
            description="Active stock checks, supplier orders, and ready notifications"
            right={
              <Link
                to="/requests"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#2F6BBA] hover:underline"
              >
                All Requests <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {myRequests.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#667085]">No open medicine requests in queue.</p>
          ) : (
            <div className="divide-y divide-[#E4E9F0]">
              {myRequests.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[#172B4D]">
                      {r.customer_name || r.request_reference} —{' '}
                      {r.items.map((i) => i.medicine_name).join(', ') || 'Medicine enquiry'}
                    </div>
                    <div className="text-xs text-[#667085]">
                      {r.request_reference} • {r.customer_phone || 'No phone recorded'}
                    </div>
                  </div>
                  <Badge tone={r.status === 'ready_to_notify' ? 'green' : r.priority === 'urgent' ? 'red' : 'amber'}>
                    {r.status.replace(/_/g, ' ')}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <RecentInteractionsCard
        calls={recentCalls}
        title="Recent Saved Interactions"
        description="Your recent branch interactions and saved transcript records"
      />

      {data.personal_performance && (
        <Card className="p-5">
          <SectionHeader
            title="Your Activity Summary"
            description={`Last ${days} days in ${user?.branch_name || 'your branch'}`}
          />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-[#E4E9F0] bg-[#F6F8FB] p-3.5">
              <div className="text-xs text-[#667085]">Interactions Registered</div>
              <div className="mt-1 text-xl font-bold text-[#172B4D]">
                {data.personal_performance.calls_registered}
              </div>
            </div>
            <div className="rounded-lg border border-[#E4E9F0] bg-[#F6F8FB] p-3.5">
              <div className="text-xs text-[#667085]">Requests Created</div>
              <div className="mt-1 text-xl font-bold text-[#172B4D]">
                {data.personal_performance.requests_created}
              </div>
            </div>
            <div className="rounded-lg border border-[#E4E9F0] bg-[#F6F8FB] p-3.5">
              <div className="text-xs text-[#667085]">Requests Resolved</div>
              <div className="mt-1 text-xl font-bold text-[#16845B]">
                {data.personal_performance.requests_resolved}
              </div>
            </div>
            <div className="rounded-lg border border-[#E4E9F0] bg-[#F6F8FB] p-3.5">
              <div className="text-xs text-[#667085]">Open Workload</div>
              <div className="mt-1 text-xl font-bold text-[#172B4D]">
                {data.personal_performance.pending_workload}
              </div>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
