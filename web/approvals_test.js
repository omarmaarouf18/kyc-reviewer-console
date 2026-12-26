// Approval request tests (saas-core ADMIN_API § 15): what support asks for,
// what an approver's click sends and in which order, and the actions that wait
// for a second admin.
// Run with: node --test web/*_test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, jsonResponse } = require('./testdom.js');

const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };

const request = (over) => ({
  id: 'apr-1', action: 'account.suspend', target_type: 'user', target_id: 'u1', params: {}, reason: 'fraud', level: 'manager',
  requester_id: 'sara', requester_name: 'Sara', status: 'pending', created_at: '2026-12-20T10:00:00Z', expires_at: '2026-12-27T10:00:00Z', ...over,
});

async function signIn(role, { approvals = [], answers = {} } = {}) {
  const calls = [];
  const env = await loadApp({
    storage: new Map([['reviewer_token', 'tok'], ['reviewer_last_activity', String(Date.now())]]),
    fetch: async (url, options) => {
      const method = options?.method || 'GET';
      calls.push({ url, method, body: options?.body ? JSON.parse(options.body) : null });
      if (answers[url]) return answers[url]();
      if (url === '/api/me') return jsonResponse({ id: 'me', name: 'Me', role });
      if (url.startsWith('/api/approvals?')) return jsonResponse({ approvals, total: approvals.length });
      return jsonResponse({});
    },
  });
  env.ctx.setLanguage('en');
  await settle();
  await env.ctx.loadApprovals();
  return { env, $: (id) => env.doc.getElementById(id), writes: () => calls.filter((c) => c.method !== 'GET').map((c) => [c.url, c.body]) };
}

const buttons = (env) => env.doc.querySelectorAll('#approvals-table tbody tr').map((tr) => tr.querySelectorAll('button').map((b) => b.textContent));
const click = async (env, text) => { env.doc.querySelectorAll('#approvals-table tbody button').find((b) => b.textContent === text).click(); await settle(); };
const submit = async (dlg) => { dlg.querySelectorAll('menu button')[1].click(); await settle(); };

test('support asks with a reason instead of doing the action', async () => {
  const { env, $, writes } = await signIn('support');
  env.ctx.openSuspendDialog({ id: 'u1' });
  const dlg = $('ask-approval-dialog');
  await submit(dlg);
  assert.deepEqual(writes(), [], 'nothing is sent without a reason');
  $('ask-approval-dialog-reason').value = ' fraud ';
  await submit(dlg);
  assert.deepEqual(writes(), [['/api/approvals', { action: 'account.suspend', target_id: 'u1', params: {}, reason: 'fraud' }]]);
});

test('support requests carry the choices the action needs', async () => {
  const { env, $, writes } = await signIn('support');
  const ask = async (open) => { open(); $('ask-approval-dialog-reason').value = 'r'; await submit($('ask-approval-dialog')); return writes().at(-1)[1]; };
  assert.deepEqual((await ask(() => env.ctx.openActivateSubDialog({ subscription_id: 's1', tenant_id: 't1' }))).params, { tenant_id: 't1', subscription_id: 's1', duration_days: 30 });
  assert.deepEqual((await ask(() => env.ctx.openResolveDisputeDialog({ id: 'job-1' }))).params, { decision: 'release_to_employee' });
  assert.equal((await ask(() => env.ctx.openServiceAction({ id: 'svc-1' }, 'photo'))).action, 'service.photo_remove');
});

test('who can answer or withdraw a request', async () => {
  const approvals = [request(), request({ id: 'apr-2', requester_id: 'me' }), request({ id: 'apr-3', level: 'admin', action: 'version.update' }), request({ id: 'apr-4', status: 'approved', decided_by: 'mona' })];
  const answer = ['Approve and do it', 'Reject'];
  assert.deepEqual(buttons((await signIn('support', { approvals })).env), [[], ['Withdraw'], [], []]);
  assert.deepEqual(buttons((await signIn('manager', { approvals })).env), [answer, ['Withdraw'], [], []]);
  assert.deepEqual(buttons((await signIn('admin', { approvals })).env), [answer, ['Withdraw'], answer, []]);
});

test('a manager does the action, then the request is marked approved', async () => {
  const { env, $, writes } = await signIn('manager', { approvals: [request()] });
  await click(env, 'Approve and do it');
  assert.equal($('approve-request-dialog-reason').value, 'fraud');
  await submit($('approve-request-dialog'));
  assert.deepEqual(writes(), [
    ['/api/accounts/suspend', { user_id: 'u1', reason: 'fraud' }],
    ['/api/approvals/apr-1/approve', { note: '' }],
  ]);
});

