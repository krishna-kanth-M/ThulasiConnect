import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, FileText, PhoneCall } from 'lucide-react';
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
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="text-base font-bold text-[#17365D]">{title}</h2>
        {description && <p className="text-xs text-[#667085]">{description}</p>}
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
    <div className="inline-flex rounded-lg border border-[#E4E9F0] bg-white p-1 text-xs font-medium">
      {[7, 14, 30].map((d) => (
        <button
          key={d}
          type="button"
          onClick={() => onChange(d)}
          className={`rounded-md px-3 py-1 cursor-pointer ${
            days === d ? 'bg-[#17365D] text-white' : 'text-[#667085] hover:text-[#172B4D]'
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
}: {
  trend: Array<{ date: string; telephone_calls: number; microphone_tests: number; missed_calls: number }>;
  title: string;
  description: string;
}) {
  const maxTrend = Math.max(...trend.map((d) => d.telephone_calls + d.microphone_tests), 1);

  return (
    <Card className="p-5">
      <SectionHeader title={title} description={description} />
      {trend.length === 0 ? (
        <p className="py-6 text-center text-xs text-[#667085]">No interaction history in the selected window.</p>
      ) : (
        <div className="grid grid-cols-7 gap-2 pt-2">
          {trend.map((day) => {
            const total = day.telephone_calls;
            const pct = Math.max(8, Math.round((total / maxTrend) * 100));
            return (
              <div key={day.date} className="flex flex-col items-center gap-1.5">
                <div className="flex h-24 w-full items-end justify-center rounded-lg bg-[#F6F8FB] p-1">
                  <div
                    className="w-full rounded-sm bg-[#2F6BBA]"
                    style={{ height: `${total === 0 ? 4 : pct}%` }}
                    title={`${day.date}: ${total} saved interactions`}
                  />
                </div>
                <span className="text-[11px] font-bold text-[#172B4D]">{total}</span>
                <span className="text-[10px] text-[#667085]">{day.date.slice(5)}</span>
              </div>
            );
          })}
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
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#2F6BBA] hover:underline"
          >
            View All Calls <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        }
      />
      {calls.length === 0 ? (
        <p className="py-6 text-center text-xs text-[#667085]">No saved interaction records found yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E4E9F0] text-[11px] uppercase tracking-wider text-[#667085]">
                <th className="py-2 pr-3">Reference / Customer</th>
                {showBranch && <th className="py-2 px-3">Branch</th>}
                <th className="py-2 px-3">Staff</th>
                <th className="py-2 px-3">Outcome & Transcript</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 pl-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E9F0]">
              {calls.map((c) => (
                <tr key={c.id} className="hover:bg-[#F6F8FB]">
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-[#172B4D]">
                      {c.customer_name || c.customer_phone || c.call_reference}
                    </div>
                    <div className="text-[11px] text-[#667085]">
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
                        <PhoneCall className="h-3 w-3 text-[#2F6BBA]" />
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
                    <Badge tone={c.registration_status === 'registered' ? 'green' : 'amber'}>
                      {c.registration_status}
                    </Badge>
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    <Link
                      to={`/calls/${c.id}`}
                      className="font-semibold text-[#2F6BBA] hover:underline"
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
