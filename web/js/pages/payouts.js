// Payout requests: tenant payout list with status filter and rejection with
// a mandatory reason (1-1000 chars).

import { api, isUnauthorized, readError } from '../core/api.js';
import { badge, el, hide, idTag, note, show } from '../core/dom.js';
import { formatDateTime, formatMoney } from '../core/format.js';
import { addTranslations, t } from '../core/i18n.js';
import { label } from '../core/labels.js';
import { loadPeople, person } from '../core/links.js';
import { can } from '../core/roles.js';
import state from '../core/state.js';
import { changePage, rowActions, tableController, tableRow } from '../core/ui/table.js';
import { openDialog, closeDialog, confirmWithReason } from '../core/ui/dialog.js';
import { toast } from '../core/ui/toast.js';
import { refreshBadgeCounts } from './tickets.js';

addTranslations('payouts', {
  ar: {
    title: 'طلبات صرف الأرباح',
    refresh: 'تحديث',
    filter: 'بحث',
    reset: 'مسح',
    empty: 'لا توجد طلبات صرف.',
    loadFailed: 'فشل تحميل طلبات الصرف: {error}',
    col: {
      id: 'معرف الطلب',
      tenant: 'التاجر',
      amount: 'المبلغ',
      method: 'الطريقة',
      status: 'الحالة',
      created: 'تاريخ الطلب',
      action: 'إجراء',
    },
    reject: 'رفض…',
    reveal: {
      action: 'إظهار الحساب',
      title: 'إظهار بيانات حساب الصرف',
      description: 'هيظهر رقم الحساب كامل، والسبب هيتسجل باسمك.',
      reason: 'السبب',
      placeholder: 'مثلاً: تحويل المبلغ للتاجر',
      required: 'السبب مطلوب.',
      close: 'إلغاء',
      failed: 'الحساب ما ظهرش',
    },
    rejectDialog: {
      title: 'رفض طلب الصرف',
      warning: 'المبلغ هيرجع لمحفظة التاجر.',
      placeholder: 'مثلاً: بيانات الحساب غلط',
      target: 'طلب {id}، تاجر {tenant}، {amount}',
      reason: 'سبب الرفض',
      submit: 'تأكيد الرفض',
      close: 'إلغاء',
      required: 'سبب الرفض مطلوب.',
      tooLong: 'السبب يتجاوز الحد الأقصى (1000 حرف).',
      failed: 'فشل رفض طلب الصرف: {error}',
      done: 'تم رفض طلب الصرف.',
    },
  },
  en: {
    title: 'Tenant payout requests',
    refresh: 'Refresh',
    filter: 'Filter',
    reset: 'Reset',
    empty: 'No payout requests found.',
    loadFailed: 'Failed to load payouts: {error}',
    col: {
      id: 'Payout ID',
      tenant: 'Tenant',
      amount: 'Amount',
      method: 'Method',
      status: 'Status',
      created: 'Requested at',
      action: 'Action',
    },
    reject: 'Reject…',
    reveal: {
      action: 'Show account',
      title: 'Show the payout account',
      description: 'The full account number will be shown. Your reason is recorded.',
      reason: 'Reason',
      placeholder: 'For example: transferring the amount to the tenant',
      required: 'A reason is required.',
      close: 'Cancel',
      failed: 'The account could not be shown',
    },
    rejectDialog: {
      title: 'Reject payout request',
      warning: 'The amount goes back to the tenant wallet.',
      placeholder: 'For example: wrong account details',
      target: 'Payout {id}, tenant {tenant}, {amount}',
      reason: 'Reason for rejection',
      submit: 'Confirm rejection',
      close: 'Cancel',
      required: 'A reason is required for rejection.',
      tooLong: 'The reason exceeds the maximum length of 1000 characters.',
      failed: 'Failed to reject the payout: {error}',
      done: 'The payout request was rejected.',
    },
  },
});

export async function loadPayouts() {
  const st = state.payoutsState;
  const params = new URLSearchParams();
  if (st.status) params.set('status', st.status);
  params.set('page', st.page);
  params.set('limit', st.limit);

  let data;
  try {
    const res = await api(`/api/payouts?${params.toString()}`);
    if (!res.ok) throw new Error(`payouts request failed (${res.status})`);
    data = await res.json();
    await loadPeople((data.payouts || []).map((p) => p.tenant_id));
  } catch (e) {
    if (isUnauthorized(e)) return;
    const err = document.getElementById('payouts-error');
    if (err) {
      err.textContent = t('payouts.loadFailed', { error: e.message });
      show(err);
    }
    return;
  }

  const payouts = Array.isArray(data.payouts) ? data.payouts : [];
  st.total = data.total || 0;
  st.rows = payouts;

  const table = tableController({
    tbody: document.querySelector('#payouts-table tbody'),
    countText: document.getElementById('payouts-count'),
    pageInfo: document.getElementById('payouts-page-info'),
    prevBtn: document.getElementById('payouts-prev-btn'),
    nextBtn: document.getElementById('payouts-next-btn'),
  });

  table.renderRows({
    rows: payouts,
    colCount: 7,
    emptyText: t('payouts.empty'),
    renderRow: payoutRow,
  });

  table.updatePagination({ items: payouts.length, total: st.total, page: st.page, limit: st.limit });

  hide(document.getElementById('payouts-error'));
}

const PAYOUT_BADGE = { paid: 'badge-paid', approved: 'badge-paid', rejected: 'badge-cancelled' };

