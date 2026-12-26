// Shell wiring and boot. main.js has NO top-level side effects: the browser
// entry is web/js/boot.js, the tests call wireAll()/bootstrapSession()
// explicitly with a fresh DOM.

import { api, tokenKey } from './core/api.js';
import state from './core/state.js';
import * as router from './core/router.js';
import * as i18n from './core/i18n.js';
import { el, icon } from './core/dom.js';
import { setFilters } from './core/filters.js';
import { formatDate } from './core/format.js';
import * as theme from './core/theme.js';
import { logout, markActivity, checkIdle, startIdleWatch, wireActivityListeners } from './core/session.js';
import { openDialog } from './core/ui/dialog.js';
import { freeDocuments } from './core/documents.js';
import { resetPeople } from './core/links.js';
import { PAGE_NEEDS } from './core/pages.js';
import { allowed, applyRoles, can, reviewerRole, roleName } from './core/roles.js';
import { loadStaff, resetStaff } from './core/staff.js';
import { wireIdTags } from './core/ui/ids.js';
import * as codBanner from './core/cod-banner.js';

import * as overview from './pages/overview.js';
import * as kyc from './pages/kyc.js';
import * as accounts from './pages/accounts.js';
import * as jobs from './pages/jobs.js';
import * as services from './pages/services.js';
import * as account from './pages/account.js';
import * as service from './pages/service.js';
import * as roles from './pages/roles.js';
import * as disputes from './pages/disputes.js';
import * as subscriptions from './pages/subscriptions.js';
import * as tickets from './pages/tickets.js';
import * as payouts from './pages/payouts.js';
import * as audit from './pages/audit.js';
import * as versions from './pages/versions.js';
import * as notifications from './pages/notifications.js';
import * as team from './pages/team.js';
import * as approvals from './pages/approvals.js';

const pages = { overview, kyc, accounts, jobs, services, account, service, roles, disputes, subscriptions, tickets, payouts, audit, versions, notifications, team, approvals };

// The pages: one visible section at a time plus a data load per activation.
// load gets the parameters of the link. btn is the menu button; one account or
// service shares its list's. Who may open which is in core/pages.js.
const tabs = {
  overview: { section: 'overview-section', btn: 'tab-overview-btn', load: () => overview.loadOverview() },
  approvals: { section: 'approvals-section', btn: 'tab-approvals-btn', load: () => approvals.loadApprovals() },
  queue: { section: 'queue-section', btn: 'tab-queue-btn', load: (params) => kyc.showQueue(params) },
  accounts: { section: 'accounts-section', btn: 'tab-accounts-btn', load: () => accounts.loadAccounts() },
  account: { section: 'account-section', btn: 'tab-accounts-btn', load: (params) => account.loadAccount(params) },
  jobs: { section: 'jobs-section', btn: 'tab-jobs-btn', load: (params) => jobs.showJobs(params) },
  services: { section: 'services-section', btn: 'tab-services-btn', load: (params) => services.showServices(params) },
  service: { section: 'service-section', btn: 'tab-services-btn', load: (params) => service.loadService(params) },
  reconciliation: { section: 'reconciliation-section', btn: 'tab-reconciliation-btn', load: () => disputes.loadReconciliation() },
  subscriptions: { section: 'subscriptions-section', btn: 'tab-subscriptions-btn', load: () => subscriptions.loadSubscriptionQueue() },
  tickets: { section: 'tickets-section', btn: 'tab-tickets-btn', load: (params) => tickets.showTickets(params) },
  payouts: { section: 'payouts-section', btn: 'tab-payouts-btn', load: () => payouts.loadPayouts() },
  audit: { section: 'audit-section', btn: 'tab-audit-btn', load: () => audit.loadAudit() },
  versions: { section: 'versions-section', btn: 'tab-versions-btn', load: () => versions.loadVersions() },
  notifications: { section: 'notifications-section', btn: 'tab-notifications-btn', load: () => notifications.loadNotifications() },
  team: { section: 'team-section', btn: 'tab-team-btn', load: () => team.loadTeam() },
};

// home is the first page the reviewer may open: someone with one task has no
// overview.
const home = () => Object.keys(PAGE_NEEDS).find((page) => allowed(PAGE_NEEDS[page])) || 'overview';

