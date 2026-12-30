#!/usr/bin/env node
// Browser smoke test for the reviewer console (CONSOLE-V2 item 12).
//
// It boots the REAL console server (the Go binary) against a stub of the
// internal services, drives a headless Chrome over the DevTools protocol
// (no npm dependency: Node's global WebSocket talks CDP directly) and
// asserts that the gate, sign-in page, console shell, every page, Team
// registration dialog and sign-out work with no logged errors.
//
// It also writes the reference screenshots into docs/screens/:
//   login-ar.png         — Sign-in page (Arabic, RTL)
//   console-ar-light.png — Arabic (RTL), light theme
//   team-register-ar.png — Team setup dialog with token, QR and code field
//   console-en-dark.png  — English (LTR), dark theme
//
// Usage: node scripts/smoke.mjs [--screens <dir>] [--headful]

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const screensDir = path.resolve(repoRoot, argValue('--screens') || 'docs/screens');
const headful = args.includes('--headful');

function argValue(flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : null;
}

// Build a valid grayscale PNG data URL shaped like a QR code for the stub.
function makeSampleQRDataURL() {
  const size = 128;
  const cell = 8;
  const grid = size / cell;
  const raw = Buffer.alloc(size * (size + 1));
  const finder = (gx, gy, ox, oy) => {
    const dx = gx - ox;
    const dy = gy - oy;
    if (dx < 0 || dy < 0 || dx > 4 || dy > 4) return false;
    return dx === 0 || dx === 4 || dy === 0 || dy === 4 || (dx === 2 && dy === 2);
  };
  for (let y = 0; y < size; y++) {
    const row = y * (size + 1);
    raw[row] = 0;
    const gy = Math.floor(y / cell);
    for (let x = 0; x < size; x++) {
      const gx = Math.floor(x / cell);
      const border = gx === 0 || gy === 0 || gx === grid - 1 || gy === grid - 1;
      const dark = !border && (
        finder(gx, gy, 1, 1) ||
        finder(gx, gy, grid - 6, 1) ||
        finder(gx, gy, 1, grid - 6) ||
        ((gx * 7 + gy * 13) % 3 === 0)
      );
      raw[row + 1 + x] = dark ? 0x0d : 0xff;
    }
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const typeBuf = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // 8-bit grayscale
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

const SAMPLE_QR_DATA_URL = makeSampleQRDataURL();
const SMOKE_CODE = '123456';
const SMOKE_TICKET = 'smoke-ticket-1';
const SMOKE_REVIEWER_TOKEN = 'smoke-reviewer-token';
const SMOKE_SESSION_TOKEN = 'smoke-session-token';

// ---------------------------------------------------------------------------
// Stub of the internal services (auth / user / chat / notification / gateway).
// The console proxies every browser call here, so the smoke test exercises
// the real routes, the real gate/sign-in flow and the real JSON shapes.
// ---------------------------------------------------------------------------

const STUB_TEAM = [
  { id: 'rev-smoke-1', name: 'Smoke Reviewer', role: 'admin', access: 'active', app: 'registered', last_sign_in_at: '2026-10-30T08:00:00Z', created_at: '2026-01-05T10:00:00Z' },
  { id: 'rev-waiting-1', name: 'نور حسن', role: 'support', access: 'unregistered', app: 'waiting', created_at: '2026-10-29T10:00:00Z', created_by: 'rev-smoke-1' },
];

const STUB_ROUTES = {
  '/auth/reviewer/verify': { id: 'rev-smoke-1', name: 'Smoke Reviewer', role: 'admin' },
  // The exact field names of ADMIN_API § 2 (GET /admin/overview).
  '/admin/overview': {
    pending_kyb_kye: 14,
    pending_payment_subscriptions: 3,
    open_tickets: 7,
    assigned_tickets: 3,
    gps_disputes: 2,
    stuck_cod_jobs: 5,
    new_accounts_today: 9,
    new_accounts_7d: 41,
    suspended_accounts: 2,
    jobs_today: { pending_dispatch: 18, active: 12, completed: 64, cancelled: 3 },
  },
  '/auth/kyb-kye/pending': [],
  '/admin/jobs': { jobs: [], total: 0, page: 1, limit: 20 },
  '/admin/reconciliation/queue': { disputes: [], total: 0 },
  '/admin/subscriptions/queue': { queue: [], total: 0 },
  '/admin/subscriptions': { subscriptions: [], total: 0 },
  '/admin/services': { services: [], total: 0 },
  '/admin/accounts': { accounts: [], total: 0 },
  '/admin/tickets': { tickets: [], total: 0 },
  '/admin/payouts': { payouts: [], total: 0 },
  '/admin/audit': {
    entries: [
      {
        id: 'audit-1',
        source: 'user-service',
        actor_id: 'rev-smoke-1',
        action: 'job.cancel',
        target_type: 'job',
        target_id: 'job-1234',
        reason: 'Smoke test record',
        details: 'audience=role size=1 test=false',
        request_id: 'req-smoke',
        created_at: '2026-10-30T08:00:00Z',
      },
    ],
    total: 1,
    page: 1,
    limit: 20,
    sources: { 'auth-service': 'ok', 'user-service': 'ok', 'chat-service': 'ok', 'notification-service': 'ok', 'api-gateway': 'ok' },
  },
  '/admin/version': {
    id: 'global',
    latest_version: '1.5.2',
    minimum_supported_version: '1.4.0',
    enforce_minimum_version: false,
    download_url: 'https://play.google.com/store/apps/details?id=tech.logiclinkeg.app',
    revision: 7,
    updated_at: '2026-10-30T08:00:00Z',
  },
  '/admin/notifications/sends': { sends: [], total: 0, page: 1, limit: 20 },
  '/admin/approvals': { approvals: [], total: 0, page: 1, limit: 20 },
  '/admin/roles': { roles: [], permissions: [] },
  '/admin/team': { team: STUB_TEAM, total: STUB_TEAM.length },
};

function readJSONBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { resolve({}); }
    });
  });
}

