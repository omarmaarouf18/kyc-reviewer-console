// Custom roles (saas-core ADR-0033, ADMIN_API § 14), part of the console team
// page: a role for someone who comes in for one task. It starts empty and
// holds only what an admin ticks. Nothing is ticked by itself: a permission
// that is useless without another waits until that one is chosen. The
// permissions that decide or change something big are not offered, and the
// services refuse them.

import { api, isUnauthorized, readError } from '../core/api.js';
import { el, entity, hide, show } from '../core/dom.js';
import { formatDate, joinList } from '../core/format.js';
import { addTranslations, t } from '../core/i18n.js';
import { pagesOf } from '../core/pages.js';
import { permissionHint, permissionName } from '../core/permissions.js';
import { rowActions, tableController, tableRow } from '../core/ui/table.js';
import { confirmWithReason } from '../core/ui/dialog.js';
import { toast } from '../core/ui/toast.js';

addTranslations('roles', {
  ar: {
    title: 'رولز مخصصة',
    intro: 'لحد داخل يعمل مهمة واحدة. الرول بيبدأ فاضي، وصاحبه مش بيشوف غير اللي تختاره.',
    add: 'رول جديد',
    empty: 'لسه مفيش رولز مخصصة.',
    loadFailed: 'الرولز ما اتحملتش',
    col: { name: 'الرول', can: 'بيشوف ويعمل إيه', members: 'معاه', action: 'إجراء' },
    members: '{count} من الفريق',
    nobody: 'محدش',
    added: 'اتعمل {date}',
    edit: 'تعديل',
    delete: 'حذف',
    inUse: 'غيّر رول اللي معاه الأول',
    name: 'اسم الرول',
    namePlaceholder: 'مثلاً: مراجعة صور الخدمات',
    choose: 'اختار المطلوب للمهمة بس',
    needs: 'اختار "{names}" الأول',
    never: 'الإيقاف والقبول والرفض والفلوس والإشعارات والفريق مش بيدخلوا في أي رول مخصص.',
    opens: 'هيفتح الصفحات دي بس: {pages}.',
    opensNone: 'لسه مش هيفتح أي صفحة.',
    noPage: 'الرول ده مش هيفتح أي صفحة. اختار صفحة واحدة على الأقل.',
    addDialog: { title: 'رول مخصص جديد', submit: 'إضافة الرول' },
    editDialog: { title: 'تعديل رول {name}', submit: 'حفظ', members: 'التعديل هيوصل فوراً لكل اللي معاهم الرول: {count}.' },
    deleteDialog: { title: 'حذف رول {name}', submit: 'حذف' },
    done: { add: 'الرول اتضاف.', edit: 'الرول اتعدل.', delete: 'الرول اتحذف.' },
    failed: 'ما اتنفذش',
    error: {
      invalid_name: 'الاسم مطلوب (لحد 60 حرف).',
      invalid_permissions: 'الاختيارات دي مش مسموحة لرول مخصص. حدّث الصفحة وجرب تاني.',
      invalid_reason: 'السبب مطلوب (لحد 1000 حرف).',
      role_not_found: 'الرول ده اتحذف. حدّث الصفحة.',
      name_taken: 'فيه رول تاني بنفس الاسم.',
      role_in_use: 'لسه فيه حد معاه الرول ده. غيّر له الرول الأول.',
    },
  },
  en: {
    title: 'Custom roles',
    intro: 'For someone who comes in for one task. A role starts empty, and its holder sees only what you choose.',
    add: 'New role',
    empty: 'No custom roles yet.',
    loadFailed: 'The roles could not be loaded',
    col: { name: 'Role', can: 'What it sees and does', members: 'Held by', action: 'Action' },
    members: '{count} on the team',
    nobody: 'Nobody',
    added: 'Created {date}',
    edit: 'Edit',
    delete: 'Delete',
    inUse: 'Change the role of its holders first',
    name: 'Role name',
    namePlaceholder: 'For example: service photo review',
    choose: 'Choose only what the task takes',
    needs: 'Choose "{names}" first',
    never: 'Suspending, accepting, rejecting, money, notifications and the team are never part of a custom role.',
    opens: 'Opens only these pages: {pages}.',
    opensNone: 'Opens no page yet.',
    noPage: 'This role opens no page. Choose at least one page.',
    addDialog: { title: 'New custom role', submit: 'Add the role' },
    editDialog: { title: 'Edit the role {name}', submit: 'Save', members: 'The change reaches everyone who holds the role at once: {count}.' },
    deleteDialog: { title: 'Delete the role {name}', submit: 'Delete' },
    done: { add: 'The role was added.', edit: 'The role was changed.', delete: 'The role was deleted.' },
    failed: 'It was not done',
    error: {
      invalid_name: 'A name is required (up to 60 characters).',
      invalid_permissions: 'A custom role cannot have these choices. Refresh the page and try again.',
      invalid_reason: 'A reason is required (up to 1000 characters).',
      role_not_found: 'This role was deleted. Refresh the page.',
      name_taken: 'Another role has this name.',
      role_in_use: 'Someone still holds this role. Give them another one first.',
    },
  },
});

const ERROR_CODES = ['invalid_name', 'invalid_permissions', 'invalid_reason', 'role_not_found', 'name_taken', 'role_in_use'];
const COLUMNS = 4;

let roles = []; // the custom roles, for the role lists of the team page
let offered = []; // the permissions a custom role can have, as { permission, needs }

export const customRoles = () => roles;

