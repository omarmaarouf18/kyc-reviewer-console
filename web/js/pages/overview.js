// Overview (ADMIN_API § 2): what waits for someone now, then the figures of
// the day and, from trends.js, how the week compares. The counts come from GET /admin/overview via the console proxy; a
// figure whose backend failed arrives as the string "unavailable" and the
// response stays 200.

import { api, isUnauthorized } from '../core/api.js';
import { updateCodBanner } from '../core/cod-banner.js';
import { el, hide, icon, show } from '../core/dom.js';
import { joinList } from '../core/format.js';
import { setFilters } from '../core/filters.js';
import { addTranslations, t } from '../core/i18n.js';
import { can } from '../core/roles.js';
import * as router from '../core/router.js';
import state from '../core/state.js';
import { markUpdated } from '../core/ui/table.js';
import * as jobs from './jobs.js';
import * as payouts from './payouts.js';
import * as tickets from './tickets.js';
import { readTrends, trendPanels, waitingSince } from './trends.js';

addTranslations('overview', {
  ar: {
    title: 'نظرة عامة',
    refresh: 'تحديث',
    waiting: 'مستني إجراء',
    allClear: 'مفيش حاجة مستنية إجراء دلوقتي.',
    nothingIn: 'مفيش حاجة مستنية في: {names}.',
    approvals: 'طلبات موافقة',
    approvalsHint: 'موظف طلب خطوة ومستني الرد',
    stuckCod: 'مهام كاش عالقة',
    stuckCodHint: 'الفلوس اتحصلت والمهمة لسه ما اتقفلتش',
    gpsDisputes: 'نزاعات GPS',
    gpsDisputesHint: 'المسافة الفعلية مختلفة عن المحجوزة',
    openTickets: 'تذاكر من غير موظف',
    openTicketsHint: 'عملاء مستنيين حد يستلم التذكرة',
    pendingKyc: 'مراجعات توثيق',
    pendingKycHint: 'مناديب وتجار مستنيين قبول المستندات',
    pendingSubs: 'اشتراكات مستنية الدفع',
    pendingSubsHint: 'تجار طلبوا ترقية ومستنيين التفعيل',
    payouts: 'طلبات صرف',
    payoutsHint: 'تجار مستنيين يصرفوا أرباحهم',
    figures: 'الحسابات والتذاكر',
    assignedTickets: 'تذاكر مع موظف',
    newAccountsToday: 'حسابات جديدة النهارده',
    newAccounts7d: 'حسابات جديدة في 7 أيام',
    suspendedAccounts: 'حسابات موقوفة',
    unavailable: 'غير متاح',
    empty: 'مفيش أرقام دلوقتي.',
    error: 'فشل تحميل النظرة العامة: {error}',
    jobGroups: 'مهام النهارده',
    jobsTotal: '{count} مهمة',
    jobsPendingDispatch: 'مستنية مندوب',
    jobsActive: 'شغالة',
    jobsCompleted: 'اتسلمت',
    jobsCancelled: 'اتلغت',
  },
  en: {
    title: 'Overview',
    refresh: 'Refresh',
    waiting: 'Waiting for action',
    allClear: 'Nothing is waiting for action now.',
    nothingIn: 'Nothing waiting in: {names}.',
    approvals: 'Approval requests',
    approvalsHint: 'A colleague asked for an action and waits for an answer',
    stuckCod: 'Stuck COD jobs',
    stuckCodHint: 'The cash was collected but the job is still open',
    gpsDisputes: 'GPS disputes',
    gpsDisputesHint: 'The tracked distance differs from the booked one',
    openTickets: 'Tickets nobody took',
    openTicketsHint: 'Customers waiting for someone to take their ticket',
    pendingKyc: 'Verification reviews',
    pendingKycHint: 'Couriers and businesses waiting for their documents to be accepted',
    pendingSubs: 'Subscriptions pending payment',
    pendingSubsHint: 'Businesses that asked for an upgrade',
    payouts: 'Payout requests',
    payoutsHint: 'Businesses waiting for their earnings',
    figures: 'Accounts and tickets',
    assignedTickets: 'Tickets with staff',
    newAccountsToday: 'New accounts today',
    newAccounts7d: 'New accounts in 7 days',
    suspendedAccounts: 'Suspended accounts',
    unavailable: 'unavailable',
    empty: 'No figures yet.',
    error: 'Failed to load overview: {error}',
    jobGroups: "Today's jobs",
    jobsTotal: '{count} jobs',
    jobsPendingDispatch: 'Pending dispatch',
    jobsActive: 'Active',
    jobsCompleted: 'Completed',
    jobsCancelled: 'Cancelled',
  },
});

