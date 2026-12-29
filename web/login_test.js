// Sign-in page tests against the real web/login.html and web/js/login.js:
// code then token, Arabic/Persian digits, backup code switch, every refusal
// code in both languages, attempts left, lockout duration, returning to the
// code step, token_only, session storage, login_message and translation keys.
// Run with: node --test web/*_test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadLogin, jsonResponse } = require('./testdom.js');

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };

async function bootLogin({ lang = 'en', tokenOnly = false, storage, answers = {} } = {}) {
  const calls = [];
  const env = await loadLogin({
    local: new Map([['lang', lang]]),
    storage,
    fetch: async (url, options) => {
      const method = options?.method || 'GET';
      const body = options?.body ? JSON.parse(options.body) : null;
      calls.push({ url, method, body, headers: options?.headers || {}, keepalive: options?.keepalive });
      const key = `${method} ${url}`;
      if (answers[key]) return answers[key](body);
      if (key === 'GET /api/login') return jsonResponse({ token_only: tokenOnly });
      return jsonResponse({});
    },
  });
  return { env, calls, $: (id) => env.doc.getElementById(id) };
}

test('code then token stores session and opens "/" only on success', async () => {
  const { env, calls, $ } = await bootLogin({
    answers: {
      'POST /api/login/code': () => jsonResponse({ expires_in: 180 }),
      'POST /api/login/token': () => jsonResponse({ token: 'sess-123' }),
    },
  });

  assert.equal($('code-form').hidden, false);
  assert.equal($('token-form').hidden, true);

  $('code').value = '123 456';
  $('code-form').dispatchEvent({ type: 'submit', preventDefault() {} });
  await settle();

  assert.deepEqual(calls.find((c) => c.url === '/api/login/code').body, { code: '123456' });
  assert.equal($('code').value, '');
  assert.equal($('code-form').hidden, true);
  assert.equal($('token-form').hidden, false);
  assert.equal($('token').focused, true);
  assert.match($('token-hint').textContent, /3:00|2:59/);
  assert.equal(env.store.get('session'), undefined);
  assert.equal(env.location.replaced, null);

  $('token').value = '  rev-secret  ';
  $('token-form').dispatchEvent({ type: 'submit', preventDefault() {} });
  await settle();

  assert.deepEqual(calls.find((c) => c.url === '/api/login/token').body, { token: 'rev-secret' });
  assert.equal(env.store.get('session'), 'sess-123');
  assert.ok(Number(env.store.get('last_activity')) > 0);
  assert.equal(env.location.replaced, '/');
});

test('Arabic and Persian digits are accepted and auto-submit at 6 digits', async () => {
  const { calls, $ } = await bootLogin({
    answers: { 'POST /api/login/code': () => jsonResponse({ expires_in: 120 }) },
  });

  $('code').value = '١٢٣ ٤٥٦';
  $('code').dispatchEvent({ type: 'input' });
  await settle();

  assert.deepEqual(calls.find((c) => c.url === '/api/login/code').body, { code: '123456' });
  assert.equal($('token-form').hidden, false);

  const env2 = await bootLogin({
    answers: { 'POST /api/login/code': () => jsonResponse({ expires_in: 120 }) },
  });
  assert.equal(env2.env.login.digits('۱۲۳ ۴۵۶'), '123456');
});

test('backup code switch toggles input mode and submits the trimmed code', async () => {
  const { calls, $ } = await bootLogin({
    answers: { 'POST /api/login/code': () => jsonResponse({ error: 'wrong', code: 'wrong_code' }, 401) },
  });

  $('backup-btn').click();
  assert.equal($('code').classList.contains('is-backup'), true);
  assert.equal($('code').getAttribute('inputmode'), 'text');
  assert.equal($('code').getAttribute('autocomplete'), 'off');
  assert.equal($('code').maxLength, 24);
  assert.match($('code-label').textContent, /Backup code/);

  // Typing 6 digits does not auto-submit in backup mode.
  $('code').value = '123456';
  $('code').dispatchEvent({ type: 'input' });
  await settle();
  assert.equal(calls.filter((c) => c.url === '/api/login/code').length, 0);

  $('code').value = '  ABCD-EFGH  ';
  $('code-form').dispatchEvent({ type: 'submit', preventDefault() {} });
  await settle();
  assert.deepEqual(calls.find((c) => c.url === '/api/login/code').body, { code: 'ABCD-EFGH' });
  assert.match($('code-error').textContent, /backup code/i);
  assert.equal($('code').value, '');
});

