// What the signed-in reviewer may see and do (saas-core ADR-0033): three
// levels, support < manager < admin, and custom roles made for one task.
//
// The services enforce it; this module only keeps the console from offering
// what they would refuse. GET /api/me carries `role` and `permissions`. A
// service from before the custom roles sends no permissions, so LEVEL gives
// those of a level. One older than the levels sends no role and refuses
// nothing, so without a role everything is shown.

import { t } from './i18n.js';
import state from './state.js';

const RANK = { custom: 0, support: 1, manager: 2, admin: 3 };

// LEVEL mirrors `rules` in saas-core shared/infra/reviewerauth/permission.go.
const LEVEL = {
  'accounts.view': 'support',
  'contact.view': 'manager',
  'documents.view': 'manager',
  'money.view': 'manager',
  'jobs.view': 'support',
  'jobs.reveal_phones': 'support',
  'jobs.cancel': 'support',
  'tickets.view': 'support',
  'tickets.reply': 'support',
  'tickets.manage': 'manager',
  'services.view': 'support',
  'disputes.view': 'support',
  'subscriptions.view': 'support',
  'notifications.view': 'manager',
  'approvals.request': 'support',
  'accounts.stop': 'manager',
  'documents.decide': 'manager',
  'jobs.cancel_active': 'manager',
  'disputes.decide': 'manager',
  'subscriptions.decide': 'manager',
  'services.moderate': 'manager',
  'payouts.decide': 'manager',
  'payouts.reveal': 'admin',
  'notifications.send': 'manager',
  'notifications.broadcast': 'admin',
  'approvals.decide': 'manager',
  'approvals.decide_admin': 'admin',
  'audit.view_all': 'admin',
  'versions.manage': 'admin',
  'team.manage': 'admin',
};

// reviewerRole returns the level of the signed-in reviewer, 'custom', or ''
// when the service sent none. An unknown level counts as support, as on the
// server.
export function reviewerRole() {
  const role = state.currentReviewer && state.currentReviewer.role;
  if (!role) return '';
  return Object.hasOwn(RANK, role) ? role : 'support';
}

// roleName is what people call a role: its level, or the custom role's name.
export function roleName(role, customName) {
  if (role === 'custom') return customName || t('api.role.custom');
  return t(`api.role.${Object.hasOwn(RANK, role) ? role : 'support'}`);
}

// can reports whether the signed-in reviewer has a permission.
export function can(permission) {
  const role = reviewerRole();
  if (!role) return true;
  const granted = state.currentReviewer.permissions;
  if (Array.isArray(granted)) return granted.includes(permission);
  return RANK[role] >= RANK[LEVEL[permission] || 'admin'] && role !== 'custom';
}

// allowed reads a page's or an element's needs: permissions separated by
// spaces, any of which is enough. "level" is for the pages that are nobody's
// task: a custom role does not see them.
export function allowed(needs) {
  return !needs || needs.split(' ').some((need) => (need === 'level' ? reviewerRole() !== 'custom' : can(need)));
}

// isMe reports whether an id is the signed-in reviewer's.
export function isMe(id) {
  return Boolean(id && state.currentReviewer && state.currentReviewer.id === id);
}

// applyRoles hides every static element whose data-needs the reviewer lacks.
// Options are also disabled, and a list never keeps one of them selected.
export function applyRoles() {
  for (const node of document.querySelectorAll('[data-needs]')) {
    node.hidden = !allowed(node.getAttribute('data-needs'));
    if (node.tagName === 'OPTION') node.disabled = node.hidden;
  }
  for (const select of document.querySelectorAll('select')) {
    const options = [...select.querySelectorAll('option')];
    if (!options.find((o) => o.value === select.value)?.disabled) continue;
    const first = options.find((o) => !o.disabled);
    if (first) select.value = first.value;
  }
}
