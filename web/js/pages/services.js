// Services marketplace moderation (ADMIN_API § 4): list services with their
// moderation state and act on them — hide, unhide or remove the photo. Every
// action requires a mandatory reason and is audited upstream
// (service.hide / service.unhide / service.photo_remove).
//
// XSS rule: every API value reaches the DOM through textContent only.

import { api, isUnauthorized, readError } from '../core/api.js';
import { badge, el, entity, hide, idTag, note, show } from '../core/dom.js';
import { addTranslations, t } from '../core/i18n.js';
import { askApproval, orAsk } from '../core/approvals.js';
import { filterFromLink } from '../core/filters.js';
import { formatMoney } from '../core/format.js';
import { label } from '../core/labels.js';
import { loadPeople, person } from '../core/links.js';
import { can } from '../core/roles.js';
import * as router from '../core/router.js';
import { loadStaff, staffName } from '../core/staff.js';
import state from '../core/state.js';
import { openDialog, closeDialog } from '../core/ui/dialog.js';
import { changePage, openRow, rowActions, rowName, tableController, tableRow } from '../core/ui/table.js';

addTranslations('services', {
  ar: {
    tenantId: 'معرف المالك',
    name: 'اسم الخدمة',
    anyPhoto: 'بصورة ومن غير',
    withPhoto: 'ليها صورة',
    withoutPhoto: 'من غير صورة',
    anyVisibility: 'ظاهرة ومخفية',
    title: 'خدمات السوق',
    refresh: 'تحديث',
    filter: 'بحث',
    reset: 'مسح',
    empty: 'لا توجد خدمات مطابقة.',
    col: {
      service: 'الخدمة',
      tenant: 'المالك',
      kind: 'النوع والسعر',
      photo: 'الصورة',
      status: 'الظهور',
      action: 'إجراء',
    },
    price: '{base} و{km} للكيلو',
    visible: 'ظاهرة',
    hidden: 'مخفية',
    hiddenBy: 'أخفاها',
    hide: 'إخفاء الخدمة',
    unhide: 'إعادة الظهور',
    removePhoto: 'حذف الصورة',
    loadFailed: 'فشل تحميل الخدمات: {error}',
    action: {
      hideTitle: 'إخفاء الخدمة',
      unhideTitle: 'إعادة ظهور الخدمة',
      photoTitle: 'حذف صورة الخدمة',
      reason: 'السبب',
      submit: 'تأكيد',
      close: 'إلغاء',
      required: 'السبب مطلوب.',
      failed: 'فشل تنفيذ الإجراء: {error}',
    },
  },
  en: {
    tenantId: 'Tenant ID',
    name: 'Service name',
    anyPhoto: 'Any photo',
    withPhoto: 'With photo',
    withoutPhoto: 'Without photo',
    anyVisibility: 'Any visibility',
    title: 'Marketplace Services',
    refresh: 'Refresh',
    filter: 'Filter',
    reset: 'Reset',
    empty: 'No matching services found.',
    col: {
      service: 'Service',
      tenant: 'Tenant',
      kind: 'Type and price',
      photo: 'Photo',
      status: 'Visibility',
      action: 'Action',
    },
    price: '{base} and {km} per km',
    visible: 'Visible',
    hidden: 'Hidden',
    hiddenBy: 'Hidden by',
    hide: 'Hide service',
    unhide: 'Unhide service',
    removePhoto: 'Remove photo',
    loadFailed: 'Failed to load services: {error}',
    action: {
      hideTitle: 'Hide service',
      unhideTitle: 'Unhide service',
      photoTitle: 'Remove service photo',
      reason: 'Reason',
      submit: 'Confirm',
      close: 'Cancel',
      required: 'A reason is required.',
      failed: 'Action failed: {error}',
    },
  },
});

// The three moderation actions share one dialog.
const ACTIONS = {
  hide: { title: 'services.action.hideTitle', audit: 'service.hide', endpoint: (id) => `/api/services/${encodeURIComponent(id)}/hide` },
  unhide: { title: 'services.action.unhideTitle', audit: 'service.unhide', endpoint: (id) => `/api/services/${encodeURIComponent(id)}/unhide` },
  photo: { title: 'services.action.photoTitle', audit: 'service.photo_remove', endpoint: (id) => `/api/services/${encodeURIComponent(id)}/photo/remove` },
};

// showServices is the page; #/services?tenant= lists those of one owner.
export function showServices(params) {
  if (filterFromLink('services', params, { tenant: 'services-tenant-input' })) applyServiceFilters({ load: false });
  return loadServices();
}

export async function loadServices() {
  hide(document.getElementById('services-error'));

  const st = state.servicesState;
  const params = new URLSearchParams({
    page: String(st.page),
    limit: String(st.limit),
  });
  if (st.tenantId) params.set('tenant_id', st.tenantId);
  if (st.name) params.set('name', st.name);
  if (st.hasPhoto) params.set('has_photo', st.hasPhoto);
  if (st.hidden) params.set('hidden', st.hidden);

  let data;
  try {
    const res = await api(`/api/services?${params.toString()}`);
    if (!res.ok) throw new Error(`services request failed (${res.status})`);
    data = await res.json();
    await Promise.all([loadStaff(), loadPeople((data.services || []).map((s) => s.tenant_id))]);
  } catch (e) {
    if (isUnauthorized(e)) return;
    const err = document.getElementById('services-error');
    if (err) {
      err.textContent = t('services.loadFailed', { error: e.message });
      show(err);
    }
    return;
  }

  const services = Array.isArray(data.services) ? data.services : [];
  st.total = data.total || services.length;
  st.rows = services;

  const table = tableController({
    tbody: document.querySelector('#services-table tbody'),
    countText: document.getElementById('services-count'),
    pageInfo: document.getElementById('services-page-info'),
    prevBtn: document.getElementById('services-prev-btn'),
    nextBtn: document.getElementById('services-next-btn'),
  });

  table.renderRows({
    rows: services,
    colCount: 5,
    emptyText: t('services.empty'),
    renderRow: serviceRow,
  });

  table.updatePagination({ items: services.length, total: st.total, page: st.page, limit: st.limit });
}

