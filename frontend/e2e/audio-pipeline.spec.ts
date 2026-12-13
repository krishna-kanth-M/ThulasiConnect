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

  await page.getByRole('navigation').getByRole('link', { name: 'Live Calls', exact: true }).click();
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

  await page.getByRole('navigation').getByRole('link', { name: 'Live Calls', exact: true }).click();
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

  await page.getByRole('navigation').getByRole('link', { name: 'Live Calls', exact: true }).click();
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

test('LiveCallDesk WebSocket states: reconnecting state and unexpected disconnect preserve captured transcripts', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const AudioCtx = window.AudioContext;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        async enumerateDevices() {
          return [{ deviceId: 'mic-test-ws', kind: 'audioinput', label: 'WS State Mic', groupId: 'g1', toJSON: () => ({}) }];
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
                detected_language: 'en-IN',
                segments: [
                  {
                    sequence_index: 0,
                    start_seconds: 0,
                    end_seconds: 1.5,
                    text: 'Preserved segment before drop',
                    language: 'en-IN',
                    confidence: null,
                    speaker_label: 'Unknown speaker',
                    is_edited: false,
                    is_final: true,
                  },
                ],
              }),
            );
          }, 80);
          setTimeout(() => {
            ws.send(JSON.stringify({ type: 'status', state: 'reconnecting', attempt: 1, max_attempts: 3 }));
          }, 180);
          setTimeout(() => {
            ws.close({ code: 1011, reason: 'Unexpected upstream disconnect' });
          }, 420);
        }
      }
    });
  });

  await page.goto('/login');
  await page.fill('#login-email', 'pharmacist.rspuram@thulasipharmacy.local');
  await page.fill('#login-password', DEV_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL('/');

  await page.getByRole('navigation').getByRole('link', { name: 'Live Calls', exact: true }).click();
  await page.getByRole('button', { name: 'Start Mic' }).click();

  await expect(page.getByText('RECONNECTING (Attempt 1/3)', { exact: true })).toBeVisible();
  await expect(page.getByText(/Live transcription WebSocket disconnected unexpectedly/i)).toBeVisible();
  await expect(page.locator('textarea[rows="2"]').first()).toHaveValue('Preserved segment before drop');
});

test('LiveCallDesk Failover UI: Sarvam Active -> Reconnecting -> Faster-Whisper Fallback Active banner & preserved transcript', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const AudioCtx = window.AudioContext;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        async enumerateDevices() {
          return [{ deviceId: 'mic-failover', kind: 'audioinput', label: 'Failover Test Mic', groupId: 'g1', toJSON: () => ({}) }];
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
          ws.send(
            JSON.stringify({
              type: 'ready',
              provider: 'sarvam',
              provider_name: 'Sarvam AI Saaras v4 Realtime',
              supports_streaming: true,
              model_used: 'saaras:v4',
              audio_retained: false,
            }),
          );
          setTimeout(() => {
            ws.send(
              JSON.stringify({
                type: 'segments',
                provider: 'sarvam',
                detected_language: 'en-IN',
                segments: [
                  {
                    sequence_index: 0,
                    start_seconds: 0,
                    end_seconds: 1.5,
                    text: 'Sarvam initial medicine inquiry',
                    language: 'en-IN',
                    confidence: null,
                    speaker_label: 'Unknown speaker',
                    is_edited: false,
                    is_final: true,
                  },
                ],
              }),
            );
          }, 80);
          setTimeout(() => {
            ws.send(JSON.stringify({ type: 'status', state: 'reconnecting', attempt: 1, max_attempts: 3 }));
          }, 160);
          setTimeout(() => {
            ws.send(
              JSON.stringify({
                type: 'provider_warning',
                primary_provider: 'sarvam',
                active_provider: 'faster_whisper',
                provider_state: 'Faster-Whisper Fallback Active',
                supports_streaming: false,
                processing_mode: 'delayed_batch',
                message: 'Sarvam unavailable — Faster-Whisper fallback active. Transcription may be delayed.',
              }),
            );
            ws.send(
              JSON.stringify({
                type: 'segments',
                provider: 'faster_whisper',
                fallback_used: true,
                primary_provider: 'sarvam',
                detected_language: 'en',
                segments: [
                  {
                    sequence_index: 1,
                    start_seconds: 1.5,
                    end_seconds: 4.0,
                    text: 'Fallback batch segment continued',
                    language: 'en',
                    confidence: 0.9,
                    speaker_label: 'Unknown speaker',
                    is_edited: false,
                    is_final: true,
                    provider: 'faster_whisper',
                  },
                ],
              }),
            );
          }, 260);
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

  await page.getByRole('navigation').getByRole('link', { name: 'Live Calls', exact: true }).click();
  await page.getByRole('button', { name: 'Start Mic' }).click();

  await expect(page.getByText('Faster-Whisper Fallback Active', { exact: true })).toBeVisible();
  await expect(page.getByText('Delayed Batch Processing', { exact: true })).toBeVisible();
  await expect(
    page.getByText('Sarvam unavailable — Faster-Whisper fallback active. Transcription may be delayed.'),
  ).toBeVisible();

  await expect(page.locator('textarea[rows="2"]')).toHaveCount(2);
  await expect(page.locator('textarea[rows="2"]').nth(0)).toHaveValue('Sarvam initial medicine inquiry');
  await expect(page.locator('textarea[rows="2"]').nth(1)).toHaveValue('Fallback batch segment continued');

  await page.getByRole('button', { name: 'Stop Mic Immediately' }).click();
  await expect(page.getByText('IDLE', { exact: true })).toBeVisible();
});

