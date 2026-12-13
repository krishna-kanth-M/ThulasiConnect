import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bell, FileText, PhoneCall } from 'lucide-react';
import type { CallOut } from '../../types/api';
import { Badge, Card } from '../ui';

export function SectionHeader({
  title,
  description,
  right,
}: {
  title: string;
  description?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="text-base font-bold text-[#172B4D]">{title}</h2>
        {description && <p className="text-xs text-slate-600">{description}</p>}
      </div>
      {right}
    </div>
  );
}

export function PeriodSelector({
  days,
  onChange,
}: {
  days: number;
  onChange: (days: number) => void;
}) {
  return (
    <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-white p-1 text-xs font-medium">
      {[7, 14, 30].map((d) => (
        <button
          key={d}
          type="button"
          onClick={() => onChange(d)}
          className={`rounded-md px-3 py-1 cursor-pointer transition-colors ${
            days === d ? 'bg-[#172B4D] text-white' : 'text-slate-600 hover:text-[#172B4D]'
          }`}
        >
          {d}d
        </button>
      ))}
    </div>
  );
}

export function ActivityTrendCard({
  trend,
  title,
  description,
  footer,
}: {
  trend: Array<{ date: string; telephone_calls: number; microphone_tests: number; missed_calls: number }>;
  title: string;
  description: string;
  footer?: React.ReactNode;
}) {
  const maxTrend = Math.max(...trend.map((d) => d.telephone_calls + d.microphone_tests), 1);

  return (
    <Card className="flex flex-col justify-between p-5">
      <div>
        <SectionHeader title={title} description={description} />
        {trend.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">No interaction history in the selected window.</p>
        ) : (
          <div className="grid grid-cols-7 gap-2 pt-2">
            {trend.map((day) => {
              const total = day.telephone_calls;
              const pct = Math.max(8, Math.round((total / maxTrend) * 100));
              return (
                <div key={day.date} className="flex flex-col items-center gap-1.5">
                  <div className="flex h-24 w-full items-end justify-center rounded-lg bg-[#F4F7FB] p-1">
                    <div
                      className="w-full rounded-sm bg-[#3B82F6]"
                      style={{ height: `${total === 0 ? 4 : pct}%` }}
                      title={`${day.date}: ${total} saved interactions`}
                    />
                  </div>
                  <span className="text-[11px] font-bold text-[#172B4D]">{total}</span>
                  <span className="text-[10px] text-slate-500">{day.date.slice(5)}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {footer && <div className="mt-4 border-t border-[#E2E8F0] pt-3">{footer}</div>}
    </Card>
  );
}

export function AlertsPanelCard({
  notifications,
  title = 'Important Alerts',
  description = 'Operational reminders and escalation alerts',
}: {
  notifications: Array<{
    id: number;
    category: string;
    severity: string;
    title: string;
    message: string;
    created_at: string;
  }>;
  title?: string;
  description?: string;
}) {
  return (
    <Card className="p-5">
      <SectionHeader
        title={title}
        description={description}
        right={
          <Link
            to="/notifications"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
          >
            All Alerts <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        }
      />
      {notifications.length === 0 ? (
        <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
          <Bell className="h-4 w-4 text-slate-400" />
          <span>No active alerts right now.</span>
        </div>
      ) : (
        <div className="divide-y divide-[#E2E8F0]">
          {notifications.slice(0, 4).map((n) => (
            <div key={n.id} className="flex items-start justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-[#172B4D]">{n.title}</div>
                <div className="mt-0.5 truncate text-xs text-slate-600">{n.message}</div>
              </div>
              <Badge tone={n.severity === 'critical' ? 'red' : n.severity === 'warning' ? 'amber' : 'neutral'}>
                {n.severity}
              </Badge>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function RecentInteractionsCard({
  calls,
  title = 'Recent Saved Interactions',
  description = 'Saved interaction records and transcript availability (no raw audio stored)',
  showBranch = false,
}: {
  calls: CallOut[];
  title?: string;
  description?: string;
  showBranch?: boolean;
}) {
  return (
    <Card className="p-5">
      <SectionHeader
        title={title}
        description={description}
        right={
          <Link
            to="/calls"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
          >
            View All Calls <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        }
      />
      {calls.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-500">No saved interaction records found yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-2 pr-3">Reference / Customer</th>
                {showBranch && <th className="py-2 px-3">Branch</th>}
                <th className="py-2 px-3">Staff</th>
                <th className="py-2 px-3">Outcome & Transcript</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 pl-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {calls.map((c) => (
                <tr key={c.id} className="hover:bg-[#F4F7FB]">
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-[#172B4D]">
                      {c.customer_name || c.customer_phone || c.call_reference}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {c.call_reference} • {new Date(c.started_at).toLocaleString()}
                    </div>
                  </td>
                  {showBranch && (
                    <td className="py-2.5 px-3 text-[#172B4D]">
                      {c.branch_name || `Branch #${c.branch_id}`}
                    </td>
                  )}
                  <td className="py-2.5 px-3 text-[#172B4D]">{c.employee_name || 'Unassigned'}</td>
                  <td className="py-2.5 px-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 text-[#172B4D]">
                        <PhoneCall className="h-3 w-3 text-[#1D4ED8]" />
                        {c.outcome_label || 'Logged Interaction'}
                      </span>
                      {c.has_transcript && (
                        <Badge tone="blue">
                          <FileText className="h-3 w-3" /> Transcript
                        </Badge>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <Badge
                      tone={
                        c.registration_status === 'registered' || c.registration_status === 'completed'
                          ? 'green'
                          : c.registration_status === 'missed'
                            ? 'red'
                            : 'amber'
                      }
                    >
                      {c.registration_status}
                    </Badge>
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    <Link
                      to={`/calls/${c.id}`}
                      className="font-semibold text-[#1D4ED8] hover:underline"
                    >
                      Open
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
