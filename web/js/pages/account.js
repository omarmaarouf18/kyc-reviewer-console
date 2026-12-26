// One account with everything kept about it: who it is, its documents, the
// company or the people it belongs with, its services, jobs, money, ratings and
// tickets. Nothing waits behind a "show" button; what a reviewer may not see is
// left out by the services, which name it in `hidden`.
//
// Three services answer for one page (saas-core ADMIN_API § 7): auth-service
// has the person, user-service what they do, and chat-service their tickets.
// Each part shows as it arrives, and one that fails does not take the others.

import { api, isUnauthorized, readError } from '../core/api.js';
import { freeDocuments, documentSlots, documentTiles } from '../core/documents.js';
import { badge, el, hide, note, show, verificationBadgeClass } from '../core/dom.js';
import { formatDate, formatDateTime, formatMoney, joinList } from '../core/format.js';
import { addTranslations, languages, t } from '../core/i18n.js';
import { label, verificationLabel } from '../core/labels.js';
import { accountLink, jobLink, loadPeople, rememberPeople, serviceLink } from '../core/links.js';
import { permissionName } from '../core/permissions.js';
import { can } from '../core/roles.js';
import * as router from '../core/router.js';
import { loadStaff, staffTag } from '../core/staff.js';
import { facts, moreLink, profileHead, profilePanel, records } from '../core/ui/profile.js';
import { markUpdated } from '../core/ui/table.js';
import { isSuspended, standingAction } from './accounts.js';
import { jobCounts, jobRecords } from './jobs.js';

