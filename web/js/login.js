// The sign-in page: first the code of the authenticator app, then the
// person's own token. It is the only page script a visitor without a session
// gets, so it does not describe what is behind it.

import { addTranslations, detectLanguage, getLanguage, setLanguage, t } from './core/i18n.js';
import { applyTheme, getTheme } from './core/theme.js';

addTranslations('login', {
  ar: {
    title: 'تسجيل الدخول',
    next: 'متابعة',
    enter: 'دخول',
    restart: 'ابدأ من الأول',
    tokenOnly: 'لسه ماربطتش التطبيق؟ ادخل بالتوكن',
    code: {
      label: 'الكود',
      hint: 'اكتب الكود اللي ظاهر في تطبيق المصادقة على موبايلك.',
      use: 'استخدم كود التطبيق',
      wrong: 'الكود غلط أو اتستخدم قبل كده. استنى الكود الجديد وجرّب تاني.',
    },
    backup: {
      label: 'الكود الاحتياطي',
      hint: 'اكتب كود من الأكواد الاحتياطية اللي عندك. كل كود بيشتغل مرة واحدة.',
      use: 'الموبايل مش معاك؟ استخدم كود احتياطي',
      wrong: 'الكود الاحتياطي غلط أو اتستخدم قبل كده.',
    },
    token: {
      label: 'التوكن',
      hint: 'الكود صح. اكتب التوكن بتاعك خلال {time}.',
      hintOnly: 'اكتب التوكن بتاعك.',
      wrong: 'التوكن غلط، أو مش لنفس صاحب الكود.',
    },
    left: { one: 'فاضلك محاولة واحدة.', two: 'فاضلك محاولتين.', few: 'فاضلك {n} محاولات.', many: 'فاضلك {n} محاولة.' },
    locked: { one: 'محاولات كتير غلط. جرّب تاني بعد دقيقة.', two: 'محاولات كتير غلط. جرّب تاني بعد دقيقتين.', few: 'محاولات كتير غلط. جرّب تاني بعد {n} دقايق.', many: 'محاولات كتير غلط. جرّب تاني بعد {n} دقيقة.' },
    timeUp: 'الوقت خلص. اكتب كود جديد.',
    codeUsedUp: 'محاولات كتير غلط بالتوكن. ابدأ من الأول بكود جديد.',
    codeRequired: 'التطبيق مربوط بحسابك. ادخل بالكود الأول.',
    appNotRegistered: 'تطبيق المصادقة بتاعك لسه ماتسجلش. ابعت الكود اللي ظاهر فيه للأدمن عشان يسجله.',
    expired: 'مدة التوكن بتاعك انتهت. اطلب توكن جديد من الأدمن.',
    stopped: 'دخولك متوقف. كلم الأدمن.',
    failed: 'مقدرناش نوصل للسيرفر. جرّب تاني.',
  },
  en: {
    title: 'Sign in',
    next: 'Continue',
    enter: 'Sign in',
    restart: 'Start over',
    tokenOnly: 'App not linked yet? Use your token',
    code: {
      label: 'Code',
      hint: 'Enter the code shown in the authenticator app on your phone.',
      use: 'Use the app code',
      wrong: 'Wrong or already used code. Wait for the next one and try again.',
    },
    backup: {
      label: 'Backup code',
      hint: 'Enter one of your backup codes. Each works once.',
      use: 'No phone? Use a backup code',
      wrong: 'Wrong or already used backup code.',
    },
    token: {
      label: 'Token',
      hint: 'The code is right. Enter your token within {time}.',
      hintOnly: 'Enter your token.',
      wrong: 'Wrong token, or it does not belong to the owner of the code.',
    },
    left: { one: '1 try left.', two: '2 tries left.', few: '{n} tries left.', many: '{n} tries left.' },
    locked: { one: 'Too many wrong tries. Try again in a minute.', two: 'Too many wrong tries. Try again in 2 minutes.', few: 'Too many wrong tries. Try again in {n} minutes.', many: 'Too many wrong tries. Try again in {n} minutes.' },
    timeUp: 'Time is up. Enter a new code.',
    codeUsedUp: 'Too many wrong tokens. Start again with a new code.',
    codeRequired: 'Your account is linked to the app. Enter its code first.',
    appNotRegistered: 'Your authenticator app is not registered yet. Send the code it shows to an admin, who registers it.',
    expired: 'Your token has expired. Ask an admin for a new one.',
    stopped: 'Your access was stopped. Talk to an admin.',
    failed: 'The server could not be reached. Try again.',
  },
});

