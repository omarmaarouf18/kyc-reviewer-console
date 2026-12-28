// The part of the overview that compares: the last seven days beside the
// seven before them, the jobs of each day, and shares of the whole. The
// figures come from GET /admin/overview/trends as counts; the rates are worked
// out here. A part the reviewer may not see is not in the answer.

import { api, isUnauthorized } from '../core/api.js';
import { el } from '../core/dom.js';
import { getLanguage, addTranslations, t } from '../core/i18n.js';
import { accountLink, loadPeople } from '../core/links.js';

addTranslations('trends', {
  ar: {
    week: 'آخر 7 أيام',
    weekNote: 'كل رقم مقارن بالسبع أيام اللي قبلهم.',
    failed: 'المقارنات ما اتحملتش. جرب تحديث.',
    jobs: 'المهام',
    jobsDetail: '{count} في اليوم في المتوسط',
    success: 'نسبة التسليم',
    successDetail: '{delivered} اتسلمت و{cancelled} اتلغت',
    time: 'وقت التسليم',
    timeDetail: 'من الطلب للتسليم في المتوسط',
    value: 'قيمة المهام المتسلمة',
    valueDetail: '{amount} متوسط المهمة',
    customers: 'عملاء طلبوا',
    customersDetail: 'من {count} نشاط',
    accounts: 'حسابات جديدة',
    accountsDetail: 'عندنا {count} عميل',
    tickets: 'وقت حل التذكرة',
    ticketsDetail: 'اتفتح {opened} واتحل {resolved}',
    up: 'أعلى {change}',
    down: 'أقل {change}',
    same: 'زي اللي قبلهم',
    wasZero: 'اللي قبلهم: 0',
    noBefore: 'مفيش رقم قبلهم',
    was: 'كانت {value}%',
    none: 'لسه مفيش',
    daily: 'المهام يوم بيوم',
    dailyAverage: '{count} مهمة في اليوم في المتوسط، آخر 14 يوم',
    day: '{date}: {total} مهمة، {delivered} اتسلمت، {cancelled} اتلغت',
    delivered: 'اتسلمت',
    open: 'لسه مفتوحة',
    cancelled: 'اتلغت',
    noJobs: 'مفيش مهام في آخر 14 يوم.',
    shares: 'نسب مهمة',
    ownersVerified: 'أنشطة متوثقة',
    couriersVerified: 'مناديب متوثقين',
    ownersPaid: 'أنشطة باشتراك مدفوع',
    cash: 'مهام الأسبوع كاش',
    of: '{part} من {whole}',
    ending: 'اشتراكات بتنتهي خلال 7 أيام: {count}',
    top: 'أكتر أنشطة سلمت في 7 أيام',
    topShare: '{share}% من المتسلم',
    waiting: 'أقدم واحدة مستنية من {time}',
  },
  en: {
    week: 'Last 7 days',
    weekNote: 'Each figure is compared with the 7 days before.',
    failed: 'The comparisons could not be loaded. Try Refresh.',
    jobs: 'Jobs',
    jobsDetail: '{count} a day on average',
    success: 'Delivery rate',
    successDetail: '{delivered} delivered, {cancelled} cancelled',
    time: 'Delivery time',
    timeDetail: 'From booking to delivery, on average',
    value: 'Value of delivered jobs',
    valueDetail: '{amount} per job on average',
    customers: 'Customers who booked',
    customersDetail: 'From {count} businesses',
    accounts: 'New accounts',
    accountsDetail: '{count} customers in all',
    tickets: 'Time to resolve a ticket',
    ticketsDetail: '{opened} opened, {resolved} resolved',
    up: '{change} higher',
    down: '{change} lower',
    same: 'Same as before',
    wasZero: 'Before: 0',
    noBefore: 'Nothing to compare with',
    was: 'Was {value}%',
    none: 'None yet',
    daily: 'Jobs day by day',
    dailyAverage: '{count} jobs a day on average, last 14 days',
    day: '{date}: {total} jobs, {delivered} delivered, {cancelled} cancelled',
    delivered: 'Delivered',
    open: 'Still open',
    cancelled: 'Cancelled',
    noJobs: 'No jobs in the last 14 days.',
    shares: 'Key shares',
    ownersVerified: 'Verified businesses',
    couriersVerified: 'Verified couriers',
    ownersPaid: 'Businesses on a paid plan',
    cash: 'Cash jobs this week',
    of: '{part} of {whole}',
    ending: 'Subscriptions ending within 7 days: {count}',
    top: 'Businesses that delivered the most in 7 days',
    topShare: '{share}% of all delivered',
    waiting: 'The oldest has waited {time}',
  },
});

