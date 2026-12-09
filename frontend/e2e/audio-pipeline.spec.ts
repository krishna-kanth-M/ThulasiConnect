import { expect, test } from '@playwright/test';

const DEV_PASSWORD = process.env.TEST_DEV_PASSWORD || 'ThulasiDev#2026';

test('Audio Pipeline Verification: PCM -1 sample (0xFFFF) accepted, partial caption temporary, duplicate final deduped', async ({
  page,
}) => {
  await page.goto('/login');
  await page.fill('#login-email', 'pharmacist.rspuram@thulasipharmacy.local');
  await page.fill('#login-password', DEV_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL('/');

  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.getByRole('navigation').getByRole('link', { name: 'Live Call Desk', exact: true }).click();
  await expect(page.getByText('2. Live Transcription')).toBeVisible();

  // Verify live backend WebSocket accepts 6400-byte raw linear16 PCM starting with 0xFFFF (-1 quiet sample)
  // without triggering any false MP3/AAC rejection
  const wsCheck = await page.evaluate(async () => {
    const token = sessionStorage.getItem('tc_access_token');
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/api/ws/transcription/live`;
    return await new Promise<{ ready: boolean; errors: string[]; stopped: boolean }>((resolve) => {
      const ws = new WebSocket(wsUrl);
      const errors: string[] = [];
      let ready = false;
      let stopped = false;

      const timer = setTimeout(() => {
        ws.close();
        resolve({ ready, errors, stopped });
      }, 6000);

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token, language: 'auto', sample_rate: 16000, speaker_label: 'Unknown speaker' }));
      };
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'ready') {
          ready = true;
          // Construct 6400 bytes (200ms @ 16kHz Int16 LE) with sample[0] = -1 (0xFF, 0xFF)
          const buf = new ArrayBuffer(6400);
          const view = new DataView(buf);
          view.setInt16(0, -1, true);
          view.setInt16(2, -257, true);
          ws.send(buf);
          ws.send(JSON.stringify({ type: 'stop' }));
        } else if (msg.type === 'error') {
          errors.push(msg.message || msg.code);
        } else if (msg.type === 'stopped') {
          stopped = true;
          clearTimeout(timer);
          ws.close();
          resolve({ ready, errors, stopped });
        }
      };
    });
  });

  expect(wsCheck.ready).toBe(true);
  expect(wsCheck.errors).toEqual([]);
  expect(wsCheck.stopped).toBe(true);
  expect(consoleErrors).toEqual([]);
});

test('LiveCallDesk UI: temporary partial caption does not duplicate permanent segments and deduplicates repeated finals', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const AudioCtx = window.AudioContext;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        async enumerateDevices() {
          return [{ deviceId: 'mic-test-1', kind: 'audioinput', label: 'Test Mic', groupId: 'g1', toJSON: () => ({}) }];
        },
        async getUserMedia() {
          const ctx = new AudioCtx();
          const osc = ctx.createOscillator();
          const dest = ctx.createMediaStreamDestination();
          osc.connect(dest);
          osc.start();
          return dest.stream;
        },
        addEventListener() {},
        removeEventListener() {},
      },
    });
  });

  await page.routeWebSocket('**/api/ws/transcription/live', (ws) => {
    ws.onMessage((msg) => {
      if (typeof msg === 'string') {
        const parsed = JSON.parse(msg);
        if (parsed.type === 'auth') {
          ws.send(JSON.stringify({ type: 'ready', provider: 'sarvam', model_used: 'saaras:v4', audio_retained: false }));
          ws.send(JSON.stringify({ type: 'partial', utterance_idx: 0, text: 'I need Dolo...', language: 'en-IN' }));
          setTimeout(() => {
            const dupSegPayload = {
              type: 'segments',
              provider: 'sarvam',
              model_used: 'saaras:v4',
              detected_language: 'en-IN',
              segments: [
                {
                  sequence_index: 0,
                  start_seconds: 0,
                  end_seconds: 2,
                  text: 'I need Dolo 650',
                  language: 'en-IN',
                  confidence: null,
                  speaker_label: 'Unknown speaker',
                  is_edited: false,
                  is_final: true,
                },
              ],
            };
            ws.send(JSON.stringify(dupSegPayload));
            ws.send(JSON.stringify(dupSegPayload));
          }, 150);
        } else if (parsed.type === 'stop') {
          ws.send(JSON.stringify({ type: 'stopped', audio_retained: false }));
          ws.close();
        }
      }
    });
  });

  await page.goto('/login');
  await page.fill('#login-email', 'pharmacist.rspuram@thulasipharmacy.local');
  await page.fill('#login-password', DEV_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL('/');

  await page.getByRole('navigation').getByRole('link', { name: 'Live Call Desk', exact: true }).click();
  await page.getByRole('button', { name: 'Start Mic' }).click();

  // Final segment appears ONCE (deduplicated) and partial preview clears
  await expect(page.locator('textarea[rows="2"]')).toHaveCount(1);
  await expect(page.locator('textarea[rows="2"]').first()).toHaveValue('I need Dolo 650');
  await expect(page.getByText('Live Partial Caption (Not Saved Until Final)')).toHaveCount(0);

  await page.getByRole('button', { name: 'Stop Mic Immediately' }).click();
});

test('LiveCallDesk Multilingual UI: 6-language selector, async Original + English translation, edit->Outdated->Regenerate', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const AudioCtx = window.AudioContext;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        async enumerateDevices() {
          return [{ deviceId: 'mic-test-ml', kind: 'audioinput', label: 'Test Multilingual Mic', groupId: 'g1', toJSON: () => ({}) }];
        },
        async getUserMedia() {
          const ctx = new AudioCtx();
          const osc = ctx.createOscillator();
          const dest = ctx.createMediaStreamDestination();
          osc.connect(dest);
          osc.start();
          return dest.stream;
        },
        addEventListener() {},
        removeEventListener() {},
      },
    });
  });

  await page.routeWebSocket('**/api/ws/transcription/live', (ws) => {
    ws.onMessage((msg) => {
      if (typeof msg === 'string') {
        const parsed = JSON.parse(msg);
        if (parsed.type === 'auth') {
          ws.send(JSON.stringify({ type: 'ready', provider: 'sarvam', model_used: 'saaras:v4', audio_retained: false }));
          setTimeout(() => {
            ws.send(
              JSON.stringify({
                type: 'segments',
                provider: 'sarvam',
                model_used: 'saaras:v4',
                detected_language: 'ta-IN',
                segments: [
                  {
                    sequence_index: 0,
                    start_seconds: 0,
                    end_seconds: 2.5,
                    text: 'எனக்கு காய்ச்சல் இருக்கு',
                    language: 'ta-IN',
                    confidence: null,
                    speaker_label: 'Unknown speaker',
                    is_edited: false,
                    is_final: true,
                    translation_status: 'pending',
                  },
                ],
              }),
            );
          }, 100);
          setTimeout(() => {
            ws.send(
              JSON.stringify({
                type: 'translation_update',
                sequence_index: 0,
                source_text: 'எனக்கு காய்ச்சல் இருக்கு',
                translated_text_en: 'I have a fever',
                translation_status: 'completed',
                translation_model: 'mayura:v1',
                detected_source_language: 'ta-IN',
                translation_error: null,
                translation_updated_at: new Date().toISOString(),
              }),
            );
          }, 250);
        } else if (parsed.type === 'stop') {
          ws.send(JSON.stringify({ type: 'stopped', audio_retained: false }));
          ws.close();
        }
      }
    });
  });

  await page.route('**/api/transcription/translate', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        translated_text_en: 'I have fever and need Dolo 650',
        translation_status: 'completed',
        translation_model: 'mayura:v1',
        detected_source_language: 'ta-IN',
        translation_error: null,
        translation_updated_at: new Date().toISOString(),
        latency_ms: 95,
        segment_id: null,
      }),
    });
  });

  await page.goto('/login');
  await page.fill('#login-email', 'pharmacist.rspuram@thulasipharmacy.local');
  await page.fill('#login-password', DEV_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL('/');

  await page.getByRole('navigation').getByRole('link', { name: 'Live Call Desk', exact: true }).click();
  await expect(page.getByText('2. Live Transcription')).toBeVisible();

  const langSelect = page.locator('select').filter({ hasText: 'Auto-detect' }).first();
  for (const code of ['auto', 'ta-IN', 'te-IN', 'kn-IN', 'ml-IN', 'hi-IN', 'en-IN']) {
    await expect(langSelect.locator(`option[value="${code}"]`)).toHaveCount(1);
  }

  await page.getByRole('button', { name: 'Start Mic' }).click();

  await expect(page.getByText('Language: Tamil')).toBeVisible();
  await expect(page.locator('textarea[rows="2"]').first()).toHaveValue('எனக்கு காய்ச்சல் இருக்கு');
  await expect(page.getByText('I have a fever')).toBeVisible();
  await expect(page.getByText('Completed', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Stop Mic Immediately' }).click();

  // Edit original transcript -> marks Outdated -> Regenerate updates English translation without altering original text
  const origArea = page.locator('textarea[rows="2"]').first();
  await origArea.fill('எனக்கு காய்ச்சல் இருக்கு Dolo 650 வேண்டும்');
  await expect(page.getByText('Outdated', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Regenerate' }).click();
  await expect(page.getByText('I have fever and need Dolo 650')).toBeVisible();
  await expect(origArea).toHaveValue('எனக்கு காய்ச்சல் இருக்கு Dolo 650 வேண்டும்');
});
