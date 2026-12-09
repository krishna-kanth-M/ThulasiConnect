import { expect, test } from '@playwright/test';

const DEV_PASSWORD = process.env.TEST_DEV_PASSWORD || 'ThulasiDev#2026';

async function signIn(page: any, email: string) {
  await page.goto('/login');
  await page.fill('#login-email', email);
  await page.fill('#login-password', DEV_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL('/');
}

/**
 * Installs a synthetic WebAudio MediaDevices harness inside the page so Playwright Chromium
 * can enumerate realistic OS microphone labels, pump an active 440 Hz tone into AudioContext/AnalyserNode,
 * and fire mid-session track.onended + devicechange events deterministically.
 */
async function installMockMediaDevices(page: any) {
  await page.addInitScript(() => {
    const state = {
      devices: [
        { deviceId: 'mic-laptop-1', kind: 'audioinput', label: 'Internal Array (Realtek HD Audio)', groupId: 'grp-1' },
        { deviceId: 'mic-bt-2', kind: 'audioinput', label: 'OnePlus Buds Pro Hands-Free AG Audio', groupId: 'grp-2' },
      ],
      listeners: new Set<EventListenerOrEventListenerObject>(),
      activeStreams: [] as Array<{ tracks: MediaStreamTrack[]; ctx?: AudioContext }>,
    };

    (window as any).__tcMicHarness = {
      simulateDisconnect(deviceIdToRemove = 'mic-laptop-1') {
        state.devices = state.devices.filter((d) => d.deviceId !== deviceIdToRemove);
        for (const item of state.activeStreams) {
          for (const t of item.tracks) {
            if (typeof t.onended === 'function') {
              t.onended(new Event('ended'));
            }
          }
        }
        for (const listener of state.listeners) {
          if (typeof listener === 'function') {
            listener(new Event('devicechange'));
          } else if (listener && typeof listener.handleEvent === 'function') {
            listener.handleEvent(new Event('devicechange'));
          }
        }
      },
    };

    const mediaDevicesMock = {
      async enumerateDevices() {
        return state.devices.map((d) => ({ ...d, toJSON: () => d }));
      },
      async getUserMedia(constraints: any) {
        const requestedId =
          typeof constraints?.audio === 'object' && constraints.audio?.deviceId?.exact
            ? constraints.audio.deviceId.exact
            : state.devices[0]?.deviceId || 'default';

        const AudioCtx = window.AudioContext;
        const genCtx = new AudioCtx();
        const osc = genCtx.createOscillator();
        const gain = genCtx.createGain();
        const dest = genCtx.createMediaStreamDestination();
        osc.frequency.value = 440;
        gain.gain.value = 0.25;
        osc.connect(gain);
        gain.connect(dest);
        osc.start();

        const stream = dest.stream;
        const tracks = stream.getAudioTracks();
        for (const t of tracks) {
          (t as any).getSettings = () => ({ deviceId: requestedId, channelCount: 1, sampleRate: genCtx.sampleRate });
          const origStop = t.stop.bind(t);
          t.stop = () => {
            origStop();
            void genCtx.close();
          };
        }
        state.activeStreams.push({ tracks, ctx: genCtx });
        return stream;
      },
      addEventListener(type: string, fn: EventListenerOrEventListenerObject) {
        if (type === 'devicechange') state.listeners.add(fn);
      },
      removeEventListener(type: string, fn: EventListenerOrEventListenerObject) {
        if (type === 'devicechange') state.listeners.delete(fn);
      },
    };

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: mediaDevicesMock,
    });
  });
}

test('P3-1: Browser AudioWorklet /pcm-resampler.worklet.js emits real 16kHz mono 3200-sample (6400B) Int16 chunks', async ({
  page,
}) => {
  await signIn(page, 'pharmacist.rspuram@thulasipharmacy.local');

  const workletResult = await page.evaluate(async () => {
    const ctx = new AudioContext({ sampleRate: 48000 });
    await ctx.audioWorklet.addModule('/pcm-resampler.worklet.js');

    const osc = ctx.createOscillator();
    osc.frequency.value = 600;
    const worklet = new AudioWorkletNode(ctx, 'pcm-resampler-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      outputChannelCount: [1],
    });
    const mute = ctx.createGain();
    mute.gain.value = 0;

    const received: Array<{ sampleRate: number; channels: number; samples: number; bytes: number; encoding: string; actualLen: number }> = [];
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for AudioWorklet chunks')), 4000);
      worklet.port.onmessage = (event) => {
        if (event.data?.type === 'pcm_chunk') {
          received.push({
            sampleRate: event.data.sampleRate,
            channels: event.data.channels,
            samples: event.data.samples,
            bytes: event.data.bytes,
            encoding: event.data.encoding,
            actualLen: event.data.buffer.byteLength,
          });
          if (received.length >= 2) {
            clearTimeout(timer);
            resolve();
          }
        }
      };
      osc.connect(worklet);
      worklet.connect(mute);
      mute.connect(ctx.destination);
      osc.start();
    });

    osc.stop();
    worklet.disconnect();
    await ctx.close();
    return received;
  });

  expect(workletResult.length).toBeGreaterThanOrEqual(2);
  for (const frame of workletResult) {
    expect(frame.sampleRate).toBe(16000);
    expect(frame.channels).toBe(1);
    expect(frame.samples).toBe(3200);
    expect(frame.bytes).toBe(6400);
    expect(frame.encoding).toBe('linear16');
    expect(frame.actualLen).toBe(6400);
  }
});

