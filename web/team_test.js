// Console team page tests (saas-core ADMIN_API § 14): who sees which action,
// what is sent, and that a new token is shown once and nowhere else.
// Run with: node --test web/*_test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, jsonResponse } = require('./testdom.js');

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString();

const TEAM = [
  { id: 'me', name: 'Omar', role: 'admin', access: 'active', token_expires_at: inDays(80), created_at: '2026-01-05T10:00:00Z' },
  { id: 'rana', name: 'Rana', role: 'support', access: 'active', created_at: '2026-02-05T10:00:00Z', created_by: 'me' },
  { id: 'old-admin', name: 'Old', role: 'admin', access: 'stopped', stopped_at: '2026-03-05T10:00:00Z', stopped_by: 'me' },
];

async function signIn({ me = {}, answers = {} } = {}) {
  const calls = [];
  const env = await loadApp({
    storage: new Map([['reviewer_token', 'old-token'], ['reviewer_last_activity', String(Date.now())]]),
    fetch: async (url, options) => {
      const method = options?.method || 'GET';
      calls.push({ url, method, token: options?.headers?.['X-Reviewer-Token'], body: options?.body ? JSON.parse(options.body) : null });
      if (answers[`${method} ${url}`]) return answers[`${method} ${url}`]();
      if (url === '/api/me') return jsonResponse({ id: 'me', name: 'Omar', role: 'admin', ...me });
      if (url === '/api/team') return jsonResponse({ team: TEAM, total: TEAM.length });
      return jsonResponse({});
    },
  });
  env.ctx.setLanguage('en');
  await settle();
  await env.ctx.loadTeam();
  return { env, calls, $: (id) => env.doc.getElementById(id), posts: () => calls.filter((c) => c.method === 'POST') };
}

const rows = (env) => env.doc.querySelectorAll('#team-table tbody tr');
const labels = (tr) => tr.querySelectorAll('button').map((b) => b.textContent);
const submit = async (dlg) => { dlg.querySelectorAll('menu button')[1].click(); await settle(); };

test('the list shows each member with the actions that apply to them', async () => {
  const { env } = await signIn();
  const [me, rana, old] = rows(env);
  assert.match(me.textContent, /Omar \(you\)/);
  assert.deepEqual(labels(me), ['New token'], 'nobody stops or re-levels themselves');
  assert.deepEqual(labels(rana), ['New token', 'Change level', 'Stop']);
  assert.match(rana.textContent, /Counts from the first sign-in/);
  assert.deepEqual(labels(old), ['Restore with a new token', 'Change level']);
  assert.match(old.textContent, /Stopped 5 March 2026 by Omar/);
});

test('adding a member shows the token once and leaves nothing behind', async () => {
  const { env, $, posts } = await signIn({
    answers: { 'POST /api/team': () => jsonResponse({ member: { id: 'sara', name: 'Sara' }, token: 'rev-secret' }, 201) },
  });
  $('team-add-btn').click();
  const dlg = $('team-add-dialog');
  $('team-add-id').value = ' sara ';
  $('team-add-name').value = 'Sara';
  await submit(dlg);
  assert.equal(posts().length, 0, 'nothing is sent without a reason');

  $('team-add-dialog-reason').value = 'new hire';
  await submit(dlg);
  assert.deepEqual(posts()[0].body, { id: 'sara', name: 'Sara', role: 'support', reason: 'new hire', confirm_id: '' });
  assert.match($('team-token-dialog').textContent, /rev-secret/);
  $('team-token-dialog').querySelectorAll('button')[1].click();
  assert.equal($('team-token-dialog'), null);
  assert.doesNotMatch(env.doc.body.textContent, /rev-secret/);
  assert.equal([...env.store.values()].includes('rev-secret'), false);
});

