// Accounts directory & suspensions (ADR-0022): search, role/status filters,
// suspend / reactivate with mandatory reason, KYC docs viewer entry point.

import { api, isUnauthorized, readError } from '../core/api.js';
import { show, hide, el, detailRow, badge, verificationBadgeClass } from '../core/dom.js';
import { formatDate } from '../core/format.js';
import { addTranslations, t } from '../core/i18n.js';
import { label, verificationLabel } from '../core/labels.js';
import { askApproval, askText } from '../core/approvals.js';
import { can } from '../core/roles.js';
import state from '../core/state.js';
import { openDialog, closeDialog } from '../core/ui/dialog.js';
import { tableController, changePage } from '../core/ui/table.js';
import { openUserDocsDialog } from './kycdocs.js';
import { toast } from '../core/ui/toast.js';

addTranslations('accounts', {
  ar: {
    col: {
      user: 'المستخدم',
      role: 'الدور',
      verification: 'التوثيق',
      standing: 'الحالة',
      created: 'تاريخ الإنشاء',
      action: 'إجراء',
    },
    drawer: {
      title: 'تفاصيل الحساب',
      close: 'إغلاق',
      username: 'اسم المستخدم',
      email: 'البريد الإلكتروني',
      role: 'الدور',
      id: 'معرف المستخدم',
      kyc: 'حالة التوثيق',
      standing: 'حالة الحساب',
      suspensionReason: 'سبب الإيقاف',
      created: 'تاريخ الإنشاء',
      kycDocs: 'مستندات التوثيق',
      suspend: 'إيقاف الحساب',
      reactivate: 'إعادة التفعيل',
      active: 'نشط',
      suspended: 'موقوف',
      none: 'لا يوجد',
    },
    title: 'الحسابات',
    refresh: 'تحديث',
    filter: 'بحث',
    reset: 'مسح',
    search: 'اسم المستخدم أو الإيميل أو المعرف',
    allRoles: 'كل الأدوار',
    noName: '(من غير اسم)',
    empty: 'مفيش حسابات بالبحث ده.',
    loadFailed: 'الحسابات ما اتحملتش: {error}',
    reason: 'السبب: {reason}',
    docs: 'المستندات',
    suspendAction: 'إيقاف…',
    reactivateAction: 'إعادة تفعيل…',
    target: '{name} ({email})، {role}، معرف {id}',
    suspend: {
      title: 'إيقاف الحساب',
      warning: 'صاحب الحساب هيخرج فوراً من كل الأجهزة ومش هيقدر يدخل تاني.',
      reason: 'سبب الإيقاف',
      placeholder: 'اشرح ليه الحساب بيتوقف',
      required: 'سبب الإيقاف مطلوب.',
      submit: 'إيقاف الحساب',
      failed: 'الحساب ما اتوقفش: {error}',
      done: 'الحساب اتوقف.',
    },
    reactivate: {
      title: 'إعادة تفعيل الحساب',
      info: 'صاحب الحساب هيقدر يدخل تاني على طول.',
      reason: 'السبب (اختياري)',
      placeholder: 'ملاحظات أو تفاصيل التظلم',
      submit: 'إعادة التفعيل',
      failed: 'الحساب ما اتفعلش: {error}',
      done: 'الحساب رجع يشتغل.',
    },
  },
  en: {
    col: {
      user: 'User',
      role: 'Role',
      verification: 'Verification',
      standing: 'Standing',
      created: 'Created',
      action: 'Action',
    },
    drawer: {
      title: 'Account details',
      close: 'Close',
      username: 'Username',
      email: 'Email',
      role: 'Role',
      id: 'User ID',
      kyc: 'Verification status',
      standing: 'Account status',
      suspensionReason: 'Suspension reason',
      created: 'Created',
      kycDocs: 'KYC documents',
      suspend: 'Suspend account',
      reactivate: 'Reactivate account',
      active: 'Active',
      suspended: 'Suspended',
      none: 'None',
    },
    title: 'Accounts',
    refresh: 'Refresh',
    filter: 'Search',
    reset: 'Reset',
    search: 'Username, email or user ID',
    allRoles: 'All roles',
    noName: '(no username)',
    empty: 'No accounts match this search.',
    loadFailed: 'Failed to load accounts: {error}',
    reason: 'Reason: {reason}',
    docs: 'Documents',
    suspendAction: 'Suspend…',
    reactivateAction: 'Reactivate…',
    target: '{name} ({email}), {role}, ID {id}',
    suspend: {
      title: 'Suspend account',
      warning: 'The account holder is signed out of every device at once and cannot sign in again.',
      reason: 'Reason for suspension',
      placeholder: 'Explain why this account is being suspended',
      required: 'A reason is required to suspend an account.',
      submit: 'Suspend account',
      failed: 'The account was not suspended: {error}',
      done: 'The account was suspended.',
    },
    reactivate: {
      title: 'Reactivate account',
      info: 'The account holder can sign in again right away.',
      reason: 'Reason (optional)',
      placeholder: 'Notes or appeal details',
      submit: 'Reactivate account',
      failed: 'The account was not reactivated: {error}',
      done: 'The account is active again.',
    },
  },
});