test('every known refusal code gives its text in both languages and never falls through to failed', async () => {
  const codes = [
    'wrong_code',
    'wrong_token',
    'invalid_body',
    'locked',
    'token_expired',
    'access_stopped',
    'app_not_registered',
    'code_expired',
    'code_used_up',
    'code_required',
  ];

  for (const lang of ['ar', 'en']) {
    const { env } = await bootLogin({ lang });
    const failed = env.i18n.t('login.failed');
    for (const code of codes) {
      const wrong = code === 'wrong_code' ? env.i18n.t('login.code.wrong') : env.i18n.t('login.token.wrong');
      const body = code === 'locked' ? { code, retry_after: 120 } : { code };
      const text = env.login.refusal(body, wrong);
      assert.ok(text && text.length > 0, `${lang} ${code} produced empty text`);
      assert.notEqual(text, failed, `${lang} ${code} fell through to login.failed`);
    }
    assert.equal(env.login.refusal({ code: 'unknown_code' }, 'x'), failed);
  }
});

test('attempts left is shown when positive and omitted at zero', async () => {
  for (const [lang, expected] of [
    ['en', [[1, /1 try left\./], [2, /2 tries left\./], [3, /3 tries left\./]]],
    ['ar', [[1, /محاولة واحدة/], [2, /محاولتين/], [3, /3 محاولات/]]],
  ]) {
    const { env } = await bootLogin({ lang });
    const wrong = env.i18n.t('login.token.wrong');
    for (const [n, pattern] of expected) {
      assert.match(env.login.refusal({ code: 'wrong_token', attempts_left: n }, wrong), pattern);
    }
    assert.equal(env.login.refusal({ code: 'wrong_token', attempts_left: 0 }, wrong), wrong);
  }
});

test('locked uses retry_after in minutes with proper plurals', async () => {
  for (const [lang, cases] of [
    ['en', [[45, /a minute/], [120, /2 minutes/], [300, /5 minutes/], [900, /15 minutes/]]],
    ['ar', [[45, /بعد دقيقة\./], [120, /بعد دقيقتين\./], [300, /بعد 5 دقايق\./], [900, /بعد 15 دقيقة\./]]],
  ]) {
    const { env } = await bootLogin({ lang });
    for (const [retry_after, pattern] of cases) {
      assert.match(env.login.refusal({ code: 'locked', retry_after }, ''), pattern);
    }
  }
});

test('code_expired, code_used_up and code_required return to the code step with their messages', async () => {
  const cases = [
    ['code_expired', /Time is up/i, /الوقت خلص/],
    ['code_used_up', /Too many wrong tokens/i, /محاولات كتير غلط بالتوكن/],
    ['code_required', /linked to the app/i, /التطبيق مربوط بحسابك/],
  ];

  for (const [code, enRe, arRe] of cases) {
    for (const [lang, re] of [['en', enRe], ['ar', arRe]]) {
      const { env, $ } = await bootLogin({
        lang,
        answers: {
          'POST /api/login/code': () => jsonResponse({ expires_in: 180 }),
          'POST /api/login/token': () => jsonResponse({ error: code, code }, 401),
        },
      });
      $('code').value = '123456';
      await env.login.submitCode();
      assert.equal($('token-form').hidden, false);

      $('token').value = 'rev-tok';
      await env.login.submitToken();

      assert.equal($('code-form').hidden, false, `${lang} ${code} returns to code step`);
      assert.equal($('token-form').hidden, true);
      assert.equal($('token').value, '');
      assert.equal($('code').focused, true);
      assert.equal($('code-error').hidden, false);
      assert.match($('code-error').textContent, re);
      assert.equal(env.store.get('session'), undefined);
      assert.equal(env.location.replaced, null);
    }
  }
});

