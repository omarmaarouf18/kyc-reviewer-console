// Jobs lookup & support mutations (ADMIN_API § 3): search jobs across
// tenants, open the full job model (it carries unmasked phones, and every
// view is audited upstream as job.view), cancel a job and repair a stuck COD
// job. Both mutations require a mandatory reason.
//
// XSS rule: every API value reaches the DOM through textContent only.

import { api, isUnauthorized, readError } from '../core/api.js';
import { badge, detailRow, el, entity, hide, idTag, show } from '../core/dom.js';
import { num, formatDateTime, formatMoney, joinList } from '../core/format.js';
import { addTranslations, t } from '../core/i18n.js';
import { label } from '../core/labels.js';
import { askApproval, askText, orAsk } from '../core/approvals.js';
import { filterFromLink } from '../core/filters.js';
import { accountLink, jobLink, loadPeople, person, serviceLink } from '../core/links.js';
import { can } from '../core/roles.js';
import state from '../core/state.js';
import { openDialog, closeDialog, confirmWithReason } from '../core/ui/dialog.js';
import { records } from '../core/ui/profile.js';
import { changePage, rowActions, tableController, tableRow, openRow, rowName } from '../core/ui/table.js';

addTranslations('jobs', {
  ar: {
    customerId: 'معرف العميل',
    title: 'المهام',
    refresh: 'تحديث',
    filter: 'بحث',
    reset: 'مسح',
    empty: 'لا توجد مهام مطابقة.',
    total: 'في المجموع',
    of: 'مهمة {name}',
    one: 'المهمة',
    col: {
      id: 'معرف المهمة',
      status: 'الحالة',
      customer: 'العميل',
      recipient: 'المستلم',
      price: 'السعر',
      payment: 'الدفع',
      created: 'أُنشئت',
      action: 'إجراء',
    },
    flag: {
      distance_review: 'المسافة محتاجة مراجعة',
      escrow_failure_reason: 'مشكلة في المبلغ المحجوز',
      reconciliation_note: 'ملاحظة المراجعة',
      cancellation_reason: 'سبب الإلغاء',
      cancellation_request_reason: 'سبب طلب الإلغاء',
    },
    reasonPlaceholder: 'اشرح السبب',
    codPlaceholder: 'إزاي اتأكدت إن الكاش اتحصل؟',
    status: {
      pending: 'بانتظار المندوب',
      pending_dispatch: 'بندور على مندوب',
      unavailable: 'مفيش مندوب متاح',
      awaiting_price_response: 'فيه عرض سعر',
      active: 'في الطريق',
      completed: 'اتسلم',
      cancelled: 'اتلغى',
      escrow_reconciliation_required: 'بيتراجع',
      unknown: 'حالة مش معروفة',
    },
    payment: {
      cod: 'كاش عند الاستلام',
      wallet: 'محفظة',
      unknown: 'غير معروف',
    },
    detail: {
      open: 'التفاصيل',
      title: 'تفاصيل المهمة',
      close: 'إغلاق',
      cancelJob: 'إلغاء المهمة',
      completeCod: 'إتمام COD عالق',
      history: 'سجل الحالة',
      customer: 'العميل',
      customerPhone: 'هاتف العميل',
      recipientPhone: 'هاتف المستلم',
      courier: 'المندوب',
      courierPhone: 'هاتف المندوب',
      owner: 'صاحب النشاط',
      service: 'الخدمة',
      pickup: 'عنوان الاستلام',
      dropoff: 'عنوان التسليم',
      recipient: 'المستلم',
      package: 'الطرد',
      price: 'السعر',
      payment: 'الدفع',
      escrow: 'الضمان المحجوز',
      reconciliation: 'أعلام المطابقة',
      created: 'أُنشئت',
      updated: 'آخر تحديث',
      noHistory: 'لا يوجد سجل.',
      notifications: 'الإشعارات الأخيرة',
      viewFailed: 'فشل تحميل تفاصيل المهمة: {error}',
      loadFailed: 'فشل تحميل المهام: {error}',
    },
    reveal: {
      action: 'إظهار الأرقام',
      title: 'إظهار أرقام المهمة',
      description: 'هتظهر أرقام العميل والمندوب والمستلم، والسبب هيتسجل باسمك.',
      reason: 'السبب',
      placeholder: 'مثلاً: العميل مش بيرد على الشات ومحتاجين نكلمه',
      required: 'السبب مطلوب.',
      submit: 'إظهار الأرقام',
      close: 'إلغاء',
      failed: 'الأرقام ما ظهرتش',
    },
    cancel: {
      title: 'إلغاء المهمة',
      warning: 'Cancelling releases courier locks, refunds locked escrow for wallet-paid jobs and notifies the parties.',
      reason: 'سبب الإلغاء',
      submit: 'تأكيد الإلغاء',
      close: 'إلغاء',
      required: 'سبب الإلغاء مطلوب.',
      failed: 'فشل إلغاء المهمة: {error}',
    },
    cod: {
      title: 'إتمام مهمة COD عالقة',
      info: 'Only for jobs in escrow reconciliation with cash already collected (payment method COD, no locked escrow).',
      reason: 'سبب الإتمام',
      submit: 'تأكيد الإتمام',
      close: 'إلغاء',
      required: 'سبب الإتمام مطلوب.',
      failed: 'فشل إتمام المهمة: {error}',
    },
  },
  en: {
    customerId: 'Customer ID',
    title: 'Jobs',
    refresh: 'Refresh',
    filter: 'Filter',
    reset: 'Reset',
    empty: 'No matching jobs found.',
    total: 'in total',
    of: 'Job of {name}',
    one: 'Job',
    col: {
      id: 'Job ID',
      status: 'Status',
      customer: 'Customer',
      recipient: 'Recipient',
      price: 'Price',
      payment: 'Payment',
      created: 'Created',
      action: 'Action',
    },
    flag: {
      distance_review: 'The distance needs a review',
      escrow_failure_reason: 'Problem with the held amount',
      reconciliation_note: 'Review note',
      cancellation_reason: 'Cancellation reason',
      cancellation_request_reason: 'Reason of the cancellation request',
    },
    reasonPlaceholder: 'Why is this job cancelled?',
    codPlaceholder: 'How was the cash collection verified?',
    status: {
      pending: 'Waiting for courier',
      pending_dispatch: 'Finding a courier',
      unavailable: 'No courier available',
      awaiting_price_response: 'New price offered',
      active: 'On the way',
      completed: 'Delivered',
      cancelled: 'Cancelled',
      escrow_reconciliation_required: 'Under review',
      unknown: 'Unknown status',
    },
    payment: {
      cod: 'Cash on delivery',
      wallet: 'Wallet',
      unknown: 'Unknown',
    },
    detail: {
      open: 'Details',
      title: 'Job details',
      close: 'Close',
      cancelJob: 'Cancel job',
      completeCod: 'Complete stuck COD',
      history: 'Status history',
      customer: 'Customer',
      customerPhone: 'Customer phone',
      recipientPhone: 'Recipient phone',
      courier: 'Courier',
      courierPhone: 'Courier phone',
      owner: 'Business owner',
      service: 'Service',
      pickup: 'Pickup address',
      dropoff: 'Dropoff address',
      recipient: 'Recipient',
      package: 'Package',
      price: 'Price',
      payment: 'Payment',
      escrow: 'Locked escrow',
      reconciliation: 'Reconciliation flags',
      created: 'Created',
      updated: 'Updated',
      noHistory: 'No history.',
      notifications: 'Recent notifications',
      viewFailed: 'Failed to load job details: {error}',
      loadFailed: 'Failed to load jobs: {error}',
    },
    reveal: {
      action: 'Show phones',
      title: 'Show the phones of this job',
      description: 'The customer, courier and recipient phones will be shown. Your reason is recorded.',
      reason: 'Reason',
      placeholder: 'For example: the customer does not answer the chat',
      required: 'A reason is required.',
      submit: 'Show phones',
      close: 'Cancel',
      failed: 'The phones could not be shown',
    },
    cancel: {
      title: 'Cancel job',
      warning: 'Cancelling releases courier locks, refunds locked escrow for wallet-paid jobs and notifies the parties.',
      reason: 'Cancellation reason',
      submit: 'Confirm cancellation',
      close: 'Cancel',
      required: 'A cancellation reason is required.',
      failed: 'Failed to cancel job: {error}',
    },
    cod: {
      title: 'Complete stuck COD job',
      info: 'Only for jobs in escrow reconciliation with cash already collected (payment method COD, no locked escrow).',
      reason: 'Completion reason',
      submit: 'Confirm completion',
      close: 'Cancel',
      required: 'A completion reason is required.',
      failed: 'Failed to complete job: {error}',
    },
  },
});

