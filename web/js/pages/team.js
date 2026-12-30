// Console team (admins only, saas-core ADR-0033 and ADMIN_API § 14): who may
// use the console, with which role, their authenticator app state, and until
// when their token works.
//
// An admin is made, renewed and registered on the server only: no choice here
// gives that level, and the services refuse it.
//
// A new token, app key and QR are shown once, in a dialog that is removed from
// the page when registration finishes, the dialog closes, or the session ends.
// They are never logged, stored or put in a toast.

import { api, isUnauthorized, readError } from '../core/api.js';
import { badge, el, entity, hide, idTag, show } from '../core/dom.js';
import { formatDate, formatDateTime } from '../core/format.js';
import { setStaff, staffName } from '../core/staff.js';
import { addTranslations, t } from '../core/i18n.js';
import { isMe, roleName } from '../core/roles.js';
import { tableController } from '../core/ui/table.js';
import { confirmWithReason } from '../core/ui/dialog.js';
import { toast } from '../core/ui/toast.js';
import { customRoles, loadRoles } from './roles.js';

const LEVELS = ['support', 'manager'];
const COLUMNS = 7;
const CODE_LENGTH = 6;
const PNG_DATA_URL = 'data:image/png;base64,';
const APP_STATES = ['none', 'waiting', 'registered'];

