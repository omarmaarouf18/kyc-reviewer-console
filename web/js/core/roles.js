// Staff levels (saas-core ADR-0033): support < manager < admin.
//
// The services enforce the levels; this module only keeps the console from
// offering what they would refuse. GET /api/me carries the signed-in
// reviewer's level as `role`. A service older than the levels sends none and
// refuses nothing, so without a role everything is shown.

import state from './state.js';

const RANK = { support: 1, manager: 2, admin: 3 };

// reviewerRole returns the level of the signed-in reviewer, or '' when the
// service sent none. An unknown level counts as support, as on the server.
export function reviewerRole() {
  const role = state.currentReviewer && state.currentReviewer.role;
  if (!role) return '';
  return RANK[role] ? role : 'support';
}

// can reports whether the signed-in reviewer has at least the given level.
export function can(minimum) {
  const role = reviewerRole();
  return !role || RANK[role] >= RANK[minimum];
}

// isMe reports whether an id is the signed-in reviewer's.
export function isMe(id) {
  return Boolean(id && state.currentReviewer && state.currentReviewer.id === id);
}

// applyRoles hides every static element whose data-min-role is above the
// reviewer's level. Options are also disabled: a hidden option can still be
// the selected one.
export function applyRoles() {
  for (const node of document.querySelectorAll('[data-min-role]')) {
    const allowed = can(node.getAttribute('data-min-role'));
    node.hidden = !allowed;
    if (node.tagName === 'OPTION') node.disabled = !allowed;
  }
}