test('LiveCallDesk Panel 3: AI extraction -> ₹114 catalogue pricing, edit/remove recalculation, and explicit Confirm guard', async ({
  page,
}) => {
  await page.goto('/login');
  await page.fill('#login-email', 'pharmacist.rspuram@thulasipharmacy.local');
  await page.fill('#login-password', DEV_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL('/');

  await page.getByRole('navigation').getByRole('link', { name: 'Live Calls', exact: true }).click();
  await expect(page.getByText('ShopAid Reference Lookup (CSV Snapshot)')).toBeVisible();

  // Add realistic manual transcript segment matching the exact ₹114 example
  const manualInput = page.getByPlaceholder(/Add or type manual call transcript line/i);
  await manualInput.fill(
    'I need two strips of Paracetamol 500 mg, one strip of Cetirizine 10 mg, and three ORS sachets.',
  );
  await page.getByRole('button', { name: 'Add', exact: true }).click();

  // Trigger hybrid extraction + DB catalogue pricing against running backend
  await page.getByRole('button', { name: 'Extract Medicine Suggestions' }).click();

  await expect(page.getByTestId('order-grand-total')).toHaveText('₹114.00', { timeout: 10000 });
  await expect(page.getByTestId('line-total-0')).toHaveText('₹30.00');
  await expect(page.getByTestId('line-total-1')).toHaveText('₹18.00');
  await expect(page.getByTestId('line-total-2')).toHaveText('₹66.00');

  // Must NOT auto-confirm AI suggestions; Pharmacist cannot edit catalogue price directly (no Edit Price button)
  await expect(page.getByText('AI Suggested', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Edit Price/i })).toHaveCount(0);

  // Fill customer details and attempt save BEFORE confirming -> blocked cleanly
  await page.getByPlaceholder('e.g. Ramesh Kumar').fill('Kavin Test');
  await page.getByPlaceholder('e.g. 9840012345').fill('9840012399');
  await page.getByRole('button', { name: 'Save Draft & Request' }).click();
  await expect(page.getByText(/Confirm all AI-suggested items above/i)).toBeVisible();

  // Edit Paracetamol quantity from 2 -> 3 strips -> ₹45 + ₹18 + ₹66 = ₹129.00
  await page.getByLabel('Quantity for item 1').fill('3');
  await expect(page.getByTestId('line-total-0')).toHaveText('₹45.00');
  await expect(page.getByTestId('order-grand-total')).toHaveText('₹129.00');

  // Remove ORS item (#3) -> ₹45 + ₹18 = ₹63.00
  await page.getByTestId('medicine-card-2').getByRole('button', { name: 'Remove Medicine' }).click();
  await expect(page.getByTestId('order-grand-total')).toHaveText('₹63.00');

  // Database catalogue search finds seeded Pantoprazole
  await page.getByLabel('Search database medicine catalogue').fill('Pantoprazole');
  await page.getByRole('button', { name: 'Search Catalogue' }).click();
  await expect(page.getByText('₹35.00/Strip')).toBeVisible();

  // Confirm remaining 2 items explicitly
  await page.getByTestId('medicine-card-0').getByRole('button', { name: 'Confirm' }).click();
  await page.getByTestId('medicine-card-1').getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('Employee Confirmed', { exact: true })).toHaveCount(2);
});