addTranslations('team', {
  ar: {
    title: 'فريق الكونسول',
    intro: 'كل واحد بيدخل بكود تطبيق المصادقة والتوكن بتاعه (بيشتغل 90 يوم). التوكن الجديد بيطلع معاه QR جديد، فالموظف هيعمل سكان من تاني. أي تغيير هنا بيتنفذ فوراً وبيتسجل باسمك.',
    refresh: 'تحديث',
    add: 'إضافة موظف',
    empty: 'لسه مفيش حد في الفريق.',
    loading: 'جارٍ التحميل…',
    loadFailed: 'الفريق ما اتحملش',
    you: 'أنت',
    noDate: 'هيتحسب من أول دخول',
    neverSignedIn: 'لسه مادخلش',
    stoppedAt: 'اتوقف {date}',
    stoppedBy: 'اتوقف {date}، وقفه {by}',
    addedBy: 'ضافه {by}',
    col: { member: 'الموظف', role: 'الرول', access: 'الدخول', expires: 'التوكن بينتهي', lastSignIn: 'آخر دخول', added: 'اتضاف', action: 'إجراء' },
    access: { active: 'شغال', expired: 'التوكن انتهى', unregistered: 'مستني التسجيل', stopped: 'موقوف' },
    app: { registered: 'التطبيق متسجل', waiting: 'مستني كود التطبيق', none: 'مفيش تطبيق متسجل، محتاج توكن جديد' },
    action: { register: 'تسجيل', role: 'تغيير الرول', renew: 'توكن جديد', restore: 'رجوع بتوكن جديد', stop: 'إيقاف' },
    field: {
      id: 'معرف الموظف',
      idHint: 'من 3 إلى 40: حروف إنجليزي صغيرة وأرقام و - و _. مش بيتغير بعد كدا.',
      name: 'الاسم',
      role: 'الرول',
      reason: 'السبب',
      reasonPlaceholder: 'السبب هيتسجل باسمك',
    },
    serverOnly: 'الأدمن بيتعمل من السيرفر نفسه بس، مش من الكونسول.',
    cancel: 'إلغاء',
    addDialog: { title: 'إضافة موظف', submit: 'إضافة' },
    roleDialog: { title: 'تغيير رول {name}', submit: 'تغيير' },
    stopDialog: { title: 'إيقاف {name}', description: 'مش هيقدر يدخل الكونسول من دلوقتي، وأي محادثة مفتوحة معاه هتتقفل. تقدر ترجعه بعدين بتوكن جديد.', submit: 'إيقاف' },
    renewDialog: { title: 'توكن جديد لـ {name}', description: 'التوكن القديم هيقف فوراً، والجديد هيظهر مرة واحدة مع QR جديد، فالموظف هيعمل سكان من تاني.', submit: 'طلع توكن جديد' },
    token: {
      title: 'تجهيز دخول {name}',
      once: 'التوكن والـ QR مش هيظهروا تاني. ابعت التوكن وصورة الـ QR في مكانين مختلفين، وامسح الصورة بعد ما تسجل التطبيق.',
      step1: 'ابعت التوكن للموظف',
      step2: 'ابعت صورة الـ QR عشان يعملها سكان في تطبيق المصادقة',
      step3: 'اكتب الكود اللي هيبعته من التطبيق',
      qrAlt: 'كود QR لتطبيق المصادقة بتاع {name}',
      manualKey: 'لو مش عارف يعمل سكان للصورة، يكتب المفتاح ده بإيده:',
      copy: 'نسخ التوكن',
      copyKey: 'نسخ المفتاح',
      copyQr: 'نسخ الصورة',
      copied: 'اتنسخ',
      copyFailed: 'ما اتنسخش، حدده وانسخه بإيدك.',
      copyQrFailed: 'ما اتنسختش. احفظ الصورة بكليك يمين عليها.',
      codeLabel: 'كود التطبيق (6 أرقام)',
      codeNote: 'الموظف عنده حوالي دقيقة من أول ما الكود يظهر في التطبيق.',
      codeRequired: 'اكتب الـ 6 أرقام اللي ظاهرين في التطبيق.',
      register: 'تسجيل',
      done: 'حفظته، اقفل',
    },
    registerDialog: {
      title: 'تسجيل تطبيق {name}',
      lostQr: 'لو صورة الـ QR ضاعت منه، اعمل «توكن جديد» عشان يطلع QR جديد.',
    },
    done: { role: 'الرول اتغير.', stop: 'اتوقف.', register: 'التطبيق اتسجل. الموظف يقدر يدخل دلوقتي.' },
    failed: 'ما اتنفذش',
    error: {
      invalid_reason: 'السبب مطلوب (لحد 1000 حرف).',
      invalid_id: 'المعرف لازم يكون من 3 إلى 40: حروف إنجليزي صغيرة وأرقام و - و _.',
      invalid_name: 'الاسم مطلوب (لحد 80 حرف).',
      invalid_role: 'اختار رول.',
      admin_server_only: 'الأدمن بيتعمل ويتجدد من السيرفر بس.',
      role_not_found: 'الرول ده اتحذف. حدّث الصفحة.',
      id_taken: 'المعرف ده مستخدم قبل كدا.',
      same_level: 'الرول ده معاه أصلاً.',
      not_found: 'الموظف ده مش موجود.',
      own_account: 'مينفعش توقف نفسك أو تغير الرول بتاعك. أدمن تاني يقدر.',
      already_stopped: 'هو موقوف أصلاً.',
      last_admin: 'لازم يفضل أدمن واحد شغال على الأقل.',
      wrong_code: 'الكود غلط أو اتستخدم قبل كده. اطلب من الموظف الكود الجديد وجرّب تاني.',
      nothing_to_register: 'مفيش تطبيق مستني التسجيل للموظف ده. لو الـ QR ضاع طلع توكن جديد.',
      locked: {
        one: 'محاولات كتير غلط. جرّب تاني بعد دقيقة.',
        two: 'محاولات كتير غلط. جرّب تاني بعد دقيقتين.',
        few: 'محاولات كتير غلط. جرّب تاني بعد {n} دقايق.',
        many: 'محاولات كتير غلط. جرّب تاني بعد {n} دقيقة.',
      },
    },
  },
  en: {
    title: 'Console team',
    intro: 'Everyone signs in with their authenticator app code and token (valid for 90 days). A new token comes with a new QR, so the member scans it again. A change here applies at once and is recorded under your name.',
    refresh: 'Refresh',
    add: 'Add a member',
    empty: 'Nobody is on the team yet.',
    loading: 'Loading…',
    loadFailed: 'The team could not be loaded',
    you: 'you',
    noDate: 'Counts from the first sign-in',
    neverSignedIn: 'Not yet',
    stoppedAt: 'Stopped {date}',
    stoppedBy: 'Stopped {date} by {by}',
    addedBy: 'by {by}',
    col: { member: 'Member', role: 'Role', access: 'Access', expires: 'Token expires', lastSignIn: 'Last sign-in', added: 'Added', action: 'Action' },
    access: { active: 'Active', expired: 'Token expired', unregistered: 'Waiting for registration', stopped: 'Stopped' },
    app: { registered: 'App registered', waiting: "Waiting for the app's code", none: 'No app linked, needs a new token' },
    action: { register: 'Register', role: 'Change role', renew: 'New token', restore: 'Restore with a new token', stop: 'Stop' },
    field: {
      id: 'Member ID',
      idHint: '3 to 40 lowercase letters, digits, - or _. It cannot be changed later.',
      name: 'Name',
      role: 'Role',
      reason: 'Reason',
      reasonPlaceholder: 'The reason is recorded under your name',
    },
    serverOnly: 'An admin is made on the server itself only, never from the console.',
    cancel: 'Cancel',
    addDialog: { title: 'Add a member', submit: 'Add' },
    roleDialog: { title: 'Change the role of {name}', submit: 'Change' },
    stopDialog: { title: 'Stop {name}', description: 'They lose access to the console now and their open chats close. You can bring them back later with a new token.', submit: 'Stop' },
    renewDialog: { title: 'New token for {name}', description: 'The old token stops working at once. The new one is shown only once with a new QR, so the member scans it again.', submit: 'Create a new token' },
    token: {
      title: 'Set up sign-in for {name}',
      once: 'This token and QR will not be shown again. Send the token and the QR picture in two separate places, and delete the picture after registration.',
      step1: 'Send the token to the member',
      step2: 'Send the QR picture for them to scan in the authenticator app',
      step3: 'Enter the code they send back',
      qrAlt: 'Authenticator QR code for {name}',
      manualKey: 'If they cannot scan the picture, they can type this key by hand:',
      copy: 'Copy token',
      copyKey: 'Copy key',
      copyQr: 'Copy picture',
      copied: 'Copied',
      copyFailed: 'Could not copy. Select it and copy it by hand.',
      copyQrFailed: 'Could not copy. Right-click the picture to save it.',
      codeLabel: 'App code (6 digits)',
      codeNote: 'The member has about a minute from when the app shows the code.',
      codeRequired: 'Enter the 6 digits shown in the app.',
      register: 'Register',
      done: 'I saved it, close',
    },
    registerDialog: {
      title: 'Register app for {name}',
      lostQr: 'If they lost the QR picture, use "New token" to create a new one.',
    },
    done: { role: 'The role was changed.', stop: 'Stopped.', register: 'App registered. The member can sign in now.' },
    failed: 'It was not done',
    error: {
      invalid_reason: 'A reason is required (up to 1000 characters).',
      invalid_id: 'The ID must be 3 to 40 lowercase letters, digits, - or _.',
      invalid_name: 'A name is required (up to 80 characters).',
      invalid_role: 'Choose a role.',
      admin_server_only: 'An admin is made and renewed on the server only.',
      role_not_found: 'This role was deleted. Refresh the page.',
      id_taken: 'This ID is already used.',
      same_level: 'They already have this role.',
      not_found: 'This member does not exist.',
      own_account: 'You cannot stop yourself or change your own role. Another admin can.',
      already_stopped: 'They are already stopped.',
      last_admin: 'At least one working admin must remain.',
      wrong_code: 'Wrong or already used code. Ask the member for the next code and try again.',
      nothing_to_register: 'There is no app waiting to be registered for this member. Issue a new token if the QR was lost.',
      locked: {
        one: 'Too many wrong tries. Try again in a minute.',
        two: 'Too many wrong tries. Try again in 2 minutes.',
        few: 'Too many wrong tries. Try again in {n} minutes.',
        many: 'Too many wrong tries. Try again in {n} minutes.',
      },
    },
  },
});