// Shell strings (nav, header, login area). Page modules add their own areas
// via addTranslations(); the fallback renders the key's last segment, so a
// missing key can never vanish UI text.
function addShellTranslations() {
  i18n.addTranslations('nav', {
    ar: {
      overview: 'نظرة عامة',
      jobs: 'المهام',
      services: 'الخدمات',
      queue: 'مراجعة التوثيق',
      accounts: 'الحسابات',
      reconciliation: 'النزاعات',
      subscriptions: 'الاشتراكات',
      tickets: 'تذاكر الدعم',
      payouts: 'طلبات الصرف',
      audit: 'سجل التدقيق',
      versions: 'إصدارات التطبيق',
      notifications: 'الإشعارات',
      team: 'فريق الكونسول',
      approvals: 'طلبات الموافقة',
      account: 'الحساب',
      service: 'الخدمة',
      short: { tickets: 'التذاكر' },
      group: { support: 'خدمة العملاء', review: 'المراجعة', money: 'المالية', system: 'النظام' },
    },
    en: {
      overview: 'Overview',
      jobs: 'Jobs',
      services: 'Services',
      queue: 'Verification',
      accounts: 'Accounts',
      reconciliation: 'Disputes',
      subscriptions: 'Subscriptions',
      tickets: 'Support tickets',
      payouts: 'Payouts',
      audit: 'Audit log',
      versions: 'App versions',
      notifications: 'Notifications',
      team: 'Console team',
      approvals: 'Approval requests',
      account: 'Account',
      service: 'Service',
      short: { tickets: 'Tickets' },
      group: { support: 'Customer service', review: 'Review', money: 'Money', system: 'System' },
    },
  });
  i18n.addTranslations('shell', {
    ar: {
      title: 'كونسول الإدارة',
      nav: 'صفحات الكونسول',
      dailyPages: 'صفحات كل يوم',
      more: 'المزيد',
      filters: 'فلترة',
      closeMenu: 'قفل القايمة',
      language: 'اللغة: عربي أو English',
      theme: 'الوضع الفاتح أو الغامق',
      search: { kind: 'تدوّر في إيه', label: 'اسم أو إيميل أو معرف', labelJobs: 'معرف المهمة', labelTickets: 'رقم التذكرة أو معرف العميل أو المهمة', submit: 'بحث', accounts: 'الحسابات', jobs: 'المهام', tickets: 'التذاكر' },
      tokenShort: 'رمزك بينتهي {date}',
      signOut: 'تسجيل الخروج',
      tokenExpiry: 'رمز الدخول بتاعك هينتهي يوم {date}. اطلب من الأدمن يجدده قبلها.',
      tokenExpiryAdmin: 'رمز الدخول بتاعك هينتهي يوم {date}. جدده من صفحة فريق الكونسول.',
      identityFail: '',
    },
    en: {
      title: 'Admin Console',
      nav: 'Console pages',
      dailyPages: 'Daily pages',
      more: 'More',
      filters: 'Filters',
      closeMenu: 'Close the menu',
      language: 'Language: English or عربي',
      theme: 'Light or dark',
      search: { kind: 'Search in', label: 'Name, email or ID', labelJobs: 'Job ID', labelTickets: 'Ticket, customer or job ID', submit: 'Search', accounts: 'Accounts', jobs: 'Jobs', tickets: 'Tickets' },
      tokenShort: 'Your token expires {date}',
      signOut: 'Sign out',
      tokenExpiry: 'Your token expires on {date}. Ask an admin to renew it before then.',
      tokenExpiryAdmin: 'Your token expires on {date}. Renew it on the Console team page.',
      identityFail: '',
    },
  });
  i18n.addTranslations('login', {
    ar: {
      title: 'كونسول الإدارة',
      subtitle: 'للاستخدام الداخلي فقط',
      token: 'رمز الدخول',
      signIn: 'تسجيل الدخول',
      invalidToken: 'رمز الدخول مش صحيح.',
      signInFailed: 'فشل تسجيل الدخول: {error}',
    },
    en: {
      title: 'Admin Console',
      subtitle: 'Internal use only',
      token: 'Sign-in token',
      signIn: 'Sign in',
      invalidToken: 'Invalid sign-in token.',
      signInFailed: 'Sign-in failed: {error}',
    },
  });
}