test('a failed action leaves the request waiting', async () => {
  const { env, $, writes } = await signIn('manager', {
    approvals: [request()],
    answers: { '/api/accounts/suspend': () => jsonResponse({ error: 'already suspended' }, 409) },
  });
  await click(env, 'Approve and do it');
  await submit($('approve-request-dialog'));
  assert.deepEqual(writes().map(([url]) => url), ['/api/accounts/suspend']);
  assert.match($('approve-request-dialog').textContent, /already suspended/);
});

test('a transfer request needs an assignee', async () => {
  const { env, $, writes } = await signIn('manager', {
    approvals: [request({ action: 'ticket.transfer', target_type: 'ticket', target_id: 'tkt-1' })],
    answers: { '/api/staff': () => jsonResponse({ staff: [{ id: 'rana', name: 'Rana', role: 'support' }] }) },
  });
  await click(env, 'Approve and do it');
  await submit($('approve-request-dialog'));
  assert.deepEqual(writes(), []);
  $('transfer-ticket-to').value = 'rana';
  await submit($('approve-request-dialog'));
  assert.deepEqual(writes()[0], ['/api/tickets/transfer', { ticket_id: 'tkt-1', assignee_id: 'rana', reason: 'fraud' }]);
});

test('the second admin sees the message and its audience, and sends exactly it', async () => {
  const params = { audience: { kind: 'everyone' }, title: { ar: 'عطلة', en: 'Holiday' }, body: { ar: 'مغلق', en: 'Closed' }, deep_link: '' };
  const { env, $, writes } = await signIn('admin', {
    approvals: [request({ action: 'notification.send', level: 'admin', target_id: 'everyone', params })],
    answers: { '/api/notifications/send': () => jsonResponse({ audience_size: 1200 }) },
  });
  assert.match(env.doc.querySelectorAll('#approvals-table tbody tr')[0].textContent, /Holiday/);
  await click(env, 'Approve and do it');
  assert.match($('approve-request-dialog').textContent, /1200 users/);
  await submit($('approve-request-dialog'));
  assert.deepEqual(writes(), [
    ['/api/notifications/send', { ...params, reason: 'fraud', dry_run: true }],
    ['/api/notifications/send', { ...params, reason: 'fraud', confirm_audience_size: 1200, idempotency_key: 'approval-apr-1', approval_id: 'apr-1' }],
  ]);
});

test('the second admin gets the token of the admin they approve, once', async () => {
  const { env, $, writes } = await signIn('admin', {
    approvals: [request({ action: 'team.add', level: 'admin', target_type: 'reviewer', target_id: 'nour', params: { id: 'nour', name: 'Nour', role: 'admin' } })],
    answers: { '/api/team': () => jsonResponse({ member: { id: 'nour', name: 'Nour' }, token: 'rev-secret' }, 201) },
  });
  await click(env, 'Approve and do it');
  await submit($('approve-request-dialog'));
  assert.deepEqual(writes(), [['/api/team', { id: 'nour', name: 'Nour', role: 'admin', reason: 'fraud', confirm_id: 'nour', approval_id: 'apr-1' }]]);
  assert.match($('team-token-dialog').textContent, /rev-secret/);
});

test('an action that waits for a second admin says so and shows no token', async () => {
  const waits = () => jsonResponse({ code: 'approval_required', error: 'approval_required', request_id: 'apr-9' }, 409);
  const { env, $ } = await signIn('admin', { answers: { '/api/team/rana/role': waits } });
  env.ctx.openRoleDialog({ id: 'rana', name: 'Rana', role: 'support' });
  $('team-role-dialog-reason').value = 'promoted';
  await submit($('team-role-dialog'));
  assert.equal($('team-role-dialog').open, false);
  assert.match(env.doc.body.textContent, /another admin has to approve/);
  assert.doesNotMatch(env.doc.body.textContent, /The level was changed/);
});

test('rejecting needs a reason', async () => {
  const { env, $, writes } = await signIn('manager', { approvals: [request()] });
  await click(env, 'Reject');
  await submit($('reject-request-dialog'));
  assert.deepEqual(writes(), []);
  $('reject-request-dialog-reason').value = 'not enough';
  await submit($('reject-request-dialog'));
  assert.deepEqual(writes(), [['/api/approvals/apr-1/reject', { note: 'not enough' }]]);
});

test('request text is never parsed as HTML', async () => {
  const evil = '<img src=x onerror=alert(1)>';
  const { env } = await signIn('manager', { approvals: [request({ reason: evil, target_id: evil, requester_name: evil, params: { name: evil } })] });
  assert.equal(env.doc.parsedElements.some((e) => e.tagName === 'IMG'), false);
});
