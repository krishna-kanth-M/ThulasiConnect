import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Edit2,
  Plus,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { clsx } from 'clsx';
import { apiRequest, ApiError } from '../services/api';
import { useAuth } from '../features/authentication/AuthContext';
import type { EmployeeOut, EscalationOut, FollowUpOut } from '../types/api';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  inputClass,
  LoadingState,
  Modal,
  PageHeader,
  useToast,
} from '../components/ui';

type FollowUpTab = 'due_today' | 'upcoming' | 'overdue' | 'escalated' | 'completed';

export function FollowUpsPage() {
  const { hasPermission } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<FollowUpTab>('due_today');
  const [createOpen, setCreateOpen] = useState(false);
  const [completing, setCompleting] = useState<FollowUpOut | null>(null);
  const [completionNotes, setCompletionNotes] = useState('');

  // Reassign / Edit Follow-Up Modal (Branch Managers)
  const [reassigning, setReassigning] = useState<FollowUpOut | null>(null);
  const [reassignEmployeeId, setReassignEmployeeId] = useState('');
  const [reassignDueAt, setReassignDueAt] = useState('');
  const [reassignPriority, setReassignPriority] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');

  // Resolve Escalation Modal (with custom notes)
  const [resolvingEsc, setResolvingEsc] = useState<EscalationOut | null>(null);
  const [escResolutionNotes, setEscResolutionNotes] = useState('');

  // Create form
  const [title, setTitle] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const [assigneeId, setAssigneeId] = useState('');
  const [notes, setNotes] = useState('');
  const [evaluating, setEvaluating] = useState(false);
  const [saving, setSaving] = useState(false);

  const canUpdateFollowups = hasPermission('followups:update_own', 'followups:update_branch');
  const canReassignFollowups = hasPermission('followups:update_branch');
  const canViewEscalations = hasPermission('escalations:read_branch', 'escalations:read_org');
  const canManageEscalations = hasPermission('escalations:manage_branch', 'escalations:manage_org');
  const canEvaluateEscalations = canManageEscalations || hasPermission('admin:settings');

  const { data: followups, isLoading: fuLoading, error: fuError, refetch } = useQuery({
    queryKey: ['followups'],
    queryFn: () => apiRequest<FollowUpOut[]>('/api/followups'),
  });

  const { data: escalations, isLoading: escLoading } = useQuery({
    queryKey: ['escalations'],
    queryFn: () => apiRequest<EscalationOut[]>('/api/escalations'),
    enabled: canViewEscalations,
  });

  const { data: employees } = useQuery({
    queryKey: ['employees'],
    queryFn: () => apiRequest<EmployeeOut[]>('/api/employees'),
    staleTime: 300_000,
  });

  // Segregate follow-ups into tabs based on real timestamps
  const tabCounts = useMemo(() => {
    if (!followups) {
      return { due_today: 0, upcoming: 0, overdue: 0, escalated: 0, completed: 0 };
    }
    const now = new Date();
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    let dueToday = 0;
    let upcoming = 0;
    let overdue = 0;
    let completed = 0;

    for (const f of followups) {
      if (f.status === 'completed') {
        completed++;
      } else {
        const dueDate = new Date(f.due_at);
        if (dueDate < now) {
          overdue++;
        } else if (dueDate <= todayEnd) {
          dueToday++;
        } else {
          upcoming++;
        }
      }
    }

    const openEscs = (escalations || []).filter((e) => e.status !== 'resolved').length;

    return {
      due_today: dueToday,
      upcoming,
      overdue,
      escalated: openEscs,
      completed,
    };
  }, [followups, escalations]);

  // Filtered dataset for the active tab
  const displayedFollowUps = useMemo(() => {
    if (!followups) return [];
    const now = new Date();
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);

    if (activeTab === 'completed') {
      return followups.filter((f) => f.status === 'completed');
    }
    if (activeTab === 'overdue') {
      return followups.filter((f) => f.status !== 'completed' && new Date(f.due_at) < now);
    }
    if (activeTab === 'due_today') {
      return followups.filter(
        (f) => f.status !== 'completed' && new Date(f.due_at) >= now && new Date(f.due_at) <= todayEnd,
      );
    }
    if (activeTab === 'upcoming') {
      return followups.filter((f) => f.status !== 'completed' && new Date(f.due_at) > todayEnd);
    }
    return [];
  }, [followups, activeTab]);

  const handleEvaluateEscalations = async () => {
    setEvaluating(true);
    try {
      const res = await apiRequest<{
        evaluated_overdue: number;
        reminders_created: number;
        escalations_created: number;
      }>('/api/followups/evaluate-escalations', { method: 'POST' });
      notify(
        `Evaluated ${res.evaluated_overdue} overdue items: ${res.reminders_created} reminder(s), ${res.escalations_created} escalation(s).`,
        'info',
      );
      await queryClient.invalidateQueries({ queryKey: ['followups'] });
      await queryClient.invalidateQueries({ queryKey: ['escalations'] });
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : 'Escalation check failed.', 'error');
    } finally {
      setEvaluating(false);
    }
  };

  const handleCreateFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/followups', {
        method: 'POST',
        body: {
          title: title.trim(),
          due_at: new Date(dueAt).toISOString(),
          priority,
          assigned_employee_id: assigneeId ? Number(assigneeId) : undefined,
          notes: notes.trim() || undefined,
        },
      });
      notify('Follow-up scheduled.');
      setCreateOpen(false);
      setTitle('');
      setDueAt('');
      setNotes('');
      await queryClient.invalidateQueries({ queryKey: ['followups'] });
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : 'Failed to schedule follow-up.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCompleteFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completing) return;
    setSaving(true);
    try {
      await apiRequest(`/api/followups/${completing.id}`, {
        method: 'PATCH',
        body: { status: 'completed', completion_notes: completionNotes.trim() || 'Completed.' },
      });
      notify('Follow-up marked completed.');
      setCompleting(null);
      setCompletionNotes('');
      await queryClient.invalidateQueries({ queryKey: ['followups'] });
      await queryClient.invalidateQueries({ queryKey: ['escalations'] });
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : 'Update failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReassignFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reassigning) return;
    setSaving(true);
    try {
      await apiRequest(`/api/followups/${reassigning.id}`, {
        method: 'PATCH',
        body: {
          assigned_employee_id: reassignEmployeeId ? Number(reassignEmployeeId) : undefined,
          due_at: reassignDueAt ? new Date(reassignDueAt).toISOString() : undefined,
          priority: reassignPriority,
        },
      });
      notify('Follow-up reallocated.');
      setReassigning(null);
      await queryClient.invalidateQueries({ queryKey: ['followups'] });
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : 'Failed to update follow-up.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAcknowledgeEscalation = async (id: number) => {
    try {
      await apiRequest(`/api/escalations/${id}`, {
        method: 'PATCH',
        body: { status: 'acknowledged', resolution_notes: 'Acknowledged by supervisor.' },
      });
      notify(`Escalation #${id} acknowledged.`);
      await queryClient.invalidateQueries({ queryKey: ['escalations'] });
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : 'Failed to acknowledge.', 'error');
    }
  };

  const handleResolveEscalation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingEsc) return;
    setSaving(true);
    try {
      await apiRequest(`/api/escalations/${resolvingEsc.id}`, {
        method: 'PATCH',
        body: {
          status: 'resolved',
          resolution_notes: escResolutionNotes.trim() || 'Resolved by management.',
        },
      });
      notify(`Escalation #${resolvingEsc.id} resolved.`);
      setResolvingEsc(null);
      setEscResolutionNotes('');
      await queryClient.invalidateQueries({ queryKey: ['escalations'] });
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : 'Failed to resolve escalation.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Follow-ups & Escalations"
        subtitle="Manage customer callbacks, time-sensitive medicine commitments, and supervisor escalation queues."
        actions={
          <div className="flex items-center gap-2">
            {canEvaluateEscalations && (
              <Button variant="outline" size="sm" disabled={evaluating} onClick={handleEvaluateEscalations}>
                <RefreshCw className={`h-4 w-4 ${evaluating ? 'animate-spin' : ''}`} />
                <span>Run Escalation Check</span>
              </Button>
            )}
            {hasPermission('followups:create') && (
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" />
                <span>Schedule Callback</span>
              </Button>
            )}
          </div>
        }
      />

      {/* 5-Tab Operational Switcher */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#E4E9F0] pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('due_today')}
          className={clsx(
            'flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer',
            activeTab === 'due_today'
              ? 'bg-[#2F6BBA] text-white shadow-xs'
              : 'bg-white text-[#172B4D] border border-[#E4E9F0] hover:bg-[#F6F8FB]',
          )}
        >
          <Clock className="h-4 w-4" />
          <span>Due Today</span>
          <span
            className={clsx(
              'rounded-full px-2 py-0.5 text-[10px] font-bold',
              activeTab === 'due_today' ? 'bg-white/20 text-white' : 'bg-[#EAF1F8] text-[#2F6BBA]',
            )}
          >
            {tabCounts.due_today}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('upcoming')}
          className={clsx(
            'flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer',
            activeTab === 'upcoming'
              ? 'bg-[#2F6BBA] text-white shadow-xs'
              : 'bg-white text-[#172B4D] border border-[#E4E9F0] hover:bg-[#F6F8FB]',
          )}
        >
          <Calendar className="h-4 w-4" />
          <span>Upcoming</span>
          <span
            className={clsx(
              'rounded-full px-2 py-0.5 text-[10px] font-bold',
              activeTab === 'upcoming' ? 'bg-white/20 text-white' : 'bg-[#EAF1F8] text-[#2F6BBA]',
            )}
          >
            {tabCounts.upcoming}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('overdue')}
          className={clsx(
            'flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer',
            activeTab === 'overdue'
              ? 'bg-[#C74646] text-white shadow-xs'
              : 'bg-white text-[#C74646] border border-[#E4E9F0] hover:bg-rose-50',
          )}
        >
          <AlertTriangle className="h-4 w-4" />
          <span>Overdue</span>
          <span
            className={clsx(
              'rounded-full px-2 py-0.5 text-[10px] font-bold',
              activeTab === 'overdue' ? 'bg-white/20 text-white' : 'bg-rose-100 text-[#C74646]',
            )}
          >
            {tabCounts.overdue}
          </span>
        </button>

        {canViewEscalations && (
          <button
            type="button"
            onClick={() => setActiveTab('escalated')}
            className={clsx(
              'flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer',
              activeTab === 'escalated'
                ? 'bg-[#C58A20] text-white shadow-xs'
                : 'bg-white text-[#C58A20] border border-[#E4E9F0] hover:bg-amber-50',
            )}
          >
            <ShieldAlert className="h-4 w-4" />
            <span>Escalated</span>
            <span
              className={clsx(
                'rounded-full px-2 py-0.5 text-[10px] font-bold',
                activeTab === 'escalated' ? 'bg-white/20 text-white' : 'bg-amber-100 text-[#C58A20]',
              )}
            >
              {tabCounts.escalated}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveTab('completed')}
          className={clsx(
            'flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer',
            activeTab === 'completed'
              ? 'bg-[#16845B] text-white shadow-xs'
              : 'bg-white text-[#172B4D] border border-[#E4E9F0] hover:bg-[#F6F8FB]',
          )}
        >
          <CheckCircle2 className="h-4 w-4" />
          <span>Completed</span>
          <span
            className={clsx(
              'rounded-full px-2 py-0.5 text-[10px] font-bold',
              activeTab === 'completed' ? 'bg-white/20 text-white' : 'bg-emerald-100 text-[#16845B]',
            )}
          >
            {tabCounts.completed}
          </span>
        </button>
      </div>

      {fuLoading || (activeTab === 'escalated' && escLoading) ? (
        <LoadingState message="Loading follow-up tasks..." />
      ) : fuError ? (
        <ErrorBanner message={(fuError as Error).message} onRetry={() => void refetch()} />
      ) : activeTab === 'escalated' ? (
        /* ESCALATED TAB: Supervisory Escalation Queue */
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#E4E9F0] px-5 py-3.5 bg-amber-50/40">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-[#C58A20]" />
              <h2 className="text-sm font-bold text-[#172B4D]">Active Supervisory Escalations</h2>
            </div>
            <Badge tone="amber">
              {(escalations || []).filter((e) => e.status !== 'resolved').length} Open Intervention(s)
            </Badge>
          </div>

          {!escalations || escalations.length === 0 ? (
            <div className="p-8">
              <EmptyState
                title="No active escalations"
                description="When follow-up commitments breach branch or owner SLA thresholds, they appear here."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F6F8FB] text-xs uppercase text-[#667085]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Level & Role</th>
                    <th className="px-4 py-3 font-semibold">Branch</th>
                    <th className="px-4 py-3 font-semibold">Breach Reason</th>
                    <th className="px-4 py-3 font-semibold">Target Assignee</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    {canManageEscalations && <th className="px-4 py-3 text-right font-semibold">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E9F0]">
                  {escalations.map((e) => (
                    <tr key={e.id} className="hover:bg-[#F6F8FB]/60 transition-colors">
                      <td className="px-4 py-3">
                        <Badge tone={e.escalation_level >= 2 ? 'red' : 'amber'}>
                          Level {e.escalation_level} ({e.target_role.replace('_', ' ')})
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-[#172B4D]">{e.branch_name}</td>
                      <td className="px-4 py-3 text-xs text-[#172B4D] max-w-md">
                        <div>{e.reason}</div>
                        {e.resolution_notes && (
                          <div className="mt-1 text-[11px] text-[#16845B] font-medium">
                            Resolution: {e.resolution_notes}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#667085]">
                        {e.target_user_name || e.target_role}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={e.status === 'resolved' ? 'green' : e.status === 'acknowledged' ? 'blue' : 'red'}>
                          {e.status}
                        </Badge>
                      </td>
                      {canManageEscalations && (
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          {e.status === 'open' && (
                            <Button size="sm" variant="outline" onClick={() => void handleAcknowledgeEscalation(e.id)}>
                              Acknowledge
                            </Button>
                          )}
                          {e.status !== 'resolved' && (
                            <Button
                              size="sm"
                              onClick={() => {
                                setResolvingEsc(e);
                                setEscResolutionNotes('');
                              }}
                            >
                              Resolve
                            </Button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : displayedFollowUps.length === 0 ? (
        /* Empty State for current tab */
        <Card className="p-8">
          <EmptyState
            title={`No ${activeTab.replace('_', ' ')} follow-ups`}
            description={
              activeTab === 'due_today'
                ? 'All scheduled callbacks for today are complete!'
                : activeTab === 'overdue'
                ? 'Zero overdue items. All customer commitments are on schedule.'
                : 'No follow-up records found in this category.'
            }
          />
        </Card>
      ) : (
        /* STANDARD FOLLOW-UPS TABLE */
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F6F8FB] text-xs uppercase text-[#667085]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Callback Task</th>
                  <th className="px-4 py-3 font-semibold">Customer / Linked Ref</th>
                  <th className="px-4 py-3 font-semibold">Branch & Staff</th>
                  <th className="px-4 py-3 font-semibold">Target Due Time</th>
                  <th className="px-4 py-3 font-semibold">Priority & SLA</th>
                  {canUpdateFollowups && <th className="px-4 py-3 text-right font-semibold">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E9F0]">
                {displayedFollowUps.map((f) => {
                  const isOverdue = new Date(f.due_at) < new Date();
                  return (
                    <tr key={f.id} className="hover:bg-[#F6F8FB]/60 transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#172B4D]">{f.title}</div>
                        {f.notes && <div className="text-xs text-[#667085] mt-0.5">{f.notes}</div>}
                        {f.completion_notes && (
                          <div className="text-xs text-[#16845B] mt-0.5 font-medium">
                            Note: {f.completion_notes}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-medium text-[#172B4D]">{f.customer_name || '—'}</div>
                        <div className="text-[#667085]">
                          {f.request_reference || f.call_reference || f.customer_phone || ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-medium text-[#172B4D]">{f.branch_name}</div>
                        <div className="text-[#667085]">{f.assigned_employee_name}</div>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono">
                        <span className={isOverdue && f.status !== 'completed' ? 'font-bold text-[#C74646]' : 'text-[#172B4D]'}>
                          {new Date(f.due_at).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          <Badge tone={f.priority === 'urgent' ? 'red' : f.priority === 'high' ? 'amber' : 'neutral'}>
                            {f.priority}
                          </Badge>
                          <Badge tone={f.is_overdue ? 'red' : f.status === 'completed' ? 'green' : 'blue'}>
                            {f.is_overdue ? 'OVERDUE' : f.status}
                          </Badge>
                        </div>
                      </td>
                      {canUpdateFollowups && (
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          {f.status !== 'completed' && f.status !== 'cancelled' && canReassignFollowups && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setReassigning(f);
                                setReassignEmployeeId(String(f.assigned_employee_id));
                                setReassignDueAt(f.due_at.slice(0, 16));
                                setReassignPriority(f.priority);
                              }}
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                              <span>Reassign</span>
                            </Button>
                          )}
                          {f.status !== 'completed' && f.status !== 'cancelled' && (
                            <Button size="sm" variant="secondary" onClick={() => setCompleting(f)}>
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Complete</span>
                            </Button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Create Follow-up Modal */}
      <Modal open={createOpen} title="Schedule Customer Callback" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreateFollowUp} className="space-y-3.5 text-sm">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#172B4D]">Callback Title *</label>
            <input
              type="text"
              required
              placeholder="e.g. Confirm stock availability for Mrs. Lakshmi"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#172B4D]">Due Date & Time *</label>
              <input
                type="datetime-local"
                required
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#172B4D]">Priority</label>
              <select value={priority} onChange={(e) => setPriority(e.target.value as any)} className={inputClass}>
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
          </div>
          {employees && employees.length > 1 && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#172B4D]">Assign To Staff</label>
              <select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} className={inputClass}>
                <option value="">Myself (default)</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.full_name} ({emp.employee_code})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#172B4D]">Callback Notes / Instructions</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add relevant customer context or medicine specifics..."
              className={inputClass}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#E4E9F0]">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Scheduling...' : 'Schedule Callback'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Complete Follow-up Modal */}
      <Modal
        open={Boolean(completing)}
        title={completing ? `Complete Callback: ${completing.title}` : ''}
        onClose={() => setCompleting(null)}
      >
        <form onSubmit={handleCompleteFollowUp} className="space-y-3.5 text-sm">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#172B4D]">Outcome & Notes *</label>
            <textarea
              rows={3}
              required
              value={completionNotes}
              onChange={(e) => setCompletionNotes(e.target.value)}
              placeholder="Record outcome (e.g., customer called, confirmed delivery for 5 PM)..."
              className={inputClass}
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-[#E4E9F0] pt-2">
            <Button type="button" variant="outline" onClick={() => setCompleting(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              Mark Completed
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reassign Follow-up Modal */}
      <Modal
        open={Boolean(reassigning)}
        title={reassigning ? `Reassign: ${reassigning.title}` : ''}
        onClose={() => setReassigning(null)}
      >
        <form onSubmit={handleReassignFollowUp} className="space-y-3.5 text-sm">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#172B4D]">Assign Staff Member</label>
            <select
              value={reassignEmployeeId}
              onChange={(e) => setReassignEmployeeId(e.target.value)}
              className={inputClass}
            >
              {(employees || []).map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.full_name} ({emp.employee_code})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#172B4D]">New Due Date & Time</label>
              <input
                type="datetime-local"
                value={reassignDueAt}
                onChange={(e) => setReassignDueAt(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#172B4D]">Priority</label>
              <select
                value={reassignPriority}
                onChange={(e) => setReassignPriority(e.target.value as any)}
                className={inputClass}
              >
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-[#E4E9F0] pt-2">
            <Button type="button" variant="outline" onClick={() => setReassigning(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              Save Reassignment
            </Button>
          </div>
        </form>
      </Modal>

      {/* Resolve Escalation Modal */}
      <Modal
        open={Boolean(resolvingEsc)}
        title={resolvingEsc ? `Resolve Escalation #${resolvingEsc.id} (Level ${resolvingEsc.escalation_level})` : ''}
        onClose={() => setResolvingEsc(null)}
      >
        <form onSubmit={handleResolveEscalation} className="space-y-3.5 text-sm">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#172B4D]">Supervisory Resolution Notes *</label>
            <textarea
              rows={3}
              required
              value={escResolutionNotes}
              onChange={(e) => setEscResolutionNotes(e.target.value)}
              placeholder="Document the corrective management action taken..."
              className={inputClass}
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-[#E4E9F0] pt-2">
            <Button type="button" variant="outline" onClick={() => setResolvingEsc(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              Confirm Resolution
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}