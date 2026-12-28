// Staff level tests (saas-core ADR-0033): each level sees only the pages and
// buttons it may use, and the two reveal actions ask for a reason first.
// The services enforce the levels; these tests cover what the console offers.
// Run with: node --test web/*_test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, jsonResponse } = require('./testdom.js');

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

const TICKETS = [
  { ticket_id: 'tkt-mine-0001', status: 'assigned', assigned_agent_id: 'me', customer_id: 'c1' },
  { ticket_id: 'tkt-other-002', status: 'assigned', assigned_agent_id: 'someone', customer_id: 'c2' },
];
const JOBS = [
  { id: 'job-taken', status: 'active', employee_id: 'courier-1' },
  { id: 'job-free', status: 'pending', employee_id: '' },
];
const PAYOUT = { id: 'po-1', tenant_id: 't1', amount: 100, payout_method: 'bank', status: 'requested', account_details: '••••6789' };

async function signIn(role, overrides = {}, permissions) {
  const calls = [];
  const env = await loadApp({
    storage: new Map([['reviewer_token', 'tok'], ['reviewer_last_activity', String(Date.now())]]),
    fetch: async (url, options) => {
      const method = options?.method || 'GET';
      calls.push({ url, method, body: options?.body ? JSON.parse(options.body) : null });
      for (const [prefix, answer] of Object.entries(overrides)) if (url.startsWith(prefix)) return answer();
      if (url === '/api/me') return jsonResponse({ id: 'me', name: 'Rana', ...(role && { role }), ...(permissions && { permissions, role_name: 'Photo review' }) });
      if (url.startsWith('/api/tickets?')) return jsonResponse({ tickets: TICKETS, total: 2 });
      if (url.startsWith('/api/jobs?')) return jsonResponse({ jobs: JOBS, total: 2 });
      if (url.startsWith('/api/payouts?')) return jsonResponse({ payouts: [PAYOUT], total: 1 });
      if (url.startsWith('/api/accounts?')) return jsonResponse({ users: [], accounts: [{ id: 'u1', username: 'u', email: 'e', role: 'customer', is_active: true }], total: 1 });
      return jsonResponse({});
    },
  });
  env.ctx.setLanguage('en');
  await settle();
  return { env, calls };
}

const hiddenTabs = (env) => ['queue', 'accounts', 'jobs', 'reconciliation', 'subscriptions', 'services', 'tickets', 'payouts', 'audit', 'versions', 'notifications', 'team']
  .filter((n) => env.doc.getElementById(`tab-${n}-btn`).hidden);
const buttons = (env, selector) => env.doc.querySelectorAll(selector).map((tr) => tr.querySelectorAll('.row-actions button').map((b) => b.textContent));

test('the navigation shows only the pages of the level', async () => {
  for (const [role, hidden] of [
    ['support', ['queue', 'payouts', 'versions', 'notifications', 'team']],
    ['manager', ['versions', 'team']],
    ['admin', []],
    ['something-new', ['queue', 'payouts', 'versions', 'notifications', 'team']],
    [undefined, []], // a service without levels refuses nothing
  ]) {
    const { env } = await signIn(role);
    assert.deepEqual(hiddenTabs(env), hidden, `role ${role}`);
  }
});

test('the header names the level', async () => {
  const { env } = await signIn('manager');
  assert.match(env.doc.getElementById('reviewer-identity').textContent, /^Rana(manager|الإدارة)$/);
  const old = await signIn(undefined);
  assert.equal(old.env.doc.getElementById('reviewer-identity').textContent, 'Rana');
});

test('support never requests the manager queues, not even for the badges', async () => {
  const { calls } = await signIn('support');
  assert.equal(calls.some((c) => c.url === '/api/queue' || c.url.startsWith('/api/payouts')), false);
  const manager = await signIn('manager');
  assert.equal(manager.calls.some((c) => c.url === '/api/queue'), true);
});

