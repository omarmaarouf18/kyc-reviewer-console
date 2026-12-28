// Console team (admins only, saas-core ADR-0033 and ADMIN_API § 14): who may
// use the console, with which role, and until when their token works.
//
// An admin is made on the server only: no choice here gives that level, and
// the services refuse it.
//
// A new token is shown once, in a dialog that is removed from the page when it
// closes. It is never logged, stored or put in a toast.

import { api, isUnauthorized, readError, tokenKey } from '../core/api.js';
import { badge, el, entity, hide, idTag, show } from '../core/dom.js';
import { formatDate } from '../core/format.js';
import { setStaff, staffName } from '../core/staff.js';
import { addTranslations, t } from '../core/i18n.js';
import { isMe, roleName } from '../core/roles.js';
import { tableController } from '../core/ui/table.js';
import { confirmWithReason } from '../core/ui/dialog.js';
import { toast } from '../core/ui/toast.js';
import { customRoles, loadRoles } from './roles.js';

const LEVELS = ['support', 'manager'];
const COLUMNS = 6;

addTranslations('team', {
  ar: {
    title: 'فريق الكونسول',
    intro: 'كل واحد بيدخل برمز خاص بيه بيشتغل 90 يوم. أي تغيير هنا بيتنفذ فوراً وبيتسجل باسمك.',
    refresh: 'تحديث',
    add: 'إضافة موظف',
    empty: 'لسه مفيش حد في الفريق.',
    loading: 'جارٍ التحميل…',
    loadFailed: 'الفريق ما اتحملش',
    you: 'أنت',
    noDate: 'هيتحسب من أول دخول',
    stoppedAt: 'اتوقف {date}',
    stoppedBy: 'اتوقف {date}، وقفه {by}',
    addedBy: 'ضافه {by}',
    col: { member: 'الموظف', role: 'الرول', access: 'الدخول', expires: 'الرمز بينتهي', added: 'اتضاف', action: 'إجراء' },
    access: { active: 'شغال', expired: 'الرمز انتهى', stopped: 'موقوف' },
    action: { role: 'تغيير الرول', renew: 'رمز جديد', restore: 'رجوع برمز جديد', stop: 'إيقاف' },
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
    stopDialog: { title: 'إيقاف {name}', description: 'مش هيقدر يدخل الكونسول من دلوقتي، وأي محادثة مفتوحة معاه هتتقفل. تقدر ترجعه بعدين برمز جديد.', submit: 'إيقاف' },
    renewDialog: { title: 'رمز جديد لـ {name}', description: 'الرمز القديم هيقف فوراً، والجديد هيظهر مرة واحدة بس.', submit: 'طلع رمز جديد' },
    renewOwn: 'الكونسول هيكمل بالرمز الجديد في الصفحة دي. احفظه عشان الدخول الجاي.',
    token: {
      title: 'رمز الدخول بتاع {name}',
      once: 'الرمز ده مش هيظهر تاني. انسخه وابعته لصاحبه في مكان خاص.',
      copy: 'نسخ الرمز',
      copied: 'اتنسخ',
      copyFailed: 'ما اتنسخش، حدده وانسخه بإيدك.',
      done: 'حفظته، اقفل',
    },
    done: { role: 'الرول اتغير.', stop: 'اتوقف.' },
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
    },
  },
  en: {
    title: 'Console team',
    intro: 'Everyone signs in with their own token, which works for 90 days. A change here applies at once and is recorded under your name.',
    refresh: 'Refresh',
    add: 'Add a member',
    empty: 'Nobody is on the team yet.',
    loading: 'Loading…',
    loadFailed: 'The team could not be loaded',
    you: 'you',
    noDate: 'Counts from the first sign-in',
    stoppedAt: 'Stopped {date}',
    stoppedBy: 'Stopped {date} by {by}',
    addedBy: 'by {by}',
    col: { member: 'Member', role: 'Role', access: 'Access', expires: 'Token expires', added: 'Added', action: 'Action' },
    access: { active: 'Active', expired: 'Token expired', stopped: 'Stopped' },
    action: { role: 'Change role', renew: 'New token', restore: 'Restore with a new token', stop: 'Stop' },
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
    renewDialog: { title: 'New token for {name}', description: 'The old token stops working at once. The new one is shown only once.', submit: 'Create a new token' },
    renewOwn: 'This page carries on with the new token. Keep it for your next sign-in.',
    token: {
      title: 'Token of {name}',
      once: 'This token will not be shown again. Copy it and send it to its owner privately.',
      copy: 'Copy token',
      copied: 'Copied',
      copyFailed: 'Could not copy. Select it and copy it by hand.',
      done: 'I saved it, close',
    },
    done: { role: 'The role was changed.', stop: 'Stopped.' },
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
    },
  },
});

