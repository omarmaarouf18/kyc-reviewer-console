// Audit viewer (ADMIN_API § 10): the merged admin_audit log of every
// service (auth, user, chat, notification, gateway), newest first.
//
// The response also carries a per-source status map: a source that failed
// inside auth-service is reported as "unavailable" while the other sources'
// records are still returned. The page shows that state instead of pretending
// the log is complete.
//
// XSS rule: every API value reaches the DOM through textContent only.

import { api, isUnauthorized } from '../core/api.js';
import { detailRow, el, entity, hide, idTag, show } from '../core/dom.js';
import { formatDateTime, joinList } from '../core/format.js';
import { addTranslations, t } from '../core/i18n.js';
import { ACTIONS, label, actionLabel } from '../core/labels.js';
import { loadStaff, staffId, staffNames, staffTag } from '../core/staff.js';
import state from '../core/state.js';
import { changePage, tableController, tableRow } from '../core/ui/table.js';

addTranslations('audit', {
  ar: {
    more: 'تفاصيل',
    partial: 'السجل ناقص دلوقتي. السيرفرات دي ما ردتش: {names}. جرّب تحدّث الصفحة بعد شوية.',
    filterActor: 'الموظف (اسمه أو معرفه)',
    allActions: 'كل الإجراءات',
    filterTarget: 'معرف الهدف',
    title: 'سجل التدقيق',
    refresh: 'تحديث',
    filter: 'بحث',
    reset: 'مسح',
    empty: 'لا توجد سجلات مطابقة.',
    loadFailed: 'فشل تحميل سجل التدقيق: {error}',
    col: {
      time: 'الوقت',
      source: 'المصدر',
      actor: 'مين',
      action: 'الإجراء',
      target: 'الهدف',
      reason: 'السبب',
      details: 'التفاصيل',
      request: 'معرّف الطلب',
    },
    noReason: '—',
  },
  en: {
    more: 'Details',
    partial: 'The log is incomplete right now. No answer from: {names}. Refresh in a while.',
    filterActor: 'Staff member (name or ID)',
    allActions: 'All actions',
    filterTarget: 'Target ID',
    title: 'Audit log',
    refresh: 'Refresh',
    filter: 'Filter',
    reset: 'Reset',
    empty: 'No matching audit records.',
    loadFailed: 'Failed to load the audit log: {error}',
    col: {
      time: 'Time',
      source: 'Source',
      actor: 'Who',
      action: 'Action',
      target: 'Target',
      reason: 'Reason',
      details: 'Details',
      request: 'Request ID',
    },
    noReason: '—',
  },
});

// loadAudit loads the merged audit log with the current filters.
export async function loadAudit() {
  hide(document.getElementById('audit-error'));

  const st = state.auditState;
  const params = new URLSearchParams({
    page: String(st.page),
    limit: String(st.limit),
  });
  if (st.actor) params.set('actor_id', st.actor);
  if (st.action) params.set('action', st.action);
  if (st.target) params.set('target_id', st.target);
  if (st.from) params.set('from', st.from);
  if (st.to) params.set('to', st.to);

  let data;
  try {
    const res = await api(`/api/audit?${params.toString()}`);
    if (!res.ok) throw new Error(`audit request failed (${res.status})`);
    data = await res.json();
    await loadStaff();
    fillStaffNames();
  } catch (e) {
    if (isUnauthorized(e)) return;
    const err = document.getElementById('audit-error');
    if (err) {
      err.textContent = t('audit.loadFailed', { error: e.message });
      show(err);
    }
    return;
  }

  const entries = Array.isArray(data.entries) ? data.entries : [];
  st.total = data.total || 0;
  st.rows = entries;

  renderSources(data.sources);

  const table = tableController({
    tbody: document.querySelector('#audit-table tbody'),
    countText: document.getElementById('audit-count'),
    pageInfo: document.getElementById('audit-page-info'),
    prevBtn: document.getElementById('audit-prev-btn'),
    nextBtn: document.getElementById('audit-next-btn'),
  });

  table.renderRows({
    rows: entries,
    colCount: 6,
    emptyText: t('audit.empty'),
    renderRow: auditRow,
  });

  table.updatePagination({ items: entries.length, total: st.total, page: st.page, limit: st.limit });
}

