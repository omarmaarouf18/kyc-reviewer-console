// Session: idle sign-out (30 minutes, checked every 30s) and the single
// logout() path used by Sign out, any 401 and the idle timeout.

import { tokenKey } from './api.js';
import { freeDocuments } from './documents.js';
import { addTranslations, t } from './i18n.js';
import state, { resetSessionState } from './state.js';
import { removeDynamicDialogs } from './ui/dialog.js';

addTranslations('session', {
  ar: {
    idle: 'تم تسجيل الخروج بعد {minutes} دقيقة بدون نشاط.',
    notEnded: 'خرجت من الجهاز ده، بس السيرفر ماردش يأكد إن الجلسة اتقفلت. هتتقفل لوحدها خلال 12 ساعة.',
  },
  en: {
    idle: 'Signed out after {minutes} minutes of inactivity.',
    notEnded: 'You are signed out on this device, but the server did not confirm that the session ended. It ends by itself within 12 hours.',
  },
});

export const lastActivityKey = 'last_activity';

// IDLE sign-out constants (CONSOLE-SEC): a session with no pointer/keyboard
// activity for IDLE_TIMEOUT_MS is signed out (checked every IDLE_CHECK_MS,
// and on page load).
export const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
export const IDLE_CHECK_MS = 30 * 1000;
export const LOGOUT_WAIT_MS = 3000;

let idleTimer = null;

// leave sends this tab to the sign-in page, optionally leaving a one-shot
// message for it to show. "/login" is always the sign-in page (no loop).
export function leave(reason) {
  if (reason) {
    try { sessionStorage.setItem('login_message', reason); } catch { /* ignore */ }
  }
  location.replace('/login');
}

function clearSessionDom() {
  // Rendered reviewer data must not survive the session in the DOM.
  for (const tbody of document.querySelectorAll('table tbody')) tbody.textContent = '';
  for (const dlg of document.querySelectorAll('dialog')) dlg.close();
  removeDynamicDialogs(); // one of them can hold a new token
  for (const id of ['ticket-chat-messages', 'resolve-dispute-details', 'resolve-ticket-details', 'account-page', 'service-page', 'kyc-panel-details', 'kyc-panel-docs', 'reviewer-identity', 'overview-grid', 'job-detail-body', 'job-detail-history', 'job-detail-target']) {
    const node = document.getElementById(id);
    if (node) node.textContent = '';
  }
  for (const input of document.querySelectorAll('input[type="text"], input[type="password"], textarea')) input.value = '';
  for (const b of document.querySelectorAll('.pill')) b.textContent = '0';
  const chatCard = document.getElementById('ticket-chat-card');
  if (chatCard) chatCard.hidden = true;

  freeDocuments();

  // Overlays and notices.
  for (const id of ['kyc-panel', 'cod-banner', 'token-expiry-banner']) {
    const node = document.getElementById(id);
    if (node) node.hidden = true;
  }
  const codText = document.getElementById('cod-banner-text');
  if (codText) codText.textContent = '';

  const appView = document.getElementById('app-view');
  if (appView) appView.hidden = true;
}

function sendLogout(token, keepGate) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['X-Reviewer-Token'] = token;
  const body = JSON.stringify(keepGate ? { keep_gate: true } : {});
  try {
    return Promise.resolve(fetch('/api/logout', {
      method: 'POST',
      headers,
      body,
      keepalive: true,
    }));
  } catch (err) {
    return Promise.reject(err);
  }
}

function waitForLogout(req, waitMs) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), waitMs);
    req.then(
      (res) => finish(Boolean(res && res.ok)),
      () => finish(false),
    );
  });
}

// logout ends the session from any path (Sign out, a 401, idle timeout):
// the token is read before sessionStorage is cleared, all in-memory and DOM
// reviewer data go immediately, /api/logout is called with keepalive, and the
// tab leaves for /login. Only the Sign out button waits (up to LOGOUT_WAIT_MS)
// to confirm the server ended the session.
export function logout(message, { keepGate = true, wait = false, waitMs = LOGOUT_WAIT_MS } = {}) {
  let token = '';
  try { token = sessionStorage.getItem(tokenKey) || ''; } catch { /* ignore */ }
  if (state.sessionEnded && !token) return;
  try { sessionStorage.clear(); } catch { /* ignore */ }
  stopIdleWatch();
  resetSessionState();
  state.sessionEnded = true;
  clearSessionDom();
  const req = (token || !keepGate) ? sendLogout(token, keepGate) : null;
  if (wait && req) {
    return waitForLogout(req, waitMs).then((confirmed) => {
      leave(confirmed ? message : (message || t('session.notEnded')));
    });
  }
  if (req) req.catch(() => { /* leaving either way */ });
  leave(message);
}

export function markActivity() {
  if (sessionStorage.getItem(tokenKey)) {
    sessionStorage.setItem(lastActivityKey, String(Date.now()));
  }
}

// checkIdle signs out when the last recorded activity is older than
// IDLE_TIMEOUT_MS. Returns true if it did.
export function checkIdle(now = Date.now()) {
  if (!sessionStorage.getItem(tokenKey)) return false;
  const last = Number(sessionStorage.getItem(lastActivityKey)) || 0;
  if (now - last < IDLE_TIMEOUT_MS) return false;
  logout(t('session.idle', { minutes: IDLE_TIMEOUT_MS / (60 * 1000) }), { keepGate: true });
  return true;
}

export function startIdleWatch() {
  stopIdleWatch();
  idleTimer = setInterval(checkIdle, IDLE_CHECK_MS);
}

export function stopIdleWatch() {
  if (idleTimer) {
    clearInterval(idleTimer);
    idleTimer = null;
  }
}

// wireActivityListeners registers the passive activity listeners once.
export function wireActivityListeners() {
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
    window.addEventListener(type, markActivity, { passive: true });
  }
}

export function currentReviewer() {
  return state.currentReviewer;
}