addTranslations('account', {
  ar: {
    back: 'كل الحسابات',
    refresh: 'تحديث',
    loading: 'جارٍ التحميل…',
    loadFailed: 'الحساب ما اتحملش',
    partFailed: 'الجزء ده ما اتحملش. جرب تحديث الصفحة.',
    notFound: 'مفيش حساب بالمعرف ده.',
    suspended: 'الحساب موقوف: {reason}',
    noReason: 'من غير سبب مكتوب',
    deleting: 'صاحب الحساب طلب حذفه، وهيتحذف يوم {date}.',
    documents: 'المستندات',
    noDocuments: 'الحساب ده ما رفعش مستندات.',
    review: { by: 'راجعها', at: 'تاريخ المراجعة', reason: 'سبب الرفض', open: 'راجع التوثيق' },
    company: 'الشركة',
    noCompany: 'المندوب ده مش مربوط بشركة.',
    people: 'فريق الشركة',
    noPeople: 'لسه مفيش مناديب في الشركة.',
    services: 'خدمات الشركة',
    noServices: 'لسه مفيش خدمات.',
    companyServices: 'خدمات الشركة اللي بيشتغل فيها',
    jobs: 'المهام',
    noJobs: 'لسه مفيش مهام.',
    part: { customer: 'كعميل', courier: 'كمندوب', owner: 'كصاحب نشاط' },
    tickets: 'تذاكر الدعم',
    noTickets: 'مفتحش تذاكر دعم.',
    ratings: 'التقييمات',
    noRatings: 'لسه محدش قيّمه.',
    average: '{stars} من 5، من {count} تقييم',
    stars: '{stars} من 5',
    ratedBy: 'من {who}',
    contact: 'بيانات التواصل',
    email: 'الإيميل',
    emailVerified: 'متأكد',
    emailNotVerified: 'لسه ما اتأكدش',
    phone: 'الموبايل',
    addresses: 'العناوين المحفوظة',
    frequent: 'عناوين بيستخدمها كتير',
    access: 'الدخول والأجهزة',
    created: 'اتعمل يوم',
    signIn: 'بيدخل بـ',
    method: { password: 'كلمة سر', google: 'جوجل', apple: 'أبل' },
    twoFactor: 'التحقق بخطوتين',
    on: 'شغال',
    off: 'مقفول',
    device: 'آخر استخدام {date}',
    noDevices: 'مفيش أجهزة مسجلة.',
    suspendedAt: 'اتوقف يوم',
    reactivatedAt: 'رجع يوم',
    subscription: 'الاشتراك',
    plan: 'الباقة',
    since: 'من',
    until: 'لحد',
    noExpiry: 'من غير نهاية',
    subscriptionNote: 'ملاحظة',
    wallet: 'المحفظة',
    total: 'الرصيد',
    escrow: 'محجوز',
    withdrawable: 'متاح للسحب',
    payouts: 'طلبات الصرف',
    noPayouts: 'مفيش طلبات صرف.',
  },
  en: {
    back: 'All accounts',
    refresh: 'Refresh',
    loading: 'Loading…',
    loadFailed: 'The account could not be loaded',
    partFailed: 'This part could not be loaded. Try refreshing the page.',
    notFound: 'There is no account with this ID.',
    suspended: 'Suspended: {reason}',
    noReason: 'no reason given',
    deleting: 'The account holder asked to delete it. It is deleted on {date}.',
    documents: 'Documents',
    noDocuments: 'This account uploaded no documents.',
    review: { by: 'Reviewed by', at: 'Reviewed on', reason: 'Rejection reason', open: 'Review the verification' },
    company: 'Company',
    noCompany: 'This courier belongs to no company.',
    people: 'People of the company',
    noPeople: 'The company has no couriers yet.',
    services: 'Services of the company',
    noServices: 'No services yet.',
    companyServices: 'Services of their company',
    jobs: 'Jobs',
    noJobs: 'No jobs yet.',
    part: { customer: 'As a customer', courier: 'As a courier', owner: 'As a business owner' },
    tickets: 'Support tickets',
    noTickets: 'Opened no support tickets.',
    ratings: 'Ratings',
    noRatings: 'Nobody rated them yet.',
    average: '{stars} of 5, from {count} ratings',
    stars: '{stars} of 5',
    ratedBy: 'by {who}',
    contact: 'Contact details',
    email: 'Email',
    emailVerified: 'confirmed',
    emailNotVerified: 'not confirmed yet',
    phone: 'Phone',
    addresses: 'Saved addresses',
    frequent: 'Addresses used often',
    access: 'Sign-in and devices',
    created: 'Created',
    signIn: 'Signs in with',
    method: { password: 'Password', google: 'Google', apple: 'Apple' },
    twoFactor: 'Two-step verification',
    on: 'On',
    off: 'Off',
    device: 'Last used {date}',
    noDevices: 'No registered devices.',
    suspendedAt: 'Suspended on',
    reactivatedAt: 'Reactivated on',
    subscription: 'Subscription',
    plan: 'Plan',
    since: 'From',
    until: 'Until',
    noExpiry: 'No end date',
    subscriptionNote: 'Note',
    wallet: 'Wallet',
    total: 'Balance',
    escrow: 'On hold',
    withdrawable: 'Available to withdraw',
    payouts: 'Payout requests',
    noPayouts: 'No payout requests.',
  },
});

const RECENT = 5;
// Kept with every document that is opened: it opened with the page.
const DOCUMENTS_REASON = 'Opened the account page';
const METHODS = ['password', 'google', 'apple'];
const PLATFORMS = { android: 'Android', ios: 'iPhone', web: 'Web' };

let current = ''; // the account on the page; an answer for another one is dropped

export async function loadAccount(params) {
  const id = (params && params.get('id')) || '';
  current = id;
  freeDocuments();
  const page = document.getElementById('account-page');
  const error = document.getElementById('account-error');
  hide(error);
  page.textContent = '';
  page.appendChild(el('p', 'empty-state', t('account.loading')));

  let account;
  try {
    const res = await api(`/api/accounts/${encodeURIComponent(id)}`);
    if (res.status === 404) throw new Error(t('account.notFound'));
    if (!res.ok) throw new Error(await readError(res, t('account.loadFailed')));
    account = await res.json();
    await loadStaff();
  } catch (e) {
    if (isUnauthorized(e) || current !== id) return;
    page.textContent = '';
    error.textContent = e.message;
    show(error);
    return;
  }
  if (current !== id) return;
  rememberPeople([account, account.company, ...(account.people || [])]);

  page.textContent = '';
  const main = el('div', 'profile-main');
  const side = el('div', 'profile-side');
  const grid = el('div', 'profile-grid');
  grid.append(main, side);
  page.append(head(account), grid);
  markUpdated(page);

  const slot = (parent) => parent.appendChild(el('div', 'profile-slot'));
  const documents = slot(main);
  if (account.role === 'owner') main.appendChild(peoplePanel(account.people || []));
  if (account.role === 'employee') main.appendChild(companyPanel(account.company));
  const activity = { services: slot(main), jobs: slot(main), payouts: slot(main), ratings: slot(main) };
  const tickets = slot(main);
  side.append(contactPanel(account), accessPanel(account));
  activity.subscription = slot(side);
  activity.wallet = slot(side);

  const left = [...(account.hidden || [])];
  await Promise.all([
    fill(id, documents, () => documentsPanel(account)),
    fillActivity(id, account, activity).then((hidden) => left.push(...hidden)),
    can('tickets.view') && fill(id, tickets, () => ticketsPanel(id)),
  ]);
  if (current === id && left.length) {
    page.appendChild(el('p', 'muted small profile-hidden', t('profile.hidden', { names: joinList(left.map(permissionName)) })));
  }
}

