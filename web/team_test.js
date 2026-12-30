// Console team page tests (saas-core ADMIN_API § 14): who sees which action,
// authenticator app registration (QR, manual key, code), what is sent, and
// that secrets are shown once and removed on close, registration or sign-out.
// Run with: node --test web/*_test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, jsonResponse } = require('./testdom.js');

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString();

const SAMPLE_QR = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';
const SAMPLE_KEY = 'JBSWY3DPEHPK3PXP';

const TEAM = [
  { id: 'me', name: 'Omar', role: 'admin', access: 'active', app: 'registered', token_expires_at: inDays(80), last_sign_in_at: '2026-03-10T12:30:00Z', created_at: '2026-01-05T10:00:00Z' },
  { id: 'rana', name: 'Rana', role: 'support', access: 'unregistered', app: 'none', created_at: '2026-02-05T10:00:00Z', created_by: 'me' },
  { id: 'nour', name: 'Nour', role: 'support', access: 'unregistered', app: 'waiting', created_at: '2026-03-01T10:00:00Z', created_by: 'me' },
  { id: 'ali', name: 'Ali', role: 'manager', access: 'active', app: 'registered', token_expires_at: inDays(40), last_sign_in_at: '2026-03-09T09:15:00Z', created_at: '2026-02-10T10:00:00Z', created_by: 'me' },
  { id: 'old-admin', name: 'Old', role: 'admin', access: 'stopped', app: 'waiting', stopped_at: '2026-03-05T10:00:00Z', stopped_by: 'me' },
  { id: 'ex-staff', name: 'Ex', role: 'support', access: 'stopped', app: 'registered', stopped_at: '2026-03-06T10:00:00Z', stopped_by: 'me' },
];

