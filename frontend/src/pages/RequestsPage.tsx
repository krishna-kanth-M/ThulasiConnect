import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Eye,
  History,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { apiRequest, ApiError } from '../services/api';
import { useAuth } from '../features/authentication/AuthContext';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import type { EmployeeOut, MedicineRequestItem, MedicineRequestOut } from '../types/api';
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

const STATUS_LABELS: Record<string, string> = {
  new: 'Requested',
  in_progress: 'Accepted / In Progress',
  waiting_for_stock: 'Sourcing / Transfer in Progress',
  waiting_for_info: 'Waiting for Customer Info',
  follow_up_required: 'Customer Notified / Callback',
  resolved: 'Collected / Ready',
  closed: 'Closed',
  cancelled: 'Cancelled',
};

const STATUS_OPTIONS = [
  'new',
  'in_progress',
  'waiting_for_stock',
  'waiting_for_info',
  'follow_up_required',
  'resolved',
  'closed',
  'cancelled',
];

function statusTone(status: string): 'blue' | 'amber' | 'green' | 'red' | 'neutral' {
  if (status === 'resolved' || status === 'closed') return 'green';
  if (status === 'cancelled') return 'red';
  if (status === 'waiting_for_stock' || status === 'waiting_for_info' || status === 'follow_up_required') return 'amber';
  if (status === 'new' || status === 'in_progress') return 'blue';
  return 'neutral';
}

function availabilityTone(avail: string): 'green' | 'red' | 'amber' | 'neutral' {
  if (avail === 'available') return 'green';
  if (avail === 'out_of_stock') return 'red';
  if (avail === 'partial' || avail === 'substitute_available') return 'amber';
  return 'neutral';
}