// filterBy opens a page with only its status filter set.
const filterBy = (page, module, status) => () => {
  setFilters(page, { [`${page}-status-filter`]: status });
  module.applyFilters({ load: false });
  router.navigate(page);
};

// The work queue, most urgent first: people and money that are stuck come
// before routine reviews. needs hides the queues the reviewer may not open.
const QUEUE = [
  { key: 'approvals', text: 'approvals', open: () => router.navigate('approvals') },
  { key: 'stuck_cod_jobs', text: 'stuckCod', open: filterBy('jobs', jobs, 'escrow_reconciliation_required') },
  { key: 'open_tickets', text: 'openTickets', open: filterBy('tickets', tickets, 'pending') },
  { key: 'gps_disputes', text: 'gpsDisputes', open: () => router.navigate('reconciliation') },
  { key: 'payouts', text: 'payouts', needs: 'money.view', open: filterBy('payouts', payouts, 'requested') },
  { key: 'pending_kyb_kye', text: 'pendingKyc', needs: 'documents.view', open: () => router.navigate('queue') },
  { key: 'pending_payment_subscriptions', text: 'pendingSubs', open: () => router.navigate('subscriptions') },
];

const FIGURES = [
  ['assigned_tickets', 'overview.assignedTickets'],
  ['new_accounts_today', 'overview.newAccountsToday'],
  ['new_accounts_7d', 'overview.newAccounts7d'],
  ['suspended_accounts', 'overview.suspendedAccounts'],
];

const JOBS = [
  ['completed', 'overview.jobsCompleted'],
  ['active', 'overview.jobsActive'],
  ['pending_dispatch', 'overview.jobsPendingDispatch'],
  ['cancelled', 'overview.jobsCancelled'],
];

// valueText shows numbers as-is and passes non-numeric fallbacks through —
// figures reach the DOM via textContent only, never as markup.
function valueText(raw) {
  if (typeof raw === 'number') return String(raw);
  if (raw === 'unavailable') return t('overview.unavailable');
  if (typeof raw === 'string' && raw !== '') return raw;
  return '—';
}

function valueNode(raw) {
  const missing = raw === 'unavailable' || raw === undefined || raw === null;
  return el('strong', missing ? 'figure unavailable' : 'figure', valueText(raw));
}

function panel(title, className = '') {
  const box = el('section', `panel overview-panel ${className}`.trim());
  box.appendChild(el('h3', '', title));
  return box;
}

function queuePanel(data, ticketsHint) {
  const box = panel(t('overview.waiting'), 'work-queue');
  const mine = QUEUE.filter((q) => !q.needs || can(q.needs));
  const waiting = mine.filter((q) => data[q.key] !== 0 && data[q.key] !== undefined);
  const list = el('ul', 'work-list');
  for (const q of waiting) {
    const item = el('li');
    const btn = el('button', 'work-item');
    btn.type = 'button';
    btn.dataset.testid = `overview-${q.key}`;
    btn.addEventListener('click', q.open);
    const text = el('span', 'work-text');
    text.appendChild(el('span', 'work-name', t(`overview.${q.text}`)));
    text.appendChild(el('span', 'muted', (q.key === 'open_tickets' && ticketsHint) || t(`overview.${q.text}Hint`)));
    btn.append(valueNode(data[q.key]), text, icon('chevron'));
    item.appendChild(btn);
    list.appendChild(item);
  }
  if (waiting.length) box.appendChild(list);
  else box.appendChild(el('p', 'empty-state', t('overview.allClear')));
  const clear = mine.filter((q) => data[q.key] === 0);
  if (waiting.length && clear.length) {
    const names = joinList(clear.map((q) => t(`overview.${q.text}`)));
    box.appendChild(el('p', 'work-clear muted', t('overview.nothingIn', { names })));
  }
  return box;
}