async function signIn({ me = {}, team = TEAM, answers = {} } = {}) {
  const calls = [];
  const env = await loadApp({
    storage: new Map([['session', 'old-token'], ['last_activity', String(Date.now())]]),
    fetch: async (url, options) => {
      const method = options?.method || 'GET';
      calls.push({ url, method, token: options?.headers?.['X-Reviewer-Token'], body: options?.body ? JSON.parse(options.body) : null });
      if (answers[`${method} ${url}`]) return answers[`${method} ${url}`]();
      if (url === '/api/me') return jsonResponse({ id: 'me', name: 'Omar', role: 'admin', ...me });
      if (url === '/api/team') return jsonResponse({ team, total: team.length });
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

test('the list shows each member app state, last sign-in and actions', async () => {
  const { env } = await signIn();
  const [me, rana, nour, ali, oldAdmin, exStaff] = rows(env);

  assert.match(me.textContent, /Omar \(you\)/);
  assert.match(me.textContent, /App registered/);
  assert.deepEqual(labels(me), [], 'an admin never renews, registers, stops or re-levels themselves');

  assert.match(rana.textContent, /Waiting for registration/);
  assert.match(rana.textContent, /No app linked, needs a new token/);
  assert.ok(rana.querySelector('.badge-pending'), 'unregistered uses badge-pending');
  assert.match(rana.textContent, /Counts from the first sign-in/);
  assert.match(rana.textContent, /Not yet/);
  assert.deepEqual(labels(rana), ['New token', 'Change role', 'Stop']);

  assert.match(nour.textContent, /Waiting for registration/);
  assert.match(nour.textContent, /Waiting for the app's code/);
  assert.ok(nour.querySelector('.badge-pending'), 'unregistered uses badge-pending');
  assert.deepEqual(labels(nour), ['Register', 'New token', 'Change role', 'Stop']);

  assert.match(ali.textContent, /App registered/);
  assert.match(ali.textContent, /2026/);
  assert.deepEqual(labels(ali), ['New token', 'Change role', 'Stop']);

  assert.deepEqual(labels(oldAdmin), ['Change role']);
  assert.match(oldAdmin.textContent, /Stopped 5 March 2026 by Omar/);
  assert.doesNotMatch(oldAdmin.textContent, /Waiting for the app's code|App registered|No app linked/, 'stopped members show no app state');

  assert.deepEqual(labels(exStaff), ['Restore with a new token', 'Change role']);
  assert.doesNotMatch(exStaff.textContent, /App registered/, 'stopped members show no app state');

  env.ctx.setLanguage('ar');
  await env.ctx.loadTeam();
  const ranaAr = rows(env)[1];
  assert.match(ranaAr.textContent, /مستني التسجيل/);
  assert.match(ranaAr.textContent, /مفيش تطبيق متسجل، محتاج توكن جديد/);
  assert.equal(labels(ranaAr).includes('تسجيل'), false, 'none member gets no register button');
});

test('no admin row ever gets a renew, restore or register button', async () => {
  const { env } = await signIn({
    team: [
      { id: 'me', name: 'Omar', role: 'admin', access: 'active', app: 'waiting', created_at: '2026-01-05T10:00:00Z' },
      { id: 'other-admin', name: 'Mona', role: 'admin', access: 'unregistered', app: 'waiting', created_at: '2026-01-05T10:00:00Z' },
    ],
  });
  const [me, other] = rows(env);
  assert.deepEqual(labels(me), []);
  assert.deepEqual(labels(other), ['Change role', 'Stop']);
});

test('adding a member shows token, QR and grouped key; closing removes all of them', async () => {
  const copied = [];
  const written = [];
  const prevClipboard = globalThis.navigator?.clipboard;
  const prevClipboardItem = globalThis.ClipboardItem;
  globalThis.ClipboardItem = class FakeClipboardItem {
    constructor(items) { this.items = items; }
  };
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    value: {
      writeText: async (text) => copied.push(text),
      write: async (items) => written.push(items),
    },
    configurable: true,
  });
  try {
    const { env, $, posts } = await signIn({
      answers: {
        'POST /api/team': () => jsonResponse({
          member: { id: 'sara', name: 'Sara', role: 'support', access: 'unregistered', app: 'waiting' },
          token: 'rev-secret',
          app_key: SAMPLE_KEY,
          app_qr: SAMPLE_QR,
        }, 201),
      },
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

    const tokenDlg = $('team-token-dialog');
    assert.ok(tokenDlg);
    assert.match(tokenDlg.textContent, /rev-secret/);
    assert.match(tokenDlg.textContent, /JBSW Y3DP EHPK 3PXP/, 'app_key grouped in fours for reading');
    const img = tokenDlg.querySelector('img');
    assert.ok(img);
    assert.equal(img.src, SAMPLE_QR);
    assert.match(img.alt, /Sara/);

    // Copy buttons copy token, unspaced key, and PNG picture.
    const buttons = tokenDlg.querySelectorAll('button');
    buttons.find((b) => b.textContent === 'Copy token').click();
    buttons.find((b) => b.textContent === 'Copy key').click();
    buttons.find((b) => b.textContent === 'Copy picture').click();
    await settle();
    assert.deepEqual(copied, ['rev-secret', SAMPLE_KEY]);
    assert.equal(written.length, 1);
    assert.equal(written[0].length, 1);
    assert.deepEqual(Object.keys(written[0][0].items), ['image/png']);
    const blob = written[0][0].items['image/png'];
    assert.equal(blob.type, 'image/png');
    const expectedBytes = Buffer.from(SAMPLE_QR.slice('data:image/png;base64,'.length), 'base64');
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()), expectedBytes);
    assert.equal(tokenDlg.querySelector('.token-qr-col [role="status"]').textContent, 'Copied');

    // Escape must not close it, with or without the focus inside it.
    assert.equal(tokenDlg.getAttribute('closedby'), 'none');
    let cancelPrevented = false;
    tokenDlg.dispatchEvent({ type: 'cancel', preventDefault() { cancelPrevented = true; } });
    assert.equal(cancelPrevented, true);
    let keyPrevented = false;
    tokenDlg.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() { keyPrevented = true; } });
    assert.equal(keyPrevented, true);

    $('team-token-done').click();
    assert.equal($('team-token-dialog'), null);
    assert.doesNotMatch(env.doc.body.innerHTML, /rev-secret|JBSW|data:image\/png/);
    assert.equal([...env.store.values(), ...env.localStore.values()].some((v) => /rev-secret|JBSW|data:image/.test(v)), false);
  } finally {
    if (prevClipboard !== undefined) {
      Object.defineProperty(globalThis.navigator, 'clipboard', { value: prevClipboard, configurable: true });
    } else {
      delete globalThis.navigator.clipboard;
    }
    if (prevClipboardItem !== undefined) globalThis.ClipboardItem = prevClipboardItem;
    else delete globalThis.ClipboardItem;
  }
});

test('copying the QR picture shows the right-click fallback text on failure', async () => {
  const prevClipboard = globalThis.navigator?.clipboard;
  const prevClipboardItem = globalThis.ClipboardItem;
  globalThis.ClipboardItem = class FakeClipboardItem {
    constructor(items) { this.items = items; }
  };
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    value: { write: async () => { throw new Error('denied'); } },
    configurable: true,
  });
  try {
    for (const [lang, label, expected] of [
      ['en', 'Copy picture', 'Could not copy. Right-click the picture to save it.'],
      ['ar', 'نسخ الصورة', 'ما اتنسختش. احفظ الصورة بكليك يمين عليها.'],
    ]) {
      const { env, $ } = await signIn({
        answers: {
          'POST /api/team/rana/token': () => jsonResponse({
            member: TEAM[1],
            token: 'rev-secret',
            app_key: SAMPLE_KEY,
            app_qr: SAMPLE_QR,
          }),
        },
      });
      env.ctx.setLanguage(lang);
      env.ctx.openRenewDialog(TEAM[1]);
      $('team-renew-dialog-reason').value = 'lost';
      await submit($('team-renew-dialog'));

      const tokenDlg = $('team-token-dialog');
      tokenDlg.querySelectorAll('button').find((b) => b.textContent === label).click();
      await settle();
      assert.equal(tokenDlg.querySelector('.token-qr-col [role="status"]').textContent, expected);
    }
  } finally {
    if (prevClipboard !== undefined) {
      Object.defineProperty(globalThis.navigator, 'clipboard', { value: prevClipboard, configurable: true });
    } else {
      delete globalThis.navigator.clipboard;
    }
    if (prevClipboardItem !== undefined) globalThis.ClipboardItem = prevClipboardItem;
    else delete globalThis.ClipboardItem;
  }
});

