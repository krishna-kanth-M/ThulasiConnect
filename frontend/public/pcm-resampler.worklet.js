/**
 * ThulasiConnect Off-Main-Thread AudioWorklet PCM Resampler
 *
 * Converts multi-channel native-rate Float32 browser microphone input into:
 *   - Mono (1 channel)
 *   - 16,000 Hz sample rate via Hamming-windowed sinc anti-alias low-pass filter + linear interpolation
 *   - Signed 16-bit little-endian PCM (linear16 / pcm_s16le)
 *   - Fixed 200 ms frames: 3,200 samples / 6,400 bytes per emitted message
 *
 * Runs strictly on-device in memory; never emits compressed WebM/Opus chunks.
 */

const TARGET_SAMPLE_RATE = 16000;
const TARGET_CHANNELS = 1;
const TARGET_CHUNK_SAMPLES = 3200; // 200 ms @ 16 kHz
const TARGET_CHUNK_BYTES = TARGET_CHUNK_SAMPLES * 2; // 6,400 bytes
const FIR_TAPS = 33; // Odd symmetric kernel for linear phase

function buildLowPassKernel(inputSampleRate, targetSampleRate, taps) {
  const kernel = new Float32Array(taps);
  if (inputSampleRate <= targetSampleRate) {
    kernel[Math.floor(taps / 2)] = 1.0;
    return kernel;
  }
  const cutoffNormalized = (0.45 * targetSampleRate) / inputSampleRate; // 7,200 Hz cutoff below 8 kHz Nyquist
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

class PcmResamplerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.inputSampleRate = sampleRate;
    this.needsDownsample = this.inputSampleRate > TARGET_SAMPLE_RATE;
    this.kernel = buildLowPassKernel(this.inputSampleRate, TARGET_SAMPLE_RATE, FIR_TAPS);
    this.firHistory = new Float32Array(FIR_TAPS - 1);
    this.prevFilteredSample = 0;
    this.hasPrevFiltered = false;
    this.phase = 0; // Fractional index into current block's filtered array (carried smoothly across quanta)
    this.step = this.inputSampleRate / TARGET_SAMPLE_RATE;

    this.chunkBytes = new Uint8Array(TARGET_CHUNK_BYTES);
    this.chunkView = new DataView(this.chunkBytes.buffer);
    this.sampleCount = 0;
    this.invalidRateReported = !(Number.isFinite(this.inputSampleRate) && this.inputSampleRate >= TARGET_SAMPLE_RATE);

    if (this.invalidRateReported) {
      this.port.postMessage({
        type: 'error',
        message: `Unsupported input sample rate ${this.inputSampleRate} Hz (requires >= 16000 Hz).`,
      });
    }

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (msg && msg.type === 'reset') {
        this.firHistory.fill(0);
        this.prevFilteredSample = 0;
        this.hasPrevFiltered = false;
        this.phase = 0;
        this.sampleCount = 0;
        this.chunkBytes.fill(0);
      }
    };
  }

  _writeSample(floatVal) {
    const clamped = Math.max(-1, Math.min(1, Number.isFinite(floatVal) ? floatVal : 0));
    const int16Val = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    this.chunkView.setInt16(this.sampleCount * 2, int16Val, true); // explicit little-endian
    this.sampleCount += 1;

    if (this.sampleCount === TARGET_CHUNK_SAMPLES) {
      const outBuffer = this.chunkBytes.buffer.slice(0);
      this.sampleCount = 0;
      this.port.postMessage(
        {
          type: 'pcm_chunk',
          sampleRate: TARGET_SAMPLE_RATE,
          channels: TARGET_CHANNELS,
          samples: TARGET_CHUNK_SAMPLES,
          bytes: TARGET_CHUNK_BYTES,
          encoding: 'linear16',
          buffer: outBuffer,
        },
        [outBuffer],
      );
    }
  }

  process(inputs) {
    if (this.invalidRateReported) {
      return false;
    }
    const input = inputs[0];
    if (!input || input.length === 0 || input[0].length === 0) {
      return true;
    }

    const channelCount = input.length;
    const frameCount = input[0].length;

    // 1. Mixdown to mono Float32
    const mono = new Float32Array(frameCount);
    if (channelCount === 1) {
      const ch0 = input[0];
      for (let i = 0; i < frameCount; i++) {
        const v = ch0[i];
        mono[i] = Number.isFinite(v) ? v : 0;
      }
    } else {
      for (let i = 0; i < frameCount; i++) {
        let sum = 0;
        for (let c = 0; c < channelCount; c++) {
          const v = input[c][i];
          sum += Number.isFinite(v) ? v : 0;
        }
        mono[i] = sum / channelCount;
      }
    }

    if (!this.needsDownsample) {
      for (let i = 0; i < frameCount; i++) {
        this._writeSample(mono[i]);
      }
      return true;
    }

    // 2. Anti-alias low-pass FIR filter with continuous inter-block overlap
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

    // 3. Linear interpolation downsampling to 16,000 Hz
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
      const interp = s0 + (s1 - s0) * frac;
      this._writeSample(interp);
      pos += this.step;
    }

    this.phase = pos - frameCount;
    this.prevFilteredSample = filtered[frameCount - 1];

    return true;
  }
}

registerProcessor('pcm-resampler-processor', PcmResamplerProcessor);
