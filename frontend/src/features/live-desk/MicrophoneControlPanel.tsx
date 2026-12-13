import { useEffect, useRef } from 'react';
import { AlertTriangle, Mic, MicOff, RefreshCw, ShieldCheck, Volume2, Waves } from 'lucide-react';
import { Badge, Button, ErrorBanner, inputClass } from '../../components/ui';
import type { AudioInputType } from '../../types/api';
import {
  AUDIO_INPUT_TYPE_OPTIONS,
  type AudioInputDeviceOption,
  type MicrophoneMode,
  type MicrophonePermissionState,
  type MicrophoneStreamStats,
} from './useMicrophoneStream';

interface MicrophoneControlPanelProps {
  devices: AudioInputDeviceOption[];
  selectedDeviceId: string;
  audioInputType: AudioInputType;
  mode: MicrophoneMode;
  permissionState: MicrophonePermissionState;
  rmsLevel: number;
  waveformSamples: Float32Array;
  stats: MicrophoneStreamStats;
  error: string | null;
  disconnectWarning: string | null;
  onDismissWarning: () => void;
  onRefreshDevices: () => void;
  onSelectDevice: (deviceId: string) => void;
  onChangeAudioInputType: (value: AudioInputType) => void;
  onStartTest: () => void;
  onStopTest: () => void;
}

export function MicrophoneControlPanel({
  devices,
  selectedDeviceId,
  audioInputType,
  mode,
  permissionState,
  rmsLevel,
  waveformSamples,
  stats,
  error,
  disconnectWarning,
  onDismissWarning,
  onRefreshDevices,
  onSelectDevice,
  onChangeAudioInputType,
  onStartTest,
  onStopTest,
}: MicrophoneControlPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#F4F7FB';
    ctx.fillRect(0, 0, width, height);

    // Center baseline
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();

    if (mode === 'idle') return;

    ctx.strokeStyle = mode === 'testing' ? '#3B82F6' : '#16A34A';
    ctx.lineWidth = 2;
    ctx.beginPath();

    const len = waveformSamples.length || 1;
    const slice = width / len;
    for (let i = 0; i < len; i++) {
      const sample = waveformSamples[i] || 0;
      const y = height / 2 + sample * (height * 0.42);
      const x = i * slice;
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }, [waveformSamples, mode]);

  const rmsPct = Math.round(rmsLevel * 100);
  const selectedOption = devices.find((d) => d.deviceId === selectedDeviceId);

  return (
    <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-[#F4F7FB] p-3.5 text-xs">
      {/* Status Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {mode === 'testing' && (
            <Badge tone="blue">
              <Waves className="h-3.5 w-3.5" />
              TEST MICROPHONE ACTIVE — ON-DEVICE ONLY (ZERO NETWORK CALLS)
            </Badge>
          )}
          {mode === 'streaming' && (
            <Badge tone="green">
              <Mic className="h-3.5 w-3.5" />
              ACTIVE INTERACTION STREAMING (16 kHz MONO PCM)
            </Badge>
          )}
          {mode === 'idle' && (
            <Badge tone="neutral">
              <MicOff className="h-3.5 w-3.5" />
              Microphone Idle
            </Badge>
          )}
          <span className="text-[11px] text-[#64748B]">
            Permission: <strong className="uppercase text-[#172B4D]">{permissionState}</strong>
          </span>
        </div>

        <div className="flex items-center gap-2">
          {mode !== 'testing' ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={mode === 'streaming'}
              onClick={onStartTest}
              title="Run local on-device microphone check without streaming or network traffic"
            >
              <Waves className="h-3.5 w-3.5" />
              Test Microphone
            </Button>
          ) : (
            <Button type="button" size="sm" variant="outline" onClick={onStopTest}>
              <MicOff className="h-3.5 w-3.5" />
              Stop Test
            </Button>
          )}
        </div>
      </div>

      {/* Disconnect Warning Banner */}
      {disconnectWarning && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>{disconnectWarning}</span>
          </div>
          <button
            type="button"
            onClick={onDismissWarning}
            className="text-[11px] font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && <ErrorBanner message={error} />}

      {/* Device Selection & Explicit Privacy-Safe Category */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label htmlFor="mic-device-select" className="font-semibold text-[#172B4D]">
              Microphone Device (OS Label)
            </label>
            <button
              type="button"
              onClick={onRefreshDevices}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1D4ED8] hover:underline cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              Refresh
            </button>
          </div>
          <select
            id="mic-device-select"
            value={selectedDeviceId}
            onChange={(e) => onSelectDevice(e.target.value)}
            className={inputClass}
          >
            {devices.length === 0 ? (
              <option value="">No audio input detected (grant permission or plug in mic)</option>
            ) : (
              devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))
            )}
          </select>
          {selectedOption && (
            <p className="mt-1 truncate text-[10px] text-[#64748B]">
              Active label in memory only: {selectedOption.label}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="mic-category-select" className="mb-1 block font-semibold text-[#172B4D]">
            Recorded Input Category (Optional DB Tag)
          </label>
          <select
            id="mic-category-select"
            value={audioInputType}
            onChange={(e) => onChangeAudioInputType(e.target.value as AudioInputType)}
            className={inputClass}
          >
            {AUDIO_INPUT_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <p className="mt-1 flex items-center gap-1 text-[10px] text-[#64748B]">
            <ShieldCheck className="h-3 w-3 text-[#16A34A]" />
            OS device names stay transient; only your selected category can save.
          </p>
        </div>
      </div>

      {/* On-Device RMS Volume Meter & Animated Waveform Canvas */}
      <div className="grid grid-cols-1 gap-3 rounded-lg border border-[#E2E8F0] bg-white p-3 sm:grid-cols-12">
        <div className="sm:col-span-5 flex flex-col justify-center">
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="inline-flex items-center gap-1 font-semibold text-[#172B4D]">
              <Volume2 className="h-3.5 w-3.5 text-[#1D4ED8]" />
              Input Volume (RMS)
            </span>
            <span className="font-mono font-semibold text-[#173B67]">{rmsPct}%</span>
          </div>
          <div
            role="progressbar"
            aria-label="Microphone RMS Input Level"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={rmsPct}
            className="h-2.5 w-full overflow-hidden rounded-full bg-[#EFF6FF]"
          >
            <div
              className={`h-full transition-all duration-75 ${
                rmsPct > 80 ? 'bg-[#D97706]' : mode === 'streaming' ? 'bg-[#16A34A]' : 'bg-[#3B82F6]'
              }`}
              style={{ width: `${Math.max(mode === 'idle' ? 0 : 4, rmsPct)}%` }}
            />
          </div>
          <div className="mt-1.5 text-[10px] text-[#64748B]">
            {mode === 'testing'
              ? 'Local browser AudioContext + AnalyserNode check active (zero WebSocket traffic).'
              : mode === 'streaming'
                ? `AudioWorklet: ${stats.chunksSent} frames (${stats.bytesSent.toLocaleString()} bytes) • 16 kHz Mono Linear16 (200 ms)`
                : 'Click "Test Microphone" to inspect input levels before calling.'}
          </div>
        </div>

        <div className="sm:col-span-7">
          <canvas
            ref={canvasRef}
            width={360}
            height={56}
            aria-label="Microphone Waveform Preview"
            className="h-14 w-full rounded-md border border-[#E2E8F0] bg-[#F4F7FB]"
          />
        </div>
      </div>
    </div>
  );
}
