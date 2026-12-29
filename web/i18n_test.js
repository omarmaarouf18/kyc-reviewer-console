// Shell shell i18n + theme tests: language toggle drives RTL/LTR and nav
// labels, theme toggle flips the design-token palette. Runs the real ES
// modules against index.html (see testdom.js).
// Run with: node --test web/*_test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, jsonResponse } = require('./testdom.js');

test('language toggle switches nav labels between Arabic (RTL) and English (LTR)', async () => {
  const env = await loadApp();
  env.ctx._resetLanguage('ar');
  await env.main.initShell();

  assert.equal(env.doc.documentElement.dir, 'rtl');
  assert.equal(env.doc.documentElement.lang, 'ar');
  assert.match(env.doc.getElementById('tab-queue-btn').textContent, /مراجعة التوثيق/);
  assert.match(env.doc.getElementById('tab-payouts-btn').textContent, /طلبات الصرف/);
  assert.equal(env.doc.getElementById('logout-btn').getAttribute('aria-label'), 'تسجيل الخروج');

  env.doc.getElementById('lang-toggle-btn').click();
  assert.equal(env.doc.documentElement.dir, 'ltr');
  assert.equal(env.doc.documentElement.lang, 'en');
  assert.match(env.doc.getElementById('tab-queue-btn').textContent, /Verification/);
  assert.match(env.doc.getElementById('tab-payouts-btn').textContent, /Payouts/);
  assert.equal(env.doc.getElementById('logout-btn').getAttribute('aria-label'), 'Sign out');

  // The badge survives the translation pass (textContent never overwrites it).
  assert.equal(env.doc.getElementById('queue-badge').textContent, '0');

  env.doc.getElementById('lang-toggle-btn').click();
  assert.equal(env.doc.documentElement.dir, 'rtl');
});

test('the language toggle re-renders the open page in the new language', async () => {
  const env = await loadApp({
    fetch: async (url) => (url.startsWith('/api/overview')
      ? jsonResponse({ pending_kyb_kye: 14, stuck_cod_jobs: 0, jobs_today: {} })
      : jsonResponse([])),
  });
  env.ctx._resetLanguage('ar');
  await env.main.initShell();
  await env.ctx.loadOverview();

  const grid = env.doc.getElementById('overview-grid');
  assert.match(grid.textContent, /مراجعات توثيق/);

  // The page content is rendered by the page modules, not by the shell
  // translation pass: the toggle has to re-render the open route.
  env.doc.getElementById('lang-toggle-btn').click();
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(env.doc.documentElement.lang, 'en');
  assert.match(grid.textContent, /Verification reviews/);
  assert.doesNotMatch(grid.textContent, /مراجعات توثيق/);
});

test('theme toggle flips the design-token palette on html[data-theme]', async () => {
  const env = await loadApp();
  env.ctx.applyTheme('light');
  await env.main.initShell();

  assert.equal(env.doc.documentElement.dataset.theme, 'light');
  assert.equal(env.doc.getElementById('theme-toggle-btn').getAttribute('aria-pressed'), 'false');

  env.doc.getElementById('theme-toggle-btn').click();
  assert.equal(env.doc.documentElement.dataset.theme, 'dark');
  assert.equal(env.doc.getElementById('theme-toggle-btn').getAttribute('aria-pressed'), 'true');

  env.doc.getElementById('theme-toggle-btn').click();
  assert.equal(env.doc.documentElement.dataset.theme, 'light');
  assert.equal(env.doc.getElementById('theme-toggle-btn').getAttribute('aria-pressed'), 'false');
});

test('invalid reviewer token message is localized', async () => {
  const env = await loadApp({
    fetch: async () => ({ status: 401, ok: false, json: async () => ({ error: 'unauthorized' }) }),
  });
  env.ctx._resetLanguage('ar');
  await env.main.initShell();
  env.doc.getElementById('token').value = 'bad-token';
  env.doc.getElementById('login-form').dispatchEvent({ type: 'submit', preventDefault() {} });
  await new Promise((resolve) => setImmediate(resolve));

  const errEl = env.doc.getElementById('login-error');
  assert.equal(errEl.hidden, false);
  assert.equal(errEl.textContent, 'رمز الدخول مش صحيح.');
});

test('every text of the page exists in both languages', async () => {
  const env = await loadApp();
  env.main.initShell();
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const keys = new Set([...html.matchAll(/data-i18n(?:-placeholder|-title|-label)?="([^"]+)"/g)].map((m) => m[1]));
  const js = path.join(__dirname, 'js');
  for (const file of fs.readdirSync(js, { recursive: true })) {
    if (!file.endsWith('.js') || file === 'login.js') continue; // a page of its own
    for (const m of fs.readFileSync(path.join(js, file), 'utf8').matchAll(/\b(?:t|detail|askText|panel|row|fact)\('([A-Za-z0-9_]+\.[A-Za-z0-9_.]+)'/g)) keys.add(m[1]);
  }
  keys.delete('section.title'); // only written as an example in i18n.js
  assert.deepEqual([...keys].filter((k) => !env.ctx.hasText(k)), []);
});

test('no text or placeholder of the page skips the translations', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const body = html.slice(html.indexOf('<body>'));
  const plain = [...body.matchAll(/<(?:h2|h3|p|th|option|label|button|span)\b([^>]*)>\s*([A-Za-z][^<]{2,})</g)].filter((m) => !m[1].includes('data-i18n'));
  assert.deepEqual(plain.map((m) => m[2]), []);
  assert.deepEqual([...body.matchAll(/\splaceholder="([^"]*)"/g)].filter((m) => /^[A-Za-z]/.test(m[1])).map((m) => m[1]), []);
});

test('unknown statuses and actions keep the name the service sent', async () => {
  const env = await loadApp();
  env.ctx.setLanguage('ar');
  assert.equal(env.ctx.label('ticket', 'pending'), 'مستنية');
  assert.equal(env.ctx.label('ticket', 'escalated'), 'escalated');
  assert.equal(env.ctx.actionLabel('job.cancel'), 'إلغاء مهمة');
  assert.equal(env.ctx.actionLabel('job.new_thing'), 'job.new_thing');
  assert.match(env.ctx.formatDate('2026-10-25T10:00:00Z'), /^25 أكتوبر 2026$/);
});
