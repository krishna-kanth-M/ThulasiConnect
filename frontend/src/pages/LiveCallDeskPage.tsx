import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  Languages,
  Mic,
  MicOff,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  apiRequest,
  ApiError,
  buildLiveTranscriptionWsUrl,
  createLiveWsAuthPayload,
  getStoredToken,
} from '../services/api';
import { useAuth } from '../features/authentication/AuthContext';
import { MicrophoneControlPanel } from '../features/live-desk/MicrophoneControlPanel';
import { useMicrophoneStream } from '../features/live-desk/useMicrophoneStream';
import type {
  AIExtractResponse,
  CallDetailOut,
  CallOutcomeOut,
  CustomerOut,
  MedicineCatalogItemOut,
  MedicineRequestItem,
  SegmentTranslateResponse,
  ShopAidCatalogItemOut,
  TranscriptSegment,
  TranscriptionStatusOut,
} from '../types/api';
import {
  applyCatalogEntryToItem,
  canonicalizeUnitUi,
  computeItemPricingUi,
  createEmptyMedicineItem,
  isMeaningfulSegmentText,
  mergeExtractedMedicines,
  PACK_UNIT_OPTIONS,
  recalculateOrderTotalsUi,
} from '../features/live-desk/pricingUtils';
import {
  buildExtractionTranscript,
  formatLanguageLabel,
  getTranslationStatusMeta,
  needsEnglishTranslationUi,
  SUPPORTED_LANGUAGE_OPTIONS,
  type SupportedLanguageCode,
} from '../features/live-desk/translationUtils';
import { Badge, Button, Card, ErrorBanner, inputClass, PageHeader, useToast } from '../components/ui';