test('a link to a page above the level opens the overview instead', async () => {
  const { env, calls } = await signIn('support');
  env.location.hash = '#/versions';
  env.main.tabs.versions.load = () => { throw new Error('versions must not load'); };
  const { navigate, render } = await import('./js/core/router.js');
  navigate('versions');
  render();
  await settle();
  assert.equal(calls.some((c) => c.url === '/api/version'), false);
  assert.equal(env.doc.getElementById('overview-section').hidden, false);
});

test('support resolves only its own tickets, a manager any ticket', async () => {
  const support = await signIn('support');
  await support.env.ctx.loadTickets();
  let [mine, other] = buttons(support.env, '#tickets-table tbody tr');
  assert.deepEqual(mine.map((b) => b.startsWith('Ask:')), [false, false, true], 'chat, resolve, and ask for a transfer');
  assert.deepEqual(other.map((b) => b.startsWith('Ask:')), [false, true], 'chat, and ask for a transfer');

  const manager = await signIn('manager');
  await manager.env.ctx.loadTickets();
  [mine, other] = buttons(manager.env, '#tickets-table tbody tr');
  assert.equal(other.length, 3, 'chat, resolve and transfer');
});

test('support cancels only a job no courier has taken', async () => {
  const support = await signIn('support');
  await support.env.ctx.loadJobs();
  const [taken, free] = buttons(support.env, '#jobs-table tbody tr');
  assert.match(taken[1], /^Ask: /);
  assert.doesNotMatch(free[1], /^Ask: /);
  const manager = await signIn('manager');
  await manager.env.ctx.loadJobs();
  assert.deepEqual(buttons(manager.env, '#jobs-table tbody tr').map((b) => b.length), [2, 2]);
});

test('support asks for the actions on an account', async () => {
  const { env } = await signIn('support');
  await env.ctx.loadAccounts();
  const [row] = buttons(env, '#accounts-table tbody tr');
  assert.equal(row.length, 1, 'no identity documents');
  assert.match(row[0], /^Ask: /);
});

test('only an admin can pick a role or everyone as an audience', async () => {
  const kind = (env) => env.doc.getElementById('notif-audience-kind');
  const manager = await signIn('manager');
  assert.equal(kind(manager.env).value, 'tenant');
  assert.deepEqual(kind(manager.env).querySelectorAll('option').filter((o) => !o.disabled).map((o) => o.value), ['tenant', 'user']);
  assert.equal(manager.env.doc.getElementById('notif-audience-tenant-fields').hidden, false);
  const admin = await signIn('admin');
  assert.equal(kind(admin.env).value, 'everyone');
});

test('masked phones are revealed with a reason', async () => {
  const detail = { id: 'job-free', status: 'pending', phones_masked: true, customer_phone: '+20•••••••678', recipient: { name: 'Mona', phone: '+20•••••••222' } };
  const { env, calls } = await signIn('support', {
    '/api/jobs/job-free/reveal-phones': () => jsonResponse({ job_id: 'job-free', customer_phone: '+201012345678', recipient_phone: '+201011112222' }),
    '/api/jobs/job-free': () => jsonResponse(detail),
  });
  await env.ctx.openJobDetail('job-free');
  const reveal = env.doc.getElementById('job-detail-reveal-phones');
  assert.equal(reveal.hidden, false);
  reveal.click();

  const dlg = env.doc.getElementById('job-reveal-phones-dialog');
  const submit = dlg.querySelectorAll('button')[1];
  submit.click();
  await settle();
  assert.equal(calls.some((c) => c.method === 'POST'), false, 'nothing is sent without a reason');

  env.doc.getElementById('job-reveal-phones-dialog-reason').value = 'customer is not answering';
  submit.click();
  await settle();
  const post = calls.find((c) => c.method === 'POST');
  assert.equal(post.url, '/api/jobs/job-free/reveal-phones');
  assert.deepEqual(post.body, { reason: 'customer is not answering' });
  const body = env.doc.getElementById('job-detail-body').textContent;
  assert.match(body, /\+201012345678/);
  assert.match(body, /\+201011112222/);
  assert.equal(reveal.hidden, true);

  env.ctx.logout();
  assert.equal(env.doc.getElementById('job-detail-body').textContent, '', 'signing out clears the phones');
});