function sendJSON(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function startStub() {
  const server = http.createServer(async (req, res) => {
    const pathOnly = req.url.split('?')[0];
    if (req.method === 'POST' && pathOnly === '/admin/login/code') {
      const body = await readJSONBody(req);
      if (body.code === SMOKE_CODE) return sendJSON(res, 200, { ticket: SMOKE_TICKET, expires_in: 180 });
      return sendJSON(res, 401, { error: 'wrong_code', code: 'wrong_code', attempts_left: 2 });
    }
    if (req.method === 'POST' && pathOnly === '/admin/login/token') {
      const body = await readJSONBody(req);
      if (body.ticket === SMOKE_TICKET && req.headers['x-reviewer-token'] === SMOKE_REVIEWER_TOKEN) {
        return sendJSON(res, 200, { token: SMOKE_SESSION_TOKEN, expires_in: 43200 });
      }
      return sendJSON(res, 401, { error: 'wrong_token', code: 'wrong_token', attempts_left: 2 });
    }
    if (req.method === 'POST' && pathOnly === '/admin/logout') {
      return sendJSON(res, 200, { status: 'ok' });
    }
    if (req.method === 'POST' && pathOnly === '/admin/team') {
      const body = await readJSONBody(req);
      return sendJSON(res, 201, {
        member: {
          id: body.id || 'sara',
          name: body.name || 'سارة علي',
          role: body.role || 'support',
          access: 'unregistered',
          app: 'waiting',
          created_at: '2026-10-30T09:00:00Z',
          created_by: 'rev-smoke-1',
        },
        token: 'smoke-new-member-token-9f8e7d6c5b4a',
        app_key: 'JBSWY3DPEHPK3PXP',
        app_qr: SAMPLE_QR_DATA_URL,
      });
    }
    const body = STUB_ROUTES[pathOnly];
    sendJSON(res, 200, body === undefined ? {} : body);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

// ---------------------------------------------------------------------------
// Chrome + DevTools protocol
// ---------------------------------------------------------------------------

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error('no Chrome binary found (set CHROME_PATH)');
}

class CDP {
  constructor(url) {
    this.url = url;
    this.nextId = 0;
    this.pending = new Map();
    this.handlers = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', () => reject(new Error('CDP websocket failed')), { once: true });
    });
    this.ws.addEventListener('message', (event) => this.#onMessage(String(event.data)));
  }

  #onMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg.id !== undefined) {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(`${msg.error.message} (${entry.method})`));
      else entry.resolve(msg.result);
      return;
    }
    const list = this.handlers.get(msg.method);
    if (list) for (const fn of [...list]) fn(msg.params);
  }

  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(fn);
  }

  once(method) {
    return new Promise((resolve) => {
      const fn = (params) => {
        const list = this.handlers.get(method);
        if (list) this.handlers.set(method, list.filter((h) => h !== fn));
        resolve(params);
      };
      this.on(method, fn);
    });
  }

  send(method, params = {}, sessionId) {
    const id = ++this.nextId;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
  }
}