// Status labels and badge classes come from fixed maps, never from the API
// value itself (design system job status chips).
const STATUS_LABELS = {
  pending: 'pending',
  pending_dispatch: 'pending_dispatch',
  unavailable: 'unavailable',
  awaiting_price_response: 'awaiting_price_response',
  active: 'active',
  completed: 'completed',
  cancelled: 'cancelled',
  canceled: 'cancelled',
  escrow_reconciliation_required: 'escrow_reconciliation_required',
  reconciliation_required: 'escrow_reconciliation_required',
};

// The statuses POST /admin/jobs/{id}/cancel accepts; it answers 409 for the
// rest, so the button is not offered there.
const CANCELLABLE = new Set([
  'pending', 'pending_dispatch', 'awaiting_price_response', 'active',
  'escrow_reconciliation_required',
]);

// canCompleteCod mirrors the preconditions of complete-stuck-cod.
function canCompleteCod(job) {
  return job.payment_method === 'cod' &&
    job.status === 'escrow_reconciliation_required' &&
    num(job.locked_escrow_amount) === 0;
}

function dateText(value) {
  return value ? formatDateTime(value) : '—';
}

// flagsText writes the review notes of a job as sentences. The service sends
// a map of the flags that are set; one without a text here is named as is.
function flagsText(flags) {
  if (!flags || typeof flags !== 'object') return '—';
  const parts = [];
  for (const [key, value] of Object.entries(flags)) {
    if (!value || key === 'cancellation_requested_at' || key === 'cancellation_request_status') continue;
    const name = FLAG_NAMES.includes(key) ? t(`jobs.flag.${key}`) : key;
    parts.push(typeof value === 'string' ? `${name}: ${value}` : name);
  }
  return joinList(parts) || '—';
}