const ERROR_CODES = ['invalid_reason', 'invalid_id', 'invalid_name', 'invalid_role', 'admin_server_only', 'role_not_found', 'id_taken', 'same_level', 'not_found', 'own_account', 'already_stopped', 'last_admin', 'wrong_code', 'nothing_to_register'];

const plural = (n) => (n <= 1 ? 'one' : n === 2 ? 'two' : n <= 10 ? 'few' : 'many');

function digits(text) {
  return String(text || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, '');
}

const cleanKey = (raw) => String(raw || '').replace(/\s+/g, '');
const formatKey = (raw) => cleanKey(raw).replace(/(.{4})(?=.)/g, '$1 ');

function teamError(res) {
  const texts = Object.fromEntries(ERROR_CODES.map((code) => [code, t(`team.error.${code}`)]));
  return readError(res, t('team.failed'), texts);
}

async function registerError(res) {
  let body = {};
  try { body = await res.json(); } catch { /* not JSON */ }
  const code = body.code || '';
  if (code === 'locked') {
    const n = Math.max(1, Math.ceil((body.retry_after || 60) / 60));
    return { code, message: t(`team.error.locked.${plural(n)}`, { n }) };
  }
  if (ERROR_CODES.includes(code)) return { code, message: t(`team.error.${code}`) };
  return { code, message: body.message || body.error || `${t('team.failed')} (HTTP ${res.status})` };
}

