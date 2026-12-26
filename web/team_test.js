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
  assert.deepEqual(labels(rana), ['New token', 'Change role', 'Stop']);
  assert.match(rana.textContent, /Counts from the first sign-in/);
  assert.deepEqual(labels(old), ['Change role']);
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
  assert.deepEqual(posts()[0].body, { id: 'sara', name: 'Sara', role: 'support', reason: 'new hire' });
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

const ROLES = {
  roles: [{ id: 'role-1', name: 'Photo review', permissions: ['services.view'], members: 1, created_at: '2026-02-05T10:00:00Z' }],
  permissions: [
    { permission: 'services.view', level: 'support', critical: false },
    { permission: 'contact.view', level: 'manager', critical: false },
    { permission: 'jobs.view', level: 'support', critical: false },
    { permission: 'jobs.cancel', level: 'support', critical: false, needs: ['jobs.view'] },
    { permission: 'accounts.stop', level: 'manager', critical: true },
  ],
};
const withRoles = (answers = {}) => signIn({ answers: { 'GET /api/roles': () => jsonResponse(ROLES), ...answers } });

test('admin is never a choice, and a custom role is given by its id', async () => {
  const { env, $, posts } = await withRoles({ 'POST /api/team/rana/role': () => jsonResponse({ member: TEAM[1] }) });
  env.ctx.openRoleDialog(TEAM[1]);
  const select = $('team-role-select');
  assert.deepEqual(select.querySelectorAll('option').map((o) => o.value), ['support', 'manager', 'custom:role-1']);
  select.value = 'custom:role-1';
  $('team-role-dialog-reason').value = 'one task';
  await submit($('team-role-dialog'));
  assert.deepEqual(posts()[0].body, { role: 'custom', custom_role_id: 'role-1', reason: 'one task' });
});

const box = (dlg, permission) => dlg.querySelectorAll('input').find((i) => i.value === permission);
const tick = (dlg, permission, on = true) => {
  const input = box(dlg, permission);
  input.checked = on;
  input.dispatchEvent({ type: 'change' });
};

test('a custom role starts empty, adds nothing by itself and says what it opens', async () => {
  const { env, $, posts } = await withRoles({ 'POST /api/roles': () => jsonResponse({ role: {} }, 201) });
  $('role-add-btn').click();
  const dlg = $('role-dialog');
  assert.equal(dlg.querySelectorAll('input').filter((i) => i.checked).length, 0);
  assert.equal(box(dlg, 'accounts.stop'), undefined, 'a critical permission is not offered');
  assert.equal(box(dlg, 'jobs.cancel').disabled, true);
  assert.match(dlg.textContent, /Choose "Jobs" first/);

  $('role-name').value = 'Jobs desk';
  $('role-dialog-reason').value = 'season';
  tick(dlg, 'contact.view');
  await submit(dlg);
  assert.equal(posts().length, 0);
  assert.match(dlg.textContent, /This role opens no page/);

  tick(dlg, 'contact.view', false);
  tick(dlg, 'jobs.view');
  assert.equal(box(dlg, 'jobs.cancel').disabled, false);
  assert.equal(box(dlg, 'jobs.cancel').checked, false, 'nothing is ticked by itself');
  tick(dlg, 'jobs.cancel');
  tick(dlg, 'jobs.view', false);
  assert.equal(box(dlg, 'jobs.cancel').checked, false);
  tick(dlg, 'jobs.view');
  assert.match(dlg.textContent, /Opens only these pages: Jobs/i);
  await submit(dlg);
  assert.deepEqual(posts()[0].body, { name: 'Jobs desk', permissions: ['jobs.view'], reason: 'season' });
});

test('a role that someone holds cannot be deleted', async () => {
  const { env } = await withRoles();
  const [edit, remove] = env.doc.querySelectorAll('#roles-table tbody tr')[0].querySelectorAll('button');
  assert.equal(edit.textContent, 'Edit');
  assert.equal(remove.disabled, true);
});

test('a service from before the custom roles shows no roles panel', async () => {
  const { $ } = await signIn({ answers: { 'GET /api/roles': () => jsonResponse({}, 404) } });
  assert.equal($('roles-panel').hidden, true);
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