async function launchChrome(profileDir) {
  const chrome = findChrome();
  const args = [
    headful ? '--headless=false' : '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1440,960',
    `--user-data-dir=${profileDir}`,
    '--remote-debugging-port=0',
    'about:blank',
  ];
  const proc = spawn(chrome, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (chunk) => {
    stderr += String(chunk);
  });

  // Chrome writes the chosen port into DevToolsActivePort.
  const portFile = path.join(profileDir, 'DevToolsActivePort');
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (fs.existsSync(portFile)) {
      const content = fs.readFileSync(portFile, 'utf8').split('\n');
      const port = Number(content[0]);
      if (port > 0) return { proc, port, stderr: () => stderr };
    }
    if (proc.exitCode !== null) {
      throw new Error(`chrome exited early (${proc.exitCode}): ${stderr.slice(-400)}`);
    }
    await sleep(100);
  }
  throw new Error(`chrome did not expose a devtools port: ${stderr.slice(-400)}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJSON(url) {
  const res = await fetch(url);
  return res.json();
}

// ---------------------------------------------------------------------------
// The smoke checks
// ---------------------------------------------------------------------------

const failures = [];
const notes = [];

function check(name, ok, detail) {
  if (ok) {
    notes.push(`ok   ${name}`);
  } else {
    failures.push(`FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function evaluate(cdp, sessionId, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  }, sessionId);
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || 'evaluation failed');
  }
  return result.result.value;
}