export async function loadTeam() {
  loadRoles();
  const error = document.getElementById('team-error');
  const table = tableController({ tbody: document.querySelector('#team-table tbody') });
  table.loadingRow(COLUMNS, t('team.loading'));
  try {
    const res = await api('/api/team');
    if (!res.ok) throw new Error(await readError(res, t('team.loadFailed')));
    const data = await res.json();
    const team = Array.isArray(data.team) ? data.team : [];
    setStaff(team);
    table.renderRows({
      rows: team,
      colCount: COLUMNS,
      emptyText: t('team.empty'),
      renderRow: memberRow,
    });
    hide(error);
  } catch (e) {
    if (isUnauthorized(e)) return;
    table.clear();
    error.textContent = e.message;
    show(error);
  }
}

const nameOf = (m) => m.name || m.id;

const ACCESS_BADGE = { active: 'badge-active', expired: 'badge-pending', unregistered: 'badge-pending', stopped: 'badge-suspended' };

function memberRow(m) {
  const tr = document.createElement('tr');
  const cell = (...nodes) => {
    const td = document.createElement('td');
    for (const n of nodes) td.appendChild(n);
    tr.appendChild(td);
  };
  const mine = isMe(m.id);

  const who = [entity(mine ? `${nameOf(m)} (${t('team.you')})` : nameOf(m), idTag(m.id))];
  cell(...who);
  cell(el('span', '', roleName(m.role, m.role_name)));

  const access = ACCESS_BADGE[m.access] ? m.access : 'stopped';
  const accessNodes = [badge(ACCESS_BADGE[access], t(`team.access.${access}`))];
  if (access === 'stopped') {
    if (m.stopped_at) {
      const text = m.stopped_by ? 'team.stoppedBy' : 'team.stoppedAt';
      accessNodes.push(el('div', 'muted small', t(text, { date: formatDate(m.stopped_at), by: staffName(m.stopped_by) })));
    }
  } else {
    const app = APP_STATES.includes(m.app) ? m.app : 'none';
    accessNodes.push(el('div', 'muted small', t(`team.app.${app}`)));
  }
  cell(...accessNodes);

  if (access === 'stopped') cell(el('span', 'muted', '—'));
  else cell(el('span', m.token_expires_at ? '' : 'muted small', m.token_expires_at ? formatDate(m.token_expires_at) : t('team.noDate')));

  cell(m.last_sign_in_at
    ? el('span', 'nowrap', formatDateTime(m.last_sign_in_at))
    : el('span', 'muted small', t('team.neverSignedIn')));

  const added = [el('span', '', formatDate(m.created_at))];
  if (m.created_by) added.push(el('div', 'muted small', t('team.addedBy', { by: staffName(m.created_by) })));
  cell(...added);

  const actions = el('div', 'row-actions');
  const action = (key, className, onClick) => {
    const btn = el('button', `btn-sm ${className}`.trim(), t(`team.action.${key}`));
    btn.type = 'button';
    btn.addEventListener('click', onClick);
    actions.appendChild(btn);
  };
  // Admins are added, renewed and registered on the server only.
  if (m.role !== 'admin') {
    if (access !== 'stopped' && m.app === 'waiting') action('register', '', () => openRegisterDialog(m));
    action(access === 'stopped' ? 'restore' : 'renew', 'secondary', () => openRenewDialog(m));
  }
  // The server refuses both on one's own account.
  if (!mine) {
    action('role', 'secondary', () => openRoleDialog(m));
    if (access !== 'stopped') action('stop', 'danger', () => openStopDialog(m));
  }
  cell(actions);
  return tr;
}