const DAYS = 14;

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const has = (v) => typeof v === 'number' && Number.isFinite(v);
const percent = (part, whole) => (whole > 0 ? (part / whole) * 100 : undefined);
const locale = () => (getLanguage() === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');
const number = (v, digits = 0) => new Intl.NumberFormat('en-US', { maximumFractionDigits: digits }).format(v);
const money = (v) => `${number(v)} ${getLanguage() === 'ar' ? 'ج.م' : 'EGP'}`;

// duration writes minutes the way people say them: 41 minutes, 3.5 hours.
export function duration(minutes) {
  const [amount, unit, digits] = minutes < 90 ? [Math.round(minutes), 'minute', 0]
    : minutes < 48 * 60 ? [minutes / 60, 'hour', 1] : [minutes / 1440, 'day', 1];
  return new Intl.NumberFormat(locale(), { style: 'unit', unit, unitDisplay: 'long', maximumFractionDigits: digits }).format(amount);
}

// change says how a figure moved and whether that is good. better is the
// direction that is. A rate says what it was, since a percent of a percent
// would mislead.
export function change(now, before, { better = 'up', rate = false } = {}) {
  if (!has(now)) return null;
  if (!has(before)) return { text: t('trends.noBefore'), tone: '' };
  if (rate) {
    const [a, b] = [Math.round(now), Math.round(before)];
    return a === b ? { text: t('trends.same'), tone: '' } : { text: t('trends.was', { value: b }), tone: a > b ? 'good' : 'bad' };
  }
  if (before === 0) return { text: t(now === 0 ? 'trends.same' : 'trends.wasZero'), tone: '' };
  const moved = Math.round(percent(now - before, before));
  if (moved === 0) return { text: t('trends.same'), tone: '' };
  const direction = moved > 0 ? 'up' : 'down';
  return { text: t(`trends.${direction}`, { change: `${number(Math.abs(moved))}%` }), tone: better === direction ? 'good' : 'bad' };
}

function tile(name, value, detail, moved) {
  const box = el('div', 'trend');
  box.dataset.testid = `trend-${name}`;
  box.append(el('dt', '', t(`trends.${name}`)), el('dd', 'trend-value', value ?? t('trends.none')));
  if (moved) box.appendChild(el('dd', `trend-change ${moved.tone && `trend-${moved.tone}`}`.trim(), moved.text));
  if (detail) box.appendChild(el('dd', 'muted small', detail));
  return box;
}

function tiles({ jobs, delivered_value: value, accounts, tickets }) {
  const list = [];
  if (isObject(jobs) && isObject(jobs.week)) {
    const week = jobs.week;
    const before = jobs.before || {};
    const rate = (p) => percent(n(p.delivered), n(p.delivered) + n(p.cancelled));
    list.push(tile('jobs', number(n(week.total)), t('trends.jobsDetail', { count: number(n(week.total) / 7, 1) }), change(n(week.total), n(before.total))));
    list.push(tile('success', has(rate(week)) ? `${Math.round(rate(week))}%` : undefined,
      t('trends.successDetail', { delivered: number(n(week.delivered)), cancelled: number(n(week.cancelled)) }), change(rate(week), rate(before), { rate: true })));
    list.push(tile('time', has(week.delivery_minutes) ? duration(week.delivery_minutes) : undefined, t('trends.timeDetail'), change(week.delivery_minutes, before.delivery_minutes, { better: 'down' })));
    if (isObject(value)) {
      const average = week.delivered > 0 ? t('trends.valueDetail', { amount: money(n(value.week) / week.delivered) }) : '';
      list.push(tile('value', money(n(value.week)), average, change(n(value.week), n(value.before))));
    }
    list.push(tile('customers', number(n(week.customers)), t('trends.customersDetail', { count: number(n(week.owners)) }), change(n(week.customers), n(before.customers))));
  }
  if (isObject(accounts)) {
    list.push(tile('accounts', number(n(accounts.new_accounts_7d)), t('trends.accountsDetail', { count: number(n(accounts.customers)) }), change(n(accounts.new_accounts_7d), n(accounts.new_accounts_prev_7d))));
  }
  if (isObject(tickets)) {
    list.push(tile('tickets', has(tickets.resolve_minutes_7d) ? duration(tickets.resolve_minutes_7d) : undefined,
      t('trends.ticketsDetail', { opened: number(n(tickets.tickets_7d)), resolved: number(n(tickets.resolved_7d)) }), change(tickets.resolve_minutes_7d, tickets.resolve_minutes_prev_7d, { better: 'down' })));
  }
  return list;
}

function panel(title, className) {
  const box = el('section', `panel overview-panel ${className}`);
  box.appendChild(el('h3', '', title));
  return box;
}

function weekPanel(data) {
  const list = tiles(data);
  if (!list.length) return null;
  const box = panel(t('trends.week'), 'overview-week');
  box.appendChild(el('p', 'muted small panel-note', t('trends.weekNote')));
  const grid = el('dl', 'trend-grid');
  grid.append(...list);
  box.appendChild(grid);
  return box;
}

// lastDays gives the days up to today in Egypt, each with its jobs.
export function lastDays(daily, now = new Date()) {
  const known = new Map(daily.map((d) => [d.date, d]));
  const today = Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(now));
  return Array.from({ length: DAYS }, (_, i) => {
    const date = new Date(today - (DAYS - 1 - i) * 86400000).toISOString().slice(0, 10);
    const { total = 0, delivered = 0, cancelled = 0 } = known.get(date) || {};
    return { date, total: n(total), delivered: n(delivered), cancelled: n(cancelled), open: Math.max(0, n(total) - n(delivered) - n(cancelled)) };
  });
}

