import { expect, test } from '@playwright/test';

const DEV_PASSWORD = process.env.TEST_DEV_PASSWORD || 'ThulasiDev#2026';

async function signIn(page: any, email: string) {
  await page.goto('/login');
  await page.fill('#login-email', email);
  await page.fill('#login-password', DEV_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL('/');
}

async function openProfileMenuItem(page: any, name: string) {
  await page.getByRole('button', { name: 'User profile menu' }).click();
  await page.getByRole('menu', { name: 'Account and secondary navigation' }).getByRole('menuitem', { name, exact: true }).click();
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

test('2. pharmacist journey: horizontal nav (5 items, zero sidebar), simplified dashboard, live call desk WS, secondary dropdown routes, sign out', async ({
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

  // Zero vertical left sidebar anywhere
  await expect(page.locator('aside')).toHaveCount(0);

  // Role-aware horizontal navigation (Pharmacist sees strictly 5 items)
  const nav = page.getByRole('navigation', { name: 'Primary horizontal navigation' });
  await expect(nav.getByRole('link')).toHaveCount(5);
  await expect(nav.getByRole('link', { name: 'Dashboard', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: 'Live Calls', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Customers', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Medicine Requests', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Follow-ups', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Employees' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Reports' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Settings' })).toHaveCount(0);

  // Simplified Pharmacist dashboard KPIs and panels
  await expect(page.getByRole('heading', { name: /Pharmacist Operational Dashboard/i })).toBeVisible();
  await expect(page.getByText("Today's Interactions")).toBeVisible();
  await expect(page.getByText('Missed Calls')).toBeVisible();
  await expect(page.getByText('Important Alerts')).toBeVisible();
  await expect(page.getByText('Recent Saved Interactions')).toBeVisible();

  // Live Call Desk renders without audio playback & active link highlights cleanly
  await nav.getByRole('link', { name: 'Live Calls', exact: true }).click();
  await expect(nav.getByRole('link', { name: 'Live Calls', exact: true })).toHaveAttribute('aria-current', 'page');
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
  await nav.getByRole('link', { name: 'Customers', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Customer Directory' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Register Customer' })).toBeVisible();

  // Secondary route Calls via Profile Dropdown & Call Detail
  await openProfileMenuItem(page, 'Calls');
  await expect(page.getByRole('heading', { name: 'Call Management' })).toBeVisible();
  await page.locator('table').getByRole('link', { name: 'View', exact: true }).first().click();
  await expect(page.getByText('No Audio Stored')).toBeVisible();
  await expect(page.locator('audio')).toHaveCount(0);

  // Medicine Requests
  await nav.getByRole('link', { name: 'Medicine Requests', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Medicine Requests' })).toBeVisible();

  // Follow-ups: Pharmacist CANNOT see management-only "Run Escalation Check" button
  await nav.getByRole('link', { name: 'Follow-ups', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Follow-ups & Escalations' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Run Escalation Check/i })).toHaveCount(0);

  // Notifications bell link
  await page.getByRole('link', { name: 'Notifications', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Notifications & Reminders' })).toBeVisible();

  // Logout via Profile Dropdown
  await openProfileMenuItem(page, 'Sign Out');
  await page.waitForURL('/login');
});

test('3. branch manager journey: horizontal nav (7 items), supervision dashboard, escalations, branches via dropdown, reports CSV', async ({
  page,
}) => {
  await signIn(page, 'manager.rspuram@thulasipharmacy.local');
  await expect(page.locator('aside')).toHaveCount(0);

  const nav = page.getByRole('navigation', { name: 'Primary horizontal navigation' });
  await expect(nav.getByRole('link')).toHaveCount(7);
  for (const label of ['Dashboard', 'Live Calls', 'Customers', 'Medicine Requests', 'Follow-ups', 'Employees', 'Reports']) {
    await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible();
  }
  await expect(nav.getByRole('link', { name: 'Settings' })).toHaveCount(0);

  await expect(page.getByRole('heading', { name: /Branch Supervision Dashboard/i })).toBeVisible();
  await expect(page.getByText('Pharmacist Activity & Workload')).toBeVisible();
  await expect(page.getByText('Recent Branch Interactions')).toBeVisible();

  // Branch manager CAN run escalation check
  await nav.getByRole('link', { name: 'Follow-ups', exact: true }).click();
  await expect(page.getByRole('button', { name: /Run Escalation Check/i })).toBeVisible();

  // Employees route works
  await nav.getByRole('link', { name: 'Employees', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Employee Performance & Accountability/i })).toBeVisible();

  // Secondary route Branches via Profile Dropdown scoped to RS Puram
  await openProfileMenuItem(page, 'Branches');
  await expect(page.getByRole('heading', { name: 'Branch Directory & Operational Supervision' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /RS Puram/i })).toBeVisible();

  // Reports & CSV export
  await nav.getByRole('link', { name: 'Reports', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeVisible();

  await page.getByRole('button', { name: 'Sign Out' }).click();
  await page.waitForURL('/login');
});

test('4. owner journey: horizontal nav (7 items, zero Live Calls), multi-branch supervision, secondary admin/health, clean settings', async ({
  page,
}) => {
  await signIn(page, 'owner@thulasipharmacy.local');
  await expect(page.locator('aside')).toHaveCount(0);

  const nav = page.getByRole('navigation', { name: 'Primary horizontal navigation' });
  await expect(nav.getByRole('link')).toHaveCount(7);
  for (const label of ['Dashboard', 'Customers', 'Medicine Requests', 'Follow-ups', 'Employees', 'Reports', 'Settings']) {
    await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible();
  }

  // Owner dashboard shows simplified cross-branch + employee + alerts summary
  await expect(page.getByRole('heading', { name: /Owner Organization Dashboard/i })).toBeVisible();
  await expect(page.getByText('Branch Comparison Summary')).toBeVisible();
  await expect(page.getByText('Employee & Branch Overview')).toBeVisible();
  await expect(page.getByText('Important Operational Alerts')).toBeVisible();

  // Owner MUST NOT see Live Calls, Live Call Desk, or Start / Log Call controls anywhere
  await expect(page.getByRole('link', { name: /Live Calls?/i })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Start \/ Log Call/i })).toHaveCount(0);

  // Direct navigation to /live-call must redirect back to /
  await page.goto('/live-call');
  await page.waitForURL('/');
  await expect(page.getByRole('heading', { name: /Owner Organization Dashboard/i })).toBeVisible();

  // Owner CAN access Administration & System Health via Profile Dropdown
  await openProfileMenuItem(page, 'Administration');
  await expect(page.getByRole('heading', { name: 'System Administration' })).toBeVisible();

  await openProfileMenuItem(page, 'System Health');
  await expect(page.getByRole('heading', { name: 'System Health & Integration Diagnostics' })).toBeVisible();
  await expect(page.getByText('PostgreSQL Database')).toBeVisible();

  // Owner opens /settings from top horizontal nav cleanly with ZERO HTTP 403 or console errors
  const consoleErrors: string[] = [];
  const forbiddenResponses: number[] = [];
  const onConsole = (msg: { type: () => string; text: () => string }) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  };
  const onResponse = (resp: { status: () => number; url: () => string }) => {
    if (resp.status() === 403) forbiddenResponses.push(resp.status());
  };
  page.on('console', onConsole);
  page.on('response', onResponse);

  await nav.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Account & Organization Governance Settings/i })).toBeVisible();
  await expect(page.getByText('Organization & Supervisory Governance')).toBeVisible();
  await expect(page.getByText('Restricted for Owner Role')).toBeVisible();
  await page.waitForTimeout(300);

  page.off('console', onConsole);
  page.off('response', onResponse);
  expect(forbiddenResponses).toEqual([]);
  expect(consoleErrors).toEqual([]);

  await page.getByRole('button', { name: 'Sign Out' }).click();
  await page.waitForURL('/login');
});

test('5. responsive top navigation: tablet scrollable row and mobile touch menu with zero sidebar', async ({
  page,
}) => {
  // Tablet viewport (820x1024)
  await page.setViewportSize({ width: 820, height: 1024 });
  await signIn(page, 'manager.rspuram@thulasipharmacy.local');
  await expect(page.locator('aside')).toHaveCount(0);
  const tabletNav = page.getByRole('navigation', { name: 'Primary horizontal navigation' });
  await expect(tabletNav).toBeVisible();
  await expect(tabletNav.getByRole('link', { name: 'Reports', exact: true })).toBeVisible();

  // Mobile viewport (390x844)
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(tabletNav).toBeHidden();
  await page.getByRole('button', { name: 'Open navigation menu' }).click();
  const mobileNav = page.getByRole('navigation', { name: 'Mobile navigation' });
  await expect(mobileNav).toBeVisible();
  await expect(mobileNav.getByRole('link', { name: 'Live Calls', exact: true })).toBeVisible();
  await mobileNav.getByRole('link', { name: 'Follow-ups', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Follow-ups & Escalations' })).toBeVisible();
  await expect(mobileNav).toBeHidden();
});
