import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ClipboardList,
  Clock,
  Headphones,
  PhoneCall,
  PhoneMissed,
} from 'lucide-react';
import type { CallOut, DashboardOverview, FollowUpOut, MedicineRequestOut, UserSummary } from '../../types/api';
import { Badge, Button, Card, PageHeader, StatCard } from '../ui';
import { AlertsPanelCard, PeriodSelector, RecentInteractionsCard, SectionHeader } from './DashboardShared';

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
  const followupsDueCount = kpis.upcoming_followups + kpis.overdue_followups;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Pharmacist Operational Dashboard"
        subtitle={`${user?.branch_name || 'Assigned Branch'} • Active medicine inquiries, callbacks, and saved interactions`}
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
          label="Missed Calls"
          value={kpis.missed_calls}
          sublabel={`${kpis.unregistered_calls} unregistered follow-through`}
          icon={<PhoneMissed className="h-4 w-4" />}
          tone={kpis.missed_calls > 0 ? 'danger' : 'default'}
        />
        <StatCard
          label="Pending Medicine Requests"
          value={kpis.pending_requests}
          sublabel={`${kpis.resolved_requests} completed • ${kpis.overdue_requests} overdue`}
          icon={<ClipboardList className="h-4 w-4" />}
          tone={kpis.overdue_requests > 0 ? 'danger' : kpis.pending_requests > 0 ? 'warning' : 'default'}
        />
        <StatCard
          label="Follow-ups Due Today"
          value={followupsDueCount}
          sublabel={`${kpis.overdue_followups} overdue callbacks`}
          icon={<Clock className="h-4 w-4" />}
          tone="purple"
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card tone="lavender" className="p-5">
          <SectionHeader
            title="Follow-ups Due & Callbacks"
            description="Pending and overdue customer callbacks in your queue"
            right={
              <Link
                to="/followups"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
              >
                Manage All <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {myFollowups.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">No pending callbacks right now.</p>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {myFollowups.map((f) => (
                <div key={f.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[#172B4D]">{f.title}</div>
                    <div className="text-xs text-slate-600">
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
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
              >
                All Requests <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {myRequests.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">No open medicine requests in queue.</p>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {myRequests.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[#172B4D]">
                      {r.customer_name || r.request_reference} —{' '}
                      {r.items.map((i) => i.medicine_name).join(', ') || 'Medicine enquiry'}
                    </div>
                    <div className="text-xs text-slate-600">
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

      <AlertsPanelCard
        notifications={data.recent_notifications}
        title="Important Alerts"
        description="Callback reminders, urgent requests, and branch notices"
      />

      <RecentInteractionsCard
        calls={recentCalls}
        title="Recent Saved Interactions"
        description="Your recent branch interactions and saved transcript records"
      />
    </div>
  );
}