export async function loadAccounts() {
  hide(document.getElementById('accounts-error'));

  const st = state.accountsState;
  const params = new URLSearchParams({
    page: String(st.page),
    limit: String(st.limit),
  });
  if (st.search) params.set('search', st.search);
  if (st.role) params.set('role', st.role);
  if (st.status) params.set('status', st.status);

  let data;
  try {
    const res = await api(`/api/accounts?${params.toString()}`);
    if (!res.ok) throw new Error(`accounts request failed (${res.status})`);
    data = await res.json();
  } catch (e) {
    if (isUnauthorized(e)) return;
    const err = document.getElementById('accounts-error');
    err.textContent = t('accounts.loadFailed', { error: e.message });
    show(err);
    return;
  }

  const accounts = data.accounts || [];
  st.total = data.total || 0;
  st.rows = accounts;

  const table = tableController({
    tbody: document.querySelector('#accounts-table tbody'),
    countText: document.getElementById('accounts-count'),
    pageInfo: document.getElementById('accounts-page-info'),
    prevBtn: document.getElementById('accounts-prev-btn'),
    nextBtn: document.getElementById('accounts-next-btn'),
  });

  table.renderRows({
    rows: accounts,
    colCount: 6,
    emptyText: 'No matching accounts found.',
    renderRow: accountRow,
  });

  table.updatePagination({ items: accounts.length, total: st.total, page: st.page, limit: st.limit });
}

function accountRow(acc) {
  const tr = document.createElement('tr');

  // User Info
  const userTd = document.createElement('td');
  userTd.innerHTML = `<strong></strong><br><span class="muted"></span><br><code class="id-tag"></code>`;
  userTd.querySelector('strong').textContent = acc.username || t('accounts.noName');
  userTd.querySelector('.muted').textContent = acc.email || '';
  userTd.querySelector('.id-tag').textContent = acc.id || '';
  tr.appendChild(userTd);

  // Role
  const roleTd = document.createElement('td');
  roleTd.textContent = label('role', acc.role);
  tr.appendChild(roleTd);

  // Verification
  const kycTd = document.createElement('td');
  const vStatus = acc.kyc_status || acc.kye_status;
  kycTd.appendChild(vStatus ? badge(verificationBadgeClass(vStatus), verificationLabel(vStatus)) : el('span', 'muted', verificationLabel(vStatus)));
  tr.appendChild(kycTd);

  // Standing / Account Status
  const standingTd = document.createElement('td');
  const isSuspended = acc.account_status === 'suspended' || !acc.is_active;
  if (isSuspended) {
    standingTd.appendChild(badge('badge-suspended', t('label.account.suspended')));
    if (acc.suspension_reason) {
      const reasonSpan = document.createElement('div');
      reasonSpan.className = 'reason-note';
      reasonSpan.textContent = t('accounts.reason', { reason: acc.suspension_reason });
      standingTd.appendChild(reasonSpan);
    }
  } else {
    standingTd.appendChild(badge('badge-active', t('label.account.active')));
  }
  tr.appendChild(standingTd);

  // Created Date
  const dateTd = document.createElement('td');
  dateTd.className = 'muted small';
  dateTd.textContent = formatDate(acc.created_at);
  tr.appendChild(dateTd);

  // Actions
  const actionTd = document.createElement('td');
  const kycDocsBtn = document.createElement('button');
  kycDocsBtn.type = 'button';
  kycDocsBtn.className = 'btn-sm secondary';
  kycDocsBtn.textContent = t('accounts.docs');
  kycDocsBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    openUserDocsDialog(acc);
  });
  if (can('manager')) actionTd.appendChild(kycDocsBtn);

  if (isSuspended) {
    const reactivateBtn = document.createElement('button');
    reactivateBtn.type = 'button';
    reactivateBtn.className = 'btn-sm';
    reactivateBtn.textContent = askText(t('accounts.reactivateAction'));
    reactivateBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openReactivateDialog(acc);
    });
    actionTd.appendChild(reactivateBtn);
  } else {
    const suspendBtn = document.createElement('button');
    suspendBtn.type = 'button';
    suspendBtn.className = 'btn-sm danger';
    suspendBtn.textContent = askText(t('accounts.suspendAction'));
    suspendBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openSuspendDialog(acc);
    });
    actionTd.appendChild(suspendBtn);
  }
  tr.appendChild(actionTd);

  // The whole row opens the account drawer.
  tr.classList.add('account-row');
  tr.addEventListener('click', () => openAccountDrawer(acc));

  return tr;
}

