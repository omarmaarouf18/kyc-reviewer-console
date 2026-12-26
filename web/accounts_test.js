// The accounts list, and the pages of one account and one service: everything
// shows by itself, the two link to each other, and what the reviewer may not
// see is named instead. Run with: node --test web/*_test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, jsonResponse, hostileNodes } = require('./testdom.js');

const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };
const XSS = '<img src=x onerror=alert(1)>';

const SAMI = { id: 'emp-1', username: 'Sami', role: 'employee', kye_status: 'approved', account_status: 'active', is_active: true };
const AHMED = {
  id: 'own-1', username: 'Ahmed', email: 'ahmed@example.com', role: 'owner', kyc_status: 'approved', account_status: 'active', is_active: true,
  created_at: '2026-10-01T10:00:00Z', phone: '+20•••••••678', email_verified: true, sign_in_methods: ['password'],
  documents: ['id_front', 'business_proof'], people: [SAMI], hidden: [],
};
const SERVICE = { id: 'svc-1', tenant_id: 'own-1', name: 'Nile Express', category: 'delivery', tenant_base_price: 30, tenant_price_per_km: 5, address: '5 Tahrir St', photo_url: 'key', schedule_mode: 'same_daily', open_time: '09:00', close_time: '21:00' };
const ACTIVITY = {
  jobs: { owner: { total: 7, by_status: { delivered: 5, cancelled: 2 } } }, services: [SERVICE], service_count: 1,
  ratings: { average: 4.5, count: 2, recent: [] }, wallet: { total_balance: 900, escrow_balance: 0, withdrawable_balance: 900 }, payouts: [], hidden: [],
};

async function open(hash, { me = { role: 'admin' }, answers = {} } = {}) {
  const calls = [];
  const all = {
    '/api/me': { id: 'me', name: 'Omar', ...me },
    '/api/accounts/own-1/activity': ACTIVITY,
    '/api/accounts/own-1': AHMED,
    '/api/accounts?ids=': { accounts: [AHMED, SAMI], total: 2 },
    '/api/services/svc-1': { service: SERVICE, jobs: { total: 7, by_status: { delivered: 7 } }, hidden: [] },
    '/api/jobs?': { jobs: [{ id: 'job-1', status: 'delivered', customer_name: 'Mona', created_at: '2026-11-01T10:00:00Z' }], total: 7 },
    '/api/tickets?': { tickets: [{ ticket_id: 'tkt-1', subject: 'Late payout', status: 'pending' }], total: 1 },
    '/api/documents/user?': { id_front_url: 'https://x/view?token=a', business_proof_url: 'https://x/view?token=b' },
    ...answers,
  };
  const env = await loadApp({
    storage: new Map([['reviewer_token', 'tok'], ['reviewer_last_activity', String(Date.now())]]),
    fetch: async (url, options) => {
      calls.push({ url, method: options?.method || 'GET' });
      const key = Object.keys(all).sort((a, b) => b.length - a.length).find((k) => url === k || (k.endsWith('=') || k.endsWith('?')) && url.startsWith(k));
      if (url.includes('/documents/view') || url.endsWith('/photo')) return { status: 200, ok: true, blob: async () => new Blob(['x'], { type: 'image/png' }) };
      const answer = key ? all[key] : {};
      return answer.status ? jsonResponse(answer.body || {}, answer.status) : jsonResponse(answer);
    },
  });
  globalThis.URL.createObjectURL = () => 'blob:x';
  globalThis.URL.revokeObjectURL = () => {};
  env.ctx.setLanguage('en');
  await settle();
  env.location.hash = hash;
  env.ctx.render();
  await settle();
  return { env, calls, page: (name) => env.doc.getElementById(`${name}-page`), links: (name) => env.doc.getElementById(`${name}-page`).querySelectorAll('a').map((a) => a.href) };
}

test('clicking an account row opens its page', async () => {
  const { env } = await open('#/overview', { answers: { '/api/accounts?': { accounts: [AHMED], total: 1 } } });
  await env.ctx.loadAccounts();
  env.doc.querySelectorAll('#accounts-table tbody tr')[0].click();
  assert.equal(env.location.hash, '#/account?id=own-1');
  env.ctx.render();
  assert.equal(env.doc.getElementById('tab-accounts-btn').classList.contains('active'), true, 'the menu stays on the list');
});