async function send(path, body) {
  const res = await api(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await teamError(res));
  return res.json();
}

const memberPath = (m, action) => `/api/team/${encodeURIComponent(m.id)}/${action}`;

// Dialog fields: a labelled control inside the extra block of confirmWithReason.
function field(id, labelText, control, hint) {
  const wrap = el('div', 'field-group');
  const label = el('label', '', labelText);
  label.setAttribute('for', id);
  control.id = id;
  wrap.appendChild(label);
  wrap.appendChild(control);
  if (hint) wrap.appendChild(el('p', 'muted small', hint));
  return { wrap, control };
}

function textInput(maxLength, ltr) {
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = maxLength;
  input.autocomplete = 'off';
  if (ltr) input.dir = 'ltr';
  return input;
}

// rolePicker offers the two levels and the custom roles. value() is what the
// service takes.
function rolePicker(id, member) {
  const select = document.createElement('select');
  const option = (value, text) => {
    const node = el('option', '', text);
    node.value = value;
    select.appendChild(node);
  };
  for (const level of LEVELS) option(level, roleName(level));
  for (const role of customRoles()) option(`custom:${role.id}`, role.name);
  if (member?.role === 'custom') select.value = `custom:${member.custom_role_id}`;
  else select.value = LEVELS.includes(member?.role) ? member.role : 'support';
  const { wrap } = field(id, t('team.field.role'), select, t('team.serverOnly'));
  return {
    wrap,
    value: () => (select.value.startsWith('custom:')
      ? { role: 'custom', custom_role_id: select.value.slice('custom:'.length) }
      : { role: select.value }),
  };
}

function teamDialog(options) {
  return confirmWithReason({
    reasonLabel: t('team.field.reason'),
    reasonPlaceholder: t('team.field.reasonPlaceholder'),
    requiredText: t('team.error.invalid_reason'),
    cancelLabel: t('team.cancel'),
    ...options,
  });
}

export function openAddDialog() {
  const id = field('team-add-id', t('team.field.id'), textInput(40, true), t('team.field.idHint'));
  const name = field('team-add-name', t('team.field.name'), textInput(80));
  const role = rolePicker('team-add-role');

  const extra = el('div');
  for (const node of [id.wrap, name.wrap, role.wrap]) extra.appendChild(node);
  return teamDialog({
    id: 'team-add-dialog',
    title: t('team.addDialog.title'),
    submitLabel: t('team.addDialog.submit'),
    extra,
    onConfirm: async ({ reason }) => {
      const data = await send('/api/team', {
        id: id.control.value.trim(),
        name: name.control.value.trim(),
        ...role.value(),
        reason,
      });
      showToken(data);
      loadTeam();
    },
  });
}

export function openRoleDialog(member) {
  const role = rolePicker('team-role-select', member);
  return teamDialog({
    id: 'team-role-dialog',
    title: t('team.roleDialog.title', { name: nameOf(member) }),
    submitLabel: t('team.roleDialog.submit'),
    extra: role.wrap,
    onConfirm: async ({ reason }) => {
      await send(memberPath(member, 'role'), { ...role.value(), reason });
      toast(t('team.done.role'), 'ok');
      loadTeam();
    },
  });
}

export function openStopDialog(member) {
  return teamDialog({
    id: 'team-stop-dialog',
    title: t('team.stopDialog.title', { name: nameOf(member) }),
    description: t('team.stopDialog.description'),
    submitLabel: t('team.stopDialog.submit'),
    danger: true,
    onConfirm: async ({ reason }) => {
      await send(memberPath(member, 'stop'), { reason });
      toast(t('team.done.stop'), 'ok');
      loadTeam();
    },
  });
}

export function openRenewDialog(member) {
  return teamDialog({
    id: 'team-renew-dialog',
    title: t('team.renewDialog.title', { name: nameOf(member) }),
    description: t('team.renewDialog.description'),
    submitLabel: t('team.renewDialog.submit'),
    onConfirm: async ({ reason }) => {
      const data = await send(memberPath(member, 'token'), { reason });
      showToken(data);
      loadTeam();
    },
  });
}