const FLAG_NAMES = ['distance_review', 'escrow_failure_reason', 'reconciliation_note', 'cancellation_reason', 'cancellation_request_reason'];

// packageText reads PackageDetails ({ size, notes }).
function packageText(job) {
  const pkg = job.package || job.package_details;
  if (!pkg) return '—';
  return joinList([pkg.description, pkg.size, pkg.notes].filter(Boolean)) || '—';
}

// jobPrice picks the figure to show: `price` is an object of the suggested
// and the agreed price in the detail response.
function jobPrice(job) {
  if (typeof job.price === 'number') return job.price;
  return job.agreed_price ?? job.price?.agreed_price ?? job.suggested_price ?? job.price?.suggested_price;
}

export function statusBadge(status) {
  const key = STATUS_LABELS[status] || 'unknown';
  const className = {
    pending: 'badge-pending',
    pending_dispatch: 'badge-pending',
    unavailable: 'badge-rejected',
    awaiting_price_response: 'badge-pending',
    active: 'badge-assigned',
    completed: 'badge-approved',
    cancelled: 'badge-cancelled',
    escrow_reconciliation_required: 'badge-pending',
    unknown: 'badge-free',
  }[key];
  return badge(className, t(`jobs.status.${key}`));
}

// The payment method is a fact, not a state, so it is plain text.
function paymentText(method) {
  return t(`jobs.payment.${method === 'cod' || method === 'wallet' ? method : 'unknown'}`);
}