// openAccountDrawer shows the account detail drawer (overlay) with the
// account's fields and the actions available for its current standing.
export function openAccountDrawer(acc) {
  if (!acc) return;
  state.targetAccount = acc;

  const details = document.getElementById('account-drawer-details');
  if (details) {
    details.textContent = '';
    details.appendChild(detailRow(t('accounts.drawer.username'), acc.username || t('accounts.drawer.none')));
    details.appendChild(detailRow(t('accounts.drawer.email'), acc.email || t('accounts.drawer.none')));
    details.appendChild(detailRow(t('accounts.drawer.role'), label('role', acc.role)));
    details.appendChild(detailRow(t('accounts.drawer.id'), acc.id || '', 'code'));
    const vStatus = verificationLabel(acc.kyc_status || acc.kye_status);
    details.appendChild(detailRow(t('accounts.drawer.kyc'), vStatus));
    const suspended = acc.account_status === 'suspended' || !acc.is_active;
    details.appendChild(detailRow(t('accounts.drawer.standing'), suspended ? t('accounts.drawer.suspended') : t('accounts.drawer.active')));
    if (suspended && acc.suspension_reason) {
      details.appendChild(detailRow(t('accounts.drawer.suspensionReason'), acc.suspension_reason));
    }
    details.appendChild(detailRow(t('accounts.drawer.created'), formatDate(acc.created_at)));
  }

  const actions = document.getElementById('account-drawer-actions');
  if (actions) {
    actions.textContent = '';
  }
  // KYC documents need the manager level; support asks for the rest.
  if (actions) {
    const docsBtn = el('button', 'btn-sm secondary', t('accounts.drawer.kycDocs'));
    docsBtn.type = 'button';
    docsBtn.addEventListener('click', () => openUserDocsDialog(acc));
    if (can('manager')) actions.appendChild(docsBtn);

    const suspended = acc.account_status === 'suspended' || !acc.is_active;
    const actionBtn = el('button', suspended ? 'btn-sm' : 'btn-sm danger', askText(suspended ? t('accounts.drawer.reactivate') : t('accounts.drawer.suspend')));
    actionBtn.type = 'button';
    actionBtn.addEventListener('click', () => {
      if (suspended) openReactivateDialog(acc);
      else openSuspendDialog(acc);
    });
    actions.appendChild(actionBtn);
  }

  const err = document.getElementById('account-drawer-error');
  if (err) {
    err.textContent = '';
    err.hidden = true;
  }

  show(document.getElementById('account-drawer'));
  show(document.getElementById('account-drawer-backdrop'));
}

// closeAccountDrawer hides the drawer and its backdrop.
export function closeAccountDrawer() {
  hide(document.getElementById('account-drawer'));
  hide(document.getElementById('account-drawer-backdrop'));
}

function targetText(acc) {
  return t('accounts.target', { name: acc.username || t('accounts.noName'), email: acc.email, role: label('role', acc.role), id: acc.id });
}

export function openSuspendDialog(acc) {
  if (!can('manager')) return askApproval({ action: 'account.suspend', targetId: acc.id });
  state.targetAccount = acc;
  document.getElementById('suspend-target').textContent =
    targetText(acc);
  document.getElementById('suspend-reason').value = '';
  hide(document.getElementById('suspend-error'));
  openDialog('suspend-dialog');
}

