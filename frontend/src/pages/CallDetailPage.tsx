import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Languages, RefreshCw, Save, ShieldCheck } from 'lucide-react';
import { apiRequest, ApiError } from '../services/api';
import type {
  CallDetailOut,
  CallOutcomeOut,
  SegmentTranslateResponse,
  TranscriptSegment,
} from '../types/api';
import {
  formatLanguageLabel,
  getTranslationStatusMeta,
  needsEnglishTranslationUi,
} from '../features/live-desk/translationUtils';
import { useAuth } from '../features/authentication/AuthContext';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  inputClass,
  LoadingState,
  PageHeader,
  useToast,
} from '../components/ui';

export function CallDetailPage() {
  const { id } = useParams();
  const { hasPermission } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const { data: call, isLoading, error, refetch } = useQuery({
    queryKey: ['calls', id],
    queryFn: () => apiRequest<CallDetailOut>(`/api/calls/${id}`),
    enabled: Boolean(id),
  });

  const { data: outcomes } = useQuery({
    queryKey: ['call-outcomes'],
    queryFn: () => apiRequest<CallOutcomeOut[]>('/api/call-outcomes'),
  });

  const [summary, setSummary] = useState('');
  const [regStatus, setRegStatus] = useState('registered');
  const [outcomeCode, setOutcomeCode] = useState('');
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [saving, setSaving] = useState(false);
  const [retranslatingIdx, setRetranslatingIdx] = useState<number | null>(null);

  useEffect(() => {
    if (call) {
      setSummary(call.summary || '');
      setRegStatus(call.registration_status);
      setOutcomeCode(call.outcome_code || '');
      setSegments(call.transcript?.segments || []);
    }
  }, [call]);

  const canEdit = hasPermission('calls:update_own', 'calls:update_branch');

  const handleSaveChanges = async () => {
    if (!call) return;
    setSaving(true);
    try {
      await apiRequest(`/api/calls/${call.id}`, {
        method: 'PATCH',
        body: {
          summary: summary.trim() || undefined,
          registration_status: regStatus,
          outcome_code: outcomeCode,
        },
      });
      if (segments.length > 0) {
        await apiRequest(`/api/calls/${call.id}/transcript`, {
          method: 'POST',
          body: {
            language_detected: call.transcript?.language_detected || call.detected_language || 'ta-en',
            review_status: 'employee_edited',
            segments: segments.map((s, idx) => ({ ...s, sequence_index: idx })),
          },
        });
      }
      notify('Call details and transcript corrections saved.');
      await queryClient.invalidateQueries({ queryKey: ['calls', id] });
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : 'Failed to update call.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRetranslateSegment = async (idx: number) => {
    if (!call || !canEdit) return;
    const seg = segments[idx];
    if (!seg || !seg.text.trim()) return;
    setRetranslatingIdx(idx);
    try {
      const savedOrig = call.transcript?.segments.find((s) => s.id === seg.id)?.text.trim();
      let targetSegmentId = seg.id;
      const cleanText = seg.text.trim();
      if (!targetSegmentId || (savedOrig !== undefined && savedOrig !== cleanText)) {
        const savedTr = await apiRequest<{ segments: TranscriptSegment[] }>(
          `/api/calls/${call.id}/transcript`,
          {
            method: 'POST',
            body: {
              language_detected: call.transcript?.language_detected || call.detected_language || 'auto',
              review_status: 'employee_edited',
              segments: segments.map((s, sIdx) => ({ ...s, sequence_index: sIdx })),
            },
          },
        );
        targetSegmentId = savedTr.segments[idx]?.id ?? targetSegmentId;
      }

      const res = await apiRequest<SegmentTranslateResponse>('/api/transcription/translate', {
        method: 'POST',
        body: {
          text: cleanText,
          source_language: seg.language,
          call_id: call.id,
          segment_id: targetSegmentId,
          sequence_index: idx,
          expected_source_text: cleanText,
        },
      });
      setSegments((prev) =>
        prev.map((s, i) =>
          i === idx
            ? {
                ...s,
                id: targetSegmentId ?? s.id,
                language: res.detected_source_language || s.language,
                translated_text_en: res.translated_text_en,
                translation_status: res.translation_status,
                translation_model: res.translation_model,
                translation_error: res.translation_error,
                translation_updated_at: res.translation_updated_at,
              }
            : s,
        ),
      );
      if (res.translation_status === 'completed') {
        notify('English translation updated without changing original transcript.');
      } else {
        notify(res.translation_error || 'Translation retry failed.', 'error');
      }
      await queryClient.invalidateQueries({ queryKey: ['calls', id] });
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : 'Failed to regenerate translation.', 'error');
    } finally {
      setRetranslatingIdx(null);
    }
  };

  if (isLoading) return <LoadingState />;
  if (error || !call) {
    return (
      <ErrorBanner
        message={error instanceof Error ? error.message : 'Unable to load call details.'}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Call ${call.call_reference}`}
        subtitle={`${call.branch_name || `Branch #${call.branch_id}`} • Started ${new Date(call.started_at).toLocaleString()}`}
        actions={
          <>
            <Link to="/calls">
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4" />
                Back to Calls
              </Button>
            </Link>
            {canEdit && (
              <Button size="sm" disabled={saving} onClick={handleSaveChanges}>
                <Save className="h-4 w-4" />
                {saving ? 'Saving...' : 'Save Changes'}
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="p-5 space-y-3 text-sm">
          <h2 className="border-b border-[#E2E8F0] pb-2 font-bold text-[#172B4D]">Call Metadata</h2>
          <div className="flex justify-between text-xs">
            <span className="text-[#172B4D]/60">Source Type</span>
            <Badge tone={call.call_source_type === 'browser_microphone_test' ? 'amber' : 'blue'}>
              {call.call_source_type}
            </Badge>
          </div>
          <div className="flex justify-between text-xs">
            <span className="text-[#172B4D]/60">Customer</span>
            <span className="font-semibold">
              {call.customer_name || 'Unspecified'} ({call.customer_phone || '—'})
            </span>
          </div>
          <div className="flex justify-between text-xs">
            <span className="text-[#172B4D]/60">Employee</span>
            <span className="font-semibold">{call.employee_name || 'Unassigned'}</span>
          </div>

          <div className="pt-2 space-y-2.5 text-xs">
            <div>
              <label className="mb-1 block font-semibold">Registration Status</label>
              <select
                disabled={!canEdit}
                value={regStatus}
                onChange={(e) => setRegStatus(e.target.value)}
                className={inputClass}
              >
                <option value="draft">Draft</option>
                <option value="registered">Registered</option>
                <option value="completed">Completed</option>
                <option value="unregistered">Unregistered</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Outcome</label>
              <select
                disabled={!canEdit}
                value={outcomeCode}
                onChange={(e) => setOutcomeCode(e.target.value)}
                className={inputClass}
              >
                <option value="">None selected</option>
                {(outcomes || []).map((o) => (
                  <option key={o.code} value={o.code}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Summary</label>
              <textarea
                rows={4}
                disabled={!canEdit}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div className="rounded-lg border border-[#E2E8F0] bg-[#F4F7FB] p-3 text-[11px] text-[#172B4D]/80">
            <div className="flex items-center gap-1.5 font-semibold text-[#172B4D]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#1D4ED8]" />
              <span>No Audio Stored</span>
            </div>
            <p className="mt-1">Audio playback is intentionally disabled. Only verified text transcripts are retained.</p>
          </div>

          {/* Linked Requests & Follow-Ups Navigation */}
          <div className="border-t border-[#E2E8F0] pt-3 space-y-2 text-xs">
            <div className="font-bold text-[#172B4D]">Linked Operational Records</div>
            <div className="flex items-center justify-between">
              <span className="text-[#172B4D]/70">Medicine Requests ({call.request_ids.length})</span>
              <Link to={`/requests?call_id=${call.id}`} className="font-semibold text-[#1D4ED8] hover:underline">
                {call.request_ids.length > 0 ? `View Requests (${call.request_ids.map((r) => `#${r}`).join(', ')})` : 'Open Requests'}
              </Link>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#172B4D]/70">Scheduled Follow-ups ({call.followup_ids.length})</span>
              <Link to="/followups" className="font-semibold text-[#1D4ED8] hover:underline">
                {call.followup_ids.length > 0 ? `View Follow-ups (${call.followup_ids.map((f) => `#${f}`).join(', ')})` : 'Open Follow-ups'}
              </Link>
            </div>
          </div>
        </Card>

        <Card className="p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between border-b border-[#E2E8F0] pb-2">
            <div>
              <h2 className="text-sm font-bold text-[#172B4D]">Text Transcript Segments</h2>
              <p className="text-xs text-[#172B4D]/60">
                {call.transcript
                  ? `Model: ${call.transcript.model_used || 'N/A'} • Review: ${call.transcript.review_status}`
                  : 'No transcript stored for this call yet.'}
              </p>
            </div>
            {call.detected_language && <Badge tone="blue">Lang: {call.detected_language}</Badge>}
          </div>

          {segments.length === 0 ? (
            <EmptyState
              title="No transcript recorded"
              description="This call was registered without speech transcription segments."
            />
          ) : (
            <div className="space-y-2.5">
              {segments.map((seg, idx) => {
                const showTranslationBox =
                  needsEnglishTranslationUi(seg.text, seg.language) ||
                  Boolean(seg.translated_text_en) ||
                  seg.translation_status === 'failed' ||
                  seg.translation_status === 'outdated' ||
                  seg.translation_status === 'pending' ||
                  seg.translation_status === 'processing';
                const trMeta = getTranslationStatusMeta(seg.translation_status);

                return (
                  <div key={idx} className="rounded-lg border border-[#E2E8F0] bg-[#F4F7FB] p-3 text-xs">
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#172B4D]/65">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="navy">{seg.speaker_label}</Badge>
                        <span className="font-mono">
                          {seg.start_seconds.toFixed(1)}s – {seg.end_seconds.toFixed(1)}s
                        </span>
                        <Badge tone="blue">Language: {formatLanguageLabel(seg.language)}</Badge>
                      </div>
                      {seg.confidence !== null && <span>Conf: {Math.round(seg.confidence * 100)}%</span>}
                    </div>
                    <div className="mt-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-[#172B4D]/55">
                        Original
                      </span>
                      <textarea
                        rows={2}
                        disabled={!canEdit}
                        value={seg.text}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSegments((prev) =>
                            prev.map((s, i) => {
                              if (i !== idx) return s;
                              const markOutdated =
                                Boolean(s.translated_text_en) ||
                                (s.translation_status !== undefined &&
                                  s.translation_status !== null);
                              return {
                                ...s,
                                text: val,
                                is_edited: true,
                                translation_status: markOutdated ? 'outdated' : s.translation_status,
                              };
                            }),
                          );
                        }}
                        className="mt-0.5 w-full rounded border border-[#E2E8F0] bg-white p-2 text-xs text-[#172B4D]"
                      />
                    </div>
                    {showTranslationBox && (
                      <div className="mt-2 rounded-md border border-[#E2E8F0] bg-white p-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#173B67]">
                            <Languages className="h-3.5 w-3.5 text-[#1D4ED8]" />
                            <span>English</span>
                            <Badge tone={trMeta.tone}>{trMeta.label}</Badge>
                          </div>
                          {canEdit &&
                            (seg.translation_status === 'failed' ||
                              seg.translation_status === 'outdated' ||
                              (!seg.translated_text_en && seg.translation_status === 'pending')) && (
                              <Button
                                size="sm"
                                variant="outline"
                                type="button"
                                disabled={retranslatingIdx === idx}
                                onClick={() => void handleRetranslateSegment(idx)}
                                className="h-6 px-2 py-0 text-[11px]"
                              >
                                <RefreshCw className="h-3 w-3" />
                                {retranslatingIdx === idx
                                  ? 'Translating...'
                                  : seg.translation_status === 'outdated'
                                    ? 'Regenerate'
                                    : 'Retry'}
                              </Button>
                            )}
                        </div>
                        {seg.translated_text_en ? (
                          <p
                            className={`mt-1 text-xs ${
                              seg.translation_status === 'outdated'
                                ? 'text-[#172B4D]/60 line-through'
                                : 'text-[#172B4D]'
                            }`}
                          >
                            {seg.translated_text_en}
                          </p>
                        ) : seg.translation_status === 'failed' ? (
                          <p className="mt-1 text-[11px] text-[#DC2626]">
                            {seg.translation_error || 'Translation unavailable.'}
                          </p>
                        ) : (
                          <p className="mt-1 text-[11px] italic text-[#172B4D]/60">
                            English translation pending.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
