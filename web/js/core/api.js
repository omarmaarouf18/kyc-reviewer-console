// API client: every console call goes through api().
//
// The reviewer token is held per-tab (sessionStorage) and sent as
// X-Reviewer-Token; the internal service token is injected server-side and
// never visible here (ADR-0021 / ADR-0022).
//
// 401 (invalid/expired token) ends the session; every other failure —
// 503 service unavailable, 502 bad gateway, 429 rate limit — is returned to
// the caller so it can display a retryable message without clearing session
// state. readError() maps response bodies and transport failures to messages.

import { t, addTranslations } from './i18n.js';
import state from './state.js';

addTranslations('api', {
  ar: {
    insufficientRole: 'الخطوة دي محتاجة صلاحية {role} أو أعلى.',
    notInRole: 'الخطوة دي مش في الرول بتاعك.',
    sessionEnded: 'الجلسة انتهت أو التوكن مش صحيح.',
    sessionOver: 'الجلسة انتهت. ادخل تاني.',
    tokenExpired: 'مدة التوكن بتاعك انتهت. اطلب توكن جديد من الأدمن.',
    stopped: 'دخولك للكونسول متوقف. كلم الأدمن.',
    codeRequired: 'التطبيق مربوط بحسابك. ادخل بالكود الأول.',
    appNotRegistered: 'تطبيق المصادقة بتاعك لسه ماتسجلش. كلم الأدمن عشان يسجله.',
    role: { support: 'خدمة العملاء', manager: 'الإدارة', admin: 'الأدمن', custom: 'رول مخصص' },
  },
  en: {
    insufficientRole: 'This action needs the {role} level or higher.',
    notInRole: 'Your role does not include this action.',
    sessionEnded: 'Session expired or invalid token.',
    sessionOver: 'Your session is over. Sign in again.',
    tokenExpired: 'Your token has expired. Ask an admin for a new one.',
    stopped: 'Your access to the console was stopped. Talk to an admin.',
    codeRequired: 'Your account is linked to the app. Sign in with its code first.',
    appNotRegistered: 'Your authenticator app is not registered yet. Ask an admin to register it.',
    role: { support: 'support', manager: 'manager', admin: 'admin', custom: 'custom role' },
  },
});

export const tokenKey = 'session';

export const WS_AUTH_PROTOCOL = 'kyc-console-auth';

export function authHeaders() {
  return { 'X-Reviewer-Token': sessionStorage.getItem(tokenKey) || '' };
}

function guardResponse(res, gen) {
  return new Proxy(res, {
    get(target, prop) {
      const val = Reflect.get(target, prop, target);
      if (prop === 'json' || prop === 'blob' || prop === 'text') {
        return async (...args) => {
          const out = await val.apply(target, args);
          if (state.sessionEnded || state.sessionGen !== gen) throw new ApiError('unauthorized', target);
          return out;
        };
      }
      if (prop === 'clone') return () => guardResponse(val.call(target), gen);
      return typeof val === 'function' ? val.bind(target) : val;
    },
  });
}

export async function api(path, options = {}) {
  const gen = state.sessionGen;
  const res = await fetch(path, {
    ...options,
    headers: { ...options.headers, ...authHeaders() },
  });
  // A response from a session that already ended must not touch the page or
  // overwrite the first logout reason.
  if (state.sessionGen !== gen) {
    throw new ApiError('unauthorized', res);
  }
  // Only genuine 401s force logout.
  if (res.status === 401) {
    // Imported lazily to avoid the api <-> session cycle at module init.
    const { logout } = await import('./session.js');
    const reason = await endedReason(res);
    if (state.sessionGen !== gen) {
      throw new ApiError('unauthorized', res, reason);
    }
    logout(reason || t('api.sessionEnded'), { keepGate: true });
    throw new ApiError('unauthorized', res, reason);
  }
  if (state.sessionEnded) {
    throw new ApiError('unauthorized', res);
  }
  return guardResponse(res, gen);
}

// endedReason names why a token that once worked no longer does, or ''.
async function endedReason(res) {
  try {
    const { code } = await res.json();
    if (code === 'reviewer_token_expired') return t('api.tokenExpired');
    if (code === 'reviewer_stopped') return t('api.stopped');
    if (code === 'session_ended') return t('api.sessionOver');
    if (code === 'code_required') return t('api.codeRequired');
    if (code === 'app_not_registered') return t('api.appNotRegistered');
  } catch { /* not JSON */ }
  return '';
}

export class ApiError extends Error {
  constructor(message, response, reason = '') {
    super(message);
    this.name = 'ApiError';
    this.response = response;
    this.reason = reason;
  }
}

export function isUnauthorized(err) {
  return err instanceof Error && err.message === 'unauthorized';
}

// readError turns a failed Response plus a transport error into a display
// message, honouring the services' {"error", "message", "code"} contract and
// mapping the documented error codes to friendly text.
// texts maps the error codes of one page to its own messages.
export async function readError(res, fallbackPrefix, texts = {}) {
  let generic = `${fallbackPrefix} (HTTP ${res.status})`;
  try {
    const body = await res.json();
    if (body.code === 'insufficient_role') return insufficientRoleText(body.required_role);
    if (Object.hasOwn(texts, body.code)) return texts[body.code];
    const raw = body.message || body.error || generic;
    return mapErrorCode(raw, body.code);
  } catch {
    return generic;
  }
}

const KNOWN_ROLES = new Set(['support', 'manager', 'admin']);

function insufficientRoleText(role) {
  if (state.currentReviewer?.role === 'custom') return t('api.notInRole');
  return t('api.insufficientRole', { role: t(`api.role.${KNOWN_ROLES.has(role) ? role : 'manager'}`) });
}

const ERROR_CODE_TEXT = {
  invalid_reason: 'Reason is required (1-1000 characters).',
  invalid_title: 'Both an English and an Arabic title (max 120 characters) are required.',
  invalid_body: 'Both an English and an Arabic body (max 1000 characters) are required.',
  invalid_deep_link: 'This deep link is not an allowed in-app route.',
  invalid_audience: 'The audience selection is invalid.',
  confirmation_required: 'Confirm the typed audience size, then send again.',
  rate_limit_exceeded: 'Rate limit exceeded (5 sends per hour). Try again later.',
};

function mapErrorCode(message, code) {
  if (code && ERROR_CODE_TEXT[code]) return ERROR_CODE_TEXT[code];
  return message;
}