export const CODE_LENGTH = 6;

const $ = (id) => document.getElementById(id);

let backup = false; // the code field takes a backup code
let deadline = 0; // when the token step ends, 0 without a code
let ticking = null;
let busy = false;

const plural = (n) => (n <= 1 ? 'one' : n === 2 ? 'two' : n <= 10 ? 'few' : 'many');

const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD\u061C\s]+/g;

// clean strips invisible characters and white space from pasted input.
export function clean(text) {
  return String(text || '').replace(INVISIBLE, '');
}

// digits reads Arabic digits too: an Arabic keyboard types them.
export function digits(text) {
  return text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, '');
}

function translate() {
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.getAttribute('data-i18n'));
  document.title = t('login.title');
  $('lang-btn').textContent = getLanguage() === 'ar' ? 'English' : 'عربي';
  showCodeKind();
  showTokenHint();
}

function showCodeKind() {
  const kind = backup ? 'backup' : 'code';
  $('code-label').textContent = t(`login.${kind}.label`);
  $('code-hint').textContent = t(`login.${kind}.hint`);
  $('backup-btn').textContent = t(backup ? 'login.code.use' : 'login.backup.use');
}

function showTokenHint() {
  const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  const time = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  $('token-hint').textContent = deadline ? t('login.token.hint', { time }) : t('login.token.hintOnly');
}

function say(field, message) {
  const box = $(`${field}-error`);
  box.textContent = message;
  box.hidden = !message;
  $(field).setAttribute('aria-invalid', String(Boolean(message)));
}

function showCode(message = '') {
  clearInterval(ticking);
  deadline = 0;
  $('token').value = '';
  $('code').value = '';
  $('token-form').hidden = true;
  $('code-form').hidden = false;
  say('code', message);
  $('code').focus();
}

// showToken opens the second step, for seconds, or without an end for someone
// whose app is not linked yet.
function showToken(seconds) {
  clearInterval(ticking);
  deadline = seconds ? Date.now() + seconds * 1000 : 0;
  if (deadline) {
    ticking = setInterval(() => {
      if (Date.now() >= deadline) showCode(t('login.timeUp'));
      else showTokenHint();
    }, 1000);
  }
  showTokenHint();
  $('code').value = '';
  $('code-form').hidden = true;
  $('token-form').hidden = false;
  say('token', '');
  $('token').focus();
}

function setBackup(on) {
  backup = on;
  const input = $('code');
  input.value = '';
  input.classList.toggle('is-backup', on);
  input.setAttribute('inputmode', on ? 'text' : 'numeric');
  input.setAttribute('autocomplete', on ? 'off' : 'one-time-code');
  input.maxLength = on ? 24 : 7; // apps show "123 456"
  say('code', '');
  showCodeKind();
  input.focus();
}

// post sends one step and answers { ok, status, body }.
async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let answer = {};
  try { answer = await res.json(); } catch { /* not JSON */ }
  return { ok: res.ok, body: answer };
}