// translateShell fills every [data-i18n] element from the dictionary.
export function translateShell() {
  for (const node of document.querySelectorAll('[data-i18n]')) {
    node.textContent = i18n.t(node.getAttribute('data-i18n'));
  }
  for (const node of document.querySelectorAll('[data-i18n-placeholder]')) {
    node.placeholder = i18n.t(node.getAttribute('data-i18n-placeholder'));
  }
  for (const node of document.querySelectorAll('[data-i18n-label]')) {
    node.setAttribute('aria-label', i18n.t(node.getAttribute('data-i18n-label')));
  }
  // The menu shows icons alone on a small laptop.
  for (const node of document.querySelectorAll('.nav-item')) {
    node.title = node.querySelector('[data-i18n]').textContent;
  }
  // For controls without a visible label.
  for (const node of document.querySelectorAll('[data-i18n-title]')) {
    node.title = i18n.t(node.getAttribute('data-i18n-title'));
    node.setAttribute('aria-label', node.title);
  }
}

function refreshReviewerIdentityBox() {
  const box = document.getElementById('reviewer-identity');
  if (!box) return;
  const who = state.currentReviewer;
  // GET /auth/reviewer/verify answers { id, name, role, role_name, permissions }.
  const name = (who && (who.name || who.id)) || '';
  const role = reviewerRole();
  box.textContent = '';
  if (name) box.appendChild(el('strong', '', name));
  if (name && role) box.appendChild(el('span', '', roleName(role, who.role_name)));
}

const EXPIRY_NOTICE_MS = 14 * 24 * 60 * 60 * 1000;

// refreshTokenExpiry warns in the last two weeks of the reviewer's token.
function refreshTokenExpiry() {
  const box = document.getElementById('token-expiry-banner');
  if (!box) return;
  const expires = state.currentReviewer && state.currentReviewer.token_expires_at;
  const left = expires ? new Date(expires).getTime() - Date.now() : Infinity;
  box.hidden = !(left <= EXPIRY_NOTICE_MS);
  if (box.hidden) return;
  const key = reviewerRole() && can('team.manage') ? 'shell.tokenExpiryAdmin' : 'shell.tokenExpiry';
  box.textContent = i18n.t('shell.tokenShort', { date: formatDate(expires) });
  box.title = i18n.t(key, { date: formatDate(expires) });
}

function wireLangToggle(btn) {
  if (!btn) return;
  const label = () => { btn.textContent = i18n.getLanguage() === 'ar' ? 'EN' : 'ع'; };
  label();
  btn.addEventListener('click', () => {
    i18n.setLanguage(i18n.getLanguage() === 'ar' ? 'en' : 'ar');
    label();
    translateShell();
    labelSearch();
    refreshReviewerIdentityBox();
    refreshTokenExpiry();
    // The page content is rendered by the page modules (tables, cards,
    // dialogs), so the current route is re-rendered to pick up the new
    // language instead of keeping the old strings until the next click.
    router.render();
  });
}

// initShell applies the saved language/theme, translates the static shell and
// wires the two toggles. Runs on boot() only — tests re-run it explicitly.
export function initShell() {
  addShellTranslations();
  i18n.setLanguage(i18n.detectLanguage());
  translateShell();
  labelSearch();
  wireLangToggle(document.getElementById('lang-toggle-btn'));
  theme.applyTheme(theme.getTheme());
  theme.wireThemeToggle(document.getElementById('theme-toggle-btn'));
  refreshReviewerIdentityBox();
}

function wireTabs() {
  const navButtons = {};
  for (const [route, tab] of Object.entries(tabs)) {
    const btn = document.getElementById(tab.btn);
    if (!btn) continue;
    navButtons[route] = btn;
    if (btn.id !== `tab-${route}-btn`) continue;
    btn.setAttribute('data-needs', PAGE_NEEDS[route]);
    btn.addEventListener('click', () => router.navigate(route));
  }
  for (const [route, tab] of Object.entries(tabs)) {
    router.register(route, (params) => {
      // A link or an old hash to a page the reviewer may not open.
      if (!allowed(PAGE_NEEDS[route]) && route !== home()) {
        router.navigate(home());
        return;
      }
      closeNav();
      leavePage(route);
      showRoute(route);
      for (const [name, t] of Object.entries(tabs)) {
        const section = document.getElementById(t.section);
        if (!section) continue;
        if (name === route) section.hidden = false;
        else section.hidden = true;
      }
      tab.load(params);
    }, navButtons[route]);
  }
  router.setDefault('overview');
}

// showRoute names the open page in the phone's top bar and marks it in the bar
// at the bottom, one account under the accounts; the others belong to "More".
let shownRoute = '';

// leavePage closes what belongs to the page before: a link inside a dialog
// leads to another page. A new token stays until its owner has kept it.
function leavePage(next) {
  for (const dlg of document.querySelectorAll('dialog')) {
    if (dlg.open && dlg.id !== 'team-token-dialog') dlg.close();
  }
  if (shownRoute !== next) freeDocuments();
}

