// The comparisons of the overview: what is worked out from the counts, and
// what stays away. Run with: node --test web/*_test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, jsonResponse, hostileNodes } = require('./testdom.js');

const TRENDS = {
  jobs: {
    week: { total: 10, delivered: 6, cancelled: 2, cash: 5, customers: 4, owners: 2, delivery_minutes: 40 },
    before: { total: 8, delivered: 4, cancelled: 4, cash: 5, customers: 4, owners: 2, delivery_minutes: 50 },
    daily: [],
  },
  delivered_value: { week: 600, before: 0 },
  top_owners: [{ owner_id: 'own-1', delivered: 3 }],
  subscriptions: { paid: 1, ending_7d: 2 },
  accounts: { new_accounts_7d: 3, new_accounts_prev_7d: 6, customers: 70, owners: 4, owners_verified: 3, employees: 0, employees_verified: 0 },
  tickets: { tickets_7d: 5, tickets_prev_7d: 5, resolved_7d: 4, resolved_prev_7d: 4, resolve_minutes_7d: 180, resolve_minutes_prev_7d: 120, oldest_waiting_minutes: 210 },
};

async function overview(trends, status = 200) {
  const env = await loadApp({
    storage: new Map([['reviewer_token', 'tok'], ['reviewer_last_activity', String(Date.now())]]),
    fetch: async (url) => {
      if (url === '/api/overview/trends') return jsonResponse(trends, status);
      if (url === '/api/overview') return jsonResponse({ open_tickets: 2, jobs_today: {} });
      if (url.startsWith('/api/accounts?ids=')) return jsonResponse({ accounts: [{ id: 'own-1', username: 'Nile Express' }] });
      return jsonResponse([]);
    },
  });
  env.ctx.setLanguage('en');
  await env.ctx.loadOverview();
  const text = (id) => env.doc.querySelector(`[data-testid="${id}"]`)?.textContent;
  return { env, text, grid: env.doc.getElementById('overview-grid') };
}

test('rates and changes are worked out from the counts of both weeks', async () => {
  const { env, text, grid } = await overview(TRENDS);
  assert.match(text('trend-jobs'), /10.*25% higher/);
  assert.match(text('trend-success'), /75%.*Was 50%/, 'delivered of those that ended, 6 of 8 after 4 of 8');
  assert.match(text('trend-time'), /40 minutes.*20% lower/);
  assert.match(text('trend-value'), /600 EGP.*Before: 0.*100 EGP per job/);
  assert.match(text('trend-customers'), /Same as before/);
  assert.match(text('trend-tickets'), /3 hours.*50% higher/);
  const tone = (id) => env.doc.querySelector(`[data-testid="${id}"] .trend-change`).className;
  assert.match(tone('trend-time'), /trend-good/, 'faster is good');
  assert.match(tone('trend-tickets'), /trend-bad/, 'slower is bad');
  assert.match(tone('trend-accounts'), /trend-bad/);
  assert.match(text('share-ownersVerified'), /75%.*3 of 4/);
  assert.equal(text('share-couriersVerified'), undefined, 'no share of nobody');
  assert.match(grid.textContent, /The oldest has waited 3\.5 hours/);
  assert.match(grid.textContent, /Nile Express.*50% of all delivered/);
  assert.match(grid.textContent, /ending within 7 days: 2/);
});

test('parts the reviewer may not see, or whose service failed, stay away', async () => {
  const { text, grid } = await overview({ jobs: TRENDS.jobs, tickets: 'unavailable', accounts: 'unavailable' });
  assert.ok(text('trend-jobs'));
  for (const id of ['trend-value', 'trend-accounts', 'trend-tickets', 'share-ownersVerified']) assert.equal(text(id), undefined, id);
  assert.doesNotMatch(grid.textContent, /undefined|NaN|Infinity/);
});

test('an empty week divides by nothing', async () => {
  const zero = { total: 0, delivered: 0, cancelled: 0, cash: 0, customers: 0, owners: 0 };
  const { text, grid } = await overview({ jobs: { week: zero, before: zero, daily: [] }, delivered_value: { week: 0, before: 0 } });
  assert.match(text('trend-success'), /None yet/);
  assert.match(grid.textContent, /No jobs in the last 14 days/);
  assert.doesNotMatch(grid.textContent, /undefined|NaN|Infinity/);
});

test('an older service leaves the overview as it was, a failing one says so', async () => {
  const old = await overview({}, 404);
  assert.doesNotMatch(old.grid.textContent, /comparisons|Last 7 days/);
  assert.match(old.grid.textContent, /Tickets nobody took/);
  const failed = await overview({}, 500);
  assert.match(failed.grid.textContent, /comparisons could not be loaded/);
  assert.match(failed.grid.textContent, /Tickets nobody took/);
});

test('the chart has the last 14 days in Egypt, quiet ones too', async () => {
  const { env } = await overview(TRENDS);
  const now = new Date('2026-12-26T22:30:00Z'); // already the 27th in Cairo
  const days = env.ctx.lastDays([{ date: '2026-12-27', total: 5, delivered: 2, cancelled: 1 }, { date: '2026-12-01', total: 9 }], now);
  assert.equal(days.length, 14);
  assert.equal(days[0].date, '2026-12-14');
  assert.deepEqual({ ...days[13] }, { date: '2026-12-27', total: 5, delivered: 2, cancelled: 1, open: 2 });
  assert.equal(days.reduce((sum, d) => sum + d.total, 0), 5);
});

test('trend answers reach the page as text only', async () => {
  const XSS = '<img src=x onerror=alert(1)>';
  const { env } = await overview({ ...TRENDS, top_owners: [{ owner_id: XSS, delivered: XSS }], jobs: { week: { total: XSS }, before: XSS, daily: [{ date: XSS, total: XSS }] } });
  assert.deepEqual(hostileNodes(env.doc), []);
});
