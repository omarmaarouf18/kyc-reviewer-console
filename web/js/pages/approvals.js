// Approval requests (saas-core ADR-0033, ADMIN_API § 15): support asks
// management, and an admin's most far-reaching actions wait for a second
// admin.
//
// Approving here means doing the action with the approver's own token through
// the action's own endpoint. A manager then marks support's request as
// approved; a request between admins is used up by the action itself.

import { api, isUnauthorized, readError } from '../core/api.js';
import { badge, detailRow, el, show, hide } from '../core/dom.js';
import { formatDateTime } from '../core/format.js';
import { addTranslations, t } from '../core/i18n.js';
import { requestLabel } from '../core/approvals.js';
import { label } from '../core/labels.js';
import { can, isMe } from '../core/roles.js';
import state from '../core/state.js';
import { tableController, changePage } from '../core/ui/table.js';
import { confirmWithReason } from '../core/ui/dialog.js';
import { toast } from '../core/ui/toast.js';
import { showToken } from './team.js';
import { staffPicker } from './tickets.js';

const COLUMNS = 5;
const STATUS_BADGE = { pending: 'badge-pending', approved: 'badge-active', rejected: 'badge-suspended', cancelled: 'badge-free', expired: 'badge-free' };

addTranslations('approvals', {
  ar: {
    title: 'طلبات الموافقة',
    intro: 'خدمة العملاء بتطلب من الإدارة، وخطوات الأدمن الكبيرة محتاجة أدمن تاني. الطلب بيقف بعد 7 أيام.',
    refresh: 'تحديث',
    loading: 'جارٍ التحميل…',
    empty: 'مفيش طلبات هنا.',
    loadFailed: 'الطلبات ما اتحملتش',
    filter: 'الحالة',
    all: 'كل الطلبات',
    col: { request: 'الطلب', by: 'طلبه', reason: 'السبب', status: 'الحالة', action: 'إجراء' },
    status: { pending: 'مستني رد', approved: 'اتوافق عليه', rejected: 'اترفض', cancelled: 'اتلغى', expired: 'مدته خلصت' },
    decided: '{by}، {at}',
    expires: 'بيقف {at}',
    you: 'أنت',
    secondAdmin: 'محتاج أدمن تاني',
    param: {
      title_ar: 'العنوان بالعربي', body_ar: 'النص بالعربي', title_en: 'العنوان بالإنجليزي', body_en: 'النص بالإنجليزي', deep_link: 'رابط جوه التطبيق',
      latest_version: 'آخر إصدار', minimum_supported_version: 'أقل إصدار مسموح', enforce_minimum_version: 'إجبار التحديث', download_url: 'رابط التحميل',
      decision: 'القرار', duration_days: 'المدة بالأيام', name: 'الاسم', role: 'المستوى',
      yes: 'أيوه', no: 'لا', release_to_employee: 'صرف الفلوس للمندوب', refund_to_customer: 'رجوع الفلوس للعميل',
    },
    approve: 'موافقة وتنفيذ',
    reject: 'رفض',
    withdraw: 'سحب الطلب',
    withdrawn: 'الطلب اتسحب.',
    cancel: 'إلغاء',
    approveDialog: {
      title: 'موافقة: {action}',
      description: 'هيتنفذ دلوقتي باسمك. الطلب من {name}.',
      audience: 'هيوصل لـ {size} مستخدم.',
      reason: 'السبب اللي هيتسجل مع التنفيذ',
      submit: 'وافق ونفذ',
      done: 'اتنفذ واتوافق عليه.',
      notMarked: 'الخطوة اتنفذت، بس الطلب لسه ظاهر مستني. ارفضه بملاحظة إنه اتنفذ.',
    },
    rejectDialog: { title: 'رفض: {action}', description: '{name} هيشوف ردك.', reason: 'سبب الرفض', submit: 'ارفض', done: 'الطلب اترفض.' },
    required: 'السبب مطلوب.',
    failed: 'ما اتنفذش',
    error: {
      approval_invalid: 'الطلب ده مبقاش مستني موافقتك، أو بياناته اتغيرت. حدّث الصفحة.',
      not_pending: 'حد رد على الطلب ده قبلك أو مدته خلصت. حدّث الصفحة.',
      own_request: 'لازم حد غيرك يرد على طلبك.',
      not_found: 'الطلب أو الحاجة المطلوبة مش موجودة.',
      invalid_assignee: 'الموظف ده مينفعش يستلم التذكرة.',
      already_resolved: 'التذكرة اتحلت خلاص.',
      same_assignee: 'التذكرة مع الموظف ده أصلاً.',
      id_taken: 'معرف الموظف ده بقى مستخدم.',
      same_level: 'هو على المستوى ده أصلاً.',
    },
    unknown: 'الكونسول ده مش بيعرف ينفذ الطلب ده. حدّث الصفحة.',
  },
  en: {
    title: 'Approval requests',
    intro: 'Support asks management, and the biggest admin steps need a second admin. A request stops after 7 days.',
    refresh: 'Refresh',
    loading: 'Loading…',
    empty: 'No requests here.',
    loadFailed: 'The requests could not be loaded',
    filter: 'Status',
    all: 'All requests',
    col: { request: 'Request', by: 'Asked by', reason: 'Reason', status: 'Status', action: 'Action' },
    status: { pending: 'Waiting', approved: 'Approved', rejected: 'Rejected', cancelled: 'Withdrawn', expired: 'Expired' },
    decided: '{by}, {at}',
    expires: 'Stops {at}',
    you: 'you',
    secondAdmin: 'Needs a second admin',
    param: {
      title_ar: 'Arabic title', body_ar: 'Arabic text', title_en: 'English title', body_en: 'English text', deep_link: 'In-app link',
      latest_version: 'Latest version', minimum_supported_version: 'Lowest allowed version', enforce_minimum_version: 'Force the update', download_url: 'Download link',
      decision: 'Decision', duration_days: 'Days', name: 'Name', role: 'Level',
      yes: 'yes', no: 'no', release_to_employee: 'Release the money to the courier', refund_to_customer: 'Refund the customer',
    },
    approve: 'Approve and do it',
    reject: 'Reject',
    withdraw: 'Withdraw',
    withdrawn: 'The request was withdrawn.',
    cancel: 'Cancel',
    approveDialog: {
      title: 'Approve: {action}',
      description: 'It is done now, under your name. {name} asked for it.',
      audience: 'It reaches {size} users.',
      reason: 'Reason recorded with the action',
      submit: 'Approve and do it',
      done: 'Done and approved.',
      notMarked: 'The action was done, but the request still shows as waiting. Reject it with a note that it was done.',
    },
    rejectDialog: { title: 'Reject: {action}', description: '{name} will see your answer.', reason: 'Reason for rejecting', submit: 'Reject', done: 'The request was rejected.' },
    required: 'A reason is required.',
    failed: 'It was not done',
    error: {
      approval_invalid: 'This request is no longer waiting for you, or its details changed. Refresh the page.',
      not_pending: 'Someone already answered this request, or it expired. Refresh the page.',
      own_request: 'Someone else has to answer your request.',
      not_found: 'The request or its target does not exist.',
      invalid_assignee: 'This person cannot take the ticket.',
      already_resolved: 'The ticket is already resolved.',
      same_assignee: 'The ticket is already with this person.',
      id_taken: 'This member ID is now used.',
      same_level: 'They already have this level.',
    },
    unknown: 'This console cannot do that request. Refresh the page.',
  },
});

