// One marketplace service with all its data. A service is handled like an
// account: it has a standing that can be stopped and started, an owner, and
// people who work in it (its owner's couriers).

import { api, isUnauthorized, readError } from '../core/api.js';
import { documentTiles, freeDocuments } from '../core/documents.js';
import { badge, el, hide, show } from '../core/dom.js';
import { formatMoney, joinList, num } from '../core/format.js';
import { addTranslations, t } from '../core/i18n.js';
import { label } from '../core/labels.js';
import { accountLink, loadPeople, rememberPeople } from '../core/links.js';
import { permissionName } from '../core/permissions.js';
import { can } from '../core/roles.js';
import * as router from '../core/router.js';
import { loadStaff, staffName } from '../core/staff.js';
import { facts, moreLink, profileHead, profilePanel, records } from '../core/ui/profile.js';
import { markUpdated } from '../core/ui/table.js';
import { personRecord, subscriptionPanel } from './account.js';
import { jobCounts, jobRecords } from './jobs.js';
import { removePhotoAction, serviceStatus, visibilityAction } from './services.js';

addTranslations('service', {
  ar: {
    back: 'كل الخدمات',
    refresh: 'تحديث',
    loading: 'جارٍ التحميل…',
    loadFailed: 'الخدمة ما اتحملتش',
    partFailed: 'الجزء ده ما اتحملش. جرب تحديث الصفحة.',
    notFound: 'مفيش خدمة بالمعرف ده.',
    hidden: 'الخدمة مخفية: {reason}',
    hiddenBy: 'الخدمة مخفية، أخفاها {who}: {reason}',
    noReason: 'من غير سبب مكتوب',
    closed: 'صاحب الخدمة طلب حذف حسابه، فمحدش يقدر يشوفها أو يطلبها.',
    owner: 'صاحبها:',
    photo: 'الصورة',
    noPhoto: 'الخدمة دي ملهاش صورة.',
    details: 'بيانات الخدمة',
    category: 'النوع',
    basePrice: 'السعر الأساسي',
    perKm: 'سعر الكيلو',
    address: 'العنوان',
    coverage: 'نطاق التغطية',
    km: '{km} كم',
    place: 'الموقع',
    hours: 'مواعيد العمل',
    schedule: 'المواعيد',
    daily: 'كل يوم من {open} لحد {close}',
    span: 'من {open} لحد {close}',
    off: 'إجازة',
    always: 'مفيش مواعيد محددة، فبتستقبل طلبات في أي وقت',
    day: { sat: 'السبت', sun: 'الأحد', mon: 'الاتنين', tue: 'التلات', wed: 'الأربع', thu: 'الخميس', fri: 'الجمعة' },
    people: 'الناس اللي فيها',
    noPeople: 'مفيش حد غير صاحبها.',
    jobs: 'المهام',
    noJobs: 'لسه مفيش مهام على الخدمة دي.',
    ownerServices: 'كل خدمات صاحبها',
  },
  en: {
    back: 'All services',
    refresh: 'Refresh',
    loading: 'Loading…',
    loadFailed: 'The service could not be loaded',
    partFailed: 'This part could not be loaded. Try refreshing the page.',
    notFound: 'There is no service with this ID.',
    hidden: 'Hidden: {reason}',
    hiddenBy: 'Hidden by {who}: {reason}',
    noReason: 'no reason given',
    closed: 'The owner asked to delete their account, so nobody can see or book this service.',
    owner: 'Owner:',
    photo: 'Photo',
    noPhoto: 'This service has no photo.',
    details: 'Service data',
    category: 'Type',
    basePrice: 'Base price',
    perKm: 'Price per km',
    address: 'Address',
    coverage: 'Coverage',
    km: '{km} km',
    place: 'Location',
    hours: 'Working hours',
    schedule: 'Schedule',
    daily: 'Every day from {open} to {close}',
    span: '{open} to {close}',
    off: 'Off',
    always: 'No schedule, so it takes orders at any time',
    day: { sat: 'Saturday', sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday' },
    people: 'People in it',
    noPeople: 'Nobody but its owner.',
    jobs: 'Jobs',
    noJobs: 'No jobs on this service yet.',
    ownerServices: 'All services of the owner',
  },
});

const RECENT = 5;
const DAYS = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'];

let current = '';

export async function loadService(params) {
  const id = (params && params.get('id')) || '';
  current = id;
  freeDocuments();
  const page = document.getElementById('service-page');
  const error = document.getElementById('service-error');
  hide(error);
  page.textContent = '';
  page.appendChild(el('p', 'empty-state', t('service.loading')));

  let data;
  try {
    const res = await api(`/api/services/${encodeURIComponent(id)}`);
    if (res.status === 404) throw new Error(t('service.notFound'));
    if (!res.ok) throw new Error(await readError(res, t('service.loadFailed')));
    data = await res.json();
    await Promise.all([loadStaff(), loadPeople([data.service.tenant_id])]);
  } catch (e) {
    if (isUnauthorized(e) || current !== id) return;
    page.textContent = '';
    error.textContent = e.message;
    show(error);
    return;
  }
  if (current !== id) return;

  const service = data.service;
  page.textContent = '';
  const main = el('div', 'profile-main');
  const side = el('div', 'profile-side');
  const grid = el('div', 'profile-grid');
  grid.append(main, side);
  page.append(head(service), grid);
  markUpdated(page);

  main.append(photoPanel(service));
  const people = main.appendChild(el('div', 'profile-slot'));
  const jobs = main.appendChild(el('div', 'profile-slot'));
  side.append(detailsPanel(service));
  if (data.subscription) side.appendChild(subscriptionPanel(data.subscription));

  await Promise.all([
    can('accounts.view') && fill(id, people, () => peoplePanel(service)),
    data.jobs && fill(id, jobs, () => jobsPanel(id, data.jobs)),
  ]);
  if (current === id && data.hidden?.length) {
    page.appendChild(el('p', 'muted small profile-hidden', t('profile.hidden', { names: joinList(data.hidden.map(permissionName)) })));
  }
}

async function fill(id, slot, build) {
  let node;
  try {
    node = await build();
  } catch (e) {
    if (isUnauthorized(e)) return;
    node = el('p', 'error banner', t('service.partFailed'));
  }
  if (current === id) slot.appendChild(node);
}

function warningText(s) {
  if (s.is_hidden) {
    const reason = s.hidden_reason || t('service.noReason');
    return s.hidden_by ? t('service.hiddenBy', { who: `\u2068${staffName(s.hidden_by)}\u2069`, reason }) : t('service.hidden', { reason });
  }
  return s.owner_closed ? t('service.closed') : '';
}

function head(s) {
  const owner = el('span', '', `${t('service.owner')} `);
  owner.appendChild(accountLink(s.tenant_id));
  const { text, className } = serviceStatus(s);
  return profileHead({
    title: s.name || s.id,
    id: s.id,
    badges: [badge(className, text)],
    lines: [el('span', '', label('category', s.category)), owner],
    actions: [visibilityAction(s), s.photo_url && removePhotoAction(s)],
    warning: warningText(s),
  });
}

function photoPanel(s) {
  return profilePanel(t('service.photo'), s.photo_url
    ? documentTiles([['photo', `/api/services/${encodeURIComponent(s.id)}/photo`]])
    : el('p', 'muted profile-empty', t('service.noPhoto')));
}

function scheduleNode(s) {
  if (s.schedule_mode === 'same_daily' && s.open_time) return el('div', '', t('service.daily', { open: s.open_time, close: s.close_time }));
  if (s.schedule_mode !== 'per_day' || !s.per_day_schedule?.length) return s.working_hours ? null : t('service.always');
  const box = el('div');
  const order = (d) => DAYS.indexOf(String(d.day).toLowerCase());
  for (const d of [...s.per_day_schedule].sort((a, b) => order(a) - order(b))) {
    const name = order(d) < 0 ? d.day : t(`service.day.${String(d.day).toLowerCase()}`);
    box.appendChild(el('div', '', `${name}: ${d.is_off ? t('service.off') : t('service.span', { open: d.open_time, close: d.close_time })}`));
  }
  return box;
}

function detailsPanel(s) {
  const place = num(s.latitude) || num(s.longitude) ? `${num(s.latitude).toFixed(5)}, ${num(s.longitude).toFixed(5)}` : '';
  return profilePanel(t('service.details'), facts(
    [t('service.category'), label('category', s.category)],
    [t('service.basePrice'), formatMoney(s.tenant_base_price || s.base_price)],
    [t('service.perKm'), formatMoney(s.tenant_price_per_km)],
    [t('service.coverage'), s.coverage_radius_km && t('service.km', { km: s.coverage_radius_km })],
    [t('service.address'), s.address],
    [t('service.place'), place, 'code'],
    [t('service.hours'), s.working_hours],
    [t('service.schedule'), scheduleNode(s)],
  ));
}

// peoplePanel shows the owner and everyone who works for them.
async function peoplePanel(s) {
  const res = await api(`/api/accounts/${encodeURIComponent(s.tenant_id)}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const owner = await res.json();
  const people = owner.people || [];
  rememberPeople([owner, ...people]);
  return profilePanel(t('service.people'), records([owner, ...people].map(personRecord), ''),
    !people.length && el('p', 'muted profile-empty', t('service.noPeople')),
    moreLink(`#/services?tenant=${encodeURIComponent(s.tenant_id)}`, 0, t('service.ownerServices')));
}

async function jobsPanel(id, counts) {
  if (!counts.total) return profilePanel(t('service.jobs'), el('p', 'muted profile-empty', t('service.noJobs')));
  const res = await api(`/api/jobs?service_id=${encodeURIComponent(id)}&page=1&limit=${RECENT}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { jobs = [] } = await res.json();
  return profilePanel(t('service.jobs'), jobCounts(counts), jobRecords(jobs));
}

export function wire() {
  document.getElementById('refresh-service-btn').addEventListener('click', () => router.render());
}