test('closing the token or register dialog natively removes all secrets and is safe to repeat', async () => {
  const { env, $ } = await signIn({
    answers: {
      'POST /api/team/rana/token': () => jsonResponse({
        member: TEAM[1],
        token: 'rev-secret',
        app_key: SAMPLE_KEY,
        app_qr: SAMPLE_QR,
      }),
    },
  });
  env.ctx.openRenewDialog(TEAM[1]);
  $('team-renew-dialog-reason').value = 'lost';
  await submit($('team-renew-dialog'));

  const tokenDlg = $('team-token-dialog');
  assert.ok(tokenDlg && tokenDlg.open);
  tokenDlg.close();
  tokenDlg.close();
  assert.equal($('team-token-dialog'), null);
  assert.doesNotMatch(env.doc.body.innerHTML, /rev-secret|JBSW|data:image\/png/);

  const regDlg = env.ctx.openRegisterDialog(TEAM[2]);
  let keyPrevented = false;
  regDlg.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() { keyPrevented = true; } });
  assert.equal(keyPrevented, false, 'Escape may close the register dialog');
  regDlg.close();
  assert.equal($('team-register-dialog'), null);
});

test('a data URL of another type is never used as QR img src', async () => {
  const { env, $ } = await signIn({
    answers: {
      'POST /api/team/rana/token': () => jsonResponse({
        member: TEAM[1],
        token: 'rev-secret',
        app_key: SAMPLE_KEY,
        app_qr: 'data:image/svg+xml;base64,PHN2Zy8+',
      }),
    },
  });
  env.ctx.openRenewDialog(TEAM[1]);
  $('team-renew-dialog-reason').value = 'lost';
  await submit($('team-renew-dialog'));

  const dlg = $('team-token-dialog');
  assert.ok(dlg);
  assert.equal(dlg.querySelector('img'), null);
  assert.equal(dlg.querySelectorAll('button').some((b) => b.textContent === 'Copy picture'), false);
  assert.doesNotMatch(env.doc.body.innerHTML, /svg\+xml/);
});

test('registering in the token dialog handles wrong code, locked, Arabic digits and removes secrets on success', async () => {
  let attempt = 0;
  const { env, $, posts } = await signIn({
    answers: {
      'POST /api/team/rana/token': () => jsonResponse({
        member: TEAM[1],
        token: 'rev-secret',
        app_key: SAMPLE_KEY,
        app_qr: SAMPLE_QR,
      }),
      'POST /api/team/rana/register': () => {
        attempt += 1;
        if (attempt === 1) return jsonResponse({ error: 'wrong_code', code: 'wrong_code' }, 422);
        if (attempt === 2) return jsonResponse({ error: 'locked', code: 'locked', retry_after: 180 }, 429);
        return jsonResponse({ member: { ...TEAM[1], app: 'registered', access: 'active' } });
      },
    },
  });
  env.ctx.openRenewDialog(TEAM[1]);
  $('team-renew-dialog-reason').value = 'lost';
  await submit($('team-renew-dialog'));

  // Needs 6 digits.
  $('team-token-code').value = '123';
  $('team-token-register').click();
  await settle();
  assert.equal(posts().filter((p) => p.url.endsWith('/register')).length, 0);
  assert.equal($('team-token-error').hidden, false);

  // Wrong code: error shown, field emptied and focused, only {code} sent.
  $('team-token-code').value = '١٢٣ ٤٥٦';
  $('team-token-register').click();
  await settle();
  const regPosts = () => posts().filter((p) => p.url === '/api/team/rana/register');
  assert.deepEqual(regPosts()[0].body, { code: '123456' });
  assert.match($('team-token-error').textContent, /Wrong or already used code/);
  assert.equal($('team-token-code').value, '');
  assert.equal($('team-token-code').focused, true);

  // Locked with retry_after shows minutes, keeps the code field and empties it.
  $('team-token-code').value = '۱۲۳۴۵۶';
  $('team-token-register').click();
  await settle();
  assert.deepEqual(regPosts()[1].body, { code: '123456' });
  assert.match($('team-token-error').textContent, /3 minutes/);
  assert.notEqual($('team-token-code'), null);
  assert.equal($('team-token-code').value, '');

  // Success: token, key and QR leave the document and storage, toast is shown without secrets.
  $('team-token-code').value = '654 321';
  $('team-token-register').click();
  await settle();
  assert.deepEqual(regPosts()[2].body, { code: '654321' });
  assert.equal($('team-token-dialog'), null);
  assert.doesNotMatch(env.doc.body.innerHTML, /rev-secret|JBSW|data:image\/png/);
  assert.equal([...env.store.values()].some((v) => /rev-secret|JBSW|data:image/.test(v)), false);
  assert.match(env.doc.body.textContent, /can sign in now/);
});

