// DOM helpers.
//
// XSS rule (CONSOLE-SEC): values that come from the API (names, emails, ids,
// notes, reasons, ticket messages, file names, enums) reach the DOM only
// through textContent — via el() / badge() / detailRow() below. innerHTML is
// kept for static markup with no interpolation. CSS classes are picked from
// fixed maps, never built from API values.

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function badge(badgeClass, text) {
  return el('span', `badge ${badgeClass}`, text);
}

// idTag shows an id cut to one line. A click copies the whole id and the
// tooltip shows it (core/ui/ids.js).
export function idTag(id) {
  return id ? el('code', 'id-tag', id) : el('span', 'muted', '—');
}

// entity builds the first cell of a row: the name people know (a text or a
// button), and the id or contact under it.
export function entity(name, ...details) {
  const box = el('div', 'entity');
  const title = el('strong');
  title.append(name);
  box.appendChild(title);
  const line = el('div', 'entity-line');
  for (const d of details) {
    if (!d) continue;
    line.appendChild(typeof d === 'string' ? el('span', '', d) : d);
  }
  if (line.childNodes.length) box.appendChild(line);
  return box;
}

// note is a reason under a status, kept to two lines in a table with the whole
// text in the tooltip.
export function note(text) {
  const node = el('div', 'note', text);
  node.title = text;
  return node;
}

const SVG = 'http://www.w3.org/2000/svg';

// icon uses one of the symbols at the top of index.html.
export function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.appendChild(use);
  return svg;
}

// setBadge writes a navigation counter; at zero it disappears.
export function setBadge(id, count) {
  const node = document.getElementById(id);
  if (!node) return;
  node.textContent = `${count}`;
  node.hidden = !(Number(count) > 0);
}

export function show(elem) { if (elem) elem.hidden = false; }
export function hide(elem) { if (elem) elem.hidden = true; }

// Badge classes come from a fixed map, never from the API value itself.
export function verificationBadgeClass(status) {
  if (status === 'approved') return 'badge-approved';
  if (status === 'rejected') return 'badge-rejected';
  if (status === 'pending' || status === 'pending_super_admin_approval') return 'badge-pending';
  return 'badge-free';
}

// detailRow is a label with its value: a text, or a node such as a link.
export function detailRow(label, value, valueTag = 'strong') {
  const row = el('div', 'detail-row');
  row.appendChild(el('span', '', `${label}:`));
  row.appendChild(document.createTextNode(' '));
  const node = value && typeof value === 'object';
  const box = el(valueTag, '', node ? '' : value);
  if (node) box.appendChild(value);
  row.appendChild(box);
  return row;
}