test('app_not_registered shows at the token field and keeps the token step open', async () => {
  for (const [lang, re] of [
    ['en', /authenticator app is not registered yet/i],
    ['ar', /تطبيق المصادقة بتاعك لسه ماتسجلش/],
  ]) {
    const { env, $ } = await bootLogin({
      lang,
      tokenOnly: true,
      answers: {
        'POST /api/login/token': () => jsonResponse({ error: 'app_not_registered', code: 'app_not_registered' }, 403),
      },
    });
    $('token-only-btn').click();
    $('token').value = 'rev-tok';
    await env.login.submitToken();

    assert.equal($('token-form').hidden, false);
    assert.equal($('token').value, '');
    assert.equal($('token').focused, true);
    assert.equal($('token-error').hidden, false);
    assert.match($('token-error').textContent, re);
    assert.equal(env.store.get('session'), undefined);
    assert.equal(env.location.replaced, null);
  }
});

test('refused token clears the field and never stores session or navigates', async () => {
  for (const [code, re] of [
    ['wrong_token', /Wrong token/],
    ['token_expired', /token has expired/],
    ['access_stopped', /access was stopped/],
  ]) {
    const { env, $ } = await bootLogin({
      tokenOnly: true,
      answers: {
        'POST /api/login/token': () => jsonResponse({ error: code, code }, 401),
      },
    });
    $('token-only-btn').click();
    $('token').value = 'bad-tok';
    await env.login.submitToken();

    assert.equal($('token').value, '');
    assert.match($('token-error').textContent, re);
    assert.equal(env.store.get('session'), undefined);
    assert.equal(env.location.replaced, null);
  }
});

test('token_only controls the visibility of the token-only button', async () => {
  const off = await bootLogin({ tokenOnly: false });
  assert.equal(off.$('token-only-btn').hidden, true);

  const on = await bootLogin({ tokenOnly: true });
  assert.equal(on.$('token-only-btn').hidden, false);
  on.$('token-only-btn').click();
  assert.equal(on.$('code-form').hidden, true);
  assert.equal(on.$('token-form').hidden, false);
  assert.equal(on.$('token-hint').textContent, 'Enter your token.');
});

test('login_message from sessionStorage is shown once and then removed', async () => {
  const storage = new Map([['login_message', 'Your session is over. Sign in again.']]);
  const { $ } = await bootLogin({ storage });
  assert.equal($('code-error').hidden, false);
  assert.equal($('code-error').textContent, 'Your session is over. Sign in again.');
  assert.equal(storage.has('login_message'), false);

  const second = await bootLogin({ storage });
  assert.equal(second.$('code-error').hidden, true);
  assert.equal(second.$('code-error').textContent, '');
});

test('pasted token and backup code strip invisible characters and whitespace', async () => {
  const dirtyBackup = '\uFEFF\u200B\u200EAB\u200FCD\u202A-\u202EEF\u2060\u2066GH\u2069\u00AD\u061C \t\n';
  const dirtyToken = '\uFEFF\u200Brev\u200C-\u200Dsec\u200Eret\u200F\u202A\u202E\u2060\u2069\u00AD\u061C \r\n';
  const { env, calls, $ } = await bootLogin({
    answers: {
      'POST /api/login/code': () => jsonResponse({ expires_in: 120 }),
      'POST /api/login/token': () => jsonResponse({ token: 'sess-clean' }),
    },
  });

  $('backup-btn').click();
  $('code').value = dirtyBackup;
  await env.login.submitCode();
  assert.deepEqual(calls.find((c) => c.url === '/api/login/code').body, { code: 'ABCD-EFGH' });

  $('token').value = dirtyToken;
  await env.login.submitToken();
  assert.deepEqual(calls.find((c) => c.url === '/api/login/token').body, { token: 'rev-secret' });
  assert.equal(env.store.get('session'), 'sess-clean');
});