// fill puts a part on the page once it is there, or says that it failed.
async function fill(id, slot, build) {
  let node;
  try {
    node = await build();
  } catch (e) {
    if (isUnauthorized(e)) return;
    node = el('p', 'error banner', t('account.partFailed'));
  }
  if (current === id && node) slot.appendChild(node);
}

async function getJSON(path) {
  const res = await api(path);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const verificationOf = (a) => a.kyc_status || a.kye_status;

function verificationBadge(a) {
  const status = verificationOf(a);
  return a.role === 'user' && !status ? null : badge(verificationBadgeClass(status), verificationLabel(status));
}

export function standingBadge(a) {
  return badge(isSuspended(a) ? 'badge-suspended' : 'badge-active', t(isSuspended(a) ? 'label.account.suspended' : 'label.account.active'));
}

function head(a) {
  let warning = '';
  if (isSuspended(a)) warning = t('account.suspended', { reason: a.suspension_reason || t('account.noReason') });
  else if (a.delete_after) warning = t('account.deleting', { date: formatDate(a.delete_after) });
  return profileHead({
    title: a.username || a.email || a.id,
    id: a.id,
    badges: [standingBadge(a), verificationBadge(a)].filter(Boolean),
    lines: [el('span', '', label('role', a.role)), el('span', '', a.email || '')],
    actions: [standingAction(a)],
    warning,
  });
}

async function documentsPanel(a) {
  if (!can('documents.view') || (a.role === 'user' && !a.documents?.length)) return null;
  const parts = [];
  if (a.documents?.length) {
    const reason = encodeURIComponent(DOCUMENTS_REASON);
    const answer = await getJSON(`/api/documents/user?user_id=${encodeURIComponent(a.id)}&reason=${reason}`);
    if (current !== a.id) return null;
    parts.push(documentTiles(documentSlots(answer)));
    if (answer.document_errors?.length) parts.push(el('p', 'error', answer.document_errors.join(', ')));
  } else {
    parts.push(el('p', 'muted profile-empty', t('account.noDocuments')));
  }
  if (a.review) {
    parts.push(facts(
      [t('account.review.by'), staffTag(a.review.reviewer_id)],
      [t('account.review.at'), formatDateTime(a.review.reviewed_at)],
      [t('account.review.reason'), a.review.rejection_reason],
    ));
  }
  if (String(verificationOf(a) || '').startsWith('pending') && can('documents.decide')) {
    const open = el('a', 'profile-more', t('account.review.open'));
    open.href = `#/queue?id=${encodeURIComponent(a.id)}`;
    parts.push(open);
  }
  return profilePanel(t('account.documents'), ...parts);
}

export function personRecord(p) {
  return [accountLink(p.id, p.username || p.email), el('span', 'muted small', label('role', p.role)), verificationBadge(p), standingBadge(p)];
}

const peoplePanel = (people) => profilePanel(t('account.people'), records(people.map(personRecord), t('account.noPeople')));
const companyPanel = (owner) => profilePanel(t('account.company'), records(owner ? [personRecord(owner)] : [], t('account.noCompany')));

function serviceRecord(s) {
  const status = s.is_hidden ? 'hidden' : s.owner_closed ? 'closed' : 'visible';
  return [serviceLink(s.id, s.name), el('span', 'muted small', label('category', s.category)),
    badge(status === 'visible' ? 'badge-active' : 'badge-suspended', t(`label.service.${status}`))];
}

// fillActivity shows what user-service knows. It returns what was left out.
async function fillActivity(id, account, slots) {
  let data;
  try {
    data = await getJSON(`/api/accounts/${encodeURIComponent(id)}/activity`);
  } catch (e) {
    if (!isUnauthorized(e) && current === id) slots.jobs.appendChild(el('p', 'error banner', t('account.partFailed')));
    return [];
  }
  if (current !== id) return [];
  const has = (permission) => !(data.hidden || []).includes(permission);

  if (has('services.view') && account.role === 'owner') {
    const services = data.services || [];
    slots.services.appendChild(profilePanel(t('account.services'), records(services.map(serviceRecord), t('account.noServices')),
      data.service_count > services.length && moreLink(`#/services?tenant=${encodeURIComponent(id)}`, data.service_count)));
  }
  // A courier works in the services of their company.
  if (has('services.view') && account.role === 'employee' && account.company) {
    fill(id, slots.services, async () => {
      const { services = [] } = await getJSON(`/api/services?tenant_id=${encodeURIComponent(account.company.id)}&page=1&limit=20`);
      return profilePanel(t('account.companyServices'), records(services.map(serviceRecord), t('account.noServices')));
    });
  }
  if (has('jobs.view')) fill(id, slots.jobs, () => jobsPanel(id, data.jobs || {}));
  if (has('money.view')) {
    if (data.payouts?.length || account.role === 'owner') slots.payouts.appendChild(payoutsPanel(data.payouts || []));
    if (data.wallet) slots.wallet.appendChild(walletPanel(data.wallet));
  }
  if (data.subscription) slots.subscription.appendChild(subscriptionPanel(data.subscription));
  if (account.role !== 'user' || data.ratings?.count) fill(id, slots.ratings, () => ratingsPanel(data.ratings || {}));
  return data.hidden || [];
}

const PART_FILTER = { customer: 'customer_id', courier: 'courier_id', owner: 'owner_id' };

// jobsPanel counts the jobs by the person's part in them, with the latest.
async function jobsPanel(id, byPart) {
  const parts = Object.keys(PART_FILTER).filter((part) => byPart[part]?.total);
  if (!parts.length) return profilePanel(t('account.jobs'), el('p', 'muted profile-empty', t('account.noJobs')));
  const nodes = [];
  for (const part of parts) {
    const filter = `${PART_FILTER[part]}=${encodeURIComponent(id)}`;
    const { jobs = [] } = await getJSON(`/api/jobs?${filter}&page=1&limit=${RECENT}`);
    nodes.push(el('h4', '', t(`account.part.${part}`)), jobCounts(byPart[part]), jobRecords(jobs));
    if (part === 'customer' && byPart[part].total > jobs.length) nodes.push(moreLink(`#/jobs?customer=${encodeURIComponent(id)}`, byPart[part].total));
  }
  return profilePanel(t('account.jobs'), ...nodes);
}

const PAYOUT_BADGE = { paid: 'badge-paid', approved: 'badge-paid', rejected: 'badge-cancelled' };

function payoutsPanel(payouts) {
  return profilePanel(t('account.payouts'), records(payouts.map((p) => {
    const main = el('div');
    main.append(el('strong', '', formatMoney(p.amount)), el('div', 'muted small', `${label('payoutMethod', p.payout_method)} ${p.account_details || ''}`));
    if (p.rejection_reason) main.appendChild(note(p.rejection_reason));
    return [main, el('span', 'muted small', formatDate(p.created_at)), badge(PAYOUT_BADGE[p.status] || 'badge-pending', label('payout', p.status))];
  }), t('account.noPayouts')));
}

function walletPanel(w) {
  return profilePanel(t('account.wallet'), facts(
    [t('account.total'), formatMoney(w.total_balance)],
    [t('account.escrow'), formatMoney(w.escrow_balance)],
    [t('account.withdrawable'), formatMoney(w.withdrawable_balance)],
  ));
}

// A date the services never set arrives as year 1.
const isSet = (date) => Boolean(date) && !String(date).startsWith('0001-');

export function subscriptionPanel(s) {
  return profilePanel(t('account.subscription'), facts(
    [t('account.plan'), label('tier', s.tier || 'free')],
    [t('account.since'), isSet(s.started_at) && formatDate(s.started_at)],
    [t('account.until'), isSet(s.expires_at) ? formatDate(s.expires_at) : t('account.noExpiry')],
    [t('account.subscriptionNote'), s.reason],
  ));
}

async function ratingsPanel({ average = 0, count = 0, recent = [] }) {
  if (!count) return profilePanel(t('account.ratings'), el('p', 'muted profile-empty', t('account.noRatings')));
  await loadPeople(recent.map((r) => r.rated_by));
  const items = recent.slice(0, RECENT).map((r) => {
    const main = el('div');
    const by = el('div', 'muted small', t('account.ratedBy', { who: '' }));
    by.appendChild(accountLink(r.rated_by));
    main.append(el('strong', '', t('account.stars', { stars: r.stars })), by);
    if (r.comment) main.appendChild(note(r.comment));
    return [main, el('span', 'muted small', formatDate(r.created_at)), can('jobs.view') && jobLink(r.job_id, t('jobs.one'))];
  });
  return profilePanel(t('account.ratings'),
    el('p', 'profile-lead', t('account.average', { stars: Number(average).toFixed(1), count })), records(items, ''));
}

const TICKET_BADGE = { assigned: 'badge-assigned', resolved: 'badge-resolved' };

async function ticketsPanel(id) {
  const { tickets = [], total = 0 } = await getJSON(`/api/tickets?search=${encodeURIComponent(id)}&page=1&limit=${RECENT}`);
  const items = tickets.map((k) => {
    const open = el('a', 'record-link', k.subject || t('tickets.subjectFallback'));
    open.href = `#/tickets?search=${encodeURIComponent(k.ticket_id)}`;
    return [open, el('span', 'muted small', formatDate(k.created_at)), badge(TICKET_BADGE[k.status] || 'badge-pending', label('ticket', k.status || 'pending'))];
  });
  return profilePanel(t('account.tickets'), records(items, t('account.noTickets')),
    total > tickets.length && moreLink(`#/tickets?search=${encodeURIComponent(id)}`, total));
}

function addressText(a) {
  return joinList([a.label, a.address, a.building, a.floor, a.apartment, a.address_note].filter(Boolean));
}

const lines = (texts) => {
  const box = el('div');
  for (const text of texts) box.appendChild(el('div', '', text));
  return box;
};

function contactPanel(a) {
  const email = el('div');
  email.append(el('div', '', a.email || '—'), el('div', 'muted small', t(a.email_verified ? 'account.emailVerified' : 'account.emailNotVerified')));
  return profilePanel(t('account.contact'), facts(
    [t('account.email'), email],
    [t('account.phone'), a.phone, 'code'],
    [t('account.addresses'), a.saved_addresses?.length > 0 && lines(a.saved_addresses.map(addressText))],
    [t('account.frequent'), a.frequent_addresses?.length > 0 && lines(a.frequent_addresses)],
  ));
}

function accessPanel(a) {
  const methods = (a.sign_in_methods || []).map((m) => (METHODS.includes(m) ? t(`account.method.${m}`) : m));
  const devices = (a.devices || []).map((d) => [
    el('span', '', joinList([PLATFORMS[d.platform] || d.platform, languages[d.locale] || d.locale].filter(Boolean)) || '—'),
    el('span', 'muted small', t('account.device', { date: formatDate(d.updated_at) })),
  ]);
  return profilePanel(t('account.access'), facts(
    [t('account.created'), formatDate(a.created_at)],
    [t('account.signIn'), joinList(methods)],
    [t('account.twoFactor'), t(a.two_factor_enabled ? 'account.on' : 'account.off')],
    [t('account.suspendedAt'), a.suspended_at && formatDateTime(a.suspended_at)],
    [t('account.reactivatedAt'), a.reactivated_at && formatDateTime(a.reactivated_at)],
  ), records(devices, t('account.noDevices')));
}

export function wire() {
  document.getElementById('refresh-account-btn').addEventListener('click', () => router.render());
}
