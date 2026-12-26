// Shell behaviour shared by every page: the search in the top bar, filters
// that apply at once, and staff names in place of ids.
// Run with: node --test web/*_test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, jsonResponse } = require('./testdom.js');

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
const TEAM = [{ id: 'rev-1', name: 'Omar', role: 'admin' }, { id: 'rev-2', name: 'Rana', role: 'support', access: 'stopped' }];

async function signIn(role = 'admin') {
  const calls = [];
  const env = await loadApp({
    storage: new Map([['reviewer_token', 'tok'], ['reviewer_last_activity', String(Date.now())]]),
    fetch: async (url) => {
      calls.push(url);
      if (url === '/api/me') return jsonResponse({ id: 'rev-1', name: 'Omar', role });
      if (url === '/api/team') return jsonResponse({ team: TEAM, total: TEAM.length });
      if (url === '/api/staff') return jsonResponse({ staff: TEAM.slice(0, 1) });
      return jsonResponse({});
    },
  });
  env.ctx.setLanguage('en');
  await settle();
  return { env, calls, $: (id) => env.doc.getElementById(id) };
}

const submit = (form) => form.dispatchEvent({ type: 'submit', preventDefault() {} });

test('the top search opens the chosen page with only its own filter set', async () => {
  const { env, calls, $ } = await signIn();
  $('jobs-status-filter').value = 'completed';
  $('global-search-kind').value = 'jobs';
  $('global-search-input').value = ' job-77 ';
  const before = calls.length;
  submit($('global-search'));
  const { render } = await import('./js/core/router.js');
  render();
  await settle();

  assert.match(String(env.location.hash), /^#\/jobs/);
  assert.equal($('jobs-status-filter').value, '');
  const search = calls.slice(before).filter((url) => url.startsWith('/api/jobs'));
  assert.ok(search.length > 0);
  for (const url of search) {
    assert.match(url, /job-77/);
    assert.doesNotMatch(url, /status=completed/);
  }
});

test('an empty top search does nothing', async () => {
  const { calls, $ } = await signIn();
  const before = calls.length;
  $('global-search-input').value = '  ';
  submit($('global-search'));
  await settle();
  assert.equal(calls.length, before);
});

test('choosing from a filter list applies it', async () => {
  const { $ } = await signIn();
  let submitted = 0;
  $('jobs-filter-form').requestSubmit = () => { submitted += 1; };
  $('jobs-status-filter').dispatchEvent({ type: 'change' });
  assert.equal(submitted, 1);
});

test('the audit log takes a staff name and sends the id', async () => {
  const { calls, $ } = await signIn();
  $('audit-actor-input').value = 'Rana';
  submit($('audit-filter-form'));
  await settle();
  assert.match(calls.at(-1), /actor_id=rev-2/);
});

test('support asks for no staff list', async () => {
  const { calls } = await signIn('support');
  assert.equal(calls.some((url) => url === '/api/team' || url === '/api/staff'), false);
  const manager = await signIn('manager');
  assert.equal(manager.calls.includes('/api/staff'), true);
});