function pngBlob(dataUrl) {
  const raw = atob(dataUrl.slice(PNG_DATA_URL.length));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Blob([bytes], { type: 'image/png' });
}

function copyButton(labelKey, write, statusEl, failKey = 'team.token.copyFailed') {
  const btn = el('button', 'secondary', t(labelKey));
  btn.type = 'button';
  btn.addEventListener('click', async () => {
    try {
      await (typeof write === 'function' ? write() : navigator.clipboard.writeText(write));
      statusEl.textContent = t('team.token.copied');
    } catch {
      statusEl.textContent = t(failKey);
    }
  });
  return btn;
}

// registerCodeBlock builds the 6-digit code input + Register button shared by
// the post-create/renew setup dialog and the row's Register dialog.
function registerCodeBlock(member, idPrefix, onRegistered) {
  const wrap = el('div', 'field-group');
  wrap.appendChild(el('p', 'muted small', t('team.token.codeNote')));
  const label = el('label', '', t('team.token.codeLabel'));
  label.setAttribute('for', `${idPrefix}-code`);
  wrap.appendChild(label);

  const row = el('div', 'token-code-row');
  const input = textInput(7, true);
  input.id = `${idPrefix}-code`;
  input.className = 'token-code-input';
  input.setAttribute('inputmode', 'numeric');
  const submit = el('button', '', t('team.token.register'));
  submit.id = `${idPrefix}-register`;
  submit.type = 'button';
  row.append(input, submit);
  wrap.appendChild(row);

  const error = el('p', 'error');
  error.id = `${idPrefix}-error`;
  error.setAttribute('role', 'alert');
  error.hidden = true;
  wrap.appendChild(error);

  let busy = false;
  const run = async () => {
    if (busy) return;
    const code = digits(input.value);
    if (code.length !== CODE_LENGTH) {
      error.textContent = t('team.token.codeRequired');
      show(error);
      input.focus();
      return;
    }
    busy = true;
    submit.disabled = true;
    hide(error);
    try {
      const res = await api(memberPath(member, 'register'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      if (!res.ok) {
        const refusal = await registerError(res);
        error.textContent = refusal.message;
        show(error);
        if (refusal.code === 'wrong_code') {
          input.value = '';
          input.focus();
        } else if (refusal.code === 'locked') {
          input.value = '';
        }
        return;
      }
      onRegistered();
      toast(t('team.done.register'), 'ok');
      loadTeam();
    } catch (e) {
      if (isUnauthorized(e)) return;
      error.textContent = e && e.message ? e.message : t('team.failed');
      show(error);
    } finally {
      busy = false;
      submit.disabled = false;
    }
  };

  submit.addEventListener('click', run);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault?.();
      run();
    }
  });
  return { wrap, input };
}