export async function submitSuspend() {
  if (!state.targetAccount) return;
  const reason = document.getElementById('suspend-reason').value.trim();
  if (!reason) {
    const err = document.getElementById('suspend-error');
    err.textContent = t('accounts.suspend.required');
    show(err);
    return;
  }

  try {
    const res = await api('/api/accounts/suspend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: state.targetAccount.id,
        reason,
      }),
    });

    if (!res.ok) {
      const msg = await readError(res, t('label.failed'));
      const err = document.getElementById('suspend-error');
      err.textContent = msg;
      show(err);
      return;
    }

    closeDialog('suspend-dialog');
    toast(t('accounts.suspend.done'), 'ok');
    closeAccountDrawer();
    loadAccounts();
  } catch (e) {
    if (isUnauthorized(e)) return;
    const err = document.getElementById('suspend-error');
    if (err) {
      err.textContent = t('accounts.suspend.failed', { error: e.message || t('label.network') });
      show(err);
    } else {
      toast(t('accounts.suspend.failed', { error: e.message || t('label.network') }), 'error');
    }
  }
}

export function openReactivateDialog(acc) {
  if (!can('manager')) return askApproval({ action: 'account.reactivate', targetId: acc.id });
  state.targetAccount = acc;
  document.getElementById('reactivate-target').textContent =
    targetText(acc);
  document.getElementById('reactivate-reason').value = '';
  hide(document.getElementById('reactivate-error'));
  openDialog('reactivate-dialog');
}

export async function submitReactivate() {
  if (!state.targetAccount) return;
  const reason = document.getElementById('reactivate-reason').value.trim();

  try {
    const res = await api('/api/accounts/reactivate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: state.targetAccount.id,
        reason,
      }),
    });

    if (!res.ok) {
      const msg = await readError(res, t('label.failed'));
      const err = document.getElementById('reactivate-error');
      err.textContent = msg;
      show(err);
      return;
    }

    closeDialog('reactivate-dialog');
    toast(t('accounts.reactivate.done'), 'ok');
    closeAccountDrawer();
    loadAccounts();
  } catch (e) {
    if (isUnauthorized(e)) return;
    const err = document.getElementById('reactivate-error');
    if (err) {
      err.textContent = t('accounts.reactivate.failed', { error: e.message || t('label.network') });
      show(err);
    } else {
      toast(t('accounts.reactivate.failed', { error: e.message || t('label.network') }), 'error');
    }
  }
}

export function wire() {
  const refresh = document.getElementById('refresh-accounts-btn');
  if (refresh) refresh.addEventListener('click', loadAccounts);

  const form = document.getElementById('accounts-filter-form');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      applyFilters();
    });
  }
  const reset = document.getElementById('accounts-reset-btn');
  if (reset) reset.addEventListener('click', () => {
    document.getElementById('accounts-search-input').value = '';
    document.getElementById('accounts-role-filter').value = '';
    document.getElementById('accounts-status-filter').value = '';
    applyFilters();
  });

  const prev = document.getElementById('accounts-prev-btn');
  if (prev) prev.addEventListener('click', () => changePage(state.accountsState, -1, loadAccounts));
  const next = document.getElementById('accounts-next-btn');
  if (next) next.addEventListener('click', () => changePage(state.accountsState, +1, loadAccounts));

  const drawerClose = document.getElementById('account-drawer-close');
  if (drawerClose) drawerClose.addEventListener('click', closeAccountDrawer);
  const drawerBackdrop = document.getElementById('account-drawer-backdrop');
  if (drawerBackdrop) drawerBackdrop.addEventListener('click', closeAccountDrawer);

  const suspendCancel = document.getElementById('suspend-cancel');
  if (suspendCancel) suspendCancel.addEventListener('click', () => closeDialog('suspend-dialog'));
  const suspendSubmit = document.getElementById('suspend-submit');
  if (suspendSubmit) suspendSubmit.addEventListener('click', submitSuspend);

  const reactivateCancel = document.getElementById('reactivate-cancel');
  if (reactivateCancel) reactivateCancel.addEventListener('click', () => closeDialog('reactivate-dialog'));
  const reactivateSubmit = document.getElementById('reactivate-submit');
  if (reactivateSubmit) reactivateSubmit.addEventListener('click', submitReactivate);
}

function applyFilters() {
  const st = state.accountsState;
  st.search = document.getElementById('accounts-search-input').value.trim();
  st.role = document.getElementById('accounts-role-filter').value;
  st.status = document.getElementById('accounts-status-filter').value;
  st.page = 1;
  loadAccounts();
}