test('the payout account is masked, and only an admin can reveal it', async () => {
  const manager = await signIn('manager');
  await manager.env.ctx.loadPayouts();
  const row = (env) => env.doc.querySelector('#payouts-table tbody tr');
  assert.match(row(manager.env).textContent, /••••6789/);
  assert.equal(row(manager.env).querySelectorAll('button').length, 1, 'reject only');

  const admin = await signIn('admin', { '/api/payouts/reveal-account': () => jsonResponse({ payout_id: 'po-1', account_details: 'EG120003456789' }) });
  await admin.env.ctx.loadPayouts();
  row(admin.env).querySelectorAll('button')[0].click();
  admin.env.doc.getElementById('payout-reveal-dialog-reason').value = 'paying it';
  admin.env.doc.getElementById('payout-reveal-dialog').querySelectorAll('button')[1].click();
  await settle();
  assert.deepEqual(admin.calls.find((c) => c.method === 'POST').body, { payout_id: 'po-1', reason: 'paying it' });
  assert.match(row(admin.env).textContent, /EG120003456789/);
});

test('an unmasked account from an older service is not shown', async () => {
  const { env } = await signIn('admin', { '/api/payouts?': () => jsonResponse({ payouts: [{ ...PAYOUT, account_details: 'EG120003456789' }], total: 1 }) });
  await env.ctx.loadPayouts();
  assert.doesNotMatch(env.doc.querySelector('#payouts-table tbody').textContent, /EG12/);
});

test('a refusal for the level reads as one, in the console language', async () => {
  const { env } = await signIn('support');
  const refusal = () => jsonResponse({ error: 'insufficient_role', code: 'insufficient_role', required_role: 'manager' }, 403);
  assert.equal(await env.ctx.readError(refusal(), 'Failed'), 'This action needs the manager level or higher.');
  env.ctx.setLanguage('ar');
  assert.match(await env.ctx.readError(refusal(), 'Failed'), /الإدارة/);
});

test('someone with a custom role sees only the pages of their task', async () => {
  const { env, calls } = await signIn('custom', {}, ['services.view']);
  env.ctx.render();
  await settle();
  const nav = (id) => env.doc.getElementById(`tab-${id}-btn`).hidden;
  assert.equal(nav('services'), false);
  for (const page of ['overview', 'approvals', 'tickets', 'jobs', 'accounts', 'queue', 'audit', 'team']) assert.equal(nav(page), true, page);
  assert.equal(env.doc.getElementById('services-section').hidden, false, 'they land on their page');
  assert.match(env.doc.getElementById('reviewer-identity').textContent, /Photo review$/);
  assert.equal(env.doc.getElementById('global-search').hidden, true);
  assert.deepEqual(calls.map((c) => c.url.split('?')[0]).filter((url) => !['/api/me', '/api/services'].includes(url)), [], 'nothing else is asked for');
});

test('a custom role is offered no action it can neither do nor ask for', async () => {
  const viewer = await signIn('custom', {}, ['accounts.view', 'tickets.view']);
  await viewer.env.ctx.loadAccounts();
  await viewer.env.ctx.loadTickets();
  assert.deepEqual(buttons(viewer.env, '#accounts-table tbody tr'), [[]]);
  assert.deepEqual(buttons(viewer.env, '#tickets-table tbody tr'), [[], []]);
  const asker = await signIn('custom', {}, ['accounts.view', 'approvals.request']);
  await asker.env.ctx.loadAccounts();
  assert.match(buttons(asker.env, '#accounts-table tbody tr')[0][0], /^Ask: /);
});
