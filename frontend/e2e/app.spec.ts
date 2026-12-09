import { expect, test } from '@playwright/test';

const DEV_PASSWORD = process.env.TEST_DEV_PASSWORD || 'ThulasiDev#2026';

async function signIn(page: any, email: string) {
  await page.goto('/login');
  await page.fill('#login-email', email);
  await page.fill('#login-password', DEV_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL('/');
}

test('1. unauthenticated redirect, 3-role login screen (no System Admin quick-login), and rejection checks', async ({
  page,
}) => {
  await page.goto('/calls');
  await page.waitForURL('/login');

  // Verify System Admin quick-login button is removed and only 3 Core Roles exist
  await expect(page.getByText('3 Core Roles')).toBeVisible();
  await expect(page.getByRole('button', { name: /System Admin/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Pharmacist/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Branch Manager/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Owner/i })).toBeVisible();

  // Disabled/legacy system_admin login is rejected by backend
  await page.fill('#login-email', 'admin@thulasipharmacy.local');
  await page.fill('#login-password', DEV_PASSWORD);
  await page.click('button[type="submit"]');
  await expect(page.locator('form').locator('..')).toContainText(/not authorized|inactive|invalid|credentials/i);

  // Invalid credentials error
  await page.fill('#login-email', 'pharmacist.rspuram@thulasipharmacy.local');
  await page.fill('#login-password', 'InvalidPass999');
  await page.click('button[type="submit"]');
  await expect(page.getByText('Invalid email or password.')).toBeVisible();
});

test('2. pharmacist journey: dashboard, sessionStorage JWT, live call desk WS first-frame auth check, customers, calls, requests, followups', async ({
  page,
}) => {
  await signIn(page, 'pharmacist.rspuram@thulasipharmacy.local');

  // Token stored in sessionStorage and purged from localStorage
  const tokenCheck = await page.evaluate(() => ({
    sessionToken: Boolean(sessionStorage.getItem('tc_access_token')),
    localToken: localStorage.getItem('tc_access_token'),
  }));
  expect(tokenCheck.sessionToken).toBe(true);
  expect(tokenCheck.localToken).toBeNull();

  // Role-aware Pharmacist dashboard & sidebar navigation
  await expect(page.getByRole('heading', { name: /Pharmacist Operational Dashboard/i })).toBeVisible();
  await expect(page.getByText("Today's Interactions")).toBeVisible();
  await expect(page.getByText('Recent Saved Interactions')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Live Call Desk', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Customers', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Administration' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Reports' })).toHaveCount(0);

  // Live Call Desk renders without audio playback
  await page.getByRole('navigation').getByRole('link', { name: 'Live Call Desk', exact: true }).click();
  await expect(page.getByText('1. Call Registration & Customer')).toBeVisible();
  await expect(page.getByText('3. Customer Requirements & Confirmation')).toBeVisible();
  await expect(page.getByRole('button', { name: /Start Next Call/i })).toBeVisible();
  await expect(page.locator('audio')).toHaveCount(0);

  // Verify WebSocket first-frame auth handshake without ?token= query parameter
  const wsReady = await page.evaluate(async () => {
    const token = sessionStorage.getItem('tc_access_token');
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/api/ws/transcription/live`;
    return await new Promise<string>((resolve) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        ws.close();
        resolve('timeout');
      }, 4000);
      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token, language: 'auto', sample_rate: 16000, speaker_label: 'Customer' }));
      };
      ws.onmessage = (ev) => {
        clearTimeout(timer);
        const msg = JSON.parse(ev.data);
        ws.close();
        resolve(msg.type);
      };
      ws.onerror = () => {
        clearTimeout(timer);
        resolve('error');
      };
    });
  });
  expect(wsReady).toBe('ready');

  // Customer Directory (/customers)
  await page.getByRole('navigation').getByRole('link', { name: 'Customers', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Customer Directory' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Register Customer' })).toBeVisible();

  // Calls page & Call Detail
  await page.getByRole('navigation').getByRole('link', { name: 'Calls', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Call Management' })).toBeVisible();
  await page.locator('table').getByRole('link', { name: 'View', exact: true }).first().click();
  await expect(page.getByText('No Audio Stored')).toBeVisible();
  await expect(page.locator('audio')).toHaveCount(0);

  // Medicine Requests
  await page.getByRole('navigation').getByRole('link', { name: 'Medicine Requests', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Medicine Requests' })).toBeVisible();

  // Follow-ups: Pharmacist CANNOT see management-only "Run Escalation Check" button
  await page.getByRole('navigation').getByRole('link', { name: 'Follow-ups', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Follow-ups & Escalations' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Run Escalation Check/i })).toHaveCount(0);

  await page.getByRole('button', { name: 'Sign Out' }).click();
  await page.waitForURL('/login');
});

test('3. branch manager journey: supervision dashboard, pharmacist activity, escalations, staffing warnings, reports CSV', async ({
  page,
}) => {
  await signIn(page, 'manager.rspuram@thulasipharmacy.local');

  await expect(page.getByRole('heading', { name: /Branch Supervision Dashboard/i })).toBeVisible();
  await expect(page.getByText('Pharmacist Activity & Workload')).toBeVisible();
  await expect(page.getByText('Recent Branch Interactions')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Live Call Desk', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Administration' })).toHaveCount(0);

  // Branch manager CAN run escalation check
  await page.getByRole('navigation').getByRole('link', { name: 'Follow-ups', exact: true }).click();
  await expect(page.getByRole('button', { name: /Run Escalation Check/i })).toBeVisible();

  // Branches page scoped cleanly to RS Puram
  await page.getByRole('navigation').getByRole('link', { name: 'Branches', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Branch Directory & Operational Supervision' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /RS Puram/i })).toBeVisible();

  // Reports & CSV export
  await page.getByRole('navigation').getByRole('link', { name: 'Reports', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeVisible();

  await page.getByRole('button', { name: 'Sign Out' }).click();
  await page.waitForURL('/login');
});

test('4. owner journey: multi-branch supervision, admin & health summary, and strict live-call/mic restriction', async ({
  page,
}) => {
  await signIn(page, 'owner@thulasipharmacy.local');

  // Owner dashboard shows cross-branch + employee + administration summary
  await expect(page.getByRole('heading', { name: /Owner Organization Dashboard/i })).toBeVisible();
  await expect(page.getByText('Branch Comparison Summary')).toBeVisible();
  await expect(page.getByText('Employee & Branch Overview')).toBeVisible();
  await expect(page.getByText('Administration & System Supervision')).toBeVisible();

  // Owner MUST NOT see Live Call Desk or Start / Log Call controls anywhere
  await expect(page.getByRole('link', { name: 'Live Call Desk', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Start \/ Log Call/i })).toHaveCount(0);

  // Direct navigation to /live-call must redirect back to /
  await page.goto('/live-call');
  await page.waitForURL('/');
  await expect(page.getByRole('heading', { name: /Owner Organization Dashboard/i })).toBeVisible();

  // Owner CAN access Administration & System Health
  await page.getByRole('navigation').getByRole('link', { name: 'Administration', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'System Administration' })).toBeVisible();

  await page.getByRole('navigation').getByRole('link', { name: 'System Health', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'System Health & Integration Diagnostics' })).toBeVisible();
  await expect(page.getByText('PostgreSQL Database')).toBeVisible();

  await page.getByRole('button', { name: 'Sign Out' }).click();
  await page.waitForURL('/login');
});