test('invalid_body shows wrong-code, wrong-backup or wrong-token text, not failed', async () => {
  for (const lang of ['ar', 'en']) {
    const codeStep = await bootLogin({
      lang,
      answers: { 'POST /api/login/code': () => jsonResponse({ error: 'invalid', code: 'invalid_body' }, 400) },
    });
    const failed = codeStep.env.i18n.t('login.failed');
    codeStep.$('code').value = '123456';
    await codeStep.env.login.submitCode();
    assert.equal(codeStep.$('code-error').textContent, codeStep.env.i18n.t('login.code.wrong'));
    assert.notEqual(codeStep.$('code-error').textContent, failed);

    codeStep.$('backup-btn').click();
    codeStep.$('code').value = 'ABCD-EFGH';
    await codeStep.env.login.submitCode();
    assert.equal(codeStep.$('code-error').textContent, codeStep.env.i18n.t('login.backup.wrong'));
    assert.notEqual(codeStep.$('code-error').textContent, failed);

    const tokenStep = await bootLogin({
      lang,
      tokenOnly: true,
      answers: { 'POST /api/login/token': () => jsonResponse({ error: 'invalid', code: 'invalid_body' }, 400) },
    });
    tokenStep.$('token-only-btn').click();
    tokenStep.$('token').value = 'bad-tok';
    await tokenStep.env.login.submitToken();
    assert.equal(tokenStep.$('token-error').textContent, tokenStep.env.i18n.t('login.token.wrong'));
    assert.notEqual(tokenStep.$('token-error').textContent, failed);
  }
});

test('boot ends a leftover session immediately, keeps login_message, and skips logout without one', async () => {
  const storage = new Map([
    ['session', 'leftover-sess'],
    ['last_activity', '1700000000000'],
    ['login_message', 'Signed out earlier.'],
  ]);
  let sessionGoneBeforeConfig = false;
  const { calls, $ } = await bootLogin({
    storage,
    answers: {
      'GET /api/login': () => {
        sessionGoneBeforeConfig = !storage.has('session') && !storage.has('last_activity');
        return jsonResponse({ token_only: false });
      },
      'POST /api/logout': () => jsonResponse({ status: 'ok' }),
    },
  });

  assert.equal(sessionGoneBeforeConfig, true, 'session and last_activity are removed before awaiting');
  assert.equal(storage.has('session'), false);
  assert.equal(storage.has('last_activity'), false);
  assert.equal($('code-error').hidden, false);
  assert.equal($('code-error').textContent, 'Signed out earlier.');

  const out = calls.find((c) => c.url === '/api/logout');
  assert.ok(out, 'leftover session triggers POST /api/logout');
  assert.equal(out.method, 'POST');
  assert.equal(out.headers['Content-Type'], 'application/json');
  assert.equal(out.keepalive, true);
  assert.deepEqual(out.body, { token: 'leftover-sess', keep_gate: true });

  const clean = await bootLogin();
  assert.equal(clean.calls.some((c) => c.url === '/api/logout'), false, 'no /api/logout without a leftover session');
});

test('a failing leftover /api/logout shows no error and does not stop boot', async () => {
  for (const answer of [
    () => Promise.reject(new Error('network down')),
    () => jsonResponse({ error: 'upstream unavailable', code: 'session_not_ended' }, 502),
  ]) {
    const storage = new Map([['session', 'leftover-sess'], ['last_activity', '1700000000000']]);
    const { $ } = await bootLogin({
      storage,
      tokenOnly: true,
      answers: { 'POST /api/logout': answer },
    });
    await settle();
    assert.equal(storage.has('session'), false);
    assert.equal(storage.has('last_activity'), false);
    assert.equal($('code-error').hidden, true);
    assert.equal($('code-error').textContent, '');
    assert.equal($('token-only-btn').hidden, false, 'boot still completed');
  }
});

test('every key used by login.html and login.js has text in both languages', async () => {
  const { env } = await bootLogin();
  const html = fs.readFileSync(path.join(__dirname, 'login.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, 'js', 'login.js'), 'utf8');
  const keys = new Set([...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]));
  for (const m of js.matchAll(/\bt\('([A-Za-z0-9_]+\.[A-Za-z0-9_.]+)'/g)) keys.add(m[1]);
  for (const kind of ['code', 'backup']) {
    keys.add(`login.${kind}.label`);
    keys.add(`login.${kind}.hint`);
    keys.add(`login.${kind}.wrong`);
    keys.add(`login.${kind}.use`);
  }
  for (const p of ['one', 'two', 'few', 'many']) {
    keys.add(`login.locked.${p}`);
    keys.add(`login.left.${p}`);
  }
  assert.deepEqual([...keys].filter((k) => !env.i18n.hasText(k)), []);
});
