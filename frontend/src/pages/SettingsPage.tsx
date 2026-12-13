import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, Cpu, KeyRound, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../features/authentication/AuthContext';
import { apiRequest, ApiError } from '../services/api';
import type { TranscriptionStatusOut } from '../types/api';
import { Badge, Button, Card, inputClass, PageHeader, useToast } from '../components/ui';

export function SettingsPage() {
  const { user, hasRole, hasPermission } = useAuth();
  const { notify } = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const isOwner = hasRole('owner');
  const canViewLiveSttStatus = !isOwner && hasPermission('live_call:use');

  const { data: aiStatus } = useQuery({
    queryKey: ['transcription', 'status'],
    queryFn: () => apiRequest<TranscriptionStatusOut>('/api/transcription/status'),
    enabled: canViewLiveSttStatus,
  });

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: { current_password: currentPassword, new_password: newPassword },
      });
      notify('Password updated successfully.');
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : 'Failed to change password.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={isOwner ? 'Account & Organization Governance Settings' : 'Account & Local AI Settings'}
        subtitle={
          isOwner
            ? 'Review your supervisory scope, update your password, and open branch or audit tools.'
            : 'Review your assigned role permissions, update your password, and inspect speech/extraction readiness.'
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="p-5 space-y-4">
          <h2 className="flex items-center gap-2 text-sm font-bold text-[#172B4D]">
            <ShieldCheck className="h-4 w-4 text-[#1D4ED8]" />
            Profile & Authorization Scope
          </h2>
          <div className="space-y-2 text-xs">
            <div>Name: <strong>{user?.full_name}</strong></div>
            <div>Email: <strong>{user?.email}</strong></div>
            <div>Primary Role: <Badge tone="navy">{user?.primary_role}</Badge></div>
            <div>Data Scope: <Badge tone="blue">{user?.scope_level}</Badge></div>
            <div>Branch: <strong>{user?.branch_name || 'All Branches'}</strong></div>
            <div>Region: <strong>{user?.zone_name || 'Multi-Branch Scope'}</strong></div>
          </div>

          <form onSubmit={handleChangePassword} className="space-y-3 border-t border-[#E2E8F0] pt-4 text-xs">
            <h3 className="flex items-center gap-1.5 font-bold text-[#172B4D]">
              <KeyRound className="h-3.5 w-3.5 text-[#1D4ED8]" />
              Change Password
            </h3>
            <div>
              <label className="mb-1 block font-semibold">Current Password</label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold">New Password (min 8 characters)</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className={inputClass}
              />
            </div>
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? 'Updating...' : 'Update Password'}
            </Button>
          </form>
        </Card>

        {isOwner ? (
          <Card className="p-5 space-y-4">
            <h2 className="flex items-center gap-2 text-sm font-bold text-[#172B4D]">
              <Building2 className="h-4 w-4 text-[#1D4ED8]" />
              Organization & Supervisory Governance
            </h2>
            <p className="text-xs text-[#172B4D]/75">
              Your Owner account provides multi-branch supervision over saved customer interactions, follow-ups,
              escalations, users, branches, and compliance diagnostics. Live microphone capture and active call
              sessions remain restricted strictly to pharmacists and branch managers.
            </p>
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F4F7FB] p-3 text-xs space-y-1.5">
              <div>Audio Storage Policy: <Badge tone="green">Disabled (Transcript-Only Privacy)</Badge></div>
              <div>Live Call / Mic Controls: <Badge tone="neutral">Restricted for Owner Role</Badge></div>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <Link to="/administration">
                <Button size="sm" variant="outline">Manage Users & Roles</Button>
              </Link>
              <Link to="/branches">
                <Button size="sm" variant="outline">Manage Branches</Button>
              </Link>
              <Link to="/system-health">
                <Button size="sm" variant="secondary">Open System Health</Button>
              </Link>
            </div>
          </Card>
        ) : (
          <Card className="p-5 space-y-4">
            <h2 className="flex items-center gap-2 text-sm font-bold text-[#172B4D]">
              <Cpu className="h-4 w-4 text-[#1D4ED8]" />
              Speech-to-Text & Medicine Extraction Runtime
            </h2>
            {aiStatus ? (
              <div className="space-y-3 text-xs">
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F4F7FB] p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#172B4D]">
                      {aiStatus.speech_to_text.display_name || 'Speech-to-Text Engine'}
                    </span>
                    <Badge tone={aiStatus.speech_to_text.ready ? 'green' : 'amber'}>
                      {aiStatus.speech_to_text.ready ? 'Ready' : 'Not Configured'}
                    </Badge>
                  </div>
                  <div>
                    Active Provider: <strong>{aiStatus.speech_to_text.active_provider}</strong>
                    {aiStatus.speech_to_text.model_identifier ? ` (${aiStatus.speech_to_text.model_identifier})` : ''}
                  </div>
                  {aiStatus.speech_to_text.model_size && (
                    <div>
                      Runtime: <strong>{aiStatus.speech_to_text.model_size}</strong> ({aiStatus.speech_to_text.device} /{' '}
                      {aiStatus.speech_to_text.compute_type}), VAD:{' '}
                      <strong>{aiStatus.speech_to_text.vad_filter ? 'Enabled' : 'Disabled'}</strong>
                    </div>
                  )}
                  <div>
                    Fallback Policy:{' '}
                    <strong>
                      {aiStatus.speech_to_text.fallback_enabled
                        ? `Enabled (${aiStatus.speech_to_text.fallback_provider || 'faster_whisper'})`
                        : 'Disabled (explicit errors only)'}
                    </strong>
                  </div>
                  {aiStatus.speech_to_text.message && (
                    <div className="text-[11px] text-amber-800">{aiStatus.speech_to_text.message}</div>
                  )}
                  <div>Audio Storage: <Badge tone="green">Disabled (In-Memory Only)</Badge></div>
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F4F7FB] p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#172B4D]">Medicine Extraction</span>
                    <Badge tone={aiStatus.local_llm.available ? 'green' : 'blue'}>
                      {aiStatus.local_llm.available ? 'Ollama Online' : 'Deterministic Extractor Active'}
                    </Badge>
                  </div>
                  <div>Configured Model: <strong>{aiStatus.local_llm.configured_model}</strong></div>
                  <div>Endpoint: <code>{aiStatus.local_llm.endpoint}</code></div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#172B4D]/60">Checking AI services...</p>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