const PARTS = [['cancelled', 'jobs-cancelled'], ['open', 'jobs-active'], ['delivered', 'jobs-completed']];

function dayPanel(jobs) {
  if (!isObject(jobs) || !Array.isArray(jobs.daily)) return null;
  const box = panel(t('trends.daily'), 'overview-days');
  const days = lastDays(jobs.daily);
  const total = days.reduce((sum, d) => sum + d.total, 0);
  if (!total) {
    box.appendChild(el('p', 'empty-state', t('trends.noJobs')));
    return box;
  }
  const average = t('trends.dailyAverage', { count: number(total / DAYS, 1) });
  // One line above the bars says what they show, or the day pointed at.
  const readout = el('p', 'panel-note', average);
  const highest = Math.max(...days.map((d) => d.total));
  const chart = el('div', 'day-chart');
  const format = (date, options) => new Intl.DateTimeFormat(locale(), { ...options, timeZone: 'UTC' }).format(new Date(date));
  for (const d of days) {
    const text = t('trends.day', { date: format(d.date, { weekday: 'long', day: 'numeric', month: 'long' }), total: d.total, delivered: d.delivered, cancelled: d.cancelled });
    const column = el('button', 'day');
    column.type = 'button';
    column.setAttribute('aria-label', text);
    const bar = el('span', 'day-bar');
    bar.style.height = `${(d.total / highest) * 100}%`;
    for (const [part, colour] of PARTS) {
      if (!d[part]) continue;
      const piece = el('span', `jobs-part ${colour}`);
      piece.style.flexGrow = String(d[part]);
      bar.appendChild(piece);
    }
    const plot = el('span', 'day-plot');
    plot.appendChild(bar);
    column.append(plot, el('span', 'day-name', format(d.date, { day: 'numeric' })));
    for (const event of ['pointerenter', 'focus', 'click']) column.addEventListener(event, () => { readout.textContent = text; });
    for (const event of ['pointerleave', 'blur']) column.addEventListener(event, () => { readout.textContent = average; });
    chart.appendChild(column);
  }
  const legend = el('p', 'chart-legend small');
  for (const [part, colour] of [...PARTS].reverse()) legend.appendChild(el('span', `jobs-key ${colour}`, t(`trends.${part}`)));
  box.append(readout, chart, legend);
  return box;
}

