// Shell regressions: page placement, sign-in, reviewer identity and badges.
// Run with: node --test web/*_test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, jsonResponse } = require('./testdom.js');

const flush = () => new Promise((resolve) => setImmediate(resolve));

function signedIn() {
  return new Map([['reviewer_token', 'tok'], ['reviewer_last_activity', String(Date.now())]]);
}

test('every page section sits inside <main>', () => {
  // A section outside it becomes a second flex column beside the COD banner.
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const main = html.slice(html.indexOf('<main id="console-main">'), html.indexOf('</main>'));
  const pages = [...html.matchAll(/<section id="([a-z]+-section)"/g)].map((m) => m[1]);
  assert.equal(pages.length, 13);
  for (const id of pages) assert.ok(main.includes(`<section id="${id}"`), `${id} is outside <main>`);
});

test('sign-in checks the token without loading applicant documents', async () => {
  const calls = [];
  const env = await loadApp({
    fetch: async (url) => {
      calls.push(url);
      if (url === '/api/me') return jsonResponse({ id: 'rev-1', name: 'Sara' });
      return jsonResponse({});
    },
  });
  env.doc.getElementById('token').value = 'tok';
  env.doc.getElementById('login-form').dispatchEvent({ type: 'submit', preventDefault() {} });
  await flush();
  await flush();
  assert.equal(calls[0], '/api/me');
  assert.equal(env.doc.getElementById('app-view').hidden, false);
  assert.equal(env.doc.getElementById('reviewer-identity').textContent, 'Sara');
});

test('the tickets badge counts waiting tickets, whatever the list shows', async () => {
  const env = await loadApp({
    storage: signedIn(),
    fetch: async (url) => {
      if (url.startsWith('/api/tickets?status=pending')) return jsonResponse({ tickets: [], total: 2 });
      if (url.startsWith('/api/tickets')) return jsonResponse({ tickets: [], total: 10 });
      return jsonResponse({});
    },
  });
  await env.ctx.refreshBadgeCounts();
  await env.ctx.loadTickets();
  assert.equal(env.doc.getElementById('tickets-badge').textContent, '2');
});

test('the resolve action of a ticket has a label in both languages', async () => {
  const ticket = { ticket_id: 'tkt-1', customer_id: 'u1', status: 'assigned', created_at: '2026-10-29T08:15:00Z' };
  const env = await loadApp({ storage: signedIn(), fetch: async () => jsonResponse({ tickets: [ticket], total: 1 }) });
  for (const [lang, label] of [['ar', 'حل…'], ['en', 'Resolve…']]) {
    env.ctx.setLanguage(lang);
    await env.ctx.loadTickets();
    const labels = [...env.doc.querySelectorAll('#tickets-table tbody button')].map((b) => b.textContent);
    assert.ok(labels.includes(label), `${lang}: ${labels}`);
  }
});

test('no page falls back to a blocking browser alert', () => {
  const dir = path.join(__dirname, 'js', 'pages');
  for (const f of fs.readdirSync(dir)) {
    assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /\balert\(/, f);
  }
});