// showToken shows a new token, QR and manual key once, with step 3 to register
// the member's authenticator app right away. Closing or registering removes
// everything from the DOM.
export function showToken({ member, token, app_key: appKey, app_qr: appQr }) {
  const old = document.getElementById('team-token-dialog');
  if (old) {
    old.close();
    old.remove();
  }
  const dlg = el('dialog');
  dlg.id = 'team-token-dialog';
  dlg.setAttribute('data-dynamic', 'true');
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    dlg.textContent = '';
    if (dlg.open) dlg.close();
    dlg.remove();
  };
  dlg.addEventListener('close', cleanup);

  dlg.appendChild(el('h2', '', t('team.token.title', { name: nameOf(member) })));
  dlg.appendChild(el('p', 'warning-callout', t('team.token.once')));

  const steps = el('ol', 'token-steps');

  // Step 1: token
  const step1 = el('li', 'token-step');
  step1.appendChild(el('div', 'token-step-head', t('team.token.step1')));
  const tokenStatus = el('p', 'muted small');
  tokenStatus.setAttribute('role', 'status');
  const tokenRow = el('div', 'token-row');
  const code = el('code', 'token-box', token);
  code.dir = 'ltr';
  tokenRow.append(code, copyButton('team.token.copy', token, tokenStatus));
  step1.append(tokenRow, tokenStatus);
  steps.appendChild(step1);

  // Step 2: QR and manual key
  const step2 = el('li', 'token-step');
  step2.appendChild(el('div', 'token-step-head', t('team.token.step2')));
  const qrWrap = el('div', 'token-qr-wrap');
  if (typeof appQr === 'string' && appQr.startsWith(PNG_DATA_URL)) {
    const qrCol = el('div', 'token-qr-col');
    const img = el('img', 'token-qr');
    img.src = appQr;
    img.alt = t('team.token.qrAlt', { name: nameOf(member) });
    const qrStatus = el('p', 'muted small');
    qrStatus.setAttribute('role', 'status');
    qrCol.append(
      img,
      copyButton(
        'team.token.copyQr',
        () => navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob(appQr) })]),
        qrStatus,
        'team.token.copyQrFailed',
      ),
      qrStatus,
    );
    qrWrap.appendChild(qrCol);
  }
  if (appKey) {
    const keyWrap = el('div', 'token-key-wrap');
    keyWrap.appendChild(el('p', 'muted small', t('team.token.manualKey')));
    const keyStatus = el('p', 'muted small');
    keyStatus.setAttribute('role', 'status');
    const keyRow = el('div', 'token-row');
    const keyBox = el('code', 'token-box', formatKey(appKey));
    keyBox.dir = 'ltr';
    keyRow.append(keyBox, copyButton('team.token.copyKey', cleanKey(appKey), keyStatus));
    keyWrap.append(keyRow, keyStatus);
    qrWrap.appendChild(keyWrap);
  }
  step2.appendChild(qrWrap);
  steps.appendChild(step2);

  // Step 3: register the app code
  const step3 = el('li', 'token-step');
  step3.appendChild(el('div', 'token-step-head', t('team.token.step3')));
  step3.appendChild(registerCodeBlock(member, 'team-token', cleanup).wrap);
  steps.appendChild(step3);

  dlg.appendChild(steps);

  const menu = document.createElement('menu');
  const done = el('button', 'secondary', t('team.token.done'));
  done.id = 'team-token-done';
  done.type = 'button';
  done.addEventListener('click', cleanup);
  menu.appendChild(done);
  dlg.appendChild(menu);
  // Escape must not throw away a token that nobody copied. Chromium only
  // honours cancel preventDefault once, so stop Escape on keydown too, and
  // closedby covers a click on the text, after which the dialog gets no keys.
  dlg.setAttribute('closedby', 'none');
  dlg.addEventListener('cancel', (e) => e.preventDefault());
  dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.preventDefault(); });

  document.body.appendChild(dlg);
  dlg.showModal();
}

// openRegisterDialog opens the small code-only dialog for a member whose app
// is waiting to be registered.
export function openRegisterDialog(member) {
  const old = document.getElementById('team-register-dialog');
  if (old) {
    old.close();
    old.remove();
  }
  const dlg = el('dialog');
  dlg.id = 'team-register-dialog';
  dlg.setAttribute('data-dynamic', 'true');
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    dlg.textContent = '';
    if (dlg.open) dlg.close();
    dlg.remove();
  };
  dlg.addEventListener('close', cleanup);

  dlg.appendChild(el('h2', '', t('team.registerDialog.title', { name: nameOf(member) })));
  const block = registerCodeBlock(member, 'team-register', cleanup);
  dlg.appendChild(block.wrap);
  dlg.appendChild(el('p', 'muted small token-register-note', t('team.registerDialog.lostQr')));

  const menu = document.createElement('menu');
  const cancel = el('button', 'secondary', t('team.cancel'));
  cancel.type = 'button';
  cancel.addEventListener('click', cleanup);
  menu.appendChild(cancel);
  dlg.appendChild(menu);

  document.body.appendChild(dlg);
  dlg.showModal();
  block.input.focus();
  return dlg;
}

export function wire() {
  const refresh = document.getElementById('refresh-team-btn');
  if (refresh) refresh.addEventListener('click', loadTeam);
  const add = document.getElementById('team-add-btn');
  if (add) add.addEventListener('click', openAddDialog);
}