// renderSources shows the per-source status (ok / unavailable) so a partial
// log is never mistaken for a complete one.
// renderSources warns when a service did not answer, so a partial log is
// never mistaken for a complete one. A complete log needs no notice.
function renderSources(sources) {
  const strip = document.getElementById('audit-sources');
  if (!strip) return;
  strip.textContent = '';
  const missing = Object.entries(sources && typeof sources === 'object' ? sources : {}).filter(([, status]) => status !== 'ok');
  strip.hidden = missing.length === 0;
  if (missing.length) strip.textContent = t('audit.partial', { names: joinList(missing.map(([name]) => label('source', name))) });
}

// The reader wants who did what to which record, and why. The service that
// recorded it, its raw details and the request id open under the row.
function auditRow(entry) {
  const time = el('span', 'nowrap', formatDateTime(entry.created_at));
  const target = entry.target_type || entry.target_id
    ? entity(label('target', entry.target_type, ''), entry.target_id ? idTag(entry.target_id) : null)
    : el('span', 'muted', '—');
  const more = el('details', 'row-more');
  more.appendChild(el('summary', '', t('audit.more')));
  more.appendChild(detailRow(t('audit.col.source'), label('source', entry.source), 'span'));
  if (entry.details) more.appendChild(detailRow(t('audit.col.details'), entry.details, 'code'));
  if (entry.request_id) more.appendChild(detailRow(t('audit.col.request'), entry.request_id, 'code'));
  return tableRow(
    time,
    entry.actor_id ? staffTag(entry.actor_id) : el('span', 'muted', '—'),
    el('strong', '', actionLabel(entry.action)),
    target,
    el('span', entry.reason ? '' : 'muted', entry.reason || t('audit.noReason')),
    more,
  );
}

// fillStaffNames offers the names in the staff filter.
function fillStaffNames() {
  const list = document.getElementById('audit-staff-names');
  if (!list) return;
  list.textContent = '';
  for (const name of staffNames()) {
    const option = el('option');
    option.value = name;
    list.appendChild(option);
  }
}

export function wire() {
  const actions = document.getElementById('audit-action-input');
  if (actions) {
    for (const action of ACTIONS) {
      const option = el('option');
      option.value = action;
      option.setAttribute('data-i18n', `label.action.${action}`);
      actions.appendChild(option);
    }
  }

  const refresh = document.getElementById('refresh-audit-btn');
  if (refresh) refresh.addEventListener('click', loadAudit);

  const form = document.getElementById('audit-filter-form');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      applyAuditFilters();
    });
  }
  const reset = document.getElementById('audit-reset-btn');
  if (reset) reset.addEventListener('click', () => {
    document.getElementById('audit-actor-input').value = '';
    document.getElementById('audit-action-input').value = '';
    document.getElementById('audit-target-input').value = '';
    document.getElementById('audit-from-input').value = '';
    document.getElementById('audit-to-input').value = '';
    applyAuditFilters();
  });

  const prev = document.getElementById('audit-prev-btn');
  if (prev) prev.addEventListener('click', () => changePage(state.auditState, -1, loadAudit));
  const next = document.getElementById('audit-next-btn');
  if (next) next.addEventListener('click', () => changePage(state.auditState, +1, loadAudit));
}

function applyAuditFilters() {
  const st = state.auditState;
  st.actor = staffId(document.getElementById('audit-actor-input').value);
  st.action = document.getElementById('audit-action-input').value.trim();
  st.target = document.getElementById('audit-target-input').value.trim();
  st.from = document.getElementById('audit-from-input').value;
  st.to = document.getElementById('audit-to-input').value;
  st.page = 1;
  loadAudit();
}
