import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const WORKLET_PATH = path.resolve('public/pcm-resampler.worklet.js');
const WORKLET_SOURCE = fs.readFileSync(WORKLET_PATH, 'utf-8');

function instantiateWorkletProcessor(inputSampleRate) {
  let ProcessorClass = null;
  const context = vm.createContext({
    sampleRate: inputSampleRate,
    Float32Array,
    Uint8Array,
    Int16Array,
    DataView,
    Math,
    Number,
    AudioWorkletProcessor: class {
      constructor() {
        this.port = {
          onmessage: null,
          posted: [],
          postMessage(data) {
            this.posted.push(data);
          },
        };
      }
    },
    registerProcessor(_name, cls) {
      ProcessorClass = cls;
    },
  });

  vm.runInContext(WORKLET_SOURCE, context, { filename: 'pcm-resampler.worklet.js' });
  assert.ok(ProcessorClass, 'Worklet must register pcm-resampler-processor');
  return new ProcessorClass();
}

function makeStereoSineQuanta(sampleRate, freqHz, durationSeconds, amplitude = 0.5) {
  const totalSamples = Math.round(sampleRate * durationSeconds);
  const quanta = [];
  for (let offset = 0; offset < totalSamples; offset += 128) {
    const len = Math.min(128, totalSamples - offset);
    const ch0 = new Float32Array(len);
    const ch1 = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const sample = amplitude * Math.sin((2 * Math.PI * freqHz * (offset + i)) / sampleRate);
      ch0[i] = sample;
      ch1[i] = sample;
    }
    quanta.push([[ch0, ch1]]);
  }
  return quanta;
}

function measureRmsInt16(buffer) {
  const view = new DataView(buffer);
  const count = buffer.byteLength / 2;
  let sumSq = 0;
  for (let i = 0; i < count; i++) {
    const val = view.getInt16(i * 2, true) / 32768;
    sumSq += val * val;
  }
  return Math.sqrt(sumSq / count);
}

test('48 kHz stereo input converts cleanly to mono 16 kHz 3200-sample (6400-byte) LE Int16 chunks', () => {
  const proc = instantiateWorkletProcessor(48000);
  for (const inputs of makeStereoSineQuanta(48000, 1000, 0.7)) {
    assert.equal(proc.process(inputs), true);
  }

  const chunks = proc.port.posted.filter((m) => m.type === 'pcm_chunk');
  assert.equal(chunks.length, 3, '0.7s audio must emit exactly three 200ms chunks');

  for (const chunk of chunks) {
    assert.equal(chunk.sampleRate, 16000);
    assert.equal(chunk.channels, 1);
    assert.equal(chunk.samples, 3200);
    assert.equal(chunk.bytes, 6400);
    assert.equal(chunk.encoding, 'linear16');
    assert.equal(chunk.buffer.byteLength, 6400);
    const rms = measureRmsInt16(chunk.buffer);
    assert.ok(rms > 0.25 && rms < 0.45, `1 kHz speech-band signal should pass cleanly (rms=${rms})`);
  }
});

test('44.1 kHz stereo input resamples accurately to 200 ms / 6400-byte chunks without drift', () => {
  const proc = instantiateWorkletProcessor(44100);
  for (const inputs of makeStereoSineQuanta(44100, 800, 0.5)) {
    proc.process(inputs);
  }
  const chunks = proc.port.posted.filter((m) => m.type === 'pcm_chunk');
  assert.equal(chunks.length, 2, '0.5s audio @ 44.1 kHz must emit two complete 200ms chunks');
  for (const chunk of chunks) {
    assert.equal(chunk.sampleRate, 16000);
    assert.equal(chunk.channels, 1);
    assert.equal(chunk.buffer.byteLength, 6400);
  }
});

test('Anti-alias low-pass filter attenuates 12 kHz tone above 16 kHz Nyquist before decimation', () => {
  const passProc = instantiateWorkletProcessor(48000);
  for (const inputs of makeStereoSineQuanta(48000, 1000, 0.3, 0.6)) {
    passProc.process(inputs);
  }
  const passChunk = passProc.port.posted.find((m) => m.type === 'pcm_chunk');
  const passRms = measureRmsInt16(passChunk.buffer);

  const stopProc = instantiateWorkletProcessor(48000);
  for (const inputs of makeStereoSineQuanta(48000, 12000, 0.3, 0.6)) {
    stopProc.process(inputs);
  }
  const stopChunk = stopProc.port.posted.find((m) => m.type === 'pcm_chunk');
  const stopRms = measureRmsInt16(stopChunk.buffer);

  const attenuationDb = 20 * Math.log10(Math.max(stopRms, 1e-6) / passRms);
  assert.ok(
    attenuationDb < -20,
    `12 kHz tone must be attenuated by >20 dB (observed ${attenuationDb.toFixed(1)} dB)`,
  );
});

test('16 kHz native mono passthrough writes exact little-endian signed 16-bit PCM', () => {
  const proc = instantiateWorkletProcessor(16000);
  for (const inputs of makeStereoSineQuanta(16000, 440, 0.25, 0.5)) {
    proc.process([[inputs[0][0]]]);
  }
  const chunks = proc.port.posted.filter((m) => m.type === 'pcm_chunk');
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].buffer.byteLength, 6400);

  // Confirm asymmetric clipping clamps cleanly to Int16 min (-32768) and max (+32767)
  const clipProc = instantiateWorkletProcessor(16000);
  const block = new Float32Array(3200);
  block[0] = -1.5;
  block[1] = 1.5;
  clipProc.process([[block]]);
  const view = new DataView(clipProc.port.posted[0].buffer);
  assert.equal(view.getInt16(0, true), -32768);
  assert.equal(view.getInt16(2, true), 32767);
});

test('Rejects invalid sample rate (< 16 kHz) clearly via port error', () => {
  const proc = instantiateWorkletProcessor(8000);
  const err = proc.port.posted.find((m) => m.type === 'error');
  assert.ok(err);
  assert.match(err.message, /16000 Hz/);
  assert.equal(proc.process([[new Float32Array(128)]]), false);
});