function jobsPanel(today) {
  const box = panel(t('overview.jobGroups'));
  box.dataset.testid = 'overview-jobs_today';
  const counts = JOBS.map(([key]) => (typeof today[key] === 'number' ? today[key] : 0));
  const total = counts.reduce((a, b) => a + b, 0);
  if (total > 0) {
    box.appendChild(el('p', 'jobs-total', t('overview.jobsTotal', { count: total })));
    const bar = el('div', 'jobs-bar');
    bar.setAttribute('aria-hidden', 'true'); // the list below says the same
    JOBS.forEach(([key, name], i) => {
      if (!counts[i]) return;
      const part = el('span', `jobs-part jobs-${key}`);
      part.style.flexGrow = String(counts[i]);
      part.title = `${t(name)}: ${counts[i]}`;
      bar.appendChild(part);
    });
    box.appendChild(bar);
  }
  const rows = el('dl', 'figure-rows');
  for (const [key, name] of JOBS) {
    const label = el('dt', `jobs-key jobs-${key}`, t(name));
    const value = el('dd');
    value.appendChild(valueNode(today[key]));
    rows.append(label, value);
  }
  box.appendChild(rows);
  return box;
}

// figuresPanel leaves out what the comparisons already show.
function figuresPanel(data, compared) {
  const box = panel(t('overview.figures'));
  const rows = el('dl', 'figure-rows');
  for (const [key, name] of FIGURES) {
    if (compared && key === 'new_accounts_7d') continue;
    const value = el('dd');
    value.dataset.testid = `overview-${key}`;
    value.appendChild(valueNode(data[key]));
    rows.append(el('dt', '', t(name)), value);
  }
  box.appendChild(rows);
  return box;
}

// waitingTotal reads the length of a queue the overview figures do not carry.
async function waitingTotal(path) {
  try {
    const res = await api(path);
    if (!res.ok) return 'unavailable';
    const { total } = await res.json();
    return typeof total === 'number' ? total : 'unavailable';
  } catch { return 'unavailable'; }
}

export async function loadOverview() {
  const errEl = document.getElementById('overview-error');
  hide(errEl);

  let data;
  let trends;
  try {
    let res, asked, requested;
    [res, asked, requested, trends] = await Promise.all([
      api('/api/overview'),
      waitingTotal('/api/approvals?status=pending&page=1&limit=1'),
      can('money.view') ? waitingTotal('/api/payouts?status=requested&page=1&limit=1') : undefined,
      readTrends(),
    ]);
    if (!res.ok) throw new Error(`overview request failed (${res.status})`);
    data = await res.json();
    if (data && typeof data === 'object' && !Array.isArray(data)) data = { ...data, approvals: asked, payouts: requested };
  } catch (e) {
    if (isUnauthorized(e)) return;
    errEl.textContent = t('overview.error', { error: e.message });
    show(errEl);
    return;
  }

  const { week, main: compared, side: shares } = await trendPanels(trends);
  if (state.sessionEnded) return;
  const grid = document.getElementById('overview-grid');
  if (!grid) return;
  grid.textContent = '';
  markUpdated(grid);

  // A non-object payload (defensive against proxy drift) renders as empty
  // state instead of crashing the page.
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    grid.appendChild(el('p', 'empty-state', t('overview.empty')));
    return;
  }

  // The shell notice mirrors the stuck-COD counter (a figure the backend
  // could not compute stays hidden).
  updateCodBanner(data.stuck_cod_jobs, 'overview');

  const today = data.jobs_today && typeof data.jobs_today === 'object' && !Array.isArray(data.jobs_today) ? data.jobs_today : {};
  const side = el('div', 'overview-side');
  side.append(jobsPanel(today), ...shares, figuresPanel(data, typeof trends?.accounts === 'object'));
  const main = el('div', 'overview-main');
  main.append(queuePanel(data, waitingSince(trends)), ...compared);
  grid.append(...week, main, side);
}

export function wire() {
  const refresh = document.getElementById('refresh-overview-btn');
  if (refresh) refresh.addEventListener('click', loadOverview);
}