export function LiveCallDeskPage() {
  const { user, hasRole, hasPermission } = useAuth();
  const { notify } = useToast();
  const canEditCatalogPrices = hasPermission('catalog:manage_prices');

  // Left Panel — Call Registration & Customer
  const [activeCall, setActiveCall] = useState<CallDetailOut | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerMatches, setCustomerMatches] = useState<CustomerOut[]>([]);
  const [callDirection, setCallDirection] = useState<'inbound' | 'outbound'>('inbound');
  const [callSourceType, setCallSourceType] = useState<'browser_microphone_test' | 'manual_telephone_call'>(
    'browser_microphone_test',
  );
  const [outcomeCode, setOutcomeCode] = useState('medicine_inquiry_logged');
  const [callSummary, setCallSummary] = useState('');
  const [registeringCall, setRegisteringCall] = useState(false);

  // Center Panel — Live In-Memory Transcription
  const [language, setLanguage] = useState<SupportedLanguageCode>('auto');
  const [autoTranslate, setAutoTranslate] = useState(false);
  const [speakerLabel, setSpeakerLabel] = useState<'Unknown speaker' | 'Speaker 1' | 'Speaker 2'>('Unknown speaker');
  const [micActive, setMicActive] = useState(false);
  const [wsStatus, setWsStatus] = useState<
    'idle' | 'connecting' | 'listening' | 'processing' | 'reconnecting' | 'error'
  >('idle');
  const [providerState, setProviderState] = useState<
    | 'Sarvam Connecting'
    | 'Sarvam Active'
    | 'Sarvam Reconnecting'
    | 'Faster-Whisper Fallback Active'
    | 'Transcription Error'
    | 'Stopped'
  >('Stopped');
  const [isRealtimeStreaming, setIsRealtimeStreaming] = useState<boolean | null>(null);
  const [reconnectInfo, setReconnectInfo] = useState<string | null>(null);
  const [bufferWarning, setBufferWarning] = useState<string | null>(null);
  const [detectedLanguage, setDetectedLanguage] = useState<string | null>(null);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [partialCaption, setPartialCaption] = useState<{
    text: string;
    language: string | null;
    utteranceIdx?: number;
  } | null>(null);
  const [manualLine, setManualLine] = useState('');
  const [transcriptionError, setTranscriptionError] = useState<string | null>(null);
  const [providerWarning, setProviderWarning] = useState<string | null>(null);
  const [activeProviderLabel, setActiveProviderLabel] = useState<string | null>(null);
  const [activeModelUsed, setActiveModelUsed] = useState<string | null>(null);
  const [savingTranscript, setSavingTranscript] = useState(false);

  // Right Panel — AI Extraction & Employee Confirmation
  const [extractingAi, setExtractingAi] = useState(false);
  const [aiResult, setAiResult] = useState<AIExtractResponse | null>(null);
  const [items, setItems] = useState<MedicineRequestItem[]>([createEmptyMedicineItem()]);
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const [employeeNotes, setEmployeeNotes] = useState('');
  const [followupDueAt, setFollowupDueAt] = useState('');
  const [createFollowup, setCreateFollowup] = useState(true);
  const [savingRequest, setSavingRequest] = useState(false);

  // Medicine Catalogue Search & Inline Price Edit (DB-backed)
  const [medCatalogQuery, setMedCatalogQuery] = useState('');
  const [medCatalogHits, setMedCatalogHits] = useState<MedicineCatalogItemOut[]>([]);
  const [searchingMedCatalog, setSearchingMedCatalog] = useState(false);
  const [editingPriceItemIdx, setEditingPriceItemIdx] = useState<number | null>(null);
  const [editingPriceDraft, setEditingPriceDraft] = useState('');
  const [savingCatalogPrice, setSavingCatalogPrice] = useState(false);

  // ShopAid CSV Reference Lookup (strictly read-only reference)
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogHits, setCatalogHits] = useState<ShopAidCatalogItemOut[]>([]);

  // Audio/WebSocket refs (strictly in-memory, discarded immediately on stop/unmount)
  const wsRef = useRef<WebSocket | null>(null);
  const wsExpectedCloseRef = useRef(false);
  const custSearchTimerRef = useRef<number | null>(null);
  const extractTimerRef = useRef<number | null>(null);
  const lastExtractedFingerprintRef = useRef<string>('');
  const latestExtractSeqRef = useRef<number>(0);

  const closeSocketOnly = (sendStop = false) => {
    wsExpectedCloseRef.current = true;
    if (wsRef.current) {
      if (sendStop && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'stop' }));
      } else {
        wsRef.current.close();
      }
      wsRef.current = null;
    }
  };

  const mic = useMicrophoneStream({
    onUnexpectedDisconnect: (reason) => {
      closeSocketOnly(true);
      setMicActive(false);
      setWsStatus('idle');
      setTranscriptionError(reason);
      notify('Active microphone disconnected. Interaction data & transcript preserved.', 'error');
    },
  });

  const { data: outcomes } = useQuery({
    queryKey: ['call-outcomes'],
    queryFn: () => apiRequest<CallOutcomeOut[]>('/api/call-outcomes'),
    staleTime: 300_000,
  });

  const { data: sttStatus } = useQuery({
    queryKey: ['transcription', 'status'],
    queryFn: () => apiRequest<TranscriptionStatusOut>('/api/transcription/status'),
    staleTime: 60_000,
  });

  const cleanupAudioAndSocket = (sendStop = false) => {
    try {
      mic.stop();
      closeSocketOnly(sendStop);
    } finally {
      setMicActive(false);
    }
  };

  useEffect(() => {
    return () => {
      if (extractTimerRef.current) {
        window.clearTimeout(extractTimerRef.current);
      }
      cleanupAudioAndSocket(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSearchCustomers = (val: string) => {
    setCustomerPhone(val);
    if (custSearchTimerRef.current) {
      window.clearTimeout(custSearchTimerRef.current);
    }
    if (val.trim().length < 3) {
      setCustomerMatches([]);
      return;
    }
    custSearchTimerRef.current = window.setTimeout(async () => {
      try {
        const hits = await apiRequest<CustomerOut[]>(
          `/api/customers?search=${encodeURIComponent(val.trim())}&limit=5`,
        );
        setCustomerMatches(hits);
      } catch {
        setCustomerMatches([]);
      }
    }, 250);
  };

  const handleResetCallDesk = () => {
    cleanupAudioAndSocket(false);
    setActiveCall(null);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerMatches([]);
    setCallSummary('');
    setSegments([]);
    setPartialCaption(null);
    setManualLine('');
    setAiResult(null);
    setDetectedLanguage(null);
    setTranscriptionError(null);
    setProviderWarning(null);
    setBufferWarning(null);
    setActiveProviderLabel(null);
    setActiveModelUsed(null);
    setWsStatus('idle');
    setProviderState('Stopped');
    setIsRealtimeStreaming(null);
    setReconnectInfo(null);
    setPriority('normal');
    setEmployeeNotes('');
    setFollowupDueAt('');
    setEditingPriceItemIdx(null);
    setMedCatalogHits([]);
    if (extractTimerRef.current) {
      window.clearTimeout(extractTimerRef.current);
      extractTimerRef.current = null;
    }
    lastExtractedFingerprintRef.current = '';
    latestExtractSeqRef.current += 1;
    setItems([createEmptyMedicineItem()]);
    notify('Live Call Desk reset for next call.', 'info');
  };

  const handleRegisterCall = async () => {
    setRegisteringCall(true);
    try {
      const created = await apiRequest<CallDetailOut>('/api/calls', {
        method: 'POST',
        body: {
          customer_name: customerName.trim() || undefined,
          customer_phone: customerPhone.trim() || undefined,
          call_direction: callDirection,
          call_source_type: callSourceType,
          audio_input_type: mic.audioInputType,
          outcome_code: outcomeCode || undefined,
          summary: callSummary.trim() || undefined,
          registration_status: 'registered',
        },
      });
      setActiveCall(created);
      notify(`Call registered (${created.call_reference}).`);
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : 'Failed to register call.', 'error');
    } finally {
      setRegisteringCall(false);
    }
  };

  const handleStartMicrophone = async () => {
    if (mic.mode === 'testing' || wsStatus === 'connecting') {
      if (mic.mode === 'testing') {
        setTranscriptionError('Stop local Test Microphone mode before starting an active interaction.');
      }
      return;
    }
    closeSocketOnly(false);
    setTranscriptionError(null);
    setProviderWarning(null);
    const token = getStoredToken();
    if (!token) {
      setTranscriptionError('Session token missing. Please sign in again.');
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setTranscriptionError(
        'Browser microphone API is unavailable in this context. Use manual transcript entry as fallback.',
      );
      return;
    }

    try {
      wsExpectedCloseRef.current = false;
      setReconnectInfo(null);
      setBufferWarning(null);
      setProviderWarning(null);
      setTranscriptionError(null);
      setWsStatus('connecting');
      setProviderState(
        sttStatus?.speech_to_text?.active_provider === 'faster_whisper'
          ? 'Faster-Whisper Fallback Active'
          : 'Sarvam Connecting',
      );
      setIsRealtimeStreaming(sttStatus?.speech_to_text?.active_provider !== 'faster_whisper');
      const wsUrl = buildLiveTranscriptionWsUrl();
      const ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;
      let authReady = false;

      ws.onopen = () => {
        // Priority 1/2/3 security contract: send JWT strictly in the first WebSocket JSON frame, never in query strings.
        ws.send(JSON.stringify(createLiveWsAuthPayload(token, language, 16000, speakerLabel, autoTranslate)));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'ready') {
            authReady = true;
            const supportsStream =
              typeof msg.supports_streaming === 'boolean'
                ? msg.supports_streaming
                : msg.provider === 'sarvam';
            setIsRealtimeStreaming(supportsStream);
            setProviderState(
              msg.provider === 'sarvam' ? 'Sarvam Active' : 'Faster-Whisper Fallback Active',
            );
            if (msg.provider_name || msg.provider) {
              setActiveProviderLabel(msg.provider_name || msg.provider);
            }
            if (msg.model_used) {
              setActiveModelUsed(msg.model_used);
            }
            if (msg.configured === false && !msg.fallback_enabled) {
              setProviderWarning(
                `Primary STT provider (${msg.provider_name || msg.provider}) is not configured yet and automatic fallback is disabled.`,
              );
            }

            void mic
              .startPcmStreaming((pcmBuffer) => {
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(pcmBuffer);
                }
              })
              .then(() => {
                setMicActive(true);
                setWsStatus('listening');
                notify(
                  'Microphone active via AudioWorklet (16 kHz mono linear16 PCM — no audio saved).',
                  'info',
                );
              })
              .catch((micErr) => {
                closeSocketOnly(false);
                setMicActive(false);
                setWsStatus('error');
                setProviderState('Transcription Error');
                setTranscriptionError(
                  micErr instanceof Error ? micErr.message : 'Unable to start AudioWorklet microphone capture.',
                );
              });
          } else if (msg.type === 'provider_warning') {
            setProviderWarning(
              msg.message || 'Sarvam unavailable — Faster-Whisper fallback active. Transcription may be delayed.',
            );
            setProviderState('Faster-Whisper Fallback Active');
            setIsRealtimeStreaming(false);
            setWsStatus('listening');
            setReconnectInfo(null);
            setActiveProviderLabel('Faster-Whisper (Delayed Batch Fallback)');
          } else if (msg.type === 'buffer_warning') {
            setBufferWarning(
              msg.message || 'In-memory audio buffer reached capacity; oldest unconfirmed audio trimmed.',
            );
          } else if (msg.type === 'status') {
            if (msg.state === 'processing') {
              setWsStatus('processing');
              setReconnectInfo(null);
            } else if (msg.state === 'reconnecting') {
              setWsStatus('reconnecting');
              setProviderState('Sarvam Reconnecting');
              if (typeof msg.attempt === 'number' && typeof msg.max_attempts === 'number') {
                setReconnectInfo(`Attempt ${msg.attempt}/${msg.max_attempts}`);
              } else {
                setReconnectInfo('Reconnecting stream...');
              }
            } else if (msg.state === 'error') {
              setWsStatus('error');
              setProviderState('Transcription Error');
              setReconnectInfo(null);
            } else {
              setWsStatus('listening');
              setReconnectInfo(null);
              if (msg.provider === 'faster_whisper') {
                setProviderState('Faster-Whisper Fallback Active');
                setIsRealtimeStreaming(false);
              } else if (msg.provider === 'sarvam') {
                setProviderState('Sarvam Active');
                setIsRealtimeStreaming(true);
              } else {
                setProviderState((prev) =>
                  prev === 'Faster-Whisper Fallback Active' ? prev : 'Sarvam Active',
                );
              }
            }
          } else if (msg.type === 'partial') {
            const partialText = typeof msg.text === 'string' ? msg.text.trim() : '';
            if (partialText) {
              setPartialCaption({
                text: partialText,
                language: msg.language || null,
                utteranceIdx: typeof msg.utterance_idx === 'number' ? msg.utterance_idx : undefined,
              });
            } else {
              setPartialCaption(null);
            }
          } else if (msg.type === 'segments') {
            setPartialCaption(null);
            if (msg.detected_language) setDetectedLanguage(msg.detected_language);
            if (msg.model_used) setActiveModelUsed(msg.model_used);
            if (msg.provider) {
              setActiveProviderLabel(
                msg.fallback_used ? `${msg.provider} (Fallback from ${msg.primary_provider})` : msg.provider,
              );
            }
            if (Array.isArray(msg.segments) && msg.segments.length > 0) {
              setSegments((prev) => {
                const next = [...prev];
                for (const incoming of msg.segments as TranscriptSegment[]) {
                  const normText = (incoming.text || '').trim();
                  if (!normText) continue;
                  const alreadyExists = next.some(
                    (existing) =>
                      (typeof incoming.sequence_index === 'number' &&
                        existing.sequence_index === incoming.sequence_index &&
                        existing.provider === incoming.provider) ||
                      (existing.text.trim().toLowerCase() === normText.toLowerCase() &&
                        Math.abs((existing.start_seconds ?? 0) - (incoming.start_seconds ?? 0)) < 0.05),
                  );
                  if (!alreadyExists) {
                    next.push(incoming);
                  }
                }
                return next;
              });
            }
          } else if (msg.type === 'translation_update') {
            setSegments((prev) =>
              prev.map((seg) => {
                if (seg.sequence_index !== msg.sequence_index) return seg;
                if (
                  typeof msg.source_text === 'string' &&
                  seg.text.trim() !== msg.source_text.trim()
                ) {
                  return seg;
                }
                return {
                  ...seg,
                  language: msg.detected_source_language || seg.language,
                  translated_text_en:
                    msg.translated_text_en !== undefined
                      ? msg.translated_text_en
                      : seg.translated_text_en,
                  translation_status: msg.translation_status || seg.translation_status,
                  translation_model: msg.translation_model || seg.translation_model,
                  translation_error:
                    msg.translation_error !== undefined ? msg.translation_error : null,
                  translation_updated_at:
                    msg.translation_updated_at || seg.translation_updated_at,
                  latency_ms:
                    typeof msg.latency_ms === 'number' ? msg.latency_ms : seg.latency_ms,
                };
              }),
            );
          } else if (msg.type === 'stopped') {
            wsExpectedCloseRef.current = true;
            setReconnectInfo(null);
            setPartialCaption(null);
            setWsStatus('idle');
            setProviderState('Stopped');
            setMicActive(false);
          } else if (msg.type === 'error') {
            setReconnectInfo(null);
            setTranscriptionError(msg.message || 'Transcription error.');
            setWsStatus('error');
            setProviderState('Transcription Error');
          }
        } catch {
          // ignore non-JSON frame
        }
      };

      ws.onerror = () => {
        setReconnectInfo(null);
        setTranscriptionError('WebSocket connection error during live transcription.');
        setWsStatus('error');
        setProviderState('Transcription Error');
        cleanupAudioAndSocket(false);
      };

      ws.onclose = (event) => {
        const expected = wsExpectedCloseRef.current;
        wsExpectedCloseRef.current = false;
        mic.stop();
        wsRef.current = null;
        setMicActive(false);
        setReconnectInfo(null);
        if (!authReady && event.code !== 1000) {
          setWsStatus('error');
          setProviderState('Transcription Error');
          setTranscriptionError(
            (prev) => prev || 'WebSocket authentication or permission check rejected this session.',
          );
          return;
        }
        if (!expected && event.code !== 1000) {
          setWsStatus('error');
          setProviderState('Transcription Error');
          setTranscriptionError(
            (prev) =>
              prev ||
              'Live transcription WebSocket disconnected unexpectedly. Captured transcript segments have been preserved.',
          );
          return;
        }
        setWsStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
        setProviderState((prev) => (prev === 'Transcription Error' ? prev : 'Stopped'));
      };
    } catch (err) {
      cleanupAudioAndSocket(false);
      setWsStatus('error');
      setProviderState('Transcription Error');
      setTranscriptionError(
        err instanceof Error
          ? `Microphone permission or capture failed: ${err.message}`
          : 'Microphone access denied.',
      );
    }
  };

  const handleStopMicrophone = () => {
    cleanupAudioAndSocket(true);
    setPartialCaption(null);
    setWsStatus('idle');
    setProviderState('Stopped');
    notify('Microphone stopped. Temporary audio buffers discarded.', 'info');
  };

  const translateSegment = async (idx: number, segSnapshot: TranscriptSegment) => {
    const cleanText = segSnapshot.text.trim();
    if (!cleanText) return;
    setSegments((prev) =>
      prev.map((s, i) =>
        i === idx ? { ...s, translation_status: 'processing', translation_error: null } : s,
      ),
    );
    try {
      const res = await apiRequest<SegmentTranslateResponse>('/api/transcription/translate', {
        method: 'POST',
        body: {
          text: cleanText,
          source_language: segSnapshot.language || language,
          call_id: activeCall?.id,
          sequence_index: segSnapshot.sequence_index,
          expected_source_text: cleanText,
        },
      });
      setSegments((prev) =>
        prev.map((s, i) => {
          if (i !== idx || s.text.trim() !== cleanText) return s;
          return {
            ...s,
            language: res.detected_source_language || s.language,
            translated_text_en: res.translated_text_en,
            translation_status: res.translation_status,
            translation_model: res.translation_model,
            translation_error: res.translation_error,
            translation_updated_at: res.translation_updated_at,
            latency_ms: res.latency_ms,
          };
        }),
      );
      if (res.translation_status === 'failed') {
        notify(res.translation_error || 'Translation failed. Original text preserved.', 'error');
      }
    } catch (err) {
      const message = err instanceof ApiError ? err.detail : 'Translation request failed.';
      setSegments((prev) =>
        prev.map((s, i) =>
          i === idx && s.text.trim() === cleanText
            ? { ...s, translation_status: 'failed', translation_error: message }
            : s,
        ),
      );
      notify(message, 'error');
    }
  };

  const handleAddManualSegment = () => {
    const trimmed = manualLine.trim();
    if (!trimmed) return;
    const targetLang = language === 'auto' ? 'auto' : language;
    const needsTr = needsEnglishTranslationUi(trimmed, targetLang);
    const shouldTranslate = autoTranslate && needsTr;
    const nextIdx = segments.length;
    const newSeg: TranscriptSegment = {
      sequence_index: nextIdx,
      speaker_label: speakerLabel,
      start_seconds: nextIdx * 4,
      end_seconds: nextIdx * 4 + 4,
      text: trimmed,
      language: targetLang,
      confidence: null,
      is_edited: true,
      translation_status: shouldTranslate ? 'pending' : undefined,
    };
    setSegments((prev) => [...prev, newSeg]);
    setManualLine('');
    if (shouldTranslate) {
      void translateSegment(nextIdx, newSeg);
    }
  };

  const handleSaveTranscript = async () => {
    if (!activeCall) {
      notify('Register the call on the Left Panel before saving the transcript.', 'error');
      return;
    }
    if (segments.length === 0) {
      notify('Add or transcribe at least one segment before saving.', 'error');
      return;
    }
    setSavingTranscript(true);
    try {
      await apiRequest(`/api/calls/${activeCall.id}/transcript`, {
        method: 'POST',
        body: {
          language_detected: detectedLanguage || (language === 'auto' ? 'ta-en' : language),
          model_used:
            activeModelUsed ||
            sttStatus?.speech_to_text?.model_identifier ||
            sttStatus?.speech_to_text?.active_provider ||
            undefined,
          review_status: segments.some((s) => s.is_edited) ? 'employee_edited' : 'ai_generated',
          segments: segments.map((s, idx) => ({ ...s, sequence_index: idx })),
          ai_extraction_json: aiResult ? JSON.stringify(aiResult) : undefined,
        },
      });
      notify('Transcript saved (text-only; zero audio stored).');
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : 'Failed to save transcript.', 'error');
    } finally {
      setSavingTranscript(false);
    }
  };

  const runMedicineExtraction = async (fullText: string, options: { isManual: boolean }) => {
    const seq = ++latestExtractSeqRef.current;
    setExtractingAi(true);
    try {
      const res = await apiRequest<AIExtractResponse>('/api/transcription/extract', {
        method: 'POST',
        body: { transcript_text: fullText, language_hint: detectedLanguage || language },
      });
      if (seq !== latestExtractSeqRef.current) {
        return;
      }
      setAiResult(res);
      if (res.summary_suggestion && !callSummary) {
        setCallSummary(res.summary_suggestion);
      }
      if (res.medicines.length > 0) {
        const mappedList: MedicineRequestItem[] = res.medicines.map((m) => {
          const unit = m.quantity_unit ? canonicalizeUnitUi(m.quantity_unit) : '';
          const mapped: MedicineRequestItem = {
            catalog_item_id: m.catalog_item_id ?? null,
            medicine_name: m.medicine_name,
            strength: m.strength || '',
            dosage_form: m.dosage_form || '',
            quantity: m.quantity || '',
            quantity_value: m.quantity_value || '',
            quantity_unit: unit || (m.pack_unit ? canonicalizeUnitUi(m.pack_unit) : ''),
            availability_status: 'unknown',
            price_inquiry: m.pricing_question || Boolean(m.unit_price),
            quoted_price: m.unit_price && m.pack_unit ? `₹${m.unit_price} / ${m.pack_unit}` : '',
            unit_price: m.unit_price ?? null,
            line_total: m.line_total ?? null,
            catalog_match_status: m.catalog_match_status,
            price_status: m.price_status,
            pack_size: m.pack_size ?? null,
            pack_unit: m.pack_unit ?? null,
            requires_confirmation: m.requires_confirmation,
            confidence: m.confidence ?? null,
            candidate_matches: m.candidate_matches || [],
            is_test_seed: Boolean(m.candidate_matches?.some((c) => c.id === m.catalog_item_id && c.is_test_seed)),
            // Never automatically mark AI-suggested medicines as Employee Confirmed
            verification_status: m.verification_status === 'missing_info' ? 'missing_info' : 'ai_suggested',
            is_manually_edited: false,
            notes: m.notes || '',
          };
          const priced = computeItemPricingUi(mapped);
          return { ...mapped, line_total: priced.lineTotalFormatted, price_status: priced.priceStatus };
        });
        setItems((prev) => mergeExtractedMedicines(prev, mappedList));
      }
      if (options.isManual) {
        notify(
          `Extracted ${res.medicines.length} item(s) (${res.model_used}). Review quantities, catalogue matches, and confirm before saving.`,
          'info',
        );
      }
    } catch (err) {
      if (options.isManual) {
        notify(err instanceof ApiError ? err.detail : 'AI extraction failed.', 'error');
      }
    } finally {
      if (seq === latestExtractSeqRef.current) {
        setExtractingAi(false);
      }
    }
  };

  // Automatic non-blocking extraction triggered whenever meaningful finalized transcript segments arrive
  useEffect(() => {
    const finalizedMeaningful = segments.filter(
      (seg) => seg.is_final !== false && isMeaningfulSegmentText(seg.text),
    );
    if (finalizedMeaningful.length === 0) return;

    const fingerprint = `${activeCall?.id ?? 'draft'}::${finalizedMeaningful
      .map((s) => `${s.id ?? s.sequence_index}:${s.text.trim()}`)
      .join('|')}`;
    if (fingerprint === lastExtractedFingerprintRef.current) {
      return;
    }

    if (extractTimerRef.current) {
      window.clearTimeout(extractTimerRef.current);
    }
    extractTimerRef.current = window.setTimeout(() => {
      const fullText = buildExtractionTranscript(finalizedMeaningful);
      if (fullText.length < 3 || !isMeaningfulSegmentText(fullText)) {
        return;
      }
      lastExtractedFingerprintRef.current = fingerprint;
      void runMedicineExtraction(fullText, { isManual: false });
    }, 220);

    return () => {
      if (extractTimerRef.current) {
        window.clearTimeout(extractTimerRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segments, activeCall?.id]);

  const handleExtractAI = async () => {
    const finalizedMeaningful = segments.filter(
      (seg) => seg.is_final !== false && isMeaningfulSegmentText(seg.text),
    );
    const fullText = buildExtractionTranscript(finalizedMeaningful.length > 0 ? finalizedMeaningful : segments);
    if (fullText.length < 3 || !isMeaningfulSegmentText(fullText)) {
      notify('Transcript has no complete medicine inquiry yet. Capture or type conversation text first.', 'error');
      return;
    }
    lastExtractedFingerprintRef.current = `${activeCall?.id ?? 'draft'}::${finalizedMeaningful
      .map((s) => `${s.id ?? s.sequence_index}:${s.text.trim()}`)
      .join('|')}`;
    await runMedicineExtraction(fullText, { isManual: true });
  };

  const handleSearchMedCatalog = async () => {
    setSearchingMedCatalog(true);
    try {
      const qParam = medCatalogQuery.trim() ? `?q=${encodeURIComponent(medCatalogQuery.trim())}` : '';
      const res = await apiRequest<MedicineCatalogItemOut[]>(`/api/catalog${qParam}`);
      setMedCatalogHits(res);
    } catch {
      setMedCatalogHits([]);
    } finally {
      setSearchingMedCatalog(false);
    }
  };

  const handleSaveCatalogPrice = async (itemIdx: number, catalogId: number) => {
    const trimmed = editingPriceDraft.trim();
    if (trimmed && !/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
      notify('Enter a valid non-negative price (up to 2 decimal places).', 'error');
      return;
    }
    setSavingCatalogPrice(true);
    try {
      const updated = await apiRequest<MedicineCatalogItemOut>(`/api/catalog/${catalogId}`, {
        method: 'PATCH',
        body: trimmed ? { price_per_pack: trimmed } : { clear_price: true },
      });
      setItems((prev) =>
        prev.map((x, idx) => (idx === itemIdx ? applyCatalogEntryToItem(x, updated) : x)),
      );
      setEditingPriceItemIdx(null);
      setEditingPriceDraft('');
      notify(`Catalogue price updated to ${updated.price_per_pack ? `₹${updated.price_per_pack}` : 'Unavailable'}.`);
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : 'Failed to update catalogue price.', 'error');
    } finally {
      setSavingCatalogPrice(false);
    }
  };

  const handleSearchCatalog = async () => {
    if (!catalogQuery.trim()) return;
    try {
      const res = await apiRequest<ShopAidCatalogItemOut[]>(
        `/api/integrations/shopaid/catalog?q=${encodeURIComponent(catalogQuery.trim())}`,
      );
      setCatalogHits(res);
    } catch {
      setCatalogHits([]);
    }
  };

  const handleSaveRequestAndClose = async (closeCallAfter: boolean) => {
    const validItems = items.filter((i) => i.medicine_name.trim().length > 0);
    if (validItems.length === 0) {
      notify('Enter at least one medicine item before saving.', 'error');
      return;
    }
    const unconfirmed = validItems.filter((i) => i.verification_status !== 'employee_confirmed');
    if (unconfirmed.length > 0) {
      notify(
        'Please review and explicitly click "Confirm" on all AI-suggested medicine items before saving.',
        'error',
      );
      return;
    }
    if (!customerName.trim() || !customerPhone.trim()) {
      notify('Customer name and phone number are required to track a medicine request.', 'error');
      return;
    }

    setSavingRequest(true);
    try {
      let callId = activeCall?.id;
      if (!callId) {
        const createdCall = await apiRequest<CallDetailOut>('/api/calls', {
          method: 'POST',
          body: {
            customer_name: customerName.trim(),
            customer_phone: customerPhone.trim(),
            call_direction: callDirection,
            call_source_type: callSourceType,
            outcome_code: outcomeCode || undefined,
            summary: callSummary.trim() || undefined,
            registration_status: closeCallAfter ? 'completed' : 'registered',
            ended_at: closeCallAfter ? new Date().toISOString() : undefined,
          },
        });
        setActiveCall(createdCall);
        callId = createdCall.id;
      } else {
        await apiRequest(`/api/calls/${callId}`, {
          method: 'PATCH',
          body: {
            customer_name: customerName.trim(),
            customer_phone: customerPhone.trim(),
            outcome_code: outcomeCode || undefined,
            summary: callSummary.trim() || undefined,
            registration_status: closeCallAfter ? 'completed' : 'registered',
            ended_at: closeCallAfter ? new Date().toISOString() : undefined,
          },
        });
      }

      if (segments.length > 0 && callId) {
        await apiRequest(`/api/calls/${callId}/transcript`, {
          method: 'POST',
          body: {
            language_detected: detectedLanguage || (language === 'auto' ? 'ta-en' : language),
            model_used:
              activeModelUsed ||
              sttStatus?.speech_to_text?.model_identifier ||
              sttStatus?.speech_to_text?.active_provider ||
              undefined,
            review_status: 'employee_edited',
            segments: segments.map((s, idx) => ({ ...s, sequence_index: idx })),
            ai_extraction_json: aiResult ? JSON.stringify(aiResult) : undefined,
          },
        });
      }

      const dueIso = followupDueAt ? new Date(followupDueAt).toISOString() : undefined;
      const savedReq = await apiRequest('/api/requests', {
        method: 'POST',
        body: {
          call_id: callId,
          customer_name: customerName.trim(),
          customer_phone: customerPhone.trim(),
          priority,
          employee_notes: employeeNotes.trim() || undefined,
          required_followup_at: dueIso,
          create_followup: Boolean(createFollowup && dueIso),
          items: validItems.map((i) => {
            const qtyLabel =
              i.quantity_value && i.quantity_unit
                ? `${i.quantity_value} ${i.quantity_unit}`
                : i.quantity || null;
            const priced = computeItemPricingUi(i);
            return {
              catalog_item_id: i.catalog_item_id ?? null,
              medicine_name: i.medicine_name.trim(),
              strength: i.strength || null,
              dosage_form: i.dosage_form || null,
              quantity: qtyLabel,
              quantity_value: i.quantity_value ? i.quantity_value : null,
              quantity_unit: i.quantity_unit ? canonicalizeUnitUi(i.quantity_unit) : null,
              availability_status: i.availability_status,
              price_inquiry: i.price_inquiry || Boolean(i.unit_price),
              quoted_price: priced.lineTotalFormatted
                ? `₹${priced.lineTotalFormatted}`
                : i.quoted_price || null,
              unit_price: i.unit_price ? i.unit_price : null,
              line_total: priced.lineTotalFormatted ? priced.lineTotalFormatted : null,
              verification_status: i.verification_status,
              notes: i.notes || null,
            };
          }),
        },
      });
      notify(
        `Saved confirmed request ${(savedReq as any).request_reference}${createFollowup && dueIso ? ' + callback reminder' : ''}.`,
      );
      if (closeCallAfter) {
        cleanupAudioAndSocket(true);
      }
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : 'Failed to save request.', 'error');
    } finally {
      setSavingRequest(false);
    }
  };

  if (hasRole('owner')) {
    return null;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Live Call Desk"
        subtitle="Authorized in-memory speech transcription, employee-verified medicine request intake, and follow-up scheduling."
        actions={
          <div className="flex items-center gap-2">
            {micActive ? (
              <Badge tone="red">
                <Mic className="h-3.5 w-3.5" />
                ACTIVE INTERACTION — IN-MEMORY ONLY
              </Badge>
            ) : mic.mode === 'testing' ? (
              <Badge tone="blue">Test Microphone Mode (Offline)</Badge>
            ) : (
              <Badge tone="neutral">Microphone Idle</Badge>
            )}
            <Badge tone="blue">Zero Audio Storage</Badge>
          </div>
        }
      />

      {/* 3-Panel Enterprise Call Desk Grid */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* LEFT PANEL: Call Registration & Customer */}
        <Card className="p-4 xl:col-span-3">
          <h2 className="border-b border-[#E2E8F0] pb-2.5 text-sm font-bold text-[#172B4D]">
            1. Call Registration & Customer
          </h2>

          <div className="mt-3 space-y-3 text-xs">
            <div className="rounded-lg bg-[#F4F7FB] p-2.5">
              <div className="text-[#172B4D]/60">Employee / Branch</div>
              <div className="font-semibold text-[#172B4D]">{user?.full_name}</div>
              <div className="text-[#172B4D]/70">{user?.branch_name || 'Organization Scope'}</div>
              {activeCall && (
                <div className="mt-1 font-mono text-[11px] text-[#1D4ED8]">Ref: {activeCall.call_reference}</div>
              )}
            </div>

            <div>
              <label className="mb-1 block font-semibold">Call Source Type</label>
              <select
                value={callSourceType}
                onChange={(e) => setCallSourceType(e.target.value as any)}
                className={inputClass}
              >
                <option value="browser_microphone_test">Browser Microphone Prototype</option>
                <option value="manual_telephone_call">Manually Registered Telephone Call</option>
                <option value="verified_telephony_integration" disabled>
                  Verified Telephony Integration (Disconnected)
                </option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-semibold">Call Direction</label>
              <select
                value={callDirection}
                onChange={(e) => setCallDirection(e.target.value as any)}
                className={inputClass}
              >
                <option value="inbound">Inbound (Customer Called)</option>
                <option value="outbound">Outbound (Pharmacy Callback)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-semibold">Customer Name *</label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g. Ramesh Kumar"
                className={inputClass}
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold">Customer Phone (Autocomplete) *</label>
              <input
                type="tel"
                value={customerPhone}
                onChange={(e) => void handleSearchCustomers(e.target.value)}
                placeholder="e.g. 9840012345"
                className={inputClass}
              />
              {customerMatches.length > 0 && (
                <div className="mt-1 rounded-lg border border-[#E2E8F0] bg-[#F4F7FB] p-1.5 space-y-1">
                  {customerMatches.map((cm) => (
                    <button
                      key={cm.id}
                      type="button"
                      onClick={() => {
                        setCustomerName(cm.full_name);
                        setCustomerPhone(cm.phone_number);
                        setCustomerMatches([]);
                      }}
                      className="flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-white cursor-pointer"
                    >
                      <span className="font-semibold text-[#172B4D]">{cm.full_name}</span>
                      <span className="font-mono text-[11px] text-[#1D4ED8]">{cm.phone_number}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block font-semibold">Call Outcome</label>
              <select
                value={outcomeCode}
                onChange={(e) => setOutcomeCode(e.target.value)}
                className={inputClass}
              >
                {(outcomes || []).map((o) => (
                  <option key={o.code} value={o.code}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block font-semibold">Call Summary</label>
              <textarea
                rows={3}
                value={callSummary}
                onChange={(e) => setCallSummary(e.target.value)}
                placeholder="Concise summary of inquiry..."
                className={inputClass}
              />
            </div>

            <Button
              type="button"
              variant="ai"
              className="w-full"
              disabled={registeringCall || Boolean(activeCall)}
              onClick={handleRegisterCall}
            >
              {activeCall ? `Registered: ${activeCall.call_reference}` : registeringCall ? 'Registering...' : 'Register Call Session'}
            </Button>
            <Button type="button" variant="outline" size="sm" className="w-full" onClick={handleResetCallDesk}>
              Start Next Call (Reset Desk)
            </Button>
          </div>
        </Card>

        {/* CENTER PANEL: Live Transcription Workspace */}
        <Card className="flex flex-col p-4 xl:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2.5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-[#172B4D]">2. Live Transcription</h2>
                <Badge
                  tone={
                    providerState === 'Sarvam Active'
                      ? 'green'
                      : providerState === 'Sarvam Reconnecting' ||
                          providerState === 'Faster-Whisper Fallback Active'
                        ? 'amber'
                        : providerState === 'Transcription Error'
                          ? 'red'
                          : 'blue'
                  }
                >
                  {providerState === 'Stopped'
                    ? `Ready: ${activeProviderLabel || sttStatus?.speech_to_text?.display_name || 'Sarvam AI'}`
                    : providerState}
                  {providerState === 'Sarvam Reconnecting' && reconnectInfo ? ` (${reconnectInfo})` : ''}
                </Badge>
                {isRealtimeStreaming !== null && providerState !== 'Stopped' && (
                  <Badge tone={isRealtimeStreaming ? 'blue' : 'amber'}>
                    {isRealtimeStreaming ? 'Realtime Streaming' : 'Delayed Batch Processing'}
                  </Badge>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#172B4D]/60">
                <span>WS Status:</span>
                <Badge
                  tone={
                    wsStatus === 'listening'
                      ? 'green'
                      : wsStatus === 'reconnecting'
                        ? 'amber'
                        : wsStatus === 'error'
                          ? 'red'
                          : wsStatus === 'connecting' || wsStatus === 'processing'
                            ? 'blue'
                            : 'neutral'
                  }
                >
                  {wsStatus.toUpperCase()}
                  {reconnectInfo ? ` (${reconnectInfo})` : ''}
                </Badge>
                {detectedLanguage ? <span>• Detected: {detectedLanguage}</span> : null}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {!micActive ? (
                <Button
                  size="sm"
                  onClick={handleStartMicrophone}
                  disabled={mic.mode === 'testing' || wsStatus === 'connecting'}
                  title={
                    mic.mode === 'testing'
                      ? 'Stop Test Microphone before starting active streaming'
                      : 'Start authorized live interaction streaming'
                  }
                >
                  <Mic className="h-3.5 w-3.5" />
                  Start Mic
                </Button>
              ) : (
                <Button size="sm" variant="danger" onClick={handleStopMicrophone}>
                  <MicOff className="h-3.5 w-3.5" />
                  Stop Mic Immediately
                </Button>
              )}
            </div>
          </div>

          <div className="mt-3">
            <MicrophoneControlPanel
              devices={mic.devices}
              selectedDeviceId={mic.selectedDeviceId}
              audioInputType={mic.audioInputType}
              mode={mic.mode}
              permissionState={mic.permissionState}
              rmsLevel={mic.rmsLevel}
              waveformSamples={mic.waveformSamples}
              stats={mic.stats}
              error={mic.error}
              disconnectWarning={mic.disconnectWarning}
              onDismissWarning={mic.clearDisconnectWarning}
              onRefreshDevices={() => void mic.refreshDevices()}
              onSelectDevice={(id) => void mic.switchDevice(id)}
              onChangeAudioInputType={mic.setAudioInputType}
              onStartTest={() => void mic.startLocalTest()}
              onStopTest={mic.stop}
            />
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div>
              <label className="mb-1 block font-semibold">Language Mode</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as SupportedLanguageCode)}
                disabled={micActive}
                className={inputClass}
              >
                {SUPPORTED_LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Speaker Tag (Unverified)</label>
              <select
                value={speakerLabel}
                onChange={(e) => setSpeakerLabel(e.target.value as any)}
                className={inputClass}
              >
                <option value="Unknown speaker">Unknown speaker</option>
                <option value="Speaker 1">Speaker 1</option>
                <option value="Speaker 2">Speaker 2</option>
              </select>
            </div>
          </div>

          <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-[#172B4D]/80">
            <input
              type="checkbox"
              checked={autoTranslate}
              onChange={(e) => {
                const nextVal = e.target.checked;
                setAutoTranslate(nextVal);
                if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                  wsRef.current.send(JSON.stringify({ type: 'config', auto_translate: nextVal }));
                }
              }}
              className="rounded border-[#E2E8F0]"
            />
            <span>Auto-translate non-English speech to English (optional)</span>
          </label>

          {providerWarning && (
            <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
              <div className="font-semibold">Provider Fallback Notice</div>
              <div>{providerWarning}</div>
            </div>
          )}

          {bufferWarning && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <span>{bufferWarning}</span>
              <button
                type="button"
                onClick={() => setBufferWarning(null)}
                className="font-semibold underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {transcriptionError && (
            <div className="mt-3">
              <ErrorBanner message={transcriptionError} />
            </div>
          )}

          {/* Transcript Segment Stream (Editable for correcting speech errors) */}
          <div className="mt-3 flex-1 space-y-2 overflow-y-auto rounded-lg border border-[#E2E8F0] bg-[#F4F7FB] p-3 min-h-[260px] max-h-[420px]">
            {segments.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center py-10 text-center text-xs text-[#172B4D]/60">
                <p className="font-semibold text-[#172B4D]">Ready for authorized live speech or manual entry</p>
                <p className="mt-1 max-w-sm">
                  Click <strong>Start Mic</strong> to stream temporary 4-second in-memory audio chunks to the active
                  transcription engine, or type notes below for manual telephone calls.
                </p>
              </div>
            ) : (
              segments.map((seg, idx) => {
                const canTranslateOnDemand =
                  needsEnglishTranslationUi(seg.text, seg.language) &&
                  !seg.translated_text_en &&
                  seg.translation_status !== 'pending' &&
                  seg.translation_status !== 'processing' &&
                  seg.translation_status !== 'failed';
                const showTranslationBox =
                  Boolean(seg.translated_text_en) ||
                  seg.translation_status === 'failed' ||
                  seg.translation_status === 'outdated' ||
                  seg.translation_status === 'pending' ||
                  seg.translation_status === 'processing';
                const trMeta = getTranslationStatusMeta(seg.translation_status);
                const langLabel = formatLanguageLabel(seg.language);

                return (
                  <div key={idx} className="rounded-lg border border-[#E2E8F0] bg-white p-2.5 text-xs">
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#172B4D]/65">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="blue">{seg.speaker_label}</Badge>
                        <span className="font-mono">
                          {seg.start_seconds.toFixed(1)}s – {seg.end_seconds.toFixed(1)}s
                        </span>
                        <Badge tone="neutral">Language: {langLabel}</Badge>
                      </div>
                      <div className="flex items-center gap-2">
                        {canTranslateOnDemand && (
                          <button
                            type="button"
                            onClick={() => void translateSegment(idx, seg)}
                            className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-[#F4F7FB] px-1.5 py-0.5 text-[10px] font-medium text-[#1D4ED8] hover:bg-[#EFF6FF] cursor-pointer"
                          >
                            <Languages className="h-3 w-3" />
                            Translate
                          </button>
                        )}
                        {seg.confidence !== null && <span>Conf: {Math.round(seg.confidence * 100)}%</span>}
                        {seg.is_edited && <Badge tone="green">Edited</Badge>}
                      </div>
                    </div>
                    <div className="mt-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-[#172B4D]/55">
                        Original
                      </span>
                      <textarea
                        rows={2}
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
                        className="mt-0.5 w-full rounded border border-transparent bg-transparent p-1 text-xs text-[#172B4D] focus:border-[#3B82F6] focus:bg-[#F4F7FB] focus:outline-none"
                      />
                    </div>

                    {showTranslationBox && (
                      <div className="mt-2 rounded-md border border-[#E2E8F0] bg-[#F4F7FB] p-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#173B67]">
                            <Languages className="h-3.5 w-3.5 text-[#1D4ED8]" />
                            <span>English</span>
                            <Badge tone={trMeta.tone}>{trMeta.label}</Badge>
                          </div>
                          {(seg.translation_status === 'failed' ||
                            seg.translation_status === 'outdated') && (
                            <Button
                              size="sm"
                              variant="outline"
                              type="button"
                              onClick={() => void translateSegment(idx, seg)}
                              className="h-6 px-2 py-0 text-[11px]"
                            >
                              <RefreshCw className="h-3 w-3" />
                              {seg.translation_status === 'outdated' ? 'Regenerate' : 'Retry'}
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
                            {seg.translation_error || 'Translation unavailable. Original text is preserved.'}
                          </p>
                        ) : (
                          <p className="mt-1 text-[11px] italic text-[#172B4D]/60">
                            Translating speech to English...
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
            {partialCaption && (
              <div className="rounded-lg border border-dashed border-[#3B82F6]/50 bg-[#EFF6FF]/50 p-2.5 text-xs text-[#173B67]">
                <div className="mb-1 flex items-center justify-between text-[11px] text-[#1D4ED8]">
                  <span className="font-semibold">Live Partial Caption (Not Saved Until Final)</span>
                  {partialCaption.language && <span className="uppercase">{partialCaption.language}</span>}
                </div>
                <p>{partialCaption.text}</p>
              </div>
            )}
          </div>

          {/* Manual Segment Fallback Input */}
          <div className="mt-3 flex gap-2">
            <input
              type="text"
              value={manualLine}
              onChange={(e) => setManualLine(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddManualSegment();
                }
              }}
              placeholder="Add or type manual call transcript line (English / Tamil / Tanglish)..."
              className={inputClass}
            />
            <Button type="button" variant="outline" size="sm" onClick={handleAddManualSegment}>
              <Plus className="h-4 w-4" />
              Add
            </Button>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={extractingAi || segments.length === 0}
              onClick={handleExtractAI}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {extractingAi ? 'Extracting...' : 'Extract Medicine Suggestions'}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={savingTranscript || segments.length === 0 || !activeCall}
              onClick={handleSaveTranscript}
            >
              <Save className="h-3.5 w-3.5" />
              {savingTranscript ? 'Saving...' : 'Save Transcript'}
            </Button>
          </div>
        </Card>

        {/* RIGHT PANEL: Extracted Requirements & Employee Confirmation */}
        <Card className="flex flex-col p-4 xl:col-span-4">
          <div className="border-b border-[#E2E8F0] pb-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#172B4D]">3. Customer Requirements & Confirmation</h2>
              {extractingAi && <Badge tone="purple">Extracting</Badge>}
            </div>
            <p className="text-[11px] text-[#172B4D]/60">
              AI suggestions require explicit pharmacist confirmation before saving.
            </p>
          </div>

          {aiResult && (
            <div className="mt-3 rounded-lg border border-violet-200 bg-violet-50 p-2.5 text-[11px] text-violet-900">
              <div className="flex items-center gap-1.5 font-semibold">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                <span>AI Suggestion Notice ({aiResult.model_used})</span>
              </div>
              <p className="mt-1">{aiResult.disclaimer}</p>
              {aiResult.missing_information.length > 0 && (
                <div className="mt-1.5">
                  <span className="font-semibold">Missing info to confirm:</span>{' '}
                  {aiResult.missing_information.join(' • ')}
                </div>
              )}
            </div>
          )}

          {/* Database Medicine Catalogue Search */}
          <div className="mt-3 rounded-lg border border-[#E2E8F0] bg-[#F4F7FB] p-2.5">
            <div className="mb-1.5 flex items-center justify-between text-[11px]">
              <span className="font-semibold text-teal-800">Medicine Catalogue Search</span>
              <span className="text-[10px] text-slate-500">Database-backed pack pricing</span>
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                aria-label="Search database medicine catalogue"
                value={medCatalogQuery}
                onChange={(e) => setMedCatalogQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSearchMedCatalog();
                  }
                }}
                placeholder="Search catalogue (e.g. Paracetamol, ORS)..."
                className="flex-1 rounded-md border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={searchingMedCatalog}
                onClick={() => void handleSearchMedCatalog()}
                aria-label="Search Catalogue"
              >
                <Search className="h-3.5 w-3.5" />
                <span>Search</span>
              </Button>
            </div>
            {medCatalogHits.length > 0 && (
              <div className="mt-2 max-h-28 space-y-1 overflow-y-auto text-[11px]">
                {medCatalogHits.map((cat) => (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between gap-2 rounded border border-teal-100 bg-white px-2 py-1"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-semibold text-teal-800">{cat.generic_name}</span>{' '}
                      {cat.strength ? <span className="text-slate-600">{cat.strength}</span> : null}{' '}
                      <span className="text-slate-500">({cat.dosage_form})</span> •{' '}
                      <span className="font-semibold text-[#172B4D]">
                        {cat.price_per_pack ? `₹${cat.price_per_pack}/${cat.pack_unit}` : 'Price Unavailable'}
                      </span>
                      {cat.is_test_seed && (
                        <span className="ml-1 rounded bg-slate-100 px-1 py-0.5 text-[9px] text-slate-500">
                          TEST
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setItems((prev) => {
                          const hasEmptyFirst =
                            prev.length === 1 && !prev[0].medicine_name.trim() && !prev[0].catalog_item_id;
                          const seedItem: MedicineRequestItem = applyCatalogEntryToItem(
                            {
                              medicine_name: '',
                              strength: '',
                              dosage_form: '',
                              quantity: '',
                              quantity_value: '',
                              quantity_unit: cat.pack_unit,
                              availability_status: 'unknown',
                              price_inquiry: true,
                              quoted_price: null,
                              verification_status: 'ai_suggested',
                              is_manually_edited: true,
                              notes: cat.notes || null,
                            },
                            cat,
                          );
                          return hasEmptyFirst ? [seedItem] : [...prev, seedItem];
                        });
                      }}
                      className="shrink-0 font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      + Use
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Optional ShopAid CSV Reference Lookup */}
          <div className="mt-3 rounded-lg border border-[#E2E8F0] bg-[#F4F7FB] p-2.5">
            <div className="mb-1.5 flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[#172B4D]">ShopAid Reference Lookup (CSV Snapshot)</span>
              <Badge tone="neutral">Live API Disconnected</Badge>
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={catalogQuery}
                onChange={(e) => setCatalogQuery(e.target.value)}
                placeholder="Search reference catalog..."
                className="flex-1 rounded-md border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs"
              />
              <Button type="button" size="sm" variant="outline" onClick={handleSearchCatalog}>
                <Search className="h-3.5 w-3.5" />
              </Button>
            </div>
            {catalogHits.length > 0 && (
              <div className="mt-2 max-h-24 space-y-1 overflow-y-auto text-[11px]">
                {catalogHits.map((hit) => (
                  <div
                    key={hit.id}
                    className="flex items-center justify-between rounded bg-white px-2 py-1 border border-[#E2E8F0]"
                  >
                    <span>
                      <strong>{hit.medicine_name}</strong> {hit.strength || ''}{' '}
                      {hit.mrp_price ? `• Rs.${hit.mrp_price}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setItems((prev) => [
                          ...prev.filter((x) => x.medicine_name.trim() !== ''),
                          {
                            medicine_name: hit.medicine_name,
                            strength: hit.strength || '',
                            dosage_form: hit.dosage_form || '',
                            quantity: '',
                            availability_status: 'unknown',
                            price_inquiry: Boolean(hit.mrp_price),
                            quoted_price: hit.mrp_price || '',
                            verification_status: 'employee_confirmed',
                            notes: `Ref SKU: ${hit.sku} (CSV snapshot — verify live stock in ShopAid)`,
                          },
                        ]);
                      }}
                      className="font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      + Use
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Medicine Items List */}
          <div className="mt-3 space-y-2.5 overflow-y-auto max-h-[380px] pr-0.5">
            {items.map((item, idx) => {
              const priced = computeItemPricingUi(item);
              const isEmpty = !item.medicine_name.trim() && !item.catalog_item_id;
              const isConfirmed = !isEmpty && item.verification_status === 'employee_confirmed';
              const needsQuantOrMatchConfirm =
                priced.priceStatus === 'quantity_confirmation_required' ||
                priced.priceStatus === 'unit_confirmation_required' ||
                priced.priceStatus === 'confirmation_required' ||
                item.verification_status === 'missing_info';

              return (
                <div
                  key={idx}
                  data-testid={`medicine-card-${idx}`}
                  className="rounded-lg border border-[#E2E8F0] bg-white p-2.5 text-xs space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="font-semibold text-[#172B4D]">Item #{idx + 1}</span>
                      {isEmpty ? (
                        <Badge tone="neutral">Confirmation Required</Badge>
                      ) : isConfirmed ? (
                        <Badge tone="green">Employee Confirmed</Badge>
                      ) : needsQuantOrMatchConfirm ? (
                        <Badge tone="amber">Confirmation Required</Badge>
                      ) : (
                        <Badge tone="purple">AI Suggested</Badge>
                      )}
                      {item.catalog_item_id ? (
                        <Badge tone="teal">Catalogue Matched</Badge>
                      ) : item.candidate_matches && item.candidate_matches.length > 1 ? (
                        <Badge tone="amber">Select Strength</Badge>
                      ) : item.medicine_name.trim() ? (
                        <Badge tone="red">Catalogue Match Not Found</Badge>
                      ) : null}
                      {item.catalog_item_id && priced.priceStatus === 'price_unavailable' && (
                        <Badge tone="amber">Price Unavailable</Badge>
                      )}
                      {typeof item.confidence === 'number' && (
                        <Badge tone="neutral">{Math.round(item.confidence * 100)}% conf.</Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      {!isConfirmed && (
                        <button
                          type="button"
                          disabled={isEmpty}
                          onClick={() =>
                            setItems((prev) =>
                              prev.map((x, i) =>
                                i === idx
                                  ? { ...x, verification_status: 'employee_confirmed', is_manually_edited: true }
                                  : x,
                              ),
                            )
                          }
                          className="inline-flex items-center gap-1 rounded bg-[#16A34A] px-2 py-0.5 text-[11px] font-medium text-white hover:bg-green-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <Check className="h-3 w-3" /> Confirm
                        </button>
                      )}
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove Medicine"
                          className="rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Ambiguous multiple catalogue strength selector */}
                  {item.candidate_matches && item.candidate_matches.length > 1 && !item.catalog_item_id && (
                    <div className="rounded border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-950">
                      <div className="font-semibold">Multiple catalogue matches found — select exact option:</div>
                      <select
                        aria-label={`Select catalogue match for item ${idx + 1}`}
                        value=""
                        onChange={(e) => {
                          const picked = item.candidate_matches?.find((c) => c.id === Number(e.target.value));
                          if (picked) {
                            setItems((prev) =>
                              prev.map((x, i) =>
                                i === idx
                                  ? { ...applyCatalogEntryToItem(x, picked), is_manually_edited: true }
                                  : x,
                              ),
                            );
                          }
                        }}
                        className="mt-1 w-full rounded border border-amber-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="">Choose strength / pack...</option>
                        {item.candidate_matches.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.generic_name} {c.strength || ''} ({c.dosage_form}) —{' '}
                            {c.price_per_pack ? `₹${c.price_per_pack}/${c.pack_unit}` : 'Price Unavailable'}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <input
                    type="text"
                    placeholder="Medicine Name *"
                    value={item.medicine_name}
                    onChange={(e) => {
                      const val = e.target.value;
                      setItems((prev) =>
                        prev.map((x, i) =>
                          i === idx
                            ? {
                                ...x,
                                medicine_name: val,
                                catalog_item_id: null,
                                unit_price: null,
                                line_total: null,
                                catalog_match_status: 'not_found',
                                is_manually_edited: true,
                              }
                            : x,
                        ),
                      );
                    }}
                    className={inputClass}
                  />
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    <input
                      type="text"
                      placeholder="Strength (500 mg)"
                      value={item.strength || ''}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((x, i) =>
                            i === idx ? { ...x, strength: e.target.value, is_manually_edited: true } : x,
                          ),
                        )
                      }
                      className={inputClass}
                    />
                    <input
                      type="text"
                      placeholder="Form (tablet)"
                      value={item.dosage_form || ''}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((x, i) =>
                            i === idx ? { ...x, dosage_form: e.target.value, is_manually_edited: true } : x,
                          ),
                        )
                      }
                      className={inputClass}
                    />
                    <input
                      type="number"
                      min="0"
                      step="1"
                      aria-label={`Quantity for item ${idx + 1}`}
                      placeholder="Qty *"
                      value={item.quantity_value || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setItems((prev) =>
                          prev.map((x, i) => {
                            if (i !== idx) return x;
                            const next: MedicineRequestItem = {
                              ...x,
                              quantity_value: val,
                              quantity: val && x.quantity_unit ? `${val} ${x.quantity_unit}` : val,
                              is_manually_edited: true,
                            };
                            const nextPriced = computeItemPricingUi(next);
                            return {
                              ...next,
                              line_total: nextPriced.lineTotalFormatted,
                              price_status: nextPriced.priceStatus,
                            };
                          }),
                        );
                      }}
                      className={inputClass}
                    />
                    <select
                      aria-label={`Unit for item ${idx + 1}`}
                      value={canonicalizeUnitUi(item.quantity_unit) || ''}
                      onChange={(e) => {
                        const unit = e.target.value;
                        setItems((prev) =>
                          prev.map((x, i) => {
                            if (i !== idx) return x;
                            const next: MedicineRequestItem = {
                              ...x,
                              quantity_unit: unit,
                              quantity: x.quantity_value && unit ? `${x.quantity_value} ${unit}` : x.quantity_value || '',
                              is_manually_edited: true,
                            };
                            const nextPriced = computeItemPricingUi(next);
                            return {
                              ...next,
                              line_total: nextPriced.lineTotalFormatted,
                              price_status: nextPriced.priceStatus,
                            };
                          }),
                        );
                      }}
                      className={inputClass}
                    >
                      <option value="">Unit...</option>
                      {PACK_UNIT_OPTIONS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Quantity / Unit / Price Warnings */}
                  {priced.priceStatus === 'quantity_confirmation_required' && (
                    <div className="text-[11px] font-medium text-[#DC2626]">
                      Quantity confirmation required before pricing.
                    </div>
                  )}
                  {priced.priceStatus === 'unit_confirmation_required' && (
                    <div className="text-[11px] font-medium text-[#B45309]">
                      Requested unit ({canonicalizeUnitUi(item.quantity_unit) || 'unspecified'}) differs from catalogue pack
                      unit ({item.pack_unit || 'Pack'}). Confirm pack quantity — not auto-converted.
                    </div>
                  )}

                  {/* Pricing & Stock Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E2E8F0] bg-[#F4F7FB] px-2.5 py-1.5">
                    <div className="space-y-0.5 text-[11px]">
                      <div className="text-slate-600">
                        Pack Price:{' '}
                        <strong className="text-[#172B4D]">
                          {item.unit_price ? `₹${item.unit_price} / ${item.pack_unit || 'Pack'}` : 'Price Unavailable'}
                        </strong>
                        {item.pack_size ? (
                          <span className="ml-1 text-slate-500">({item.pack_size} per {item.pack_unit})</span>
                        ) : null}
                      </div>
                      {item.is_test_seed && (
                        <div className="text-[10px] text-slate-500">Fictional development test price</div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {canEditCatalogPrices && item.catalog_item_id && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPriceItemIdx(editingPriceItemIdx === idx ? null : idx);
                            setEditingPriceDraft(item.unit_price || '');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" /> Edit Price
                        </button>
                      )}
                      <div className="text-right">
                        <div className="text-[10px] uppercase text-slate-500">Line Total</div>
                        <div className="text-xs font-bold text-[#172B4D]" data-testid={`line-total-${idx}`}>
                          {priced.lineTotalFormatted ? `₹${priced.lineTotalFormatted}` : '—'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {canEditCatalogPrices && editingPriceItemIdx === idx && item.catalog_item_id && (
                    <div className="flex items-center gap-1.5 rounded border border-[#3B82F6]/40 bg-[#E2E8F0]/30 p-2">
                      <input
                        type="text"
                        value={editingPriceDraft}
                        onChange={(e) => setEditingPriceDraft(e.target.value)}
                        placeholder="New pack price ₹ (blank to clear)"
                        className="flex-1 rounded border border-[#E2E8F0] bg-white px-2 py-1 text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={savingCatalogPrice}
                        onClick={() => void handleSaveCatalogPrice(idx, item.catalog_item_id!)}
                      >
                        Save Price
                      </Button>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={item.availability_status}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, availability_status: e.target.value as any } : x)),
                        )
                      }
                      className={inputClass}
                    >
                      <option value="unknown">Stock: Unknown</option>
                      <option value="available">Available</option>
                      <option value="out_of_stock">Out of Stock</option>
                      <option value="order_required">Order Required</option>
                      <option value="partial">Partial Stock</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Quoted Price / Notes"
                      value={item.quoted_price || ''}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((x, i) =>
                            i === idx
                              ? { ...x, quoted_price: e.target.value, price_inquiry: Boolean(e.target.value) }
                              : x,
                          ),
                        )
                      }
                      className={inputClass}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Order Grand Total Summary */}
          {(() => {
            const totals = recalculateOrderTotalsUi(items);
            return (
              <div
                data-testid="order-grand-total-box"
                className="mt-3 rounded-lg border border-[#3B82F6]/40 bg-[#E2E8F0]/40 px-3 py-2.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-bold text-[#172B4D]">Estimated Order Grand Total</div>
                    <div className="text-[11px] text-slate-600">
                      {totals.resolvedCount} priced item(s) •{' '}
                      {totals.unresolvedCount > 0
                        ? `${totals.unresolvedCount} awaiting quantity/unit/catalogue price`
                        : 'No GST/discounts added'}
                    </div>
                  </div>
                  <div className="text-base font-bold text-[#172B4D]" data-testid="order-grand-total">
                    ₹{totals.grandTotalFormatted}
                  </div>
                </div>
              </div>
            );
          })()}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-2 self-start"
            onClick={() => setItems((prev) => [...prev, createEmptyMedicineItem()])}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Another Medicine
          </Button>

          {/* Priority, Notes & Follow-up Scheduling */}
          <div className="mt-3 space-y-2 border-t border-[#E2E8F0] pt-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block font-semibold">Priority</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as any)}
                  className={inputClass}
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold">Follow-up Due</label>
                <input
                  type="datetime-local"
                  value={followupDueAt}
                  onChange={(e) => setFollowupDueAt(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-[#172B4D]">
              <input
                type="checkbox"
                checked={createFollowup}
                onChange={(e) => setCreateFollowup(e.target.checked)}
              />
              Create callback reminder automatically if follow-up date is set
            </label>

            <input
              type="text"
              placeholder="Employee notes / verification instructions..."
              value={employeeNotes}
              onChange={(e) => setEmployeeNotes(e.target.value)}
              className={inputClass}
            />

            {items.some((i) => i.medicine_name.trim() && i.verification_status !== 'employee_confirmed') && (
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-800">
                <AlertTriangle className="h-3.5 w-3.5" />
                Confirm all AI-suggested items above before submitting.
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                disabled={savingRequest}
                onClick={() => void handleSaveRequestAndClose(false)}
              >
                Save Draft & Request
              </Button>
              <Button
                type="button"
                disabled={savingRequest}
                onClick={() => void handleSaveRequestAndClose(true)}
              >
                {savingRequest ? 'Saving...' : 'Save & Close Call'}
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