test('signing out removes a token that is still on the page', async () => {
  const { env, $ } = await signIn({
    answers: { 'POST /api/team/rana/token': () => jsonResponse({ member: TEAM[1], token: 'rev-secret' }) },
  });
  env.ctx.openRenewDialog(TEAM[1]);
  $('team-renew-dialog-reason').value = 'lost it';
  await submit($('team-renew-dialog'));
  assert.notEqual($('team-token-dialog'), null);
  env.ctx.logout();
  assert.equal($('team-token-dialog'), null);
});

test('making someone an admin asks to type their id', async () => {
  const { env, $, posts } = await signIn({ answers: { 'POST /api/team/rana/role': () => jsonResponse({ member: TEAM[1] }) } });
  env.ctx.openRoleDialog(TEAM[1]);
  const confirmBlock = $('team-role-confirm').parentNode.parentNode;
  assert.equal(confirmBlock.hidden, true);
  const select = $('team-role-select');
  select.value = 'admin';
  select.dispatchEvent({ type: 'change' });
  assert.equal(confirmBlock.hidden, false);
  $('team-role-confirm').value = 'rana';
  $('team-role-dialog-reason').value = 'second admin';
  await submit($('team-role-dialog'));
  assert.deepEqual(posts()[0].body, { role: 'admin', reason: 'second admin', confirm_id: 'rana' });
});

test('a refusal is explained in the dialog, which stays open', async () => {
  const { env, $ } = await signIn({
    answers: { 'POST /api/team/rana/stop': () => jsonResponse({ error: 'last_admin', code: 'last_admin', message: 'raw' }, 409) },
  });
  env.ctx.openStopDialog(TEAM[1]);
  $('team-stop-dialog-reason').value = 'left';
  await submit($('team-stop-dialog'));
  assert.equal($('team-stop-dialog').open, true);
  assert.match($('team-stop-dialog').textContent, /At least one working admin must remain/);
});

test('renewing your own token keeps you signed in with the new one', async () => {
  const { env, $, calls } = await signIn({
    answers: { 'POST /api/team/me/token': () => jsonResponse({ member: TEAM[0], token: 'new-token' }) },
  });
  env.ctx.openRenewDialog(TEAM[0]);
  $('team-renew-dialog-reason').value = 'expiring';
  const before = calls.length;
  await submit($('team-renew-dialog'));
  assert.equal(env.store.get('reviewer_token'), 'new-token');
  const after = calls.slice(before + 1);
  assert.equal(after.some((c) => c.url === '/api/me'), true, 'the expiry date is read again');
  assert.equal(after.every((c) => c.token === 'new-token'), true);
});

test('the shell warns in the last two weeks of a token', async () => {
  const far = await signIn({ me: { token_expires_at: inDays(20) } });
  assert.equal(far.$('token-expiry-banner').hidden, true);
  const near = await signIn({ me: { token_expires_at: inDays(5) } });
  near.env.main.initShell(); // the shell strings load at boot
  assert.equal(near.$('token-expiry-banner').hidden, false);
  near.env.doc.getElementById('lang-toggle-btn').click();
  assert.match(near.$('token-expiry-banner').textContent, /\d/);
  assert.match(near.$('token-expiry-banner').title, /Console team page|فريق الكونسول/);
  const support = await signIn({ me: { role: 'support', token_expires_at: inDays(5) } });
  assert.match(support.$('token-expiry-banner').title, /Ask an admin|اطلب من الأدمن/);
});

test('an expired or stopped token says so on the sign-in page', async () => {
  for (const [code, text] of [['reviewer_token_expired', /token has expired/], ['reviewer_stopped', /was stopped/]]) {
    const env = await loadApp({ fetch: async () => jsonResponse({ error: 'unauthorized', code }, 401) });
    env.ctx.setLanguage('en');
    env.doc.getElementById('token').value = 'tok';
    env.doc.getElementById('login-form').dispatchEvent({ type: 'submit', preventDefault() {} });
    await settle();
    assert.match(env.doc.getElementById('login-error').textContent, text);
    assert.equal(env.store.get('reviewer_token'), undefined);
  }
});