test('P3-2: Local Test Microphone operates offline with ZERO network/WS calls, RMS meter, waveform, disconnect & hot-switch, privacy guard', async ({
  page,
}) => {
  await installMockMediaDevices(page);
  await signIn(page, 'pharmacist.rspuram@thulasipharmacy.local');

  await page.getByRole('navigation').getByRole('link', { name: 'Live Call Desk', exact: true }).click();
  await expect(page.locator('#mic-device-select option')).toHaveCount(2);
  await expect(page.locator('#mic-device-select')).toContainText('Internal Array (Realtek HD Audio)');
  await expect(page.locator('#mic-device-select')).toContainText('OnePlus Buds Pro Hands-Free AG Audio');

  // Track all network requests and WebSocket opens strictly during local Test Microphone mode
  const networkDuringTest: string[] = [];
  const wsDuringTest: string[] = [];
  let recordingNetwork = false;

  page.on('request', (req) => {
    if (recordingNetwork) networkDuringTest.push(req.url());
  });
  page.on('websocket', (ws) => {
    if (recordingNetwork) wsDuringTest.push(ws.url());
  });

  // Preserve some active interaction text before testing/disconnecting
  await page.getByPlaceholder('e.g. Ramesh Kumar').fill('Ramesh Babu');

  recordingNetwork = true;
  await page.getByRole('button', { name: 'Test Microphone' }).click();

  await expect(page.getByText(/TEST MICROPHONE ACTIVE — ON-DEVICE ONLY/i)).toBeVisible();
  // Active "Start Mic" interaction button must be disabled during Test Microphone mode
  await expect(page.getByRole('button', { name: 'Start Mic' })).toBeDisabled();

  // Wait for RMS meter > 0 from live AnalyserNode
  await expect(async () => {
    const val = await page.getByRole('progressbar', { name: 'Microphone RMS Input Level' }).getAttribute('aria-valuenow');
    expect(Number(val)).toBeGreaterThan(0);
  }).toPass({ timeout: 3000 });

  await expect(page.locator('canvas[aria-label="Microphone Waveform Preview"]')).toBeVisible();

  // Zero network or WebSocket calls during local mic test
  expect(networkDuringTest).toEqual([]);
  expect(wsDuringTest).toEqual([]);
  recordingNetwork = false;

  // Simulate mid-session physical unplug (track.onended + devicechange)
  await page.evaluate(() => {
    (window as any).__tcMicHarness.simulateDisconnect('mic-laptop-1');
  });

  await expect(page.getByRole('alert')).toContainText(/ended unexpectedly|disconnected/i);
  // Customer/interaction context must stay preserved
  await expect(page.getByPlaceholder('e.g. Ramesh Kumar')).toHaveValue('Ramesh Babu');

  // Switch cleanly to remaining Bluetooth headset device and confirm zero OS label leakage into storage
  await page.selectOption('#mic-device-select', 'mic-bt-2');
  await page.selectOption('#mic-category-select', 'bluetooth_headset');
  await expect(page.locator('#mic-device-select')).toHaveValue('mic-bt-2');

  const leakedInStorage = await page.evaluate(() => {
    const dump = JSON.stringify({
      ls: Object.entries(localStorage),
      ss: Object.entries(sessionStorage),
    });
    return dump.includes('Realtek') || dump.includes('OnePlus Buds') || dump.includes('mic-bt-2');
  });
  expect(leakedInStorage).toBe(false);
});

test('P3-3: Branch Manager can use Test Microphone; Owner has zero access to microphone or Test Microphone controls', async ({
  page,
}) => {
  await installMockMediaDevices(page);
  await signIn(page, 'manager.rspuram@thulasipharmacy.local');

  await page.getByRole('navigation').getByRole('link', { name: 'Live Call Desk', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Test Microphone' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign Out' }).click();
  await page.waitForURL('/login');

  await signIn(page, 'owner@thulasipharmacy.local');
  await expect(page.getByRole('button', { name: 'Test Microphone' })).toHaveCount(0);
  await expect(page.locator('#mic-device-select')).toHaveCount(0);
  await page.goto('/live-call');
  await page.waitForURL('/');
});
