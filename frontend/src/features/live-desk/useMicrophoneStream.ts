import { useCallback, useEffect, useRef, useState } from 'react';
import { PCM_SPEC, validatePcmChunk, type PcmChunkPacket } from '../../audio/pcmResampler';
import type { AudioInputType } from '../../types/api';

export interface AudioInputDeviceOption {
  deviceId: string;
  label: string;
  groupId: string;
  hasOsLabel: boolean;
}

export type MicrophoneMode = 'idle' | 'testing' | 'streaming';
export type MicrophonePermissionState = 'unknown' | 'prompt' | 'granted' | 'denied';

export interface MicrophoneStreamStats {
  chunksSent: number;
  bytesSent: number;
  sampleRate: number;
  chunkBytes: number;
}

export const AUDIO_INPUT_TYPE_OPTIONS: Array<{ value: AudioInputType; label: string }> = [
  { value: 'unspecified', label: 'Unspecified' },
  { value: 'laptop_builtin', label: 'Laptop Built-in Microphone' },
  { value: 'bluetooth_headset', label: 'Bluetooth Headset / TWS' },
  { value: 'external_mic', label: 'External / USB Microphone' },
];

function getWorkletModuleUrl(): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}pcm-resampler.worklet.js`;
}

/**
 * Browser microphone selection, local test mode (AudioContext + AnalyserNode),
 * and AudioWorklet 16 kHz mono linear16 PCM capture hook.
 *
 * PRIVACY CONTRACT:
 * - OS device labels and deviceIds stay strictly in ephemeral React state/memory.
 * - Never persisted to PostgreSQL, localStorage, sessionStorage, or telemetry.
 * - Never infer category from device label strings; employees explicitly choose audioInputType.
 */
export function useMicrophoneStream(options?: {
  onUnexpectedDisconnect?: (reason: string) => void;
}) {
  const [devices, setDevices] = useState<AudioInputDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [audioInputType, setAudioInputType] = useState<AudioInputType>('unspecified');
  const [mode, setMode] = useState<MicrophoneMode>('idle');
  const [permissionState, setPermissionState] = useState<MicrophonePermissionState>('unknown');
  const [rmsLevel, setRmsLevel] = useState<number>(0);
  const [waveformSamples, setWaveformSamples] = useState<Float32Array>(() => new Float32Array(128));
  const [error, setError] = useState<string | null>(null);
  const [disconnectWarning, setDisconnectWarning] = useState<string | null>(null);
  const [stats, setStats] = useState<MicrophoneStreamStats>({
    chunksSent: 0,
    bytesSent: 0,
    sampleRate: PCM_SPEC.sampleRate,
    chunkBytes: PCM_SPEC.chunkBytes,
  });

  const modeRef = useRef<MicrophoneMode>('idle');
  const selectedDeviceIdRef = useRef<string>('');
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const muteGainRef = useRef<GainNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const pcmHandlerRef = useRef<((buffer: ArrayBuffer) => void) | null>(null);
  const onDisconnectRef = useRef(options?.onUnexpectedDisconnect);
  const intentionalStopRef = useRef(false);

  onDisconnectRef.current = options?.onUnexpectedDisconnect;
  modeRef.current = mode;
  selectedDeviceIdRef.current = selectedDeviceId;

  const stopMeterLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setRmsLevel(0);
    setWaveformSamples(new Float32Array(128));
  }, []);

  const teardownAudioResources = useCallback(() => {
    intentionalStopRef.current = true;
    stopMeterLoop();

    if (workletRef.current) {
      workletRef.current.port.onmessage = null;
      try {
        workletRef.current.port.postMessage({ type: 'reset' });
      } catch {
        // ignore closed port
      }
      workletRef.current.disconnect();
      workletRef.current = null;
    }

    if (muteGainRef.current) {
      muteGainRef.current.disconnect();
      muteGainRef.current = null;
    }

    if (analyserRef.current) {
      analyserRef.current.disconnect();
      analyserRef.current = null;
    }

    if (sourceNodeRef.current) {
      sourceNodeRef.current.disconnect();
      sourceNodeRef.current = null;
    }

    if (audioCtxRef.current) {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      streamRef.current = null;
    }

    pcmHandlerRef.current = null;
    modeRef.current = 'idle';
    setMode('idle');
    window.setTimeout(() => {
      intentionalStopRef.current = false;
    }, 0);
  }, [stopMeterLoop]);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') {
      setDevices([]);
      return [];
    }

    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const audioInputs = all.filter((d) => d.kind === 'audioinput');
      const mapped: AudioInputDeviceOption[] = audioInputs.map((d, index) => ({
        deviceId: d.deviceId,
        label: d.label && d.label.trim().length > 0 ? d.label : `Microphone ${index + 1} (Grant mic access for OS name)`,
        groupId: d.groupId,
        hasOsLabel: Boolean(d.label && d.label.trim().length > 0),
      }));
      setDevices(mapped);
      if (mapped.some((d) => d.hasOsLabel)) {
        setPermissionState((prev) => (prev === 'denied' ? prev : 'granted'));
      }
      if (mapped.length > 0 && !mapped.some((d) => d.deviceId === selectedDeviceIdRef.current)) {
        setSelectedDeviceId(mapped[0].deviceId);
      } else if (mapped.length === 0) {
        setSelectedDeviceId('');
      }
      return mapped;
    } catch {
      return [];
    }
  }, []);

  const handleUnexpectedTrackLoss = useCallback(
    (reason: string) => {
      if (intentionalStopRef.current || modeRef.current === 'idle') return;
      teardownAudioResources();
      setDisconnectWarning(reason);
      onDisconnectRef.current?.(reason);
    },
    [teardownAudioResources],
  );

  // Check initial browser microphone permission & subscribe to devicechange hot-plug events
  useEffect(() => {
    void refreshDevices();

    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      void navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((status) => {
          setPermissionState(status.state as MicrophonePermissionState);
          status.onchange = () => {
            setPermissionState(status.state as MicrophonePermissionState);
            void refreshDevices();
          };
        })
        .catch(() => {
          // Permissions API for 'microphone' is optional across browsers
        });
    }

    const handleDeviceChange = async () => {
      const prevId = selectedDeviceIdRef.current;
      const updated = await refreshDevices();
      if (modeRef.current !== 'idle' && prevId && !updated.some((d) => d.deviceId === prevId)) {
        handleUnexpectedTrackLoss(
          'Selected microphone disconnected (hot-unplug detected). Select another input device to continue.',
        );
      }
    };

    const mediaDevices = navigator.mediaDevices;
    if (mediaDevices && typeof mediaDevices.addEventListener === 'function') {
      mediaDevices.addEventListener('devicechange', handleDeviceChange);
      return () => mediaDevices.removeEventListener('devicechange', handleDeviceChange);
    }
    return undefined;
  }, [refreshDevices, handleUnexpectedTrackLoss]);

  useEffect(() => {
    return () => {
      teardownAudioResources();
    };
  }, [teardownAudioResources]);

  const acquireMicStream = useCallback(
    async (requestedDeviceId?: string): Promise<MediaStream> => {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        throw new Error('Browser microphone capture API (getUserMedia) is unavailable.');
      }

      const targetId = requestedDeviceId ?? selectedDeviceIdRef.current;
      const audioConstraints: MediaTrackConstraints = {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };
      if (targetId && targetId !== 'default') {
        audioConstraints.deviceId = { exact: targetId };
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
      } catch (err) {
        if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
          setPermissionState('denied');
        }
        throw err;
      }

      setPermissionState('granted');
      await refreshDevices();

      const track = stream.getAudioTracks()[0];
      if (track) {
        const settings = track.getSettings?.();
        if (settings?.deviceId) {
          setSelectedDeviceId(settings.deviceId);
        }
        track.onended = () => {
          handleUnexpectedTrackLoss(
            'Active microphone track ended unexpectedly. Check device connection and select another microphone.',
          );
        };
      }
      return stream;
    },
    [handleUnexpectedTrackLoss, refreshDevices],
  );

  const attachAnalyserLoop = useCallback((ctx: AudioContext, source: MediaStreamAudioSourceNode) => {
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.75;
    source.connect(analyser);
    analyserRef.current = analyser;

    const timeDomain = new Float32Array(analyser.fftSize);
    const downsampledWave = new Float32Array(128);

    const tick = () => {
      if (!analyserRef.current) return;
      analyserRef.current.getFloatTimeDomainData(timeDomain);

      let sumSquares = 0;
      for (let i = 0; i < timeDomain.length; i++) {
        const v = timeDomain[i];
        sumSquares += v * v;
      }
      const rms = Math.sqrt(sumSquares / timeDomain.length);
      const normalized = Math.min(1, rms * 3.5);
      setRmsLevel(normalized);

      const step = Math.floor(timeDomain.length / downsampledWave.length) || 1;
      for (let i = 0; i < downsampledWave.length; i++) {
        downsampledWave[i] = timeDomain[i * step] ?? 0;
      }
      setWaveformSamples(new Float32Array(downsampledWave));
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  /**
   * Local on-device Test Microphone mode (AudioContext + AnalyserNode ONLY).
   * Makes ZERO network calls, emits zero WebSocket frames, and stores nothing.
   */
  const startLocalTest = useCallback(
    async (deviceIdOverride?: string) => {
      setError(null);
      setDisconnectWarning(null);
      teardownAudioResources();

      try {
        const stream = await acquireMicStream(deviceIdOverride);
        streamRef.current = stream;

        const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioContextCtor();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }

        const source = ctx.createMediaStreamSource(stream);
        sourceNodeRef.current = source;
        attachAnalyserLoop(ctx, source);
        modeRef.current = 'testing';
        setMode('testing');
      } catch (err) {
        teardownAudioResources();
        setError(
          err instanceof Error
            ? `Unable to start microphone test: ${err.message}`
            : 'Microphone permission denied or hardware unavailable.',
        );
      }
    },
    [acquireMicStream, attachAnalyserLoop, teardownAudioResources],
  );

  /**
   * Active customer interaction PCM capture via AudioWorkletNode.
   * Produces validated mono 16 kHz signed 16-bit little-endian PCM frames (6,400 bytes / 200 ms).
   */
  const startPcmStreaming = useCallback(
    async (onPcmChunk: (pcmBuffer: ArrayBuffer) => void, deviceIdOverride?: string) => {
      setError(null);
      setDisconnectWarning(null);
      teardownAudioResources();

      try {
        const stream = await acquireMicStream(deviceIdOverride);
        streamRef.current = stream;

        const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioContextCtor();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }

        if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') {
          throw new Error('Browser AudioWorklet API is not supported in this browser/context.');
        }

        await ctx.audioWorklet.addModule(getWorkletModuleUrl());

        const source = ctx.createMediaStreamSource(stream);
        sourceNodeRef.current = source;
        attachAnalyserLoop(ctx, source);

        const workletNode = new AudioWorkletNode(ctx, 'pcm-resampler-processor', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 1,
          outputChannelCount: [1],
        });
        workletRef.current = workletNode;
        pcmHandlerRef.current = onPcmChunk;
        setStats({
          chunksSent: 0,
          bytesSent: 0,
          sampleRate: PCM_SPEC.sampleRate,
          chunkBytes: PCM_SPEC.chunkBytes,
        });

        workletNode.port.onmessage = (event: MessageEvent<PcmChunkPacket | { type: 'error'; message?: string }>) => {
          const payload = event.data;
          if (!payload) return;
          if (payload.type === 'error') {
            setError(payload.message || 'AudioWorklet PCM conversion error.');
            return;
          }
          if (payload.type === 'pcm_chunk') {
            const check = validatePcmChunk(payload);
            if (!check.valid) {
              setError(check.reason || 'Invalid PCM chunk produced.');
              return;
            }
            setStats((prev) => ({
              ...prev,
              chunksSent: prev.chunksSent + 1,
              bytesSent: prev.bytesSent + payload.buffer.byteLength,
            }));
            pcmHandlerRef.current?.(payload.buffer);
          }
        };

        // Zero-gain sink keeps WebAudio pull active cleanly without playing mic audio back to speakers
        const silentGain = ctx.createGain();
        silentGain.gain.value = 0;
        muteGainRef.current = silentGain;

        source.connect(workletNode);
        workletNode.connect(silentGain);
        silentGain.connect(ctx.destination);

        modeRef.current = 'streaming';
        setMode('streaming');
      } catch (err) {
        teardownAudioResources();
        const message =
          err instanceof Error
            ? `Microphone capture failed: ${err.message}`
            : 'Microphone capture denied.';
        setError(message);
        throw new Error(message);
      }
    },
    [acquireMicStream, attachAnalyserLoop, teardownAudioResources],
  );

  const stop = useCallback(() => {
    setError(null);
    teardownAudioResources();
  }, [teardownAudioResources]);

  const switchDevice = useCallback(
    async (nextDeviceId: string) => {
      setSelectedDeviceId(nextDeviceId);
      setDisconnectWarning(null);
      setError(null);

      const currentMode = modeRef.current;
      const existingHandler = pcmHandlerRef.current;

      if (currentMode === 'testing') {
        await startLocalTest(nextDeviceId);
      } else if (currentMode === 'streaming' && existingHandler) {
        await startPcmStreaming(existingHandler, nextDeviceId);
      }
    },
    [startLocalTest, startPcmStreaming],
  );

  const selectedDevice = devices.find((d) => d.deviceId === selectedDeviceId) || null;

  return {
    devices,
    selectedDeviceId,
    selectedDevice,
    audioInputType,
    setAudioInputType,
    mode,
    permissionState,
    rmsLevel,
    waveformSamples,
    stats,
    error,
    disconnectWarning,
    clearDisconnectWarning: () => setDisconnectWarning(null),
    refreshDevices,
    startLocalTest,
    startPcmStreaming,
    switchDevice,
    stop,
  };
}