// jobCounts lists how many jobs stand at each status.
export function jobCounts({ total, by_status: byStatus = {} }) {
  const box = el('ul', 'count-list');
  const all = el('li');
  all.append(el('strong', '', String(total)), t('jobs.total'));
  box.appendChild(all);
  for (const [status, count] of Object.entries(byStatus).sort((a, b) => b[1] - a[1])) {
    const item = el('li');
    item.append(el('strong', '', String(count)), t(`jobs.status.${STATUS_LABELS[status] || 'unknown'}`));
    box.appendChild(item);
  }
  return box;
}

// jobRecords lists a few jobs on the page of an account or a service.
export function jobRecords(jobs) {
  return records(jobs.map((job) => {
    const main = el('div');
    main.append(jobLink(job.id, job.customer_name ? t('jobs.of', { name: job.customer_name }) : t('jobs.one')), idTag(job.id));
    const price = job.agreed_price ?? job.suggested_price;
    return [main, el('span', 'muted small', formatDateTime(job.created_at)),
      el('span', 'nowrap', price === undefined || price === null ? '' : formatMoney(price)), statusBadge(job.status)];
  }), t('jobs.empty'));
}

// showJobs is the page; #/jobs?id= also opens that job.
export async function showJobs(params) {
  if (filterFromLink('jobs', params, { customer: 'jobs-customer-input' })) applyFilters({ load: false });
  const id = params?.get('id');
  await Promise.all([loadJobs(), id && openJobDetail(id)]);
}

export async function loadJobs() {
  hide(document.getElementById('jobs-error'));

  const st = state.jobsState;
  const params = new URLSearchParams({
    page: String(st.page),
    limit: String(st.limit),
  });
  if (st.jobId) params.set('job_id', st.jobId);
  if (st.customerId) params.set('customer_id', st.customerId);
  if (st.status) params.set('status', st.status);
  if (st.from) params.set('from', st.from);
  if (st.to) params.set('to', st.to);

  let data;
  try {
    const res = await api(`/api/jobs?${params.toString()}`);
    if (!res.ok) throw new Error(`jobs request failed (${res.status})`);
    data = await res.json();
  } catch (e) {
    if (isUnauthorized(e)) return;
    const err = document.getElementById('jobs-error');
    if (err) {
      err.textContent = t('jobs.detail.loadFailed', { error: e.message });
      show(err);
    }
    return;
  }

  const jobs = Array.isArray(data.jobs) ? data.jobs : [];
  st.total = data.total || jobs.length;
  st.rows = jobs;

  const table = tableController({
    tbody: document.querySelector('#jobs-table tbody'),
    countText: document.getElementById('jobs-count'),
    pageInfo: document.getElementById('jobs-page-info'),
    prevBtn: document.getElementById('jobs-prev-btn'),
    nextBtn: document.getElementById('jobs-next-btn'),
  });

  table.renderRows({
    rows: jobs,
    colCount: 8,
    emptyText: t('jobs.empty'),
    renderRow: jobRow,
  });

  table.updatePagination({ items: jobs.length, total: st.total, page: st.page, limit: st.limit });
}

function jobRow(job) {
  const recipient = job.recipient || {};
  const price = job.agreed_price ?? job.suggested_price;
  const tr = tableRow(
    idTag(job.id),
    [statusBadge(job.status), job.sub_status ? el('div', 'muted small', label('subStatus', job.sub_status)) : null],
    entity(rowName(job.customer_name || '—'), idTag(job.user_id || job.customer_id)),
    entity(recipient.name || '—', recipient.phone ? el('code', 'nowrap', recipient.phone) : null),
    el('strong', 'nowrap', price === undefined || price === null ? '—' : formatMoney(price)),
    paymentText(job.payment_method),
    el('span', 'nowrap', formatDateTime(job.created_at)),
    rowActions(
      [t('jobs.detail.open'), '', () => openJobDetail(job.id)],
      CANCELLABLE.has(job.status) && orAsk(canCancel(job), [t('jobs.detail.cancelJob'), 'danger', () => openJobCancelDialog(job)]),
    ),
  );
  return openRow(tr, () => openJobDetail(job.id));
}