function showRoute(route) {
  let inBar = false;
  for (const btn of document.querySelectorAll('.bottom-item[data-route]')) {
    const open = tabs[btn.dataset.route].btn === tabs[route]?.btn;
    btn.classList.toggle('active', open);
    inBar ||= open;
  }
  document.getElementById('nav-open-btn').classList.toggle('active', !inBar);
  document.getElementById('topbar-title').textContent = i18n.t(`nav.${route}`);
  document.getElementById('console-topbar').dataset.route = route;
  countFilters();
  if (shownRoute && shownRoute !== route) globalThis.scrollTo?.(0, 0);
  if (shownRoute !== route) setSearch(false);
  shownRoute = route;
}

// On a phone the menu covers the page.
function setNav(open) {
  document.getElementById('sidebar').classList.toggle('is-open', open);
  document.getElementById('nav-backdrop').hidden = !open;
  document.getElementById('nav-open-btn').setAttribute('aria-expanded', String(open));
}
const closeNav = () => setNav(false);

function setSearch(open) {
  document.getElementById('console-topbar').classList.toggle('is-searching', open);
  document.getElementById('search-toggle-btn').setAttribute('aria-expanded', String(open));
}

function wirePhoneShell() {
  const opener = document.getElementById('nav-open-btn');
  const closer = document.getElementById('nav-close-btn');
  const sidebar = document.getElementById('sidebar');
  const dismiss = () => { closeNav(); opener.focus(); };
  opener.addEventListener('click', () => { setNav(true); closer.focus(); });
  closer.addEventListener('click', dismiss);
  document.getElementById('nav-backdrop').addEventListener('click', dismiss);
  sidebar.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sidebar.classList.contains('is-open')) dismiss(); });
  for (const btn of document.querySelectorAll('.bottom-item[data-route]')) {
    btn.setAttribute('data-needs', PAGE_NEEDS[btn.dataset.route]);
    btn.addEventListener('click', () => router.navigate(btn.dataset.route));
  }
  const search = document.getElementById('search-toggle-btn');
  search.addEventListener('click', () => {
    const open = search.getAttribute('aria-expanded') !== 'true';
    setSearch(open);
    if (open) document.getElementById('global-search-input').focus();
  });
  // Language, theme, name and sign-out sit in the menu on a phone.
  const phone = globalThis.matchMedia?.('(max-width: 60rem)');
  if (!phone) return;
  const actions = document.getElementById('topbar-actions');
  const place = () => (phone.matches ? sidebar : document.getElementById('console-topbar')).appendChild(actions);
  phone.addEventListener('change', () => { closeNav(); place(); });
  place();
}

const SEARCH_INPUTS = { accounts: 'accounts-search-input', jobs: 'jobs-id-input', tickets: 'tickets-search-input' };
const SEARCH_LABELS = { accounts: 'shell.search.label', jobs: 'shell.search.labelJobs', tickets: 'shell.search.labelTickets' };

function labelSearch() {
  const input = document.getElementById('global-search-input');
  input.placeholder = i18n.t(SEARCH_LABELS[document.getElementById('global-search-kind').value]);
  input.setAttribute('aria-label', input.placeholder);
}

// The search at the top opens a page with only its own filter set.
function wireGlobalSearch() {
  const kind = document.getElementById('global-search-kind');
  const input = document.getElementById('global-search-input');
  kind.addEventListener('change', labelSearch);
  document.getElementById('global-search').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    const page = kind.value;
    setFilters(page, { [SEARCH_INPUTS[page]]: text });
    pages[page].applyFilters({ load: false });
    setSearch(false);
    router.navigate(page);
  });
}

// countFilters shows on each filter button how many of the folded filters are
// set, so a short list on a phone explains itself.
function countFilters() {
  for (const btn of document.querySelectorAll('.filter-toggle')) {
    const set = [...btn.parentNode.querySelectorAll('.field input, .field select')].slice(1).filter((c) => c.value).length;
    const pill = btn.querySelector('.pill');
    pill.textContent = String(set);
    pill.hidden = !set;
  }
}

function filterToggle(form) {
  const btn = el('button', 'secondary filter-toggle');
  btn.type = 'button';
  btn.setAttribute('aria-expanded', 'false');
  const text = el('span', '', i18n.t('shell.filters'));
  text.setAttribute('data-i18n', 'shell.filters');
  const pill = el('span', 'pill', '0');
  pill.hidden = true;
  btn.append(icon('filter'), text, pill);
  const open = (on) => {
    form.classList.toggle('is-open', on);
    btn.setAttribute('aria-expanded', String(on));
  };
  btn.addEventListener('click', () => open(!form.classList.contains('is-open')));
  form.addEventListener('submit', (e) => {
    countFilters();
    if (e.submitter) open(false); // the search button, not a choice in a list
  });
  return btn;
}