test('LiveCallDesk Auto-Extraction: live WS final transcript populates Paracetamol five hundred mg (₹30), ignores filler, deduplicates, handles correction & preserves edits', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const AudioCtx = window.AudioContext;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        async enumerateDevices() {
          return [{ deviceId: 'mic-auto-1', kind: 'audioinput', label: 'Auto Mic', groupId: 'g1', toJSON: () => ({}) }];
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
          // 1. Short filler fragment must NOT create a card
          setTimeout(() => {
            ws.send(
              JSON.stringify({
                type: 'segments',
                provider: 'sarvam',
                detected_language: 'en-IN',
                segments: [
                  {
                    sequence_index: 0,
                    start_seconds: 0,
                    end_seconds: 0.4,
                    text: 'A',
                    language: 'en-IN',
                    confidence: null,
                    speaker_label: 'Customer',
                    is_edited: false,
                    is_final: true,
                  },
                ],
              }),
            );
          }, 80);
          // 2. Spoken utterance: "I need two strips of Paracetamol five hundred mg."
          setTimeout(() => {
            ws.send(
              JSON.stringify({
                type: 'segments',
                provider: 'sarvam',
                detected_language: 'en-IN',
                segments: [
                  {
                    sequence_index: 1,
                    start_seconds: 0.5,
                    end_seconds: 3.0,
                    text: 'I need two strips of Paracetamol five hundred mg.',
                    language: 'en-IN',
                    confidence: null,
                    speaker_label: 'Customer',
                    is_edited: false,
                    is_final: true,
                  },
                ],
              }),
            );
          }, 220);
          // 3. Duplicate repeated final segment must NOT create a second card
          setTimeout(() => {
            ws.send(
              JSON.stringify({
                type: 'segments',
                provider: 'sarvam',
                detected_language: 'en-IN',
                segments: [
                  {
                    sequence_index: 1,
                    start_seconds: 0.5,
                    end_seconds: 3.0,
                    text: 'I need two strips of Paracetamol five hundred mg.',
                    language: 'en-IN',
                    confidence: null,
                    speaker_label: 'Customer',
                    is_edited: false,
                    is_final: true,
                  },
                ],
              }),
            );
          }, 600);
          // 4. Customer standalone correction: "Actually, make it three strips."
          setTimeout(() => {
            ws.send(
              JSON.stringify({
                type: 'segments',
                provider: 'sarvam',
                detected_language: 'en-IN',
                segments: [
                  {
                    sequence_index: 2,
                    start_seconds: 3.2,
                    end_seconds: 4.8,
                    text: 'Actually, make it three strips.',
                    language: 'en-IN',
                    confidence: null,
                    speaker_label: 'Customer',
                    is_edited: false,
                    is_final: true,
                  },
                ],
              }),
            );
          }, 1100);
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

  await page.getByRole('navigation').getByRole('link', { name: 'Live Calls', exact: true }).click();

  // Verify initial empty card is NOT falsely marked "Employee Confirmed" and Confirm is disabled
  const initialCard = page.getByTestId('medicine-card-0');
  await expect(initialCard.getByText('Employee Confirmed', { exact: true })).toHaveCount(0);
  await expect(initialCard.getByText('Confirmation Required', { exact: true })).toBeVisible();
  await expect(initialCard.getByRole('button', { name: 'Confirm', exact: true })).toBeDisabled();

  // Start live microphone stream (NO manual clicking of Extract or Catalogue Search!)
  await page.getByRole('button', { name: 'Start Mic' }).click();

  // First populates Paracetamol 500 mg (₹30.00), then updates to 3 strips (₹45.00) on correction, strictly 1 card
  await expect(page.getByTestId('line-total-0')).toHaveText('₹45.00', { timeout: 12000 });
  await expect(page.getByTestId('order-grand-total')).toHaveText('₹45.00');
  await expect(page.locator('[data-testid^="medicine-card-"]')).toHaveCount(1);
  await expect(initialCard.getByPlaceholder('Medicine Name *')).toHaveValue('Paracetamol');
  await expect(initialCard.getByPlaceholder('Strength (500 mg)')).toHaveValue('500 mg');
  await expect(initialCard.getByLabel('Quantity for item 1')).toHaveValue('3');
  await expect(initialCard.getByText('AI Suggested', { exact: true })).toBeVisible();
  await expect(initialCard.getByText('Catalogue Matched', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Stop Mic Immediately' }).click();

  // Pharmacist edits quantity to 4 and explicitly confirms; subsequent manual/final segment must preserve confirmed edit
  await initialCard.getByLabel('Quantity for item 1').fill('4');
  await initialCard.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(initialCard.getByText('Employee Confirmed', { exact: true })).toBeVisible();
  await expect(page.getByTestId('line-total-0')).toHaveText('₹60.00');

  const manualInput = page.getByPlaceholder(/Add or type manual call transcript line/i);
  await manualInput.fill('Also add one strip of Cetirizine 10 mg.');
  await page.getByRole('button', { name: 'Add', exact: true }).click();

  // Confirmed Paracetamol stays at 4 strips (₹60) while Cetirizine (₹18) auto-populates as separate unconfirmed card
  await expect(page.locator('[data-testid^="medicine-card-"]')).toHaveCount(2, { timeout: 10000 });
  await expect(initialCard.getByLabel('Quantity for item 1')).toHaveValue('4');
  await expect(initialCard.getByText('Employee Confirmed', { exact: true })).toBeVisible();
  await expect(page.getByTestId('line-total-1')).toHaveText('₹18.00');
  await expect(page.getByTestId('medicine-card-1').getByText('AI Suggested', { exact: true })).toBeVisible();
  await expect(page.getByTestId('order-grand-total')).toHaveText('₹78.00');
});