// serviceStatus is a service's standing: closed when its owner is leaving.
export function serviceStatus(service) {
  const status = service.is_hidden ? 'hidden' : service.owner_closed ? 'closed' : 'visible';
  return { text: t(`label.service.${status}`), className: status === 'visible' ? 'badge-active' : 'badge-suspended' };
}

export function visibilityAction(service) {
  return orAsk(can('services.moderate'), service.is_hidden
    ? [t('services.unhide'), 'secondary', () => openServiceAction(service, 'unhide')]
    : [t('services.hide'), 'danger', () => openServiceAction(service, 'hide')]);
}

export const removePhotoAction = (service) =>
  orAsk(can('services.moderate'), [t('services.removePhoto'), 'danger', () => openServiceAction(service, 'photo')]);

function serviceRow(service) {
  const hidden = service.is_hidden;
  const { text, className } = serviceStatus(service);
  const tr = tableRow(
    entity(rowName(service.name || '—'), idTag(service.id)),
    person(service.tenant_id),
    [label('category', service.category),
      service.tenant_price_per_km || service.base_price || service.tenant_base_price
        ? el('div', 'muted small', t('services.price', { base: formatMoney(service.tenant_base_price || service.base_price), km: formatMoney(service.tenant_price_per_km) })) : null],
    [
      badge(className, text),
      hidden && service.hidden_reason ? note(service.hidden_reason) : null,
      hidden && service.hidden_by ? el('div', 'muted small', `${t('services.hiddenBy')}: ${staffName(service.hidden_by)}`) : null,
    ],
    rowActions(visibilityAction(service)),
  );
  return openRow(tr, () => router.navigate('service', new URLSearchParams({ id: service.id })));
}

// openServiceAction opens the shared moderation dialog for one action.
export function openServiceAction(service, action) {
  const config = ACTIONS[action];
  if (!config || !service) return;
  if (!can('services.moderate')) {
    askApproval({ action: config.audit, targetId: service.id });
    return;
  }
  state.servicesState.actionTarget = service;
  state.servicesState.actionKind = action;

  const title = document.getElementById('service-action-title');
  if (title) title.textContent = t(config.title);
  const target = document.getElementById('service-action-target');
  if (target) target.textContent = `${service.name || ''} (${service.id || ''})`;
  const reason = document.getElementById('service-action-reason');
  if (reason) reason.value = '';
  hide(document.getElementById('service-action-error'));
  openDialog('service-action-dialog');
}

export async function submitServiceAction() {
  const service = state.servicesState.actionTarget;
  const kind = state.servicesState.actionKind;
  const config = ACTIONS[kind];
  if (!service || !config) return;

  const reasonEl = document.getElementById('service-action-reason');
  const reason = reasonEl ? reasonEl.value.trim() : '';
  if (!reason) {
    const err = document.getElementById('service-action-error');
    if (err) {
      err.textContent = t('services.action.required');
      show(err);
    }
    return;
  }

  try {
    const res = await api(config.endpoint(service.id), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) {
      const msg = await readError(res, t('label.failed'));
      const err = document.getElementById('service-action-error');
      if (err) {
        err.textContent = msg;
        show(err);
      }
      return;
    }

    state.servicesState.actionTarget = null;
    state.servicesState.actionKind = null;
    closeDialog('service-action-dialog');
    router.render(); // the list or the service's page
  } catch (e) {
    if (isUnauthorized(e)) return;
    const err = document.getElementById('service-action-error');
    if (err) {
      err.textContent = t('services.action.failed', { error: e.message || t('label.network') });
      show(err);
    }
  }
}

export function wire() {
  const refresh = document.getElementById('refresh-services-btn');
  if (refresh) refresh.addEventListener('click', loadServices);

  const form = document.getElementById('services-filter-form');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      applyServiceFilters();
    });
  }
  const reset = document.getElementById('services-reset-btn');
  if (reset) reset.addEventListener('click', () => {
    document.getElementById('services-tenant-input').value = '';
    document.getElementById('services-name-input').value = '';
    document.getElementById('services-photo-filter').value = '';
    document.getElementById('services-hidden-filter').value = '';
    applyServiceFilters();
  });

  const prev = document.getElementById('services-prev-btn');
  if (prev) prev.addEventListener('click', () => changePage(state.servicesState, -1, loadServices));
  const next = document.getElementById('services-next-btn');
  if (next) next.addEventListener('click', () => changePage(state.servicesState, +1, loadServices));

  const cancel = document.getElementById('service-action-cancel');
  if (cancel) cancel.addEventListener('click', () => closeDialog('service-action-dialog'));
  const submit = document.getElementById('service-action-submit');
  if (submit) submit.addEventListener('click', submitServiceAction);
}

function applyServiceFilters({ load = true } = {}) {
  const st = state.servicesState;
  st.tenantId = document.getElementById('services-tenant-input').value.trim();
  st.name = document.getElementById('services-name-input').value.trim();
  st.hasPhoto = document.getElementById('services-photo-filter').value;
  st.hidden = document.getElementById('services-hidden-filter').value;
  st.page = 1;
  if (load) loadServices();
}