// A choice in a filter list applies at once; typed text waits for the button.
// On a phone everything after the first field folds behind one button.
function wireFilters() {
  for (const form of document.querySelectorAll('form.toolbar')) {
    for (const control of form.querySelectorAll('select, input[type="date"]')) {
      control.addEventListener('change', () => form.requestSubmit());
    }
    const fields = form.querySelectorAll('.field');
    if (fields.length > 1) form.insertBefore(filterToggle(form), fields[1]);
  }
}

export function wireAll() {
  wireTabs();
  wirePhoneShell();
  wireGlobalSearch();
  wireFilters();
  for (const page of Object.values(pages)) {
    if (typeof page.wire === 'function') page.wire();
  }
  codBanner.wireCodBanner();
  team.setOwnTokenRenewed(initReviewerIdentity);
  roles.setOnRolesChanged(team.loadTeam);

  const loginForm = document.getElementById('login-form');
  if (loginForm) loginForm.addEventListener('submit', (e) => onLoginSubmit(e));

  const logoutBtn = document.getElementById('logout-btn');
  if (logoutBtn) logoutBtn.addEventListener('click', () => logout());
}

async function onLoginSubmit(e) {
  e.preventDefault();
  const tok = document.getElementById('token').value.trim();
  if (!tok) return;

  sessionStorage.setItem(tokenKey, tok);
  document.getElementById('token').value = '';
  try {
    // Checks the token only: /api/queue would also sign every pending
    // applicant's document URLs, and audit it as a view of the queue.
    const res = await api('/api/me');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    setReviewer(await res.json());
    markActivity();
    startIdleWatch();
    document.getElementById('login-view').hidden = true;
    document.getElementById('login-error').hidden = true;
    document.getElementById('app-view').hidden = false;
    // Default page after sign-in; the hash drives it (browser) or render()
    // runs directly (tests / same hash).
    router.navigate(home());
    tickets.refreshBadgeCounts();
    approvals.refreshApprovalsBadge();
  } catch (err) {
    sessionStorage.clear();
    const el = document.getElementById('login-error');
    el.textContent = err.message === 'unauthorized'
      ? err.reason || i18n.t('login.invalidToken')
      : i18n.t('login.signInFailed', { error: err.message });
    el.hidden = false;
  }
}

// setReviewer records who is signed in and shows only what their staff level
// may use.
function setReviewer(reviewer) {
  state.currentReviewer = reviewer;
  resetStaff();
  resetPeople();
  loadStaff();
  applyRoles();
  labelSearch();
  notifications.resetAudience();
  refreshReviewerIdentityBox();
  refreshTokenExpiry();
}

// initReviewerIdentity fetches the reviewer profile (the chat bubbles, the
// shell header and the staff level). When it cannot be read the console shows
// everything and the services keep refusing what the level does not allow.
export async function initReviewerIdentity() {
  try {
    const res = await api('/api/me');
    if (res.ok) setReviewer(await res.json());
  } catch { /* a 401 has already signed out */ }
}

// bootstrapSession resumes an existing session on page load (bottom of the
// old app.js): a stale idle timeout signs out on the spot.
export async function bootstrapSession() {
  const existingSessionToken = sessionStorage.getItem(tokenKey);
  if (existingSessionToken && !checkIdle()) {
    startIdleWatch();
    document.getElementById('login-view').hidden = true;
    document.getElementById('login-error').hidden = true;
    document.getElementById('app-view').hidden = false;
    // The first page depends on the reviewer's level.
    await initReviewerIdentity();
    if (!sessionStorage.getItem(tokenKey)) return;
    router.render();
    tickets.refreshBadgeCounts();
    approvals.refreshApprovalsBadge();
  }
}

// boot runs everything for a real browser load: language + theme first so the
// first paint is already in the right direction and palette.
export function boot() {
  initShell();
  wireIdTags();
  wireActivityListeners();
  wireAll();
  router.install();
  bootstrapSession();
}

export { overview, kyc, accounts, jobs, services, account, service, roles, disputes, subscriptions, tickets, payouts, audit, versions, notifications, team, approvals, tabs };
export { openDialog };
