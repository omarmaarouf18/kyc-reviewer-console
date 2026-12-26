// The phone layout: cards made from table rows, the bar at the bottom, and
// filters behind one button. The looks are in style.css.
// Run with: node --test web/*_test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, jsonResponse } = require('./testdom.js');

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
const SLOTS = ['title', 'status', 'when', 'pair', 'wide', 'more', 'actions', 'none'];

async function signIn() {
  const env = await loadApp({
    storage: new Map([['reviewer_token', 'tok'], ['reviewer_last_activity', String(Date.now())]]),
    fetch: async (url) => {
      if (url === '/api/me') return jsonResponse({ id: 'me', name: 'Omar', role: 'admin' });
      if (url.startsWith('/api/jobs')) return jsonResponse({ jobs: [{ id: 'job-1', customer_name: 'Mona', status: 'active' }], total: 1 });
      return jsonResponse({});
    },
  });
  env.main.initShell(); // the shell strings load at boot
  env.ctx.setLanguage('en');
  await settle();
  const { navigate, render } = await import('./js/core/router.js');
  return { env, $: (id) => env.doc.getElementById(id), go: (page) => { navigate(page); render(); return settle(); } };
}

test('every table column has a place on the card', async () => {
  const { env } = await signIn();
  for (const table of env.doc.querySelectorAll('table')) {
    const slots = table.querySelectorAll('thead th').map((th) => th.dataset.slot);
    assert.ok(slots.every((s) => SLOTS.includes(s)), `${table.id}: ${slots}`);
    assert.equal(slots.filter((s) => s === 'title').length, 1, `${table.id} has one title`);
  }
});

test('a row carries its slots and titles, and its name is a button', async () => {
  const { env, go } = await signIn();
  await go('jobs');
  const cells = env.doc.querySelectorAll('#jobs-table tbody tr')[0].children;
  assert.deepEqual(cells.map((td) => td.dataset.slot), env.doc.querySelectorAll('#jobs-table thead th').map((th) => th.dataset.slot));
  assert.equal(cells[4].dataset.label, env.doc.querySelectorAll('#jobs-table thead th')[4].textContent);
  assert.equal(env.doc.querySelectorAll('#jobs-table .row-name')[0].textContent, 'Mona');
});

test('the bottom bar marks the open page, and "More" stands for the rest', async () => {
  const { env, $, go } = await signIn();
  const active = () => env.doc.querySelectorAll('.bottom-item').filter((b) => b.classList.contains('active')).map((b) => b.dataset.route || 'more');
  await go('jobs');
  assert.deepEqual(active(), ['jobs']);
  assert.equal($('topbar-title').textContent, 'Jobs');
  await go('audit');
  assert.deepEqual(active(), ['more']);
});

test('the menu opens from the bar, takes the focus and gives it back', async () => {
  const { $ } = await signIn();
  $('nav-open-btn').click();
  assert.equal($('sidebar').classList.contains('is-open'), true);
  assert.equal($('nav-open-btn').getAttribute('aria-expanded'), 'true');
  assert.equal($('nav-close-btn').focused, true);
  $('sidebar').dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal($('sidebar').classList.contains('is-open'), false);
  assert.equal($('nav-open-btn').focused, true);
});

test('folded filters say how many are set', async () => {
  const { $, go } = await signIn();
  const form = $('jobs-filter-form');
  form.requestSubmit = () => {};
  const toggle = form.querySelector('.filter-toggle');
  assert.equal(toggle.querySelector('.pill').hidden, true);
  toggle.click();
  assert.equal(form.classList.contains('is-open'), true);

  $('jobs-status-filter').value = 'active';
  form.dispatchEvent({ type: 'submit', preventDefault() {}, submitter: null });
  assert.equal(form.classList.contains('is-open'), true, 'a choice in a list keeps the filters open');
  assert.equal(toggle.querySelector('.pill').textContent, '1');

  form.dispatchEvent({ type: 'submit', preventDefault() {}, submitter: toggle });
  assert.equal(form.classList.contains('is-open'), false);
  await go('jobs');
});
