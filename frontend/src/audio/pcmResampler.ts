export const PCM_SPEC = {
  sampleRate: 16000,
  channels: 1,
  encoding: 'linear16',
  chunkDurationMs: 200,
  chunkSamples: 3200,
  chunkBytes: 6400,
} as const;

export interface PcmChunkPacket {
  type: 'pcm_chunk';
  sampleRate: number;
  channels: number;
  samples: number;
  bytes: number;
  encoding: string;
  buffer: ArrayBuffer;
}

export interface PcmValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Validates PCM chunk metadata and binary payload invariants before streaming over WebSocket.
 * Rejects non-16kHz rates, non-mono channels, odd/unexpected byte sizes, and WebM/EBML containers.
 */
export function validatePcmChunk(packet: {
  sampleRate: number;
  channels: number;
  encoding: string;
  buffer: ArrayBuffer;
}): PcmValidationResult {
  if (packet.sampleRate !== PCM_SPEC.sampleRate) {
    return {
      valid: false,
      reason: `Expected sample rate ${PCM_SPEC.sampleRate} Hz, got ${packet.sampleRate} Hz.`,
    };
  }
  if (packet.channels !== PCM_SPEC.channels) {
    return {
      valid: false,
      reason: `Expected mono audio (${PCM_SPEC.channels} channel), got ${packet.channels} channels.`,
    };
  }
  if (packet.encoding !== PCM_SPEC.encoding) {
    return {
      valid: false,
      reason: `Expected encoding '${PCM_SPEC.encoding}', got '${packet.encoding}'.`,
    };
  }
  const len = packet.buffer.byteLength;
  if (len !== PCM_SPEC.chunkBytes || len % 2 !== 0) {
    return {
      valid: false,
      reason: `Expected ${PCM_SPEC.chunkBytes}-byte (3,200 sample) chunk, got ${len} bytes.`,
    };
  }

  // Guard against EBML/WebM container magic bytes (0x1A 0x45 0xDF 0xA3)
  const header = new Uint8Array(packet.buffer, 0, Math.min(4, len));
  if (header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3) {
    return {
      valid: false,
      reason: 'Rejected compressed WebM/EBML audio container; raw linear16 PCM required.',
    };
  }
  return { valid: true };
}

const FIR_TAPS = 33;

function buildLowPassKernel(inputSampleRate: number, targetSampleRate: number, taps: number): Float32Array {
  const kernel = new Float32Array(taps);
  if (inputSampleRate <= targetSampleRate) {
    kernel[Math.floor(taps / 2)] = 1.0;
    return kernel;
  }
  const cutoffNormalized = (0.45 * targetSampleRate) / inputSampleRate;
  const mid = (taps - 1) / 2;
  let sum = 0;

  for (let i = 0; i < taps; i++) {
    const n = i - mid;
    const sinc =
      n === 0
        ? 2 * cutoffNormalized
        : Math.sin(2 * Math.PI * cutoffNormalized * n) / (Math.PI * n);
    const hamming = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (taps - 1));
    const coeff = sinc * hamming;
    kernel[i] = coeff;
    sum += coeff;
  }

  for (let i = 0; i < taps; i++) {
    kernel[i] /= sum || 1;
  }
  return kernel;
}

/**
 * Pure deterministic TypeScript implementation matching public/pcm-resampler.worklet.js.
 * Used for repeatable automated DSP & chunking verification without browser MediaDevices mocks.
 */
export class PcmResamplerPipeline {
  private readonly needsDownsample: boolean;
  private readonly kernel: Float32Array;
  private readonly firHistory: Float32Array;
  private prevFilteredSample = 0;
  private hasPrevFiltered = false;
  private phase = 0;
  private readonly step: number;
  private readonly chunkBytes = new Uint8Array(PCM_SPEC.chunkBytes);
  private readonly chunkView: DataView;
  private sampleCount = 0;