const ERROR_CODES = ['approval_invalid', 'not_pending', 'own_request', 'not_found', 'invalid_assignee', 'already_resolved', 'same_assignee', 'id_taken', 'same_level'];

async function send(path, body, method = 'POST') {
  const res = await api(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) {
    throw new Error(await readError(res, t('approvals.failed'), Object.fromEntries(ERROR_CODES.map((code) => [code, t(`approvals.error.${code}`)]))));
  }
  return res.json();
}

const onTarget = (prefix, suffix) => (a, reason) => send(`${prefix}/${encodeURIComponent(a.target_id)}/${suffix}`, { reason });
const onTeam = (suffix) => async (a, reason) =>
  send(`/api/team/${encodeURIComponent(a.target_id)}/${suffix}`, { role: a.params.role, reason, confirm_id: a.target_id, approval_id: a.id });

// RUN does each action the way its own page does. It gets the request, the
// approver's reason and what prepare() returned.
const RUN = {
  'account.suspend': (a, reason) => send('/api/accounts/suspend', { user_id: a.target_id, reason }),
  'account.reactivate': (a, reason) => send('/api/accounts/reactivate', { user_id: a.target_id, reason }),
  'job.cancel': onTarget('/api/jobs', 'cancel'),
  'job.complete_stuck_cod': onTarget('/api/jobs', 'complete-stuck-cod'),
  'reconciliation.resolve': (a, reason) => send('/api/reconciliation/resolve', { job_id: a.target_id, decision: a.params.decision, reason }),
  'service.hide': onTarget('/api/services', 'hide'),
  'service.unhide': onTarget('/api/services', 'unhide'),
  'service.photo_remove': onTarget('/api/services', 'photo/remove'),
  'subscription.activate': (a, reason) => send('/api/subscriptions/activate', { tenant_id: a.params.tenant_id, subscription_id: a.params.subscription_id, duration_days: a.params.duration_days, reason }),
  'subscription.revoke': (a, reason) => send('/api/subscriptions/revoke', { tenant_id: a.params.tenant_id, subscription_id: a.params.subscription_id, reason }),
  'ticket.transfer': (a, reason, picker) => send('/api/tickets/transfer', { ticket_id: a.target_id, assignee_id: picker.value(), reason }),
  'notification.send': (a, reason, { size }) => send('/api/notifications/send', {
    ...a.params, reason, confirm_audience_size: size, idempotency_key: `approval-${a.id}`, approval_id: a.id,
  }),
  'version.update': (a, reason) => send('/api/version', { ...a.params, reason, approval_id: a.id }, 'PUT'),
  'team.add': (a, reason) => send('/api/team', { id: a.target_id, name: a.params.name, role: a.params.role, reason, confirm_id: a.target_id, approval_id: a.id }),
  'team.role_change': onTeam('role'),
  'team.token_renew': onTeam('token'),
};