export function RequestsPage() {
  const { hasPermission } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const callIdFilter = searchParams.get('call_id') || '';

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<MedicineRequestOut | null>(null);

  // Create Request State
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const [employeeNotes, setEmployeeNotes] = useState('');
  const [followupDue, setFollowupDue] = useState('');
  const [items, setItems] = useState<MedicineRequestItem[]>([
    {
      medicine_name: '',
      strength: '',
      dosage_form: '',
      quantity: '',
      availability_status: 'unknown',
      price_inquiry: false,
      quoted_price: '',
      verification_status: 'employee_confirmed',
      notes: '',
    },
  ]);
  const [saving, setSaving] = useState(false);

  // Update Modal State
  const [editStatus, setEditStatus] = useState('');
  const [editAssignee, setEditAssignee] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editResolution, setEditResolution] = useState('');
  const [editCancelReason, setEditCancelReason] = useState('');
  const [editFollowupAt, setEditFollowupAt] = useState('');
  const [editItems, setEditItems] = useState<MedicineRequestItem[]>([]);

  const debouncedSearch = useDebouncedValue(search, 300);

  const params = new URLSearchParams();
  if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
  if (statusFilter) params.set('status', statusFilter);
  if (priorityFilter) params.set('priority', priorityFilter);
  if (callIdFilter) params.set('call_id', callIdFilter);

  const { data: requests, isLoading, error, refetch } = useQuery({
    queryKey: ['requests', debouncedSearch, statusFilter, priorityFilter, callIdFilter],
    queryFn: () => apiRequest<MedicineRequestOut[]>(`/api/requests?${params.toString()}`),
  });

  const { data: employees } = useQuery({
    queryKey: ['employees'],
    queryFn: () => apiRequest<EmployeeOut[]>('/api/employees'),
    staleTime: 300_000,
  });

  const openDetail = (req: MedicineRequestOut) => {
    setSelected(req);
    setEditStatus(req.status);
    setEditAssignee(req.assigned_employee_id ? String(req.assigned_employee_id) : '');
    setEditNote('');
    setEditResolution(req.resolution_details || '');
    setEditCancelReason(req.cancellation_reason || '');
    setEditFollowupAt(req.required_followup_at ? req.required_followup_at.slice(0, 16) : '');
    setEditItems(req.items.map((i) => ({ ...i })));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = items.filter((i) => i.medicine_name.trim());
    if (validItems.length === 0) {
      notify('Please provide at least one medicine item.', 'error');
      return;
    }
    setSaving(true);
    try {
      const dueIso = followupDue ? new Date(followupDue).toISOString() : undefined;
      await apiRequest('/api/requests', {
        method: 'POST',
        body: {
          customer_name: customerName.trim(),
          customer_phone: customerPhone.trim(),
          priority,
          employee_notes: employeeNotes.trim() || undefined,
          required_followup_at: dueIso,
          create_followup: Boolean(dueIso),
          items: validItems.map((i) => ({
            ...i,
            strength: i.strength || null,
            dosage_form: i.dosage_form || null,
            quantity: i.quantity || null,
            quoted_price: i.quoted_price || null,
            notes: i.notes || null,
          })),
        },
      });
      notify('Medicine request created.');
      setCreateOpen(false);
      setCustomerName('');
      setCustomerPhone('');
      setEmployeeNotes('');
      setFollowupDue('');
      setItems([
        {
          medicine_name: '',
          strength: '',
          dosage_form: '',
          quantity: '',
          availability_status: 'unknown',
          price_inquiry: false,
          quoted_price: '',
          verification_status: 'employee_confirmed',
          notes: '',
        },
      ]);
      await queryClient.invalidateQueries({ queryKey: ['requests'] });
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : 'Failed to create request.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    if (editStatus === 'cancelled' && !editCancelReason.trim()) {
      notify('Please specify why this request was cancelled.', 'error');
      return;
    }
    const validEditItems = editItems.filter((i) => i.medicine_name.trim());
    if (validEditItems.length === 0) {
      notify('Request must retain at least one medicine item.', 'error');
      return;
    }
    setSaving(true);
    try {
      const updated = await apiRequest<MedicineRequestOut>(`/api/requests/${selected.id}`, {
        method: 'PATCH',
        body: {
          status: editStatus,
          assigned_employee_id: editAssignee ? Number(editAssignee) : undefined,
          resolution_details: editResolution.trim() || undefined,
          cancellation_reason: editCancelReason.trim() || undefined,
          required_followup_at: editFollowupAt ? new Date(editFollowupAt).toISOString() : undefined,
          status_note: editNote.trim() || undefined,
          items: validEditItems.map((i) => ({
            medicine_name: i.medicine_name.trim(),
            strength: i.strength || null,
            dosage_form: i.dosage_form || null,
            quantity: i.quantity || null,
            availability_status: i.availability_status,
            price_inquiry: i.price_inquiry,
            quoted_price: i.quoted_price || null,
            verification_status: i.verification_status,
            notes: i.notes || null,
          })),
        },
      });
      setSelected(updated);
      setEditItems(updated.items.map((i) => ({ ...i })));
      setEditNote('');
      notify(`Request ${updated.request_reference} updated.`);
      await queryClient.invalidateQueries({ queryKey: ['requests'] });
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : 'Failed to update request.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const canUpdate = hasPermission('requests:update_own', 'requests:update_branch');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Medicine Requests"
        subtitle="Manage customer medicine inquiries through stock checks, pharmacy sourcing, and customer collection."
        actions={
          hasPermission('requests:create') ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>New Medicine Request</span>
            </Button>
          ) : undefined
        }
      />

      {/* Filter and Search Bar */}
      <Card className="p-4 space-y-3">
        {callIdFilter && (
          <div className="flex items-center justify-between rounded-lg border border-[#E4E9F0] bg-[#EAF1F8] px-3 py-1.5 text-xs text-[#172B4D]">
            <span>Filtered to Call ID #{callIdFilter}</span>
            <button
              type="button"
              onClick={() => {
                searchParams.delete('call_id');
                setSearchParams(searchParams);
              }}
              className="font-semibold text-[#2F6BBA] hover:underline cursor-pointer"
            >
              Clear Call Filter
            </button>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#667085]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reference, customer, medicine..."
              className={`${inputClass} pl-9`}
            />
          </div>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputClass}>
            <option value="">All Fulfillment Statuses</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s] || s.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
          <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className={inputClass}>
            <option value="">All Priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="normal">Normal</option>
            <option value="low">Low</option>
          </select>
        </div>
      </Card>

      {/* Requests Content */}
      {isLoading ? (
        <LoadingState message="Loading medicine requests..." />
      ) : error ? (
        <ErrorBanner message={(error as Error).message} onRetry={() => void refetch()} />
      ) : !requests || requests.length === 0 ? (
        <EmptyState
          title="No medicine requests found"
          description="Create a request from the Live Call Desk or using the button above."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F6F8FB] text-xs uppercase text-[#667085]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Request Ref</th>
                  <th className="px-4 py-3 font-semibold">Customer</th>
                  <th className="px-4 py-3 font-semibold">Medicines & Quantity</th>
                  <th className="px-4 py-3 font-semibold">Branch / Staff</th>
                  <th className="px-4 py-3 font-semibold">Priority</th>
                  <th className="px-4 py-3 font-semibold">Fulfillment Status</th>
                  <th className="px-4 py-3 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E9F0]">
                {requests.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F6F8FB]/60 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#2F6BBA]">
                      {r.request_reference}
                      {r.call_reference && (
                        <div className="text-[11px] text-[#667085]">Call: {r.call_reference}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#172B4D]">{r.customer_name}</div>
                      <div className="text-xs text-[#667085]">{r.customer_phone}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {r.items.map((item, idx) => (
                        <div key={idx} className="flex items-center gap-1.5 py-0.5">
                          <span className="font-medium text-[#172B4D]">• {item.medicine_name}</span>
                          {item.strength && <span className="text-[#667085]">{item.strength}</span>}
                          {item.quantity && <span className="text-[#667085]">({item.quantity})</span>}
                          <Badge tone={availabilityTone(item.availability_status)}>
                            {item.availability_status.replace(/_/g, ' ')}
                          </Badge>
                        </div>
                      ))}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-medium text-[#172B4D]">{r.branch_name || `Branch #${r.branch_id}`}</div>
                      <div className="text-[#667085]">{r.assigned_employee_name || 'Unassigned'}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={r.priority === 'urgent' ? 'red' : r.priority === 'high' ? 'amber' : 'neutral'}>
                        {r.priority}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(r.status)}>
                        {STATUS_LABELS[r.status] || r.status.replace(/_/g, ' ')}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="outline" onClick={() => openDetail(r)}>
                        <Eye className="h-3.5 w-3.5" />
                        <span>Manage</span>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Create Multi-Item Request Modal */}
      <Modal
        open={createOpen}
        title="Create Customer Medicine Request"
        onClose={() => setCreateOpen(false)}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreate} className="space-y-4 text-sm">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#172B4D]">Customer Name *</label>
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#172B4D]">Customer Phone *</label>
              <input
                type="tel"
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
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
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#172B4D]">Follow-up Callback Time</label>
              <input
                type="datetime-local"
                value={followupDue}
                onChange={(e) => setFollowupDue(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-[#172B4D]">Requested Medicines</span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    {
                      medicine_name: '',
                      strength: '',
                      dosage_form: '',
                      quantity: '',
                      availability_status: 'unknown',
                      price_inquiry: false,
                      quoted_price: '',
                      verification_status: 'employee_confirmed',
                      notes: '',
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Medicine</span>
              </Button>
            </div>
            {items.map((item, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 rounded-lg border border-[#E4E9F0] bg-[#F6F8FB] p-2.5">
                <input
                  type="text"
                  required
                  placeholder="Medicine Name *"
                  value={item.medicine_name}
                  onChange={(e) =>
                    setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, medicine_name: e.target.value } : x)))
                  }
                  className={`${inputClass} col-span-5`}
                />
                <input
                  type="text"
                  placeholder="Strength (500mg)"
                  value={item.strength || ''}
                  onChange={(e) =>
                    setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, strength: e.target.value } : x)))
                  }
                  className={`${inputClass} col-span-3`}
                />
                <input
                  type="text"
                  placeholder="Quantity (2 strips)"
                  value={item.quantity || ''}
                  onChange={(e) =>
                    setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x)))
                  }
                  className={`${inputClass} col-span-3`}
                />
                <div className="col-span-1 flex items-center justify-center">
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-[#C74646] hover:text-rose-800 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#172B4D]">Pharmacist Notes</label>
            <textarea
              rows={2}
              value={employeeNotes}
              onChange={(e) => setEmployeeNotes(e.target.value)}
              placeholder="Counter notes, doctor recommendation, or customer instructions..."
              className={inputClass}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E4E9F0]">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Creating...' : 'Create Request'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Request Details & Fulfillment Management Modal */}
      {selected && (
        <Modal
          open={Boolean(selected)}
          title={`Medicine Request ${selected.request_reference}`}
          onClose={() => setSelected(null)}
          maxWidth="max-w-3xl"
        >
          <form onSubmit={handleUpdate} className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#E4E9F0] bg-[#F6F8FB] p-3 text-xs sm:grid-cols-4">
              <div>
                <div className="text-[#667085]">Customer</div>
                <div className="font-semibold text-[#172B4D] mt-0.5">{selected.customer_name}</div>
                <div className="text-[#667085]">{selected.customer_phone}</div>
              </div>
              <div>
                <div className="text-[#667085]">Branch</div>
                <div className="font-semibold text-[#172B4D] mt-0.5">{selected.branch_name}</div>
                <div className="text-[#667085]">Staff: {selected.assigned_employee_name || 'Unassigned'}</div>
              </div>
              <div>
                <div className="text-[#667085]">Current Status</div>
                <div className="mt-0.5">
                  <Badge tone={statusTone(selected.status)}>
                    {STATUS_LABELS[selected.status] || selected.status.replace(/_/g, ' ')}
                  </Badge>
                </div>
              </div>
              <div>
                <div className="text-[#667085]">Priority</div>
                <div className="mt-0.5">
                  <Badge
                    tone={
                      selected.priority === 'urgent'
                        ? 'red'
                        : selected.priority === 'high'
                        ? 'amber'
                        : 'neutral'
                    }
                  >
                    {selected.priority}
                  </Badge>
                </div>
              </div>
            </div>

            {/* Medicines List with Availability Controls */}
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase text-[#172B4D]">Requested Medicine Items</div>
              <div className="space-y-2">
                {editItems.map((item, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 rounded-lg border border-[#E4E9F0] bg-white p-3 sm:grid-cols-12"
                  >
                    <div className="sm:col-span-4">
                      <label className="text-[10px] font-semibold text-[#667085] block">Medicine Name</label>
                      <input
                        type="text"
                        disabled={!canUpdate}
                        value={item.medicine_name}
                        onChange={(e) =>
                          setEditItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, medicine_name: e.target.value } : x)),
                          )
                        }
                        className={inputClass}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[10px] font-semibold text-[#667085] block">Strength</label>
                      <input
                        type="text"
                        disabled={!canUpdate}
                        value={item.strength || ''}
                        onChange={(e) =>
                          setEditItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, strength: e.target.value } : x)),
                          )
                        }
                        className={inputClass}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="text-[10px] font-semibold text-[#667085] block">Availability</label>
                      <select
                        disabled={!canUpdate}
                        value={item.availability_status}
                        onChange={(e) =>
                          setEditItems((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, availability_status: e.target.value as any } : x,
                            ),
                          )
                        }
                        className={inputClass}
                      >
                        <option value="available">Available in Branch</option>
                        <option value="out_of_stock">Out of Stock</option>
                        <option value="substitute_available">Substitute Available</option>
                        <option value="partial">Partial Stock</option>
                        <option value="unknown">Stock Unknown</option>
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="text-[10px] font-semibold text-[#667085] block">Quoted Price (Rs)</label>
                      <input
                        type="text"
                        disabled={!canUpdate}
                        placeholder="e.g. 150.00"
                        value={item.quoted_price || ''}
                        onChange={(e) =>
                          setEditItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, quoted_price: e.target.value } : x)),
                          )
                        }
                        className={inputClass}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Status Transition & Accountability */}
            {canUpdate && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#172B4D]">Change Fulfillment Status</label>
                  <select value={editStatus} onChange={(e) => setEditStatus(e.target.value)} className={inputClass}>
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABELS[s] || s.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#172B4D]">Assign Staff Member</label>
                  <select value={editAssignee} onChange={(e) => setEditAssignee(e.target.value)} className={inputClass}>
                    <option value="">Unassigned</option>
                    {(employees || []).map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.full_name} ({emp.employee_code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Cancellation reason if marked cancelled */}
            {editStatus === 'cancelled' && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#C74646]">Mandatory Cancellation Reason *</label>
                <textarea
                  rows={2}
                  required
                  value={editCancelReason}
                  onChange={(e) => setEditCancelReason(e.target.value)}
                  placeholder="State why customer cancelled (e.g. found elsewhere, customer changed mind)..."
                  className={inputClass}
                />
              </div>
            )}

            {/* Resolution Details */}
            {(editStatus === 'resolved' || editStatus === 'closed') && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#16845B]">Collection / Resolution Notes</label>
                <textarea
                  rows={2}
                  value={editResolution}
                  onChange={(e) => setEditResolution(e.target.value)}
                  placeholder="Record fulfillment details (e.g., customer collected prescription at counter)..."
                  className={inputClass}
                />
              </div>
            )}

            {/* Status Change Note */}
            {canUpdate && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#172B4D]">Status Update Note</label>
                <input
                  type="text"
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  placeholder="Add note for the audit timeline..."
                  className={inputClass}
                />
              </div>
            )}

            {/* Status History Timeline */}
            <div className="space-y-2 border-t border-[#E4E9F0] pt-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#172B4D]">
                <History className="h-3.5 w-3.5 text-[#2F6BBA]" />
                <span>Audit Status History</span>
              </div>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {selected.status_history.map((h) => (
                  <div key={h.id} className="flex items-center justify-between rounded bg-[#F6F8FB] px-2.5 py-1.5 text-xs">
                    <div>
                      <Badge tone={statusTone(h.to_status)}>{STATUS_LABELS[h.to_status] || h.to_status}</Badge>
                      <span className="ml-2 text-[#667085]">{h.note || 'Status updated'}</span>
                    </div>
                    <span className="font-mono text-[10px] text-[#667085]">
                      {new Date(h.changed_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#E4E9F0] pt-2">
              <Button type="button" variant="outline" onClick={() => setSelected(null)}>
                Close
              </Button>
              {canUpdate && (
                <Button type="submit" disabled={saving}>
                  {saving ? 'Saving...' : 'Save Changes'}
                </Button>
              )}
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}