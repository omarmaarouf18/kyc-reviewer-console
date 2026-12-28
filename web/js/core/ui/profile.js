// Parts of the page of one account or one service: the head with its standing
// and actions, and panels of facts, counts and linked records.

import { detailRow, el, idTag } from '../dom.js';
import { addTranslations, t } from '../i18n.js';
import { rowActions } from './table.js';

addTranslations('profile', {
  ar: {
    loading: 'جارٍ التحميل…',
    hidden: 'مش ظاهر ليك هنا: {names}.',
    more: 'عرض الكل ({count})',
  },
  en: {
    loading: 'Loading…',
    hidden: 'Not shown to you here: {names}.',
    more: 'Show all ({count})',
  },
});

// profileHead names the record. badges and lines are nodes; actions are the
// entries of rowActions.
export function profileHead({ title, id, badges = [], lines = [], actions = [], warning }) {
  const box = el('section', 'panel profile-head');
  const who = el('div', 'profile-who');
  const name = el('div', 'profile-name');
  name.append(el('h2', '', title), ...badges);
  const line = el('div', 'entity-line');
  line.append(...lines, idTag(id));
  who.append(name, line);
  const buttons = rowActions(...actions);
  buttons.classList.add('drawer-actions');
  box.append(who, buttons);
  if (warning) box.appendChild(el('p', 'warning-callout', warning));
  return box;
}

// profilePanel is a titled panel; empty parts are left out.
export function profilePanel(title, ...parts) {
  const box = el('section', 'panel profile-panel');
  box.appendChild(el('h3', '', title));
  for (const part of parts) if (part) box.appendChild(part);
  return box;
}

// facts lists [label, value] pairs, and only those that have a value.
export function facts(...pairs) {
  const box = el('div', 'profile-facts');
  for (const [label, value, tag] of pairs) {
    if (value === undefined || value === null || value === '' || value === false) continue;
    box.appendChild(detailRow(label, value, tag || 'div'));
  }
  return box;
}

// records lists linked records, each [main, side]: nodes or texts.
export function records(items, emptyText) {
  if (!items.length) return el('p', 'muted profile-empty', emptyText);
  const list = el('ul', 'profile-records');
  for (const [main, ...side] of items) {
    const item = el('li');
    const end = el('div', 'record-side');
    for (const part of side) if (part) end.append(part);
    const start = el('div', 'record-main');
    start.append(main);
    item.append(start, end);
    list.appendChild(item);
  }
  return list;
}

// moreLink leads to the list page that has the rest.
export function moreLink(href, count, text = t('profile.more', { count })) {
  const a = el('a', 'profile-more', text);
  a.href = href;
  return a;
}