// prepare reads what the approver has to choose or see first.
async function prepare(a) {
  if (a.action === 'ticket.transfer') {
    const picker = await staffPicker();
    return { ...picker, node: picker.wrap };
  }
  if (a.action === 'notification.send') {
    const { audience_size: size } = await send('/api/notifications/send', { ...a.params, reason: a.reason, dry_run: true });
    return { size, node: el('p', 'warning-callout', t('approvals.approveDialog.audience', { size })) };
  }
  return {};
}

export async function loadApprovals() {
  const st = state.approvalsState;
  const error = document.getElementById('approvals-error');
  const table = tableController({
    tbody: document.querySelector('#approvals-table tbody'),
    countText: document.getElementById('approvals-count'),
    pageInfo: document.getElementById('approvals-page-info'),
    prevBtn: document.getElementById('approvals-prev-btn'),
    nextBtn: document.getElementById('approvals-next-btn'),
  });
  table.loadingRow(COLUMNS, t('approvals.loading'));
  try {
    const params = new URLSearchParams();
    if (st.status) params.set('status', st.status);
    params.set('page', st.page);
    params.set('limit', st.limit);
    const res = await api(`/api/approvals?${params}`);
    if (!res.ok) throw new Error(await readError(res, t('approvals.loadFailed')));
    const data = await res.json();
    const rows = Array.isArray(data.approvals) ? data.approvals : [];
    st.total = data.total || 0;
    table.renderRows({ rows, colCount: COLUMNS, emptyText: t('approvals.empty'), renderRow: approvalRow });
    table.updatePagination({ items: rows.length, total: st.total, page: st.page, limit: st.limit });
    hide(error);
  } catch (e) {
    if (isUnauthorized(e)) return;
    table.clear();
    error.textContent = e.message;
    show(error);
  }
  refreshApprovalsBadge();
}