// openJobDetail loads the full job model and fills the detail dialog.
export async function openJobDetail(jobId) {
  if (!jobId) return;
  state.jobsState.currentId = jobId;

  const err = document.getElementById('job-detail-error');
  if (err) {
    err.textContent = '';
    err.hidden = true;
  }

  let job;
  try {
    const res = await api(`/api/jobs/${encodeURIComponent(jobId)}`);
    if (!res.ok) throw new Error(`job detail request failed (${res.status})`);
    job = await res.json();
    await loadPeople([job.customer_id || job.user_id, job.employee_id, job.owner_id]);
  } catch (e) {
    if (isUnauthorized(e)) return;
    if (err) {
      err.textContent = t('jobs.detail.viewFailed', { error: e.message });
      show(err);
    }
    return;
  }

  const target = document.getElementById('job-detail-target');
  if (target) target.textContent = job.id || jobId;

  state.jobsState.current = job;
  renderJobBody(job);

  const history = document.getElementById('job-detail-history');
  if (history) {
    history.textContent = '';
    const entries = Array.isArray(job.status_history) ? job.status_history : [];
    if (!entries.length) {
      history.appendChild(el('p', 'muted', t('jobs.detail.noHistory')));
    } else {
      for (const entry of entries) {
        const row = el('div', 'job-history-entry');
        row.appendChild(statusBadge(entry.status));
        row.appendChild(document.createTextNode(' '));
        row.appendChild(el('span', 'muted small', dateText(entry.at)));
        history.appendChild(row);
      }
    }
  }

  const cancelBtn = document.getElementById('job-detail-cancel-job');
  if (cancelBtn) {
    cancelBtn.hidden = !CANCELLABLE.has(job.status) || !orAsk(canCancel(job), []);
    cancelBtn.textContent = askText(t('jobs.detail.cancelJob'), canCancel(job));
  }
  const codBtn = document.getElementById('job-detail-complete-cod');
  if (codBtn) {
    codBtn.hidden = !canCompleteCod(job) || !orAsk(can('disputes.decide'), []);
    codBtn.textContent = askText(t('jobs.detail.completeCod'), can('disputes.decide'));
  }
  const revealBtn = document.getElementById('job-detail-reveal-phones');
  if (revealBtn) {
    revealBtn.hidden = !job.phones_masked || !can('jobs.reveal_phones');
    revealBtn.onclick = () => revealJobPhones(job);
  }

  openDialog('job-detail-dialog');
}

// renderJobBody fills the label/value rows of the job detail dialog.
function renderJobBody(job) {
  const body = document.getElementById('job-detail-body');
  if (!body) return;
  body.textContent = '';
  body.appendChild(detail('jobs.detail.customer', accountLink(job.customer_id || job.user_id, job.customer_name || undefined)));
  body.appendChild(detail('jobs.detail.customerPhone', job.customer_phone || '—', 'code'));
  body.appendChild(detail('jobs.detail.courier', job.employee_id ? accountLink(job.employee_id) : job.courier_name || job.courier || '—'));
  body.appendChild(detail('jobs.detail.courierPhone', job.courier_phone || '—', 'code'));
  if (job.owner_id) body.appendChild(detail('jobs.detail.owner', accountLink(job.owner_id)));
  if (job.service_id) body.appendChild(detail('jobs.detail.service', serviceLink(job.service_id, job.service_name)));
  body.appendChild(detail('jobs.detail.pickup', job.pickup_address || job.location?.address || '—'));
  body.appendChild(detail('jobs.detail.dropoff', job.dropoff_address || job.destination?.address || '—'));
  body.appendChild(detail('jobs.detail.recipient', job.recipient?.name || '—'));
  if (job.recipient?.phone) body.appendChild(detail('jobs.detail.recipientPhone', job.recipient.phone, 'code'));
  body.appendChild(detail('jobs.detail.package', packageText(job)));
  const price = jobPrice(job);
  body.appendChild(detail('jobs.detail.price', price === undefined || price === null ? '—' : formatMoney(price)));
  body.appendChild(detail('jobs.detail.payment', label('payment', job.payment_method)));
  body.appendChild(detail('jobs.detail.escrow', job.locked_escrow_amount === undefined ? '—' : formatMoney(job.locked_escrow_amount)));
  const flags = job.reconciliation || job.reconciliation_flags;
  body.appendChild(detail('jobs.detail.reconciliation', flagsText(flags)));
  body.appendChild(detail('jobs.detail.created', dateText(job.created_at)));
  body.appendChild(detail('jobs.detail.updated', dateText(job.updated_at)));
}