// refusal is the message for a refused step, with the tries that are left.
export function refusal(body, wrong) {
  if (body.code === 'locked') {
    const n = Math.max(1, Math.ceil((body.retry_after || 60) / 60));
    return t(`login.locked.${plural(n)}`, { n });
  }
  if (body.code === 'token_expired') return t('login.expired');
  if (body.code === 'access_stopped') return t('login.stopped');
  if (body.code === 'app_not_registered') return t('login.appNotRegistered');
  if (body.code === 'code_expired') return t('login.timeUp');
  if (body.code === 'code_used_up') return t('login.codeUsedUp');
  if (body.code === 'code_required') return t('login.codeRequired');
  if (body.code !== 'wrong_code' && body.code !== 'wrong_token' && body.code !== 'invalid_body') return t('login.failed');
  const n = body.attempts_left;
  return n > 0 ? `${wrong} ${t(`login.left.${plural(n)}`, { n })}` : wrong;
}

// step runs one request with its form locked, so a double press sends one.
async function step(button, field, run) {
  if (busy) return;
  busy = true;
  $(button).disabled = true;
  try {
    await run();
  } catch {
    say(field, t('login.failed'));
  } finally {
    busy = false;
    $(button).disabled = false;
  }
}

export function submitCode() {
  const raw = $('code').value;
  const code = backup ? clean(raw) : digits(raw);
  if (!code) return Promise.resolve();
  return step('code-submit', 'code', async () => {
    const { ok, body } = await post('/api/login/code', { code });
    if (ok) {
      showToken(body.expires_in);
      return;
    }
    $('code').value = '';
    say('code', refusal(body, t(backup ? 'login.backup.wrong' : 'login.code.wrong')));
    $('code').focus();
  });
}

export function submitToken(enter = () => location.replace('/')) {
  const token = clean($('token').value);
  if (!token) return Promise.resolve();
  return step('token-submit', 'token', async () => {
    const { ok, body } = await post('/api/login/token', { token });
    if (ok) {
      clearInterval(ticking);
      sessionStorage.setItem('session', body.token);
      sessionStorage.setItem('last_activity', String(Date.now()));
      enter();
      return;
    }
    if (body.code === 'code_expired') showCode(t('login.timeUp'));
    else if (body.code === 'code_used_up') showCode(t('login.codeUsedUp'));
    else if (body.code === 'code_required') showCode(t('login.codeRequired'));
    else {
      $('token').value = '';
      say('token', refusal(body, t('login.token.wrong')));
      $('token').focus();
    }
  });
}

export async function boot() {
  clearInterval(ticking);
  ticking = null;
  backup = false;
  deadline = 0;
  busy = false;
  setLanguage(detectLanguage());
  applyTheme(getTheme());
  translate();
  $('lang-btn').addEventListener('click', () => {
    setLanguage(getLanguage() === 'ar' ? 'en' : 'ar');
    say('code', '');
    say('token', '');
    translate();
  });
  $('code-form').addEventListener('submit', (e) => { e.preventDefault(); submitCode(); });
  $('token-form').addEventListener('submit', (e) => { e.preventDefault(); submitToken(); });
  $('code').addEventListener('input', () => {
    if (!backup && digits($('code').value).length === CODE_LENGTH) submitCode();
  });
  $('backup-btn').addEventListener('click', () => setBackup(!backup));
  $('token-only-btn').addEventListener('click', () => showToken(0));
  $('restart-btn').addEventListener('click', () => showCode());

  // End any leftover session from a tab that reloaded after another tab signed
  // out. Keep login_message so the reason for returning here is still shown.
  const leftover = sessionStorage.getItem('session');
  if (leftover) {
    sessionStorage.removeItem('session');
    sessionStorage.removeItem('last_activity');
    try {
      Promise.resolve(fetch('/api/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: leftover, keep_gate: true }),
        keepalive: true,
      })).catch(() => { /* best effort */ });
    } catch { /* best effort */ }
  }

  // Why the last session ended, left before returning here.
  const ended = sessionStorage.getItem('login_message');
  if (ended) {
    sessionStorage.removeItem('login_message');
    say('code', ended);
  }
  try {
    const res = await fetch('/api/login');
    if (res.ok) $('token-only-btn').hidden = !(await res.json()).token_only;
  } catch { /* the first step says it */ }
}