// refreshApprovalsBadge counts the waiting requests the reviewer can see.
export async function refreshApprovalsBadge() {
  const pill = document.getElementById('approvals-badge');
  if (!pill) return;
  try {
    const res = await api('/api/approvals?status=pending&page=1&limit=1');
    if (res.ok) pill.textContent = `${(await res.json()).total || 0}`;
  } catch { /* the badge is not worth an error */ }
}

const PARAMS = ['title_ar', 'body_ar', 'title_en', 'body_en', 'deep_link', 'latest_version', 'minimum_supported_version', 'enforce_minimum_version', 'download_url', 'decision', 'duration_days', 'name', 'role'];

// paramRows shows what the request asks for exactly: an approver must see the
// text or the version they approve.
function paramRows(params) {
  const flat = { ...params };
  for (const key of ['title', 'body']) {
    if (params[key]) Object.assign(flat, { [`${key}_ar`]: params[key].ar, [`${key}_en`]: params[key].en });
  }
  const text = (key, v) => {
    if (typeof v === 'boolean') return t(`approvals.param.${v ? 'yes' : 'no'}`);
    if (key === 'role' && ['support', 'manager', 'admin'].includes(v)) return t(`api.role.${v}`);
    if (key === 'decision' && ['release_to_employee', 'refund_to_customer'].includes(v)) return t(`approvals.param.${v}`);
    return String(v);
  };
  return PARAMS.filter((key) => flat[key] !== undefined && flat[key] !== null && flat[key] !== '')
    .map((key) => detailRow(t(`approvals.param.${key}`), text(key, flat[key]), 'bdi'));
}

function approvalRow(a) {
  const params = a.params || {};
  const tr = document.createElement('tr');
  const cell = (...nodes) => {
    const td = document.createElement('td');
    for (const n of nodes) td.appendChild(n);
    tr.appendChild(td);
  };
  const mine = isMe(a.requester_id);
  const asked = a.requester_name || a.requester_id;

  cell(el('strong', '', requestLabel(a.action)),
    el('div', 'muted small', label('target', a.target_type)),
    el('code', 'id-tag', a.target_id),
    ...paramRows(params));
  cell(el('span', '', mine ? `${asked} (${t('approvals.you')})` : asked), el('div', 'muted small', formatDateTime(a.created_at)));
  cell(el('span', '', a.reason));

  const status = STATUS_BADGE[a.status] ? a.status : 'expired';
  const statusNodes = [badge(STATUS_BADGE[status], t(`approvals.status.${status}`))];
  if (status === 'pending') {
    if (a.level === 'admin') statusNodes.push(el('div', 'muted small', t('approvals.secondAdmin')));
    statusNodes.push(el('div', 'muted small', t('approvals.expires', { at: formatDateTime(a.expires_at) })));
  } else if (a.decided_by && status !== 'cancelled') {
    statusNodes.push(el('div', 'muted small', t('approvals.decided', { by: a.decided_by, at: formatDateTime(a.decided_at) })));
  }
  if (a.decision_note) statusNodes.push(el('div', 'reason-note', a.decision_note));
  cell(...statusNodes);

  const actions = el('div', 'row-actions');
  const action = (key, className, onClick) => {
    const btn = el('button', `btn-sm ${className}`, t(`approvals.${key}`));
    btn.type = 'button';
    btn.addEventListener('click', onClick);
    actions.appendChild(btn);
  };
  if (status === 'pending' && mine) {
    action('withdraw', 'secondary', () => withdraw(a));
  } else if (status === 'pending' && can(a.level)) {
    action('approve', '', () => openApproveDialog({ ...a, params }));
    action('reject', 'danger', () => openRejectDialog(a));
  }
  cell(actions);
  return tr;
}