// canCancel: one with a courier takes more than one nobody has taken yet.
function canCancel(job) {
  return CANCELLABLE.has(job.status) && can(job.employee_id || job.courier ? 'jobs.cancel_active' : 'jobs.cancel');
}

// revealJobPhones asks for a reason and shows the phones the service masked.
// The service records who read them and why.
export function revealJobPhones(job) {
  return confirmWithReason({
    id: 'job-reveal-phones-dialog',
    title: t('jobs.reveal.title'),
    description: t('jobs.reveal.description'),
    reasonLabel: t('jobs.reveal.reason'),
    reasonPlaceholder: t('jobs.reveal.placeholder'),
    requiredText: t('jobs.reveal.required'),
    submitLabel: t('jobs.reveal.submit'),
    cancelLabel: t('jobs.reveal.close'),
    onConfirm: async ({ reason }) => {
      const res = await api(`/api/jobs/${encodeURIComponent(job.id)}/reveal-phones`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      if (!res.ok) throw new Error(await readError(res, t('jobs.reveal.failed')));
      const phones = await res.json();
      if (state.jobsState.currentId !== job.id) return; // another job was opened meanwhile
      renderJobBody({
        ...job,
        customer_phone: phones.customer_phone,
        courier_phone: phones.courier_phone,
        recipient: { ...job.recipient, phone: phones.recipient_phone },
      });
      hide(document.getElementById('job-detail-reveal-phones'));
    },
  });
}

const detail = (labelKey, value, tag) => detailRow(t(labelKey), value, tag);

export function openJobCancelDialog(job) {
  if (job && !canCancel(job)) return askApproval({ action: 'job.cancel', targetId: job.id });
  state.jobsState.cancelTarget = job;
  const target = document.getElementById('job-cancel-target');
  if (target) target.textContent = job ? `${job.id || ''} — ${job.customer_name || job.user_id || ''}` : '';
  const reason = document.getElementById('job-cancel-reason');
  if (reason) reason.value = '';
  hide(document.getElementById('job-cancel-error'));
  openDialog('job-cancel-dialog');
}

export async function submitJobCancel() {
  const job = state.jobsState.cancelTarget;
  if (!job) return;
  const reasonEl = document.getElementById('job-cancel-reason');
  const reason = reasonEl ? reasonEl.value.trim() : '';
  if (!reason) {
    const err = document.getElementById('job-cancel-error');
    if (err) {
      err.textContent = t('jobs.cancel.required');
      show(err);
    }
    return;
  }

  try {
    const res = await api(`/api/jobs/${encodeURIComponent(job.id)}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) {
      const msg = await readError(res, t('label.failed'));
      const err = document.getElementById('job-cancel-error');
      if (err) {
        err.textContent = msg;
        show(err);
      }
      return;
    }

    state.jobsState.cancelTarget = null;
    closeDialog('job-cancel-dialog');
    closeDialog('job-detail-dialog');
    loadJobs();
  } catch (e) {
    if (isUnauthorized(e)) return;
    const err = document.getElementById('job-cancel-error');
    if (err) {
      err.textContent = t('jobs.cancel.failed', { error: e.message || t('label.network') });
      show(err);
    }
  }
}

export function openJobCodDialog(job) {
  if (job && !can('disputes.decide')) return askApproval({ action: 'job.complete_stuck_cod', targetId: job.id });
  state.jobsState.codTarget = job;
  const target = document.getElementById('job-cod-target');
  if (target) target.textContent = job ? `${job.id || ''} — ${job.customer_name || job.user_id || ''}` : '';
  const reason = document.getElementById('job-cod-reason');
  if (reason) reason.value = '';
  hide(document.getElementById('job-cod-error'));
  openDialog('job-cod-dialog');
}

export async function submitJobCod() {
  const job = state.jobsState.codTarget;
  if (!job) return;
  const reasonEl = document.getElementById('job-cod-reason');
  const reason = reasonEl ? reasonEl.value.trim() : '';
  if (!reason) {
    const err = document.getElementById('job-cod-error');
    if (err) {
      err.textContent = t('jobs.cod.required');
      show(err);
    }
    return;
  }

  try {
    const res = await api(`/api/jobs/${encodeURIComponent(job.id)}/complete-stuck-cod`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) {
      const msg = await readError(res, t('label.failed'));
      const err = document.getElementById('job-cod-error');
      if (err) {
        err.textContent = msg;
        show(err);
      }
      return;
    }

    state.jobsState.codTarget = null;
    closeDialog('job-cod-dialog');
    closeDialog('job-detail-dialog');
    loadJobs();
  } catch (e) {
    if (isUnauthorized(e)) return;
    const err = document.getElementById('job-cod-error');
    if (err) {
      err.textContent = t('jobs.cod.failed', { error: e.message || t('label.network') });
      show(err);
    }
  }
}

export function wire() {
  const refresh = document.getElementById('refresh-jobs-btn');
  if (refresh) refresh.addEventListener('click', loadJobs);

  const form = document.getElementById('jobs-filter-form');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      applyFilters();
    });
  }
  const reset = document.getElementById('jobs-reset-btn');
  if (reset) reset.addEventListener('click', () => {
    document.getElementById('jobs-id-input').value = '';
    document.getElementById('jobs-customer-input').value = '';
    document.getElementById('jobs-status-filter').value = '';
    document.getElementById('jobs-from-input').value = '';
    document.getElementById('jobs-to-input').value = '';
    applyFilters();
  });

  const prev = document.getElementById('jobs-prev-btn');
  if (prev) prev.addEventListener('click', () => changePage(state.jobsState, -1, loadJobs));
  const next = document.getElementById('jobs-next-btn');
  if (next) next.addEventListener('click', () => changePage(state.jobsState, +1, loadJobs));

  const detailClose = document.getElementById('job-detail-close');
  if (detailClose) detailClose.addEventListener('click', () => closeDialog('job-detail-dialog'));

  const detailCancel = document.getElementById('job-detail-cancel-job');
  if (detailCancel) {
    detailCancel.addEventListener('click', () => {
      const job = state.jobsState.current;
      openJobCancelDialog(job);
    });
  }
  const detailCod = document.getElementById('job-detail-complete-cod');
  if (detailCod) {
    detailCod.addEventListener('click', () => {
      const job = state.jobsState.current;
      openJobCodDialog(job);
    });
  }

  const cancelClose = document.getElementById('job-cancel-cancel');
  if (cancelClose) cancelClose.addEventListener('click', () => closeDialog('job-cancel-dialog'));
  const cancelSubmit = document.getElementById('job-cancel-submit');
  if (cancelSubmit) cancelSubmit.addEventListener('click', submitJobCancel);

  const codClose = document.getElementById('job-cod-cancel');
  if (codClose) codClose.addEventListener('click', () => closeDialog('job-cod-dialog'));
  const codSubmit = document.getElementById('job-cod-submit');
  if (codSubmit) codSubmit.addEventListener('click', submitJobCod);
}

// applyFilters reads the filter form into the state of the page.
export function applyFilters({ load = true } = {}) {
  const st = state.jobsState;
  st.jobId = document.getElementById('jobs-id-input').value.trim();
  st.customerId = document.getElementById('jobs-customer-input').value.trim();
  st.status = document.getElementById('jobs-status-filter').value;
  st.from = document.getElementById('jobs-from-input').value;
  st.to = document.getElementById('jobs-to-input').value;
  st.page = 1;
  if (load) loadJobs();
}