test('the Register button on a waiting row opens the small dialog and sends only {code}', async () => {
  let fail = true;
  const { env, $, posts } = await signIn({
    answers: {
      'POST /api/team/nour/register': () => (fail
        ? jsonResponse({ error: 'nothing_to_register', code: 'nothing_to_register' }, 409)
        : jsonResponse({ member: { ...TEAM[2], app: 'registered', access: 'active' } })),
    },
  });
  const nourRow = rows(env)[2];
  nourRow.querySelectorAll('button').find((b) => b.textContent === 'Register').click();
  const dlg = $('team-register-dialog');
  assert.ok(dlg);
  assert.equal(dlg.querySelector('img'), null);
  assert.match(dlg.textContent, /about a minute/);

  $('team-register-code').value = '111222';
  $('team-register-register').click();
  await settle();
  assert.deepEqual(posts()[0], { url: '/api/team/nour/register', method: 'POST', token: 'old-token', body: { code: '111222' } });
  assert.match($('team-register-error').textContent, /no app waiting/i);

  fail = false;
  $('team-register-code').value = '333444';
  $('team-register-register').click();
  await settle();
  assert.equal($('team-register-dialog'), null);
  assert.match(env.doc.body.textContent, /can sign in now/);
});

test('signing out removes token, key and QR while the dialog is open', async () => {
  const { env, $ } = await signIn({
    answers: {
      'POST /api/team/rana/token': () => jsonResponse({
        member: TEAM[1],
        token: 'rev-secret',
        app_key: SAMPLE_KEY,
        app_qr: SAMPLE_QR,
      }),
    },
  });
  env.ctx.openRenewDialog(TEAM[1]);
  $('team-renew-dialog-reason').value = 'lost it';
  await submit($('team-renew-dialog'));
  assert.notEqual($('team-token-dialog'), null);

  env.ctx.logout();
  assert.equal($('team-token-dialog'), null);
  assert.doesNotMatch(env.doc.body.innerHTML, /rev-secret|JBSW|data:image\/png/);
  assert.equal([...env.store.values()].some((v) => /rev-secret|JBSW|data:image/.test(v)), false);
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

test('the shell warns in the last two weeks of a token', async () => {
  const far = await signIn({ me: { token_expires_at: inDays(20) } });
  assert.equal(far.$('token-expiry-banner').hidden, true);
  const near = await signIn({ me: { token_expires_at: inDays(5) } });
  near.env.main.initShell(); // the shell strings load at boot
  assert.equal(near.$('token-expiry-banner').hidden, false);
  near.env.doc.getElementById('lang-toggle-btn').click();
  assert.match(near.$('token-expiry-banner').textContent, /\d/);
  assert.match(near.$('token-expiry-banner').title, /onboard-reviewer/);
  const support = await signIn({ me: { role: 'support', token_expires_at: inDays(5) } });
  assert.match(support.$('token-expiry-banner').title, /Ask an admin|اطلب من الأدمن/);
});

test('an expired or stopped token leaves to /login with its reason', async () => {
  for (const [code, text] of [['reviewer_token_expired', /token has expired/], ['reviewer_stopped', /was stopped/]]) {
    let armed = false;
    const env = await loadApp({
      storage: new Map([['session', 'tok'], ['last_activity', String(Date.now())]]),
      fetch: async () => (armed ? jsonResponse({ error: 'unauthorized', code }, 401) : jsonResponse({ id: 'me', role: 'admin' })),
    });
    env.ctx.setLanguage('en');
    armed = true;
    await assert.rejects(() => env.ctx.api('/api/team'), { message: 'unauthorized' });
    assert.match(env.store.get('login_message'), text);
    assert.equal(env.store.get('session'), undefined);
    assert.equal(env.location.replaced, '/login');
  }
});