async function main() {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'console-smoke-'));
  const stub = await startStub();
  const stubURL = `http://127.0.0.1:${stub.port}`;

  // Build and start the real console server.
  const bin = path.join(tmp, 'console');
  const build = spawnSync('go', ['build', '-o', bin, './cmd/server'], { cwd: repoRoot, encoding: 'utf8' });
  if (build.status !== 0) {
    throw new Error(`go build failed: ${build.stderr}`);
  }

  const consolePort = 18090 + (process.pid % 500);
  const baseURL = `http://localhost:${consolePort}`;
  const consoleProc = spawn(bin, [], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: String(consolePort),
      INTERNAL_SERVICE_TOKEN: 'smoke-internal-token',
      AUTH_SERVICE_URL: stubURL,
      USER_SERVICE_URL: stubURL,
      CHAT_SERVICE_URL: stubURL,
      NOTIFICATION_SERVICE_URL: stubURL,
      GATEWAY_INTERNAL_URL: stubURL,
      APP_ENV: 'local',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let consoleErr = '';
  consoleProc.stderr.on('data', (chunk) => {
    consoleErr += String(chunk);
  });

  // Wait for the server.
  const healthURL = `http://127.0.0.1:${consolePort}/healthz`;
  const deadline = Date.now() + 15000;
  let up = false;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(healthURL);
      if (res.ok) {
        up = true;
        break;
      }
    } catch {
      /* not up yet */
    }
    await sleep(100);
  }
  if (!up) throw new Error(`the console server did not start: ${consoleErr.slice(-400)}`);

  const profileDir = path.join(tmp, 'chrome-profile');
  await fsp.mkdir(profileDir, { recursive: true });
  const chrome = await launchChrome(profileDir);

  let cdp;
  let loginPath = '';
  let arPath = '';
  let teamRegPath = '';
  let enPath = '';
  try {
    const version = await fetchJSON(`http://127.0.0.1:${chrome.port}/json/version`);
    cdp = new CDP(version.webSocketDebuggerUrl);
    await cdp.connect();

    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });

    const consoleErrors = [];
    // Narrow allow-list active only while checking that closed routes refuse.
    let expectedRefusedURLs = new Set();

    cdp.on('Runtime.exceptionThrown', (params) => {
      consoleErrors.push(`exception: ${params.exceptionDetails?.exception?.description || params.exceptionDetails?.text}`);
    });
    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error' || params.type === 'assert') {
        consoleErrors.push(`console.${params.type}: ${(params.args || []).map((a) => a.value ?? a.description).join(' ')}`);
      }
    });
    cdp.on('Log.entryAdded', (params) => {
      const entry = params.entry;
      if (entry.level !== 'error') return;
      if (String(entry.url || '').endsWith('/favicon.ico')) return;
      if (entry.source === 'network' && expectedRefusedURLs.has(String(entry.url || ''))) return;
      consoleErrors.push(`log: ${entry.text} ${entry.url || ''}`.trim());
    });

    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Log.enable', {}, sessionId);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 960,
      deviceScaleFactor: 1,
      mobile: false,
    }, sessionId);

    await fsp.mkdir(screensDir, { recursive: true });

    // --- 1. Stranger lands on "/" -> sign-in page, closed routes refused ---
    // Use localhost (not 127.0.0.1) so Chrome accepts Secure __Host- cookies.
    const loadLogin = cdp.once('Page.loadEventFired');
    await cdp.send('Page.navigate', { url: `${baseURL}/` }, sessionId);
    await loadLogin;
    await sleep(400);

    const beforeSignIn = await evaluate(cdp, sessionId, `(() => ({
      codeVisible: !!document.getElementById('code-form') && !document.getElementById('code-form').hidden,
      appAbsent: document.getElementById('app-view') === null,
      tokenOnlyAbsent: document.getElementById('token-only-btn') === null,
      lang: document.documentElement.getAttribute('lang'),
      dir: document.documentElement.getAttribute('dir'),
    }))()`);
    check('a visitor without a cookie gets the sign-in page at "/"', beforeSignIn.codeVisible && beforeSignIn.appAbsent && beforeSignIn.tokenOnlyAbsent, JSON.stringify(beforeSignIn));

    const loginShot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, sessionId);
    loginPath = path.join(screensDir, 'login-ar.png');
    await fsp.writeFile(loginPath, Buffer.from(loginShot.data, 'base64'));

    expectedRefusedURLs = new Set([`${baseURL}/js/main.js`, `${baseURL}/api/me`, `${baseURL}/api/login`]);
    const refused = await evaluate(cdp, sessionId, `(async () => {
      const mainRes = await fetch('/js/main.js');
      const meRes = await fetch('/api/me');
      const loginRes = await fetch('/api/login');
      return { main: mainRes.status, me: meRes.status, login: loginRes.status };
    })()`);
    await sleep(100);
    expectedRefusedURLs = new Set();
    check('closed console assets and API routes are refused before sign-in', refused.main === 404 && refused.me === 401 && refused.login === 401, JSON.stringify(refused));

    // --- 2. Sign in through the real page (code -> token -> console) -------
    await evaluate(cdp, sessionId, `(() => {
      const code = document.getElementById('code');
      code.value = ${JSON.stringify(SMOKE_CODE)};
      document.getElementById('code-form').requestSubmit();
      return true;
    })()`);
    await sleep(400);

    const tokenStep = await evaluate(cdp, sessionId, `(() => ({
      codeHidden: document.getElementById('code-form').hidden,
      tokenVisible: !document.getElementById('token-form').hidden,
    }))()`);
    check('a valid code advances to the token step', tokenStep.codeHidden && tokenStep.tokenVisible, JSON.stringify(tokenStep));

    const loadConsole = cdp.once('Page.loadEventFired');
    await evaluate(cdp, sessionId, `(() => {
      const tok = document.getElementById('token');
      tok.value = ${JSON.stringify(SMOKE_REVIEWER_TOKEN)};
      document.getElementById('token-form').requestSubmit();
      return true;
    })()`);
    await loadConsole;
    await sleep(1200); // let the overview counters and the badges settle

    // --- 3. Structural checks in Arabic + light ----------------------------
    const shell = await evaluate(cdp, sessionId, `(() => {
      const app = document.getElementById('app-view');
      return {
        appVisible: !!app && !app.hidden,
        oldLoginAbsent: document.getElementById('login-view') === null,
        navItems: document.querySelectorAll('#console-nav .nav-item').length,
        dir: document.documentElement.getAttribute('dir'),
        lang: document.documentElement.getAttribute('lang'),
        theme: document.documentElement.getAttribute('data-theme'),
        firstNav: document.querySelector('#console-nav .nav-item span')?.textContent || '',
        overviewVisible: !document.getElementById('overview-section').hidden,
        cards: document.querySelectorAll('#overview-grid :is(.work-item, dd)').length,
        overviewText: (document.getElementById('overview-grid')?.textContent || '').replace(/\\s+/g, ' ').trim(),
      };
    })()`);

    check('the app view is shown after sign-in', shell.appVisible === true && shell.oldLoginAbsent === true, JSON.stringify(shell));
    check('the sidebar lists every page', shell.navItems === 14, `got ${shell.navItems}`);
    check('the default page is the overview', shell.overviewVisible === true);
    check('the overview renders its counters', shell.cards >= 9, `got ${shell.cards} cards`);
    check('Arabic is the default language (RTL)', shell.lang === 'ar' && shell.dir === 'rtl', JSON.stringify(shell));
    check('the light theme is applied', shell.theme === 'light', String(shell.theme));
    check('the overview shows the stubbed figures', /14/.test(shell.overviewText), shell.overviewText.slice(0, 120));

    const arShot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, sessionId);
    arPath = path.join(screensDir, 'console-ar-light.png');
    await fsp.writeFile(arPath, Buffer.from(arShot.data, 'base64'));

    // --- 4. Team page & registration dialog screenshot (Arabic) ------------
    const teamDialog = await evaluate(cdp, sessionId, `(async () => {
      location.hash = '#/team';
      await new Promise((r) => setTimeout(r, 400));
      document.getElementById('team-add-btn').click();
      document.getElementById('team-add-id').value = 'sara';
      document.getElementById('team-add-name').value = 'سارة علي';
      document.getElementById('team-add-dialog-reason').value = 'موظفة جديدة في الدعم';
      document.querySelectorAll('#team-add-dialog menu button')[1].click();
      await new Promise((r) => setTimeout(r, 400));
      const dlg = document.getElementById('team-token-dialog');
      const img = dlg?.querySelector('img');
      return {
        open: !!dlg && dlg.open,
        hasQr: !!img && img.complete && img.naturalWidth > 0,
        hasCodeInput: !!document.getElementById('team-token-code'),
      };
    })()`);
    check('adding a team member opens the setup dialog with QR and code field', teamDialog.open && teamDialog.hasQr && teamDialog.hasCodeInput, JSON.stringify(teamDialog));

    const teamShot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, sessionId);
    teamRegPath = path.join(screensDir, 'team-register-ar.png');
    await fsp.writeFile(teamRegPath, Buffer.from(teamShot.data, 'base64'));

    // Nothing in the dialog has the focus after a click on its text.
    await evaluate(cdp, sessionId, 'document.activeElement.blur()');
    for (let i = 0; i < 4; i++) {
      await cdp.send('Input.dispatchKeyEvent', {
        type: 'rawKeyDown',
        key: 'Escape',
        code: 'Escape',
        windowsVirtualKeyCode: 27,
        nativeVirtualKeyCode: 27,
      }, sessionId);
      await cdp.send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Escape',
        code: 'Escape',
        windowsVirtualKeyCode: 27,
        nativeVirtualKeyCode: 27,
      }, sessionId);
      await sleep(50);
    }
    const afterEscape = await evaluate(cdp, sessionId, `(() => {
      const dlg = document.getElementById('team-token-dialog');
      return {
        open: !!dlg && dlg.open,
        hasToken: !!dlg && dlg.textContent.includes('smoke-new-member-token-9f8e7d6c5b4a'),
      };
    })()`);
    check('pressing Escape four times keeps the team token dialog open with the token', afterEscape.open && afterEscape.hasToken, JSON.stringify(afterEscape));

    await evaluate(cdp, sessionId, `(() => {
      document.getElementById('team-token-done').click();
      location.hash = '#/overview';
      return true;
    })()`);
    await sleep(400);

    // --- 5. Switch to English + dark ---------------------------------------
    await evaluate(cdp, sessionId, `(() => {
      document.getElementById('lang-toggle-btn').click();
      document.getElementById('theme-toggle-btn').click();
      return true;
    })()`);
    await sleep(400);

    const switched = await evaluate(cdp, sessionId, `(() => ({
      lang: document.documentElement.getAttribute('lang'),
      dir: document.documentElement.getAttribute('dir'),
      theme: document.documentElement.getAttribute('data-theme'),
      firstNav: document.querySelector('#console-nav .nav-item span')?.textContent || '',
      overviewText: (document.getElementById('overview-grid')?.textContent || '').replace(/\\s+/g, ' ').trim(),
    }))()`);
    check('the language toggle switches to English (LTR)', switched.lang === 'en' && switched.dir === 'ltr', JSON.stringify(switched));
    check('the theme toggle switches to dark', switched.theme === 'dark', String(switched.theme));
    check('the nav is translated', switched.firstNav === 'Overview', switched.firstNav);
    check(
      'the rendered page follows the language switch',
      /Verification reviews/.test(switched.overviewText),
      switched.overviewText.slice(0, 120),
    );

    const enShot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, sessionId);
    enPath = path.join(screensDir, 'console-en-dark.png');
    await fsp.writeFile(enPath, Buffer.from(enShot.data, 'base64'));

    // --- 6. Every page renders ---------------------------------------------
    const routes = ['queue', 'accounts', 'jobs', 'reconciliation', 'subscriptions', 'services', 'tickets', 'payouts', 'audit', 'versions', 'notifications', 'team', 'approvals'];
    for (const route of routes) {
      const rendered = await evaluate(cdp, sessionId, `(async () => {
        location.hash = '#/${route}';
        await new Promise((r) => setTimeout(r, 250));
        const section = document.querySelector('section[id$="-section"]:not([hidden])');
        return { visible: !!section, id: section ? section.id : '' };
      })()`);
      check(`the ${route} page renders`, rendered.visible === true, JSON.stringify(rendered));
    }

    // --- 7. The API path was proxied ---------------------------------------
    const proxied = await evaluate(cdp, sessionId, `(async () => {
      const res = await fetch('/api/overview', { headers: { 'X-Reviewer-Token': sessionStorage.getItem('session') } });
      return { status: res.status, body: await res.json() };
    })()`);
    check('the console proxies the API to the internal services', proxied.status === 200 && proxied.body.pending_kyb_kye === 14, JSON.stringify(proxied).slice(0, 160));

    // --- 8. Sign out closes the gate and returns to the sign-in page -------
    const loadLogout = cdp.once('Page.loadEventFired');
    await evaluate(cdp, sessionId, `(() => {
      document.getElementById('logout-btn').click();
      return true;
    })()`);
    await loadLogout;
    await sleep(300);

    const afterSignOut = await evaluate(cdp, sessionId, `(() => ({
      pathname: location.pathname,
      codeVisible: !!document.getElementById('code-form') && !document.getElementById('code-form').hidden,
    }))()`);
    check('signing out arrives at /login', afterSignOut.pathname === '/login' && afterSignOut.codeVisible, JSON.stringify(afterSignOut));

    const loadRootAgain = cdp.once('Page.loadEventFired');
    await cdp.send('Page.navigate', { url: `${baseURL}/` }, sessionId);
    await loadRootAgain;
    await sleep(300);

    const rootAfterSignOut = await evaluate(cdp, sessionId, `(() => ({
      codeVisible: !!document.getElementById('code-form') && !document.getElementById('code-form').hidden,
      appAbsent: document.getElementById('app-view') === null,
    }))()`);
    check('"/" shows the sign-in page again after sign-out', rootAfterSignOut.codeVisible && rootAfterSignOut.appAbsent, JSON.stringify(rootAfterSignOut));

    check('no console error, exception or CSP violation was logged', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
  } finally {
    if (cdp) cdp.close();
    chrome.proc.kill('SIGKILL');
    consoleProc.kill('SIGKILL');
    stub.server.close();
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }

  for (const note of notes) console.log(note);
  for (const failure of failures) console.log(failure);
  console.log(`\n${notes.length} checks passed, ${failures.length} failed`);
  console.log(`screenshots: ${[loginPath, arPath, teamRegPath, enPath].filter(Boolean).map((p) => path.relative(repoRoot, p)).join(', ')}`);
  if (failures.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(`smoke test failed: ${err.stack || err.message}`);
  process.exitCode = 1;
});
