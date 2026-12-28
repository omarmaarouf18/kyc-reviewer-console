// Links between the pages: an account, a service or a job opens wherever its
// name stands. Someone who may not open the page sees the plain name.
//
// The services answer with account ids; the names come from
// GET /api/accounts?ids=, once per id and sign-in.

import { api } from './api.js';
import { el, entity, idTag } from './dom.js';
import { can } from './roles.js';

const MAX_IDS = 100; // of one request
let people = new Map(); // id: { name, email, role }, or null while unknown

export function resetPeople() {
  people = new Map();
}

export function rememberPeople(accounts) {
  for (const a of accounts) {
    if (a && a.id) people.set(a.id, { name: a.username || a.email || a.id, email: a.email, role: a.role });
  }
}

// loadPeople reads the names behind ids that were not read before. The ids are
// shown when it fails.
export async function loadPeople(ids) {
  if (!can('accounts.view')) return;
  const missing = [...new Set(ids)].filter((id) => id && !people.has(id)).slice(0, MAX_IDS);
  if (!missing.length) return;
  for (const id of missing) people.set(id, null);
  try {
    const res = await api(`/api/accounts?ids=${missing.map(encodeURIComponent).join(',')}&page=1&limit=${MAX_IDS}`);
    if (!res.ok) return;
    const { accounts } = await res.json();
    if (Array.isArray(accounts)) rememberPeople(accounts);
  } catch { /* the ids are shown instead */ }
}

export const personName = (id) => people.get(id)?.name || '';

function link(permission, page, id, text) {
  if (!id || !can(permission)) return el('span', '', text || '—');
  const a = el('a', 'record-link', text);
  a.href = `#/${page}?id=${encodeURIComponent(id)}`;
  a.addEventListener('click', (event) => event.stopPropagation?.()); // the row may open on a click too
  return a;
}

export const accountLink = (id, name = personName(id)) => link('accounts.view', 'account', id, name || id);
export const serviceLink = (id, name) => link('services.view', 'service', id, name || id);
export const jobLink = (id, text = id) => link('jobs.view', 'jobs', id, text);

// person is a table cell for an account: its name, and the id to copy.
export function person(id, name = personName(id)) {
  if (!id) return el('span', 'muted', '—');
  return name ? entity(accountLink(id, name), idTag(id)) : accountLink(id);
}