function payoutRow(p) {
  const method = [label('payoutMethod', p.payout_method)];
  // Only a masked account is shown: a service that still sends the full
  // number must not put it on the page.
  const account = String(p.account_details || '');
  if (account.startsWith('••••')) {
    const line = el('div', 'entity-line');
    const accountEl = el('code', 'nowrap', account);
    line.appendChild(accountEl);
    if (can('payouts.reveal')) {
      const showBtn = el('button', 'link small', t('payouts.reveal.action'));
      showBtn.type = 'button';
      showBtn.addEventListener('click', () => revealPayoutAccount(p, accountEl, showBtn));
      line.appendChild(showBtn);
    }
    method.push(line);
  }
  return tableRow(
    el('strong', 'nowrap', formatMoney(p.amount)),
    person(p.tenant_id),
    method,
    [badge(PAYOUT_BADGE[p.status] || 'badge-pending', label('payout', p.status || 'requested')),
      p.status === 'rejected' && p.rejection_reason ? note(p.rejection_reason) : null],
    el('span', 'nowrap', formatDateTime(p.created_at)),
    idTag(p.id),
    p.status === 'requested' && can('payouts.decide') ? rowActions([t('payouts.reject'), 'danger', () => openRejectPayoutDialog(p)]) : '',
  );
}

// revealPayoutAccount asks an admin for a reason and shows the full account
// of one payout. The service records who read it and why.
export function revealPayoutAccount(payout, accountEl, showBtn) {
  return confirmWithReason({
    id: 'payout-reveal-dialog',
    title: t('payouts.reveal.title'),
    description: t('payouts.reveal.description'),
    reasonLabel: t('payouts.reveal.reason'),
    reasonPlaceholder: t('payouts.reveal.placeholder'),
    requiredText: t('payouts.reveal.required'),
    submitLabel: t('payouts.reveal.action'),
    cancelLabel: t('payouts.reveal.close'),
    onConfirm: async ({ reason }) => {
      const res = await api('/api/payouts/reveal-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payout_id: payout.id, reason }),
      });
      if (!res.ok) throw new Error(await readError(res, t('payouts.reveal.failed')));
      const data = await res.json();
      accountEl.textContent = data.account_details || '—';
      hide(showBtn);
    },
  });
}

export function openRejectPayoutDialog(payout) {
  state.activeRejectPayout = payout;
  const target = document.getElementById('reject-payout-target');
  if (target) {
    target.textContent = t('payouts.rejectDialog.target', {
      id: payout.id,
      tenant: payout.tenant_id,
      amount: formatMoney(payout.amount),
    });
  }
  const reason = document.getElementById('reject-payout-reason');
  if (reason) reason.value = '';
  hide(document.getElementById('reject-payout-error'));
  openDialog('reject-payout-modal');
}

export async function submitRejectPayout() {
  if (!state.activeRejectPayout) return;
  const reason = document.getElementById('reject-payout-reason').value.trim();
  const errEl = document.getElementById('reject-payout-error');

  if (!reason) {
    errEl.textContent = t('payouts.rejectDialog.required');
    show(errEl);
    return;
  }
  if (reason.length > 1000) {
    errEl.textContent = t('payouts.rejectDialog.tooLong');
    show(errEl);
    return;
  }

  const submitBtn = document.getElementById('reject-payout-submit');
  submitBtn.disabled = true;
  submitBtn.textContent = `${t('payouts.rejectDialog.submit')}…`;

  try {
    const res = await api('/api/payouts/reject', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        payout_id: state.activeRejectPayout.id,
        reason,
      }),
    });
    if (!res.ok) {
      throw new Error(await readError(res, t('label.failed')));
    }
    closeDialog('reject-payout-modal');
    state.activeRejectPayout = null;
    toast(t('payouts.rejectDialog.done'), 'ok');
    loadPayouts();
    refreshBadgeCounts();
  } catch (err) {
    if (isUnauthorized(err)) return;
    errEl.textContent = t('payouts.rejectDialog.failed', { error: err.message });
    show(errEl);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = t('payouts.rejectDialog.submit');
  }
}

export function wire() {
  const refresh = document.getElementById('refresh-payouts-btn');
  if (refresh) refresh.addEventListener('click', loadPayouts);

  const form = document.getElementById('payouts-filter-form');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      applyFilters();
    });
  }
  const reset = document.getElementById('payouts-reset-btn');
  if (reset) reset.addEventListener('click', () => {
    document.getElementById('payouts-status-filter').value = '';
    applyFilters();
  });

  const prev = document.getElementById('payouts-prev-btn');
  if (prev) prev.addEventListener('click', () => changePage(state.payoutsState, -1, loadPayouts));
  const next = document.getElementById('payouts-next-btn');
  if (next) next.addEventListener('click', () => changePage(state.payoutsState, +1, loadPayouts));

  const cancelBtn = document.getElementById('reject-payout-cancel');
  if (cancelBtn) cancelBtn.addEventListener('click', () => closeDialog('reject-payout-modal'));
  const submitBtn = document.getElementById('reject-payout-submit');
  if (submitBtn) submitBtn.addEventListener('click', submitRejectPayout);
}

// applyFilters reads the filter form into the state of the page.
export function applyFilters({ load = true } = {}) {
  const st = state.payoutsState;
  st.status = document.getElementById('payouts-status-filter').value;
  st.page = 1;
  if (load) loadPayouts();
}
