// Session hygiene tests against the real ES modules: idle sign-out, 401
// handling, Sign out wiping state, /api/logout calls, late-response blocking,
// and the chat socket keeping the token out of URLs.
// Run with: node --test web/*_test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, jsonResponse } = require('./testdom.js');

const TOKEN = 'rev-test-token';

// A signed-in page load: token plus fresh activity so bootstrapSession keeps
// the session (see session.js checkIdle).
function signedIn(fetch) {
  const storage = new Map([['session', TOKEN], ['last_activity', String(Date.now())]]);
  return loadApp({ fetch, storage });
}

test('idle timeout is 30 minutes and sign-out wait cap is 3 seconds', async () => {
  const env = await loadApp();
  assert.equal(env.ctx.IDLE_TIMEOUT_MS, 30 * 60 * 1000);
  assert.equal(env.ctx.LOGOUT_WAIT_MS, 3000);
});

test('bootstrapSession without a session leaves to /login silently without calling /api/logout', async () => {
  const calls = [];
  const env = await loadApp({
    fetch: async (url, options) => {
      calls.push({ url, method: options?.method || 'GET' });
      return jsonResponse({});
    },
  });
  assert.equal(env.location.replaced, '/login');
  assert.equal(env.store.size, 0);
  assert.equal(env.doc.getElementById('app-view').hidden, true);
  assert.equal(calls.some((c) => c.url === '/api/logout'), false);
});

test('checkIdle signs out after the idle timeout with keep_gate and localized reason', async () => {
  for (const [lang, pattern] of [['en', /30 minutes of inactivity/], ['ar', /30 دقيقة بدون نشاط/]]) {
    const calls = [];
    const env = await loadApp({
      storage: new Map([['session', TOKEN], ['last_activity', String(Date.now())]]),
      local: new Map([['lang', lang]]),
      fetch: async (url, options) => {
        calls.push({ url, options });
        return jsonResponse([]);
      },
    });
    env.ctx.setLanguage(lang);
    const now = Date.now();
    assert.equal(env.ctx.checkIdle(now + 29 * 60 * 1000), false);
    assert.equal(env.store.get('session'), TOKEN);

    assert.equal(env.ctx.checkIdle(now + 30 * 60 * 1000 + 1), true);
    assert.equal(env.store.get('session'), undefined);
    assert.equal(env.store.get('last_activity'), undefined);
    assert.deepEqual([...env.store.keys()], ['login_message']);
    assert.match(env.store.get('login_message'), pattern);
    assert.equal(env.doc.getElementById('app-view').hidden, true);
    assert.equal(env.location.replaced, '/login');

    const out = calls.find((c) => c.url === '/api/logout');
    assert.ok(out, 'idle timeout calls POST /api/logout');
    assert.equal(out.options.method, 'POST');
    assert.equal(out.options.keepalive, true);
    assert.equal(out.options.headers['X-Reviewer-Token'], TOKEN);
    assert.deepEqual(JSON.parse(out.options.body), { keep_gate: true });
  }
});

test('user activity resets the idle clock', async () => {
  const env = await signedIn(async () => jsonResponse([]));
  env.store.set('last_activity', '0');
  for (const fn of env.winListeners.keydown) fn({ type: 'keydown' });
  assert.equal(env.ctx.checkIdle(), false);
  assert.equal(env.store.get('session'), TOKEN);
});

test('a stale session is signed out on page load', async () => {
  const calls = [];
  const storage = new Map([['session', TOKEN], ['last_activity', String(Date.now() - 31 * 60 * 1000)]]);
  const env = await loadApp({
    fetch: async (url, options) => {
      calls.push({ url, options });
      return jsonResponse([]);
    },
    storage,
  });
  assert.equal(env.store.get('session'), undefined);
  assert.equal(env.store.get('last_activity'), undefined);
  assert.ok(env.store.get('login_message'));
  assert.equal(env.doc.getElementById('app-view').hidden, true);
  assert.equal(env.location.replaced, '/login');
  const out = calls.find((c) => c.url === '/api/logout');
  assert.ok(out);
  assert.deepEqual(JSON.parse(out.options.body), { keep_gate: true });
});

