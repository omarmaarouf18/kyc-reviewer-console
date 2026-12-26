// Staff names: the services record who did something as a staff id. Managers
// and admins may read the staff list, so for them the console shows names;
// support sees the id, and their own name.

import { api } from './api.js';
import { el } from './dom.js';
import { can, isMe, reviewerRole } from './roles.js';
import state from './state.js';

let names = new Map();
let loading = null;

export function resetStaff() {
  names = new Map();
  loading = null;
}

// setStaff takes a list that was read elsewhere, such as by the team page.
export function setStaff(list) {
  names = new Map(list.map((s) => [s.id, s.name || s.id]));
}

// loadStaff reads the list once per sign-in. The admin list also has the
// people who were stopped, whose names still stand in old records.
export function loadStaff() {
  if (!reviewerRole() || !can('manager')) return Promise.resolve();
  loading ||= (async () => {
    const admin = reviewerRole() === 'admin';
    try {
      const res = await api(admin ? '/api/team' : '/api/staff');
      if (!res.ok) return;
      const body = await res.json();
      const list = admin ? body.team : body.staff;
      if (Array.isArray(list)) setStaff(list);
    } catch { /* ids are shown instead */ }
  })();
  return loading;
}

export function staffName(id) {
  if (!id) return '';
  return names.get(id) || (isMe(id) && state.currentReviewer.name) || id;
}

export const staffNames = () => [...names.values()];

// staffId turns what someone typed into an id: a known name, or the id itself.
export function staffId(text) {
  const typed = text.trim();
  for (const [id, name] of names) if (name === typed) return id;
  return typed;
}

// staffTag shows a name with its id in the tooltip.
export function staffTag(id) {
  const name = staffName(id);
  const node = el('bdi', 'staff-name', name || '—');
  if (id && name !== id) node.title = id;
  return node;
}