function sharesPanel({ jobs, accounts, subscriptions }) {
  const shares = [];
  if (isObject(accounts)) {
    shares.push(['ownersVerified', accounts.owners_verified, accounts.owners], ['couriersVerified', accounts.employees_verified, accounts.employees]);
    if (isObject(subscriptions)) shares.push(['ownersPaid', subscriptions.paid, accounts.owners]);
  }
  if (isObject(jobs) && isObject(jobs.week)) shares.push(['cash', jobs.week.cash, jobs.week.total]);
  const known = shares.filter(([, , whole]) => n(whole) > 0);
  const ending = isObject(subscriptions) ? n(subscriptions.ending_7d) : 0;
  if (!known.length && !ending) return null;

  const box = panel(t('trends.shares'), 'overview-shares');
  for (const [name, part, whole] of known) {
    const share = Math.min(100, Math.round(percent(n(part), whole)));
    const row = el('div', 'share');
    row.dataset.testid = `share-${name}`;
    row.append(el('span', 'share-name', t(`trends.${name}`)), el('strong', '', `${share}%`));
    const track = el('span', 'share-track');
    const fill = el('span', 'share-fill');
    fill.style.width = `${share}%`;
    track.appendChild(fill);
    row.append(track, el('span', 'muted small', t('trends.of', { part: number(n(part)), whole: number(whole) })));
    box.appendChild(row);
  }
  if (ending) {
    const link = el('a', 'panel-link', t('trends.ending', { count: ending }));
    link.href = '#/subscriptions';
    box.appendChild(link);
  }
  return box;
}

async function topPanel({ top_owners: owners, jobs }) {
  if (!Array.isArray(owners) || !owners.length) return null;
  await loadPeople(owners.map((o) => o.owner_id));
  const box = panel(t('trends.top'), 'overview-top');
  const list = el('ol', 'top-list');
  for (const o of owners) {
    const item = el('li');
    const share = percent(n(o.delivered), n(jobs?.week?.delivered));
    item.append(accountLink(o.owner_id), el('span', 'muted small', has(share) ? t('trends.topShare', { share: Math.round(share) }) : ''), el('strong', '', number(n(o.delivered))));
    list.appendChild(item);
  }
  box.appendChild(list);
  return box;
}

// readTrends asks for the figures. A service from before them answers 404, and
// the overview is then the one without comparisons.
export async function readTrends() {
  try {
    const res = await api('/api/overview/trends');
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return isObject(data) ? data : null;
  } catch (e) {
    return isUnauthorized(e) ? null : { failed: true };
  }
}

// trendPanels builds the panels as { week, main, side }, each a list.
export async function trendPanels(data) {
  if (!data) return { week: [], main: [], side: [] };
  if (data.failed) return { week: [el('p', 'error banner overview-week', t('trends.failed'))], main: [], side: [] };
  const top = await topPanel(data);
  const some = (...list) => list.filter(Boolean);
  return { week: some(weekPanel(data)), main: some(dayPanel(data.jobs), top), side: some(sharesPanel(data)) };
}

// waitingSince is the line under the tickets nobody took, or ''.
export function waitingSince(data) {
  const minutes = data?.tickets?.oldest_waiting_minutes;
  return has(minutes) ? t('trends.waiting', { time: duration(minutes) }) : '';
}