  constructor(inputSampleRate: number) {
    if (!Number.isFinite(inputSampleRate) || inputSampleRate < PCM_SPEC.sampleRate) {
      throw new Error(`Unsupported input sample rate ${inputSampleRate} Hz; must be >= 16000 Hz.`);
    }
    this.needsDownsample = inputSampleRate > PCM_SPEC.sampleRate;
    this.kernel = buildLowPassKernel(inputSampleRate, PCM_SPEC.sampleRate, FIR_TAPS);
    this.firHistory = new Float32Array(FIR_TAPS - 1);
    this.step = inputSampleRate / PCM_SPEC.sampleRate;
    this.chunkView = new DataView(this.chunkBytes.buffer);
  }

  private writeSample(floatVal: number, emitted: PcmChunkPacket[]): void {
    const clamped = Math.max(-1, Math.min(1, Number.isFinite(floatVal) ? floatVal : 0));
    const int16Val = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    this.chunkView.setInt16(this.sampleCount * 2, int16Val, true);
    this.sampleCount += 1;

    if (this.sampleCount === PCM_SPEC.chunkSamples) {
      const outBuffer = this.chunkBytes.buffer.slice(0);
      this.sampleCount = 0;
      emitted.push({
        type: 'pcm_chunk',
        sampleRate: PCM_SPEC.sampleRate,
        channels: PCM_SPEC.channels,
        samples: PCM_SPEC.chunkSamples,
        bytes: PCM_SPEC.chunkBytes,
        encoding: PCM_SPEC.encoding,
        buffer: outBuffer,
      });
    }
  }

  pushChannels(channels: Float32Array[]): PcmChunkPacket[] {
    if (channels.length === 0 || channels[0].length === 0) return [];
    const frameCount = channels[0].length;
    const mono = new Float32Array(frameCount);

    if (channels.length === 1) {
      const ch0 = channels[0];
      for (let i = 0; i < frameCount; i++) {
        mono[i] = Number.isFinite(ch0[i]) ? ch0[i] : 0;
      }
    } else {
      for (let i = 0; i < frameCount; i++) {
        let sum = 0;
        for (let c = 0; c < channels.length; c++) {
          const v = channels[c][i];
          sum += Number.isFinite(v) ? v : 0;
        }
        mono[i] = sum / channels.length;
      }
    }

    const emitted: PcmChunkPacket[] = [];
    if (!this.needsDownsample) {
      for (let i = 0; i < frameCount; i++) {
        this.writeSample(mono[i], emitted);
      }
      return emitted;
    }

    const overlap = FIR_TAPS - 1;
    const combined = new Float32Array(overlap + frameCount);
    combined.set(this.firHistory, 0);
    combined.set(mono, overlap);

    const filtered = new Float32Array(frameCount);
    for (let i = 0; i < frameCount; i++) {
      let acc = 0;
      for (let k = 0; k < FIR_TAPS; k++) {
        acc += combined[i + overlap - k] * this.kernel[k];
      }
      filtered[i] = acc;
    }
    this.firHistory.set(combined.subarray(combined.length - overlap));

    if (!this.hasPrevFiltered) {
      this.prevFilteredSample = filtered[0];
      this.hasPrevFiltered = true;
    }

    let pos = this.phase;
    while (pos < frameCount) {
      const idxFloor = Math.floor(pos);
      const frac = pos - idxFloor;
      const s0 = idxFloor < 0 ? this.prevFilteredSample : filtered[idxFloor];
      const s1 = idxFloor + 1 < frameCount ? filtered[idxFloor + 1] : filtered[frameCount - 1];
      this.writeSample(s0 + (s1 - s0) * frac, emitted);
      pos += this.step;
    }

    this.phase = pos - frameCount;
    this.prevFilteredSample = filtered[frameCount - 1];
    return emitted;
  }

  getBufferedSamples(): number {
    return this.sampleCount;
  }
}