const ERROR_CODES = ['invalid_reason', 'invalid_id', 'invalid_name', 'invalid_role', 'admin_server_only', 'role_not_found', 'id_taken', 'same_level', 'not_found', 'own_account', 'already_stopped', 'last_admin'];

function teamError(res) {
  const texts = Object.fromEntries(ERROR_CODES.map((code) => [code, t(`team.error.${code}`)]));
  return readError(res, t('team.failed'), texts);
}

// onOwnTokenRenewed is set by main.js: it reads the new expiry date.
let onOwnTokenRenewed = () => {};
export function setOwnTokenRenewed(fn) { onOwnTokenRenewed = fn; }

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

const ACCESS_BADGE = { active: 'badge-active', expired: 'badge-pending', stopped: 'badge-suspended' };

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
  if (access === 'stopped' && m.stopped_at) {
    const text = m.stopped_by ? 'team.stoppedBy' : 'team.stoppedAt';
    accessNodes.push(el('div', 'muted small', t(text, { date: formatDate(m.stopped_at), by: staffName(m.stopped_by) })));
  }
  cell(...accessNodes);

  if (access === 'stopped') cell(el('span', 'muted', '—'));
  else cell(el('span', m.token_expires_at ? '' : 'muted small', m.token_expires_at ? formatDate(m.token_expires_at) : t('team.noDate')));

  const added = [el('span', '', formatDate(m.created_at))];
  if (m.created_by) added.push(el('div', 'muted small', t('team.addedBy', { by: staffName(m.created_by) })));
  cell(...added);

  const actions = el('div', 'row-actions');
  const action = (key, className, onClick) => {
    const btn = el('button', `btn-sm ${className}`, t(`team.action.${key}`));
    btn.type = 'button';
    btn.addEventListener('click', onClick);
    actions.appendChild(btn);
  };
  // Another admin's token is renewed on the server.
  if (mine || m.role !== 'admin') action(access === 'stopped' ? 'restore' : 'renew', 'secondary', () => openRenewDialog(m));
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
      const mine = isMe(member.id);
      if (mine) {
        // The old token is already dead: without this the next call signs out.
        sessionStorage.setItem(tokenKey, data.token);
        onOwnTokenRenewed();
      }
      showToken(data, mine);
      loadTeam();
    },
  });
}

// showToken shows a new token once. Closing the dialog removes it.
export function showToken({ member, token }, mine = false) {
  const old = document.getElementById('team-token-dialog');
  if (old) old.remove();
  const dlg = el('dialog');
  dlg.id = 'team-token-dialog';
  dlg.setAttribute('data-dynamic', 'true');
  dlg.appendChild(el('h2', '', t('team.token.title', { name: nameOf(member) })));
  dlg.appendChild(el('p', 'warning-callout', t('team.token.once')));
  const code = el('code', 'token-box', token);
  code.dir = 'ltr';
  dlg.appendChild(code);
  if (mine) dlg.appendChild(el('p', 'muted small', t('team.renewOwn')));
  const status = el('p', 'muted small');
  status.setAttribute('role', 'status');
  dlg.appendChild(status);

  const menu = document.createElement('menu');
  const copy = el('button', 'secondary', t('team.token.copy'));
  copy.type = 'button';
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(token);
      status.textContent = t('team.token.copied');
    } catch {
      status.textContent = t('team.token.copyFailed');
    }
  });
  const done = el('button', '', t('team.token.done'));
  done.type = 'button';
  done.addEventListener('click', () => { dlg.close(); dlg.remove(); });
  menu.appendChild(copy);
  menu.appendChild(done);
  dlg.appendChild(menu);
  // Escape must not throw away a token that nobody copied.
  dlg.addEventListener('cancel', (e) => e.preventDefault());

  document.body.appendChild(dlg);
  dlg.showModal();
}

export function wire() {
  const refresh = document.getElementById('refresh-team-btn');
  if (refresh) refresh.addEventListener('click', loadTeam);
  const add = document.getElementById('team-add-btn');
  if (add) add.addEventListener('click', openAddDialog);
}