// loadRoles fills the panel. A service from before the custom roles answers
// 404, and the panel stays away.
export async function loadRoles() {
  const panel = document.getElementById('roles-panel');
  const error = document.getElementById('roles-error');
  const table = tableController({ tbody: document.querySelector('#roles-table tbody') });
  try {
    const res = await api('/api/roles');
    panel.hidden = res.status === 404;
    if (panel.hidden) {
      roles = [];
      return;
    }
    if (!res.ok) throw new Error(await readError(res, t('roles.loadFailed')));
    const data = await res.json();
    roles = Array.isArray(data.roles) ? data.roles : [];
    offered = (data.permissions || []).filter((p) => !p.critical);
    table.renderRows({ rows: roles, colCount: COLUMNS, emptyText: t('roles.empty'), renderRow: roleRow });
    hide(error);
  } catch (e) {
    if (isUnauthorized(e)) return;
    table.clear();
    error.textContent = e.message;
    show(error);
  }
}

function roleRow(role) {
  const remove = rowActions(
    [t('roles.edit'), 'secondary', () => openRoleEditor(role)],
    [t('roles.delete'), 'danger', () => openDeleteRole(role)],
  );
  if (role.members) {
    const btn = remove.querySelectorAll('button')[1];
    btn.disabled = true;
    btn.title = t('roles.inUse');
  }
  return tableRow(
    entity(role.name, t('roles.added', { date: formatDate(role.created_at) })),
    joinList((role.permissions || []).map(permissionName)),
    role.members ? t('roles.members', { count: role.members }) : el('span', 'muted', t('roles.nobody')),
    remove,
  );
}

async function send(path, body) {
  const res = await api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(await readError(res, t('roles.failed'), Object.fromEntries(ERROR_CODES.map((code) => [code, t(`roles.error.${code}`)]))));
  return res.json();
}

// permissionPicker lists the permissions to tick. One that needs another sits
// under it and waits for it.
function permissionPicker(chosen) {
  const wrap = el('fieldset', 'permission-list');
  wrap.appendChild(el('legend', '', t('roles.choose')));
  const boxes = new Map();
  const preview = el('p', 'info-callout');
  preview.setAttribute('role', 'status');

  const sync = () => {
    for (const { box, needs, hint, permission } of boxes.values()) {
      const missing = needs.filter((need) => !boxes.get(need)?.box.checked);
      box.disabled = missing.length > 0;
      if (box.disabled) box.checked = false;
      hint.textContent = box.disabled ? t('roles.needs', { names: joinList(missing.map(permissionName)) }) : permissionHint(permission);
    }
    const pages = pagesOf(value());
    preview.textContent = pages.length ? t('roles.opens', { pages: joinList(pages.map((page) => t(`nav.${page}`))) }) : t('roles.opensNone');
  };
  const value = () => [...boxes.values()].filter(({ box }) => box.checked).map(({ permission }) => permission);

  for (const { permission, needs = [] } of offered) {
    const row = el('label', needs.length ? 'permission permission-under' : 'permission');
    const box = el('input');
    box.type = 'checkbox';
    box.value = permission;
    box.checked = chosen.includes(permission);
    box.addEventListener('change', sync);
    const text = el('span');
    const hint = el('span', 'muted small');
    text.append(el('strong', '', permissionName(permission)), hint);
    row.append(box, text);
    wrap.appendChild(row);
    boxes.set(permission, { permission, box, needs, hint });
  }
  sync();
  const all = el('div');
  all.append(wrap, preview, el('p', 'muted small', t('roles.never')));
  return { wrap: all, value };
}

function roleDialog(options) {
  return confirmWithReason({
    reasonLabel: t('team.field.reason'),
    reasonPlaceholder: t('team.field.reasonPlaceholder'),
    requiredText: t('roles.error.invalid_reason'),
    cancelLabel: t('team.cancel'),
    ...options,
  });
}

// onRolesChanged reloads the page that holds the panel; main.js sets it.
let onRolesChanged = loadRoles;
export function setOnRolesChanged(fn) { onRolesChanged = fn; }

// openRoleEditor adds a role, or changes the given one.
export function openRoleEditor(role) {
  const kind = role ? 'edit' : 'add';
  const field = el('div', 'field-group');
  const label = el('label', '', t('roles.name'));
  label.setAttribute('for', 'role-name');
  const name = el('input');
  name.type = 'text';
  name.id = 'role-name';
  name.maxLength = 60;
  name.autocomplete = 'off';
  name.placeholder = t('roles.namePlaceholder');
  name.value = role ? role.name : '';
  field.append(label, name);
  const picker = permissionPicker(role ? role.permissions : []);
  const extra = el('div');
  extra.append(field, picker.wrap);

  return roleDialog({
    id: 'role-dialog',
    title: t(`roles.${kind}Dialog.title`, { name: role?.name }),
    warning: role?.members ? t('roles.editDialog.members', { count: role.members }) : undefined,
    submitLabel: t(`roles.${kind}Dialog.submit`),
    extra,
    onConfirm: async ({ reason }) => {
      const permissions = picker.value();
      if (!name.value.trim()) throw new Error(t('roles.error.invalid_name'));
      if (!pagesOf(permissions).length) throw new Error(t('roles.noPage'));
      await send(role ? `/api/roles/${encodeURIComponent(role.id)}` : '/api/roles', { name: name.value.trim(), permissions, reason });
      toast(t(`roles.done.${kind}`), 'ok');
      onRolesChanged();
    },
  });
}

export function openDeleteRole(role) {
  return roleDialog({
    id: 'role-delete-dialog',
    title: t('roles.deleteDialog.title', { name: role.name }),
    submitLabel: t('roles.deleteDialog.submit'),
    danger: true,
    onConfirm: async ({ reason }) => {
      await send(`/api/roles/${encodeURIComponent(role.id)}/delete`, { reason });
      toast(t('roles.done.delete'), 'ok');
      onRolesChanged();
    },
  });
}

export function wire() {
  document.getElementById('role-add-btn').addEventListener('click', () => openRoleEditor());
}
