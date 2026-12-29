// Table kit: tbody rendering with loading / error / empty states and shared
// pagination controls. Keeps the calm-table look consistent across pages.

import { el } from '../dom.js';
import { formatTime } from '../format.js';
import { t } from '../i18n.js';
import '../labels.js';
import state from '../state.js';

// createTableController binds a <table> tbody plus its pagination controls.
//   rows:  any[...] (already fetched page of data)
//   colCount: number used for spanning full-width rows
//   renderRow: (row) => HTMLTableRowElement
//   meta: { total, page, limit } from the API response
export function tableController({ tbody, countText, pageInfo, prevBtn, nextBtn }) {
  function clear() {
    tbody.textContent = '';
  }

  // The rows of the last load stay until the new ones are here.
  function loadingRow(colCount, text) {
    if (state.sessionEnded) return null;
    if (tbody.querySelector('td[data-slot]')) return null;
    clear();
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = colCount;
    td.className = 'empty-state';
    td.textContent = text;
    tr.appendChild(td);
    tbody.appendChild(tr);
    return tr;
  }

  function renderRows({ rows, colCount, emptyText, renderRow }) {
    if (state.sessionEnded) return;
    clear();
    markUpdated(tbody);
    if (rows.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = colCount;
      td.className = 'empty-state';
      td.textContent = emptyText;
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }
    for (const row of rows) tbody.appendChild(renderRow(row));
    labelCells(tbody);
  }

  // updatePagination refreshes the "Showing X of Y" text, page indicator and
  // prev/next buttons from { items, total, page, limit }.
  function updatePagination({ items, total, page, limit }) {
    const totalPages = Math.max(1, Math.ceil(total / limit));
    if (pageInfo) pageInfo.textContent = t('label.page', { page, pages: totalPages });
    if (countText) countText.textContent = t('label.showing', { items, total });
    if (prevBtn) prevBtn.disabled = page <= 1;
    if (nextBtn) nextBtn.disabled = page >= totalPages;
  }

  return { tbody, loadingRow, renderRows, updatePagination, clear };
}

// tableRow builds a row from its cells; a cell is a node, a text or a list.
export function tableRow(...cells) {
  const tr = document.createElement('tr');
  for (const content of cells) {
    const td = document.createElement('td');
    for (const part of Array.isArray(content) ? content : [content]) {
      if (part === null || part === undefined || part === false) continue;
      td.appendChild(typeof part === 'string' ? document.createTextNode(part) : part);
    }
    tr.appendChild(td);
  }
  return tr;
}

// rowActions builds the last cell from [text, kind, onClick] entries. kind is
// '' for the usual next step, 'secondary' or 'danger'.
export function rowActions(...actions) {
  const box = el('div', 'row-actions');
  for (const action of actions) {
    if (!action) continue;
    const [text, kind, onClick] = action;
    const btn = el('button', `btn-sm ${kind}`.trim(), text);
    btn.type = 'button';
    btn.addEventListener('click', (event) => {
      event.stopPropagation?.(); // the row may open on a click too
      onClick(btn);
    });
    box.appendChild(btn);
  }
  return box;
}

// labelCells copies the title and the slot of each column onto its cells. On a
// phone a row becomes a card: the slot (data-slot in index.html) says where the
// cell goes, and the title stands above the value.
export function labelCells(tbody) {
  const table = tbody.parentNode;
  if (!table) return;
  const heads = Array.from(table.querySelectorAll('thead th'), (th) => [th.textContent, th.dataset.slot]);
  for (const tr of tbody.children) {
    Array.from(tr.children).forEach((td, i) => {
      if (!heads[i] || td.colSpan > 1) return;
      [td.dataset.label, td.dataset.slot] = heads[i];
    });
  }
}

// openRow makes a whole row open its details. The name in the row is the
// button for the keyboard; a click anywhere else in the row does the same.
export function openRow(tr, onOpen) {
  tr.classList.add('open-row');
  tr.addEventListener('click', onOpen);
  return tr;
}

export function rowName(text) {
  const btn = el('button', 'row-name', text);
  btn.type = 'button';
  return btn;
}

// markUpdated writes the load time in the header of the page around node.
export function markUpdated(node) {
  let section = node;
  while (section && section.tagName !== 'SECTION') section = section.parentNode;
  const stamp = section && section.querySelector('.updated-at');
  if (stamp) stamp.textContent = t('label.updatedAt', { time: formatTime(Date.now()) });
}

// changePage handles Prev/Next clicks against a mutable { page, total }.
export function changePage(state, dir, reloadFn) {
  if (dir < 0 && state.page > 1) {
    state.page -= 1;
    reloadFn();
  } else if (dir > 0) {
    const totalPages = Math.max(1, Math.ceil(state.total / state.limit));
    if (state.page < totalPages) {
      state.page += 1;
      reloadFn();
    }
  }
}

// sortableHeader returns a th button that re-sorts locally-ordered rows.
export function sortButton(label, key, state, onSort) {
  const th = document.createElement('th');
  const btn = el('button', 'th-sort');
  btn.type = 'button';
  btn.textContent = label;
  btn.textContent += state.sortKey === key ? (state.sortDir === 'asc' ? ' ↑' : ' ↓') : '';
  btn.addEventListener('click', () => {
    if (state.sortKey === key) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
    else { state.sortKey = key; state.sortDir = 'asc'; }
    onSort();
  });
  th.appendChild(btn);
  return th;
}