test('a 401 from any call clears the session and calls /api/logout with keep_gate', async () => {
  for (const call of [
    (ctx) => ctx.loadPayouts(),
    (ctx) => ctx.loadAccounts(),
    (ctx) => ctx.refreshBadgeCounts(),
    (ctx) => ctx.sendTicketAttachment('t1', new Blob(['x']), 'hi').catch(() => {}),
  ]) {
    // Armed only after the page bootstrap's own calls have settled, so the
    // 401 is attributable to the call under test.
    let armed = false;
    const calls = [];
    const env = await signedIn(async (url, options) => {
      calls.push({ url, options });
      if (url === '/api/logout') return jsonResponse({ status: 'ok' });
      return armed ? jsonResponse({ error: 'unauthorized' }, 401) : jsonResponse([]);
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(env.store.get('session'), TOKEN);
    armed = true;
    await call(env.ctx);
    assert.equal(env.store.get('session'), undefined, String(call));
    assert.ok(env.store.get('login_message'), String(call));
    assert.equal(env.doc.getElementById('app-view').hidden, true, String(call));
    assert.equal(env.location.replaced, '/login', String(call));
    const logouts = calls.filter((c) => c.url === '/api/logout');
    assert.equal(logouts.length, 1, String(call));
    assert.equal(logouts[0].options.method, 'POST', String(call));
    assert.equal(logouts[0].options.keepalive, true, String(call));
    assert.equal(logouts[0].options.headers['X-Reviewer-Token'], TOKEN, String(call));
    assert.deepEqual(JSON.parse(logouts[0].options.body), { keep_gate: true }, String(call));
  }
});

test('several 401s arriving together trigger one /api/logout call, one redirect, and keep the first reason', async () => {
  let armed = false;
  const resolvers = [];
  const logouts = [];
  const env = await signedIn(async (url, options) => {
    if (url === '/api/logout') {
      logouts.push(options);
      return jsonResponse({ status: 'ok' });
    }
    if (!armed) return jsonResponse({});
    return new Promise((resolve) => { resolvers.push({ url, resolve }); });
  });
  await new Promise((resolve) => setImmediate(resolve));
  env.ctx.setLanguage('en');
  armed = true;

  const p1 = env.ctx.api('/api/accounts');
  const p2 = env.ctx.api('/api/tickets');
  const p3 = env.ctx.api('/api/payouts');
  assert.equal(resolvers.length, 3);

  resolvers[0].resolve(jsonResponse({ error: 'expired', code: 'reviewer_token_expired' }, 401));
  resolvers[1].resolve(jsonResponse({ error: 'stopped', code: 'reviewer_stopped' }, 401));
  resolvers[2].resolve(jsonResponse({ error: 'ended', code: 'session_ended' }, 401));

  await Promise.all([
    assert.rejects(() => p1, { message: 'unauthorized' }),
    assert.rejects(() => p2, { message: 'unauthorized' }),
    assert.rejects(() => p3, { message: 'unauthorized' }),
  ]);

  assert.equal(logouts.length, 1);
  assert.equal(logouts[0].keepalive, true);
  assert.equal(logouts[0].headers['X-Reviewer-Token'], TOKEN);
  assert.deepEqual(JSON.parse(logouts[0].body), { keep_gate: true });
  assert.deepEqual(env.location.replaces, ['/login']);
  assert.match(env.store.get('login_message'), /token has expired/);
});

test('401 refusal codes leave localized messages in login_message', async () => {
  const cases = [
    ['session_ended', /الجلسة انتهت\. ادخل تاني\./, /Your session is over\. Sign in again\./],
    ['reviewer_token_expired', /مدة التوكن/, /token has expired/],
    ['reviewer_stopped', /متوقف/, /was stopped/],
    ['code_required', /بالكود/, /with its code/],
    ['app_not_registered', /ماتسجلش/, /not registered yet/],
  ];
  for (const [code, arRe, enRe] of cases) {
    for (const [lang, re] of [['ar', arRe], ['en', enRe]]) {
      let armed = false;
      const env = await signedIn(async (url) => {
        if (url === '/api/logout') return jsonResponse({ status: 'ok' });
        return armed ? jsonResponse({ error: 'unauthorized', code }, 401) : jsonResponse({});
      });
      env.ctx.setLanguage(lang);
      armed = true;
      await assert.rejects(() => env.ctx.api('/api/accounts'), { message: 'unauthorized' });
      assert.match(env.store.get('login_message'), re, `${lang} ${code}`);
      assert.equal(env.location.replaced, '/login');
    }
  }
});

test('sign out clears the screen at once, waits for /api/logout without keep_gate, then leaves', async () => {
  const calls = [];
  let resolveLogout;
  const env = await signedIn(async (url, options) => {
    calls.push({ url, options });
    if (url === '/api/logout') return new Promise((resolve) => { resolveLogout = resolve; });
    if (url.startsWith('/api/accounts')) return jsonResponse({ accounts: [{ id: 'u1', username: 'alice', email: 'a@x', role: 'owner', is_active: true }], total: 1 });
    if (url.startsWith('/api/tickets/history')) return jsonResponse([{ sender_username: 'bob', content: 'my address is 1 Nile St' }]);
    return jsonResponse([]);
  });
  env.store.set('some_other_key', 'x');
  await env.ctx.loadAccounts();
  await env.ctx.openTicketChat({ ticket_id: 'tkt-1', customer_id: 'c1', status: 'assigned' });
  env.ctx.openSuspendDialog({ id: 'u1', username: 'alice', email: 'a@x', role: 'owner' });
  env.doc.getElementById('suspend-reason').value = 'draft reason';
  assert.match(env.doc.getElementById('accounts-table').textContent, /alice/);

  env.doc.getElementById('logout-btn').click();

  // Everything is cleared immediately, before /api/logout answers.
  assert.equal(env.store.size, 0);
  assert.equal(env.doc.getElementById('app-view').hidden, true);
  assert.doesNotMatch(env.doc.getElementById('accounts-table').textContent, /alice/);
  assert.equal(env.doc.getElementById('ticket-chat-messages').textContent, '');
  assert.equal(env.doc.getElementById('suspend-dialog').open, false);
  assert.equal(env.doc.getElementById('suspend-reason').value, '');
  assert.equal(env.sockets[0].readyState, 3, 'chat socket closed');
  const state = env.ctx.state;
  assert.equal(state.activeChatWs === null && state.activeChatTicket === null && state.targetAccount === null && state.currentReviewer === null, true);
  assert.equal(env.location.replaced, null, 'waits for /api/logout before leaving');

  const out = calls.find((c) => c.url === '/api/logout');
  assert.ok(out, 'Sign out button calls POST /api/logout');
  assert.equal(out.options.method, 'POST');
  assert.equal(out.options.keepalive, true);
  assert.equal(out.options.headers['X-Reviewer-Token'], TOKEN);
  assert.deepEqual(JSON.parse(out.options.body), {});

  resolveLogout(jsonResponse({ status: 'ok' }, 200));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(env.location.replaced, '/login');
  assert.equal(env.store.size, 0, 'no warning when server confirmed');
});

test('sign out warns in login_message when /api/logout returns 502, fails, or times out', async () => {
  const expected = {
    ar: 'خرجت من الجهاز ده، بس السيرفر ماردش يأكد إن الجلسة اتقفلت. هتتقفل لوحدها خلال 12 ساعة.',
    en: 'You are signed out on this device, but the server did not confirm that the session ended. It ends by itself within 12 hours.',
  };

  for (const lang of ['ar', 'en']) {
    const env502 = await loadApp({
      storage: new Map([['session', TOKEN], ['last_activity', String(Date.now())]]),
      local: new Map([['lang', lang]]),
      fetch: async (url) => {
        if (url === '/api/logout') return jsonResponse({ error: 'upstream unavailable', code: 'session_not_ended' }, 502);
        return jsonResponse({});
      },
    });
    env502.ctx.setLanguage(lang);
    env502.doc.getElementById('logout-btn').click();
    assert.equal(env502.store.size, 0);
    assert.equal(env502.doc.getElementById('app-view').hidden, true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(env502.location.replaced, '/login');
    assert.equal(env502.store.get('login_message'), expected[lang]);
  }

  const envFail = await signedIn(async (url) => {
    if (url === '/api/logout') return Promise.reject(new Error('network down'));
    return jsonResponse({});
  });
  envFail.ctx.setLanguage('en');
  envFail.doc.getElementById('logout-btn').click();
  assert.equal(envFail.store.size, 0);
  assert.equal(envFail.doc.getElementById('app-view').hidden, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(envFail.location.replaced, '/login');
  assert.equal(envFail.store.get('login_message'), expected.en);

  // Timeout: a hanging /api/logout still leaves with the warning once the wait expires.
  const envHang = await signedIn(async (url) => {
    if (url === '/api/logout') return new Promise(() => {});
    return jsonResponse({});
  });
  envHang.ctx.setLanguage('en');
  const leaving = envHang.ctx.logout('', { keepGate: false, wait: true, waitMs: 15 });
  assert.equal(envHang.store.size, 0);
  assert.equal(envHang.doc.getElementById('app-view').hidden, true);
  assert.equal(envHang.location.replaced, null);
  await leaving;
  assert.equal(envHang.location.replaced, '/login');
  assert.equal(envHang.store.get('login_message'), expected.en);
});

test('idle timeout and 401 do not wait for /api/logout before leaving', async () => {
  const envIdle = await signedIn(async (url) => {
    if (url === '/api/logout') return new Promise(() => {});
    return jsonResponse({});
  });
  const now = Date.now();
  assert.equal(envIdle.ctx.checkIdle(now + 30 * 60 * 1000 + 1), true);
  assert.equal(envIdle.location.replaced, '/login');

  let armed = false;
  const env401 = await signedIn(async (url) => {
    if (url === '/api/logout') return new Promise(() => {});
    return armed ? jsonResponse({ error: 'unauthorized' }, 401) : jsonResponse({});
  });
  armed = true;
  await assert.rejects(() => env401.ctx.api('/api/accounts'), { message: 'unauthorized' });
  assert.equal(env401.location.replaced, '/login');
});

test('a response arriving after logout does not render data back or unhide app-view', async () => {
  let resolveAccounts;
  const env = await signedIn(async (url) => {
    if (url.startsWith('/api/accounts')) {
      return new Promise((resolve) => { resolveAccounts = resolve; });
    }
    return jsonResponse({});
  });

  const pending = env.ctx.loadAccounts();
  env.doc.getElementById('logout-btn').click();
  assert.equal(env.doc.getElementById('app-view').hidden, true);

  resolveAccounts(jsonResponse({
    accounts: [{ id: 'u1', username: 'late-alice', email: 'a@x', role: 'owner', is_active: true }],
    total: 1,
  }));
  await pending;
  await new Promise((resolve) => setImmediate(resolve));

  assert.doesNotMatch(env.doc.getElementById('accounts-table').textContent, /late-alice/);
  assert.equal(env.doc.getElementById('app-view').hidden, true);
});

test('chat socket carries the token as a subprotocol, never in the URL', async () => {
  const env = await signedIn(async () => jsonResponse([]));
  await env.ctx.openTicketChat({ ticket_id: 'tkt-1', customer_id: 'c1', status: 'assigned' });
  const ws = env.sockets[0];
  assert.equal(ws.url, 'ws://console.test/api/chat/ws');
  assert.doesNotMatch(ws.url, /token|rev-test/);
  assert.deepEqual([...ws.protocols], ['kyc-console-auth', TOKEN]);
});