const decisionPath = (a, decision) => `/api/approvals/${encodeURIComponent(a.id)}/${decision}`;

async function withdraw(a) {
  try {
    await send(decisionPath(a, 'cancel'), {});
    toast(t('approvals.withdrawn'), 'ok');
  } catch (e) {
    if (isUnauthorized(e)) return;
    toast(e.message, 'error');
  }
  loadApprovals();
}

export async function openApproveDialog(a) {
  const run = Object.hasOwn(RUN, a.action) ? RUN[a.action] : null;
  if (!run) {
    toast(t('approvals.unknown'), 'error');
    return;
  }
  let prepared;
  try {
    prepared = await prepare(a);
  } catch (e) {
    if (!isUnauthorized(e)) toast(e.message, 'error');
    return;
  }
  const extra = el('div');
  for (const row of paramRows(a.params)) extra.appendChild(row);
  if (prepared.node) extra.appendChild(prepared.node);
  confirmWithReason({
    id: 'approve-request-dialog',
    title: t('approvals.approveDialog.title', { action: requestLabel(a.action) }),
    description: `${t('approvals.approveDialog.description', { name: a.requester_name || a.requester_id })} (${a.target_id})`,
    extra,
    reason: a.reason,
    reasonLabel: t('approvals.approveDialog.reason'),
    reasonPlaceholder: t('label.reasonPlaceholder'),
    requiredText: t('approvals.required'),
    submitLabel: t('approvals.approveDialog.submit'),
    cancelLabel: t('approvals.cancel'),
    onConfirm: async ({ reason }) => {
      const done = await run(a, reason, prepared);
      if (done && done.token && done.member) showToken(done);
      if (a.level !== 'admin') {
        try {
          await send(decisionPath(a, 'approve'), { note: '' });
        } catch (e) {
          if (isUnauthorized(e)) return;
          toast(t('approvals.approveDialog.notMarked'), 'error');
          loadApprovals();
          return;
        }
      }
      toast(t('approvals.approveDialog.done'), 'ok');
      loadApprovals();
    },
  });
}

export function openRejectDialog(a) {
  return confirmWithReason({
    id: 'reject-request-dialog',
    title: t('approvals.rejectDialog.title', { action: requestLabel(a.action) }),
    description: t('approvals.rejectDialog.description', { name: a.requester_name || a.requester_id }),
    danger: true,
    reasonLabel: t('approvals.rejectDialog.reason'),
    reasonPlaceholder: t('label.reasonPlaceholder'),
    requiredText: t('approvals.required'),
    submitLabel: t('approvals.rejectDialog.submit'),
    cancelLabel: t('approvals.cancel'),
    onConfirm: async ({ reason }) => {
      await send(decisionPath(a, 'reject'), { note: reason });
      toast(t('approvals.rejectDialog.done'), 'ok');
      loadApprovals();
    },
  });
}

export function wire() {
  const refresh = document.getElementById('refresh-approvals-btn');
  if (refresh) refresh.addEventListener('click', loadApprovals);
  const filter = document.getElementById('approvals-status-filter');
  if (filter) {
    filter.addEventListener('change', () => {
      state.approvalsState.status = filter.value;
      state.approvalsState.page = 1;
      loadApprovals();
    });
  }
  const prev = document.getElementById('approvals-prev-btn');
  if (prev) prev.addEventListener('click', () => changePage(state.approvalsState, -1, loadApprovals));
  const next = document.getElementById('approvals-next-btn');
  if (next) next.addEventListener('click', () => changePage(state.approvalsState, 1, loadApprovals));
}