test('the page of an owner shows everything without another click', async () => {
  const { env, calls, page, links } = await open('#/account?id=own-1');
  assert.equal(env.doc.getElementById('account-section').hidden, false);
  const text = page('account').textContent;
  for (const part of [/Ahmed/, /ahmed@example\.com/, /ID front/, /Business proof/, /Sami/, /Nile Express/, /As a business owner/, /Late payout/, /4\.5 of 5/, /900/]) assert.match(text, part);
  assert.equal(new Set(calls.map((c) => c.url).filter((url) => url.startsWith('/api/documents/view'))).size, 2, 'the documents load by themselves');
  assert.ok(calls.find((c) => c.url.startsWith('/api/documents/user?')).url.includes('reason='), 'the view is recorded with a reason');
  assert.ok(links('account').includes('#/account?id=emp-1'));
  assert.ok(links('account').includes('#/service?id=svc-1'));
  assert.equal(calls.every((c) => c.method === 'GET'), true);
});

test('the page of a courier leads to their company', async () => {
  const { page, links } = await open('#/account?id=emp-1', {
    answers: { '/api/accounts/emp-1': { ...SAMI, documents: [], company: AHMED, hidden: [] }, '/api/accounts/emp-1/activity': { jobs: {}, hidden: [] }, '/api/services?': { services: [SERVICE], total: 1 } },
  });
  assert.match(page('account').textContent, /Company.*Ahmed/s);
  assert.ok(links('account').includes('#/account?id=own-1'));
  assert.ok(links('account').includes('#/service?id=svc-1'));
});

test('the page of a service shows its data, its people and its actions', async () => {
  const { page, links, calls } = await open('#/service?id=svc-1');
  const text = page('service').textContent;
  for (const part of [/Nile Express/, /Delivery/, /5 Tahrir St/, /09:00/, /Ahmed.*Business owner/s, /Sami.*Courier/s, /Hide/]) assert.match(text, part);
  assert.ok(calls.some((c) => c.url === '/api/services/svc-1/photo'));
  assert.ok(links('service').includes('#/account?id=emp-1'));
});

test('what the reviewer may not see is neither asked for nor missed in silence', async () => {
  const { page, calls } = await open('#/account?id=own-1', {
    me: { role: 'support', permissions: ['accounts.view', 'jobs.view', 'services.view', 'approvals.request'] },
    answers: { '/api/accounts/own-1': { ...AHMED, hidden: ['contact.view', 'documents.view'] }, '/api/accounts/own-1/activity': { ...ACTIVITY, wallet: undefined, payouts: undefined, hidden: ['money.view'] } },
  });
  assert.equal(calls.some((c) => c.url.startsWith('/api/documents') || c.url.startsWith('/api/tickets')), false);
  assert.doesNotMatch(page('account').textContent, /Balance/);
  assert.match(page('account').textContent, /Not shown to you here: .*Identity documents.*Wallets and payouts/);
  assert.match(page('account').textContent, /Ask: /);
});

test('one part that fails leaves the rest of the page', async () => {
  const { page } = await open('#/account?id=own-1', { answers: { '/api/accounts/own-1/activity': { status: 503 } } });
  assert.match(page('account').textContent, /Ahmed/);
  assert.match(page('account').textContent, /This part could not be loaded/);
});

test('an unknown account says so', async () => {
  const { env } = await open('#/account?id=nobody', { answers: { '/api/accounts/nobody': { status: 404 } } });
  assert.match(env.doc.getElementById('account-error').textContent, /no account with this ID/);
});

test('the pages render API values as text (stored XSS regression)', async () => {
  const evil = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' && !['id', 'role', 'tenant_id'].includes(k) ? XSS : v]));
  const { env, page } = await open('#/account?id=own-1', {
    answers: {
      '/api/accounts/own-1': { ...evil(AHMED), people: [evil(SAMI)], review: { reviewer_id: XSS, rejection_reason: XSS }, suspension_reason: XSS, saved_addresses: [{ label: XSS, address: XSS }], devices: [{ platform: XSS }] },
      '/api/accounts/own-1/activity': { ...ACTIVITY, services: [evil(SERVICE)], payouts: [{ amount: 1, status: XSS, payout_method: XSS, account_details: XSS, rejection_reason: XSS }], subscription: { tier: XSS, reason: XSS }, ratings: { average: 1, count: 1, recent: [{ job_id: XSS, rated_by: XSS, stars: 1, comment: XSS }] } },
      '/api/services/svc-1': { service: evil(SERVICE), jobs: { total: 1, by_status: { [XSS]: 1 } } },
    },
  });
  assert.ok(page('account').textContent.includes(XSS));
  assert.deepEqual(hostileNodes(env.doc), []);
  env.location.hash = '#/service?id=svc-1';
  env.ctx.render();
  await settle();
  assert.ok(page('service').textContent.includes(XSS));
  assert.deepEqual(hostileNodes(env.doc), []);
});

test('signing out clears the page', async () => {
  const { env, page } = await open('#/account?id=own-1');
  env.ctx.logout();
  assert.equal(page('account').textContent, '');
});
