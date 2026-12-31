# Reviewer & Operations Console

Standalone internal web console for administrative operations on the Quick Delivery platform: KYB/KYE document review, accounts directory & suspensions, escrow dispute reconciliation, subscription management, support ticket resolution, and payout requests. Implements the deferred Support Agent Console from saas-core [ADR-0013], scoped per saas-core [ADR-0021], [ADR-0022], and [ADR-0023].

[ADR-0013]: https://github.com/omarmaarouf18/saas-core/blob/main/docs/adr/0013-support-agent-console-as-separate-client-application.md
[ADR-0021]: https://github.com/omarmaarouf18/saas-core/blob/main/docs/adr/0021-kyc-kyb-kye-reviewer-console.md
[ADR-0022]: https://github.com/omarmaarouf18/saas-core/blob/main/docs/adr/0022-account-suspension-and-reviewer-directory.md
[ADR-0023]: https://github.com/omarmaarouf18/saas-core/blob/main/docs/adr/0023-modular-ops-console-expansion.md

## Why this shape (summary)

The saas-core `api-gateway` strips `X-Internal-Token` from every inbound client request. All backend administrative endpoints (`auth-service`, `user-service`, `chat-service`, `notification-service`, `api-gateway`) require BOTH `X-Internal-Token` (internal network context) and `X-Reviewer-Token` (individual reviewer credential).

No external consumer application can reach administrative endpoints directly — by design. This console is a thin Go proxy service deployed **inside** the internal private network (`saas-net`): it injects the internal service token server-side, serves a vanilla browser UI, and proxies administrative requests to internal services without exposing secrets. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full end-to-end flow.

## Auth & Security Invariants

- **Two-Step Sign-In & Two-Token Contract**: Staff sign in on a standalone public page (`/login`, also served at `/` without a gate cookie): first a 6-digit authenticator app code (or backup code) exchanged for a short-lived HttpOnly `__Host-ticket` cookie, then their personal token, which returns a tab session token and opens the signed HttpOnly `__Host-gate` cookie (plus `__Host-device`). The browser sends that session token in `X-Reviewer-Token`; the console injects `X-Internal-Token` server-side. The internal service token never reaches the browser.
- **No Self-Service Admin Accounts**: Admins are created, renewed and registered only on the server (`cmd/onboard-reviewer` in saas-core). An admin adds everyone else on the Console team page and registers their authenticator app there. There is no public registration or self-service signup.
- **Staff levels** (saas-core ADR-0033): every reviewer is `support`, `manager`, `admin` or has a **custom role**. Each of the three levels can do everything the ones below it can; a custom role has only the permissions an admin ticked for it. **The services enforce this**; the console (`web/js/core/roles.js`) only hides the pages and buttons someone cannot use, and shows a `403 insufficient_role` as a plain message.
  - `support`: tickets (resolves only their own), job search and detail (phones masked until a reason is given), cancelling a job no courier has taken, and a view of accounts, disputes, subscriptions and services.
  - `manager`: also KYC review, suspensions, disputes, stuck COD, subscriptions, service moderation, payouts (accounts masked) and notifications to one user or tenant.
  - `admin`: also full payout account details, notifications to a role or everyone, and app versions.
  - `custom`: made on the Console Team page for one task. It starts empty, and a critical permission (money, decisions, staff) can never be ticked: the server refuses it when the role is saved and again on every request.
  - **An admin is made and renewed on the server only** (`onboard-reviewer`). No endpoint and no button in the console gives, renews, restores or registers admin access — including for the signed-in admin.
  - The level and its permissions come with `GET /api/me`. A service older than the levels sends none and refuses nothing, so the console then shows everything.
  - Gate by permission, never by level: `can('services.moderate')` in page code. What a page needs is written once, in `PAGE_NEEDS` (`web/js/core/pages.js`), which drives the menu, the page guard and the preview in the role editor.
- **Tab-Scoped Session**: The session token from sign-in is held in browser `sessionStorage` under `session` (closing the tab drops it; a new tab without one goes to `/login`), with a 30-minute idle sign-out (see [Security](#security)). Language (`lang`) and theme (`theme`) live in `localStorage`.
- **Mandatory Reasons**: All destructive and override mutations (KYC rejections, account suspensions, dispute overrides, subscription revocations, ticket resolutions, payout rejections, app version policy updates) strictly enforce mandatory reasons (1–1000 characters) both in the UI and server-side. Activating a subscription and revealing phones or a payout account need one too.

## Security

Browser-side and proxy-side hardening (CONSOLE-SEC). Keep these rules when changing the UI or the proxy.

- **XSS rule — never interpolate API data into HTML.** Anything that comes from an API response (names, emails, ids, addresses, notes, reasons, ticket messages, file names, status enums) reaches the DOM only through `textContent` — in `web/js/` use `el(tag, className, text)`, `badge()` and `detailRow()` (core/dom.js). `innerHTML` is allowed only for static markup with no `${...}`. CSS classes are picked from fixed maps, never built from API values. `web/xss_test.js` renders every table and dialog with `<img src=x onerror=alert(1)>` payloads and fails if any element or `on*` attribute is created.
- **Content-Security-Policy** on every response (`cmd/server/routes.go`):
  `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self' wss://<host>; frame-src blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`
  (`ws://<host>` is added on plain HTTP for local dev). No inline `<script>`, `on*=` handler or `style="..."` attribute is possible — put code in the `web/js/` ES modules and styles in `style.css`.
- **Other headers**: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and `X-Frame-Options: DENY`.
- **Cache-Control & strong ETags (CONSOLE-CACHE)**:
  - `/api/*`, `/` and `/login`: `Cache-Control: no-store` (no ETag on `/` or `/login` because `/` varies by gate cookie and `/api/*` holds sensitive data).
  - Other static UI assets (`/login.css`, `/style.css`, all `web/js/**` ES modules, and `/fonts/*.woff2`): `Cache-Control: no-cache` with a content-based strong `ETag` (`"<hex>"`, first 16 hex characters of SHA-256 computed at startup). Because the native ES modules import each other directly without content hashes in their file names, `no-cache` forces browsers to revalidate with the server before every use (answering with `304 Not Modified` when unchanged), preventing heuristic cache skew across deployments. Only files in the explicit allow-list in `cmd/server/routes.go` are served; CSP pins `font-src 'self'`.
- **Documents & attachments** open in the media viewer (`core/ui/viewer.js`), over the page and never in a new tab. They are `blob:` URLs, which run in the console origin, so `safeBlobUrl()` renders only JPEG/PNG/GIF/WebP/PDF inline; any other type is handed over as a download.
- **Session**: idle sign-out after 30 minutes without pointer/keyboard activity (`IDLE_TIMEOUT_MS` in `web/js/core/session.js`). Every exit calls `POST /api/logout` (which reads `X-Reviewer-Token` first or the JSON body `token` field, and answers `502 session_not_ended` on any upstream failure or non-2xx status) with `keepalive: true` using the session read before `sessionStorage` is cleared: "Sign out" clears the screen immediately, sends `{}`, and waits up to 3 seconds for confirmation (leaving a warning on `/login` if the server does not confirm); the idle timeout and a 401 send `{"keep_gate":true}` without waiting so other tabs stay signed in (concurrent 401s trigger a single call and redirect, keeping the first reason); and `/login` ends any leftover tab `session` on boot with `{"token":...,"keep_gate":true}`. Every exit clears `sessionStorage`, closes the chat socket, resets in-memory state, wipes rendered DOM data (late responses after `logout()` cannot render back), optionally saves a one-shot `login_message`, and navigates with `location.replace('/login')`. The session token is never put in a URL or logged: the chat WebSocket offers it as a subprotocol (`kyc-console-auth, <token>`) and the proxy adds the `?token=` that chat-service requires server-side.
- **Proxy limits**: JSON POST bodies ≤ 64 KB, ticket attachments ≤ 10 MB (413 above); each route accepts only its listed methods (405 + `Allow`); upstream error bodies are reduced to the `{"error","message","code","request_id"}` contract, anything else becomes `{"error":"upstream error"}`.
- **Reviewer client IP**: auth-service keys its per-IP reviewer rate limit on `X-Console-Client-IP` (only with a valid `X-Internal-Token` and a value that parses as an IP), never on `X-Forwarded-For` / `X-Real-IP`. The console therefore derives the reviewer's browser IP from the **edge-set** `X-Forwarded-For` (left-most valid entry, as set by Caddy) and sends it upstream as `X-Console-Client-IP` on every call (JSON, multipart and the chat WebSocket). It never forwards `X-Forwarded-For` or `X-Real-IP` to an internal service, so a browser cannot pick another reviewer's rate-limit key. An unknown IP sends no header and the services fall back to the TCP peer.
- **Static allow-list & sign-in gate**: every file the browser may fetch is listed explicitly in `cmd/server/routes.go` (`staticFiles`, no wildcards). Without a valid `__Host-gate` cookie, only `publicFiles` (`/`, `/login`, `/login.css`, `/js/login.js`, `/js/login-boot.js`, `/js/core/i18n.js`, `/js/core/theme.js`, and the bundled woff2 fonts), the two `/api/login*` routes, and `POST /api/logout` are accessible; every other static file answers 404 and every other `/api/*` route answers 401. Public text files must not mention what is behind the sign-in page (`TestPublicFiles_NoSensitiveWords`). `TestStatic_EveryImportedModuleIsServed` walks the ES module graph and fails when an imported module is not in the allow-list.

Tests: `go test ./... -count=1` and `node --test web/*_test.js` (no npm install needed).

### Browser smoke test

`scripts/smoke.mjs` boots the real Go binary against a stub of the internal services and drives a headless Chrome over the DevTools protocol on `http://localhost` (Node ≥ 24 for the global `WebSocket`; no npm install, no Playwright). It checks that `/` serves the sign-in page and refuses closed console assets/API before login, signs in through the real page, checks the overview, AR/RTL + light defaults, language/theme toggles, Team setup dialog, every page, API proxying, sign-out closing the gate, and that no console error, exception or CSP violation was logged.

```bash
node scripts/smoke.mjs                  # writes docs/screens/
node scripts/smoke.mjs --screens /tmp/x # write the screenshots elsewhere
node scripts/smoke.mjs --headful        # watch it in a window
```

It writes the reference screenshots into `docs/screens/` (`login-ar.png`, `console-ar-light.png`, `team-register-ar.png`, `console-en-dark.png`):

| Arabic · light | English · dark |
|---|---|
| ![Arabic, light](docs/screens/console-ar-light.png) | ![English, dark](docs/screens/console-en-dark.png) |

The build log, the endpoint differences against saas-core's `ADMIN_API.md` and the owner deploy steps are in [docs/worklog/CONSOLE-V2.md](docs/worklog/CONSOLE-V2.md).

## Setup

### Local development

Needs Go 1.26 or newer.

```bash
export INTERNAL_SERVICE_TOKEN=<internal token>   # required, fail-fast if empty
export AUTH_SERVICE_URL=http://localhost:3002    # default: https://auth-service:3002
export USER_SERVICE_URL=http://localhost:3003    # default: https://user-service:3003
export CHAT_SERVICE_URL=http://localhost:3001    # default: https://chat-service:3001
export NOTIFICATION_SERVICE_URL=http://localhost:3004  # default: https://notification-service:3004
export GATEWAY_INTERNAL_URL=http://localhost:8080      # default: https://api-gateway:8080
export PORT=8090                                 # default

go run ./cmd/server
# open http://localhost:8090
```

ETags are computed at startup, restart the server after editing web/ files.

Optional mTLS to downstream services (matches saas-core services):
set `TLS_CERT_PATH`, `TLS_KEY_PATH`, `TLS_CA_PATH`.

### Docker

```bash
docker build -t kyc-reviewer-console .
docker run --rm -p 8090:8090 \
  -e INTERNAL_SERVICE_TOKEN=... \
  -e AUTH_SERVICE_URL=https://auth-service:3002 \
  -e USER_SERVICE_URL=https://user-service:3003 \
  -e CHAT_SERVICE_URL=https://chat-service:3001 \
  -e NOTIFICATION_SERVICE_URL=https://notification-service:3004 \
  -e GATEWAY_INTERNAL_URL=https://api-gateway:8080 \
  kyc-reviewer-console
```

Deploy the container on the same compose network (`saas-net`) so downstream services resolve internally.

## Features

> CONSOLE-V2 rebuild: the console is a native ES module app (no build
> step) with fourteen pages, plus one for a single account and one for a single service, that share one UI kit (table controller with
> pagination, dialog helper, toasts), one AR/EN dictionary and one
> light/dark theme. A notice in the top bar warns when jobs are stuck in
> escrow reconciliation (COD) and jumps to the jobs page filtered on that
> status.

### Look and layout rules

- **Colour**: navy carries the frame (sidebar, sign-in). Gold means "yours to act on": the open page, the counters and the one main action of a view. Everything else is neutral, and status badges keep their own colours. All colours are tokens at the top of `style.css`, in a light and a dark set.
- **Frame**: the sidebar groups the pages (customer service, review, money, system). The top bar holds the search (accounts, jobs or tickets), the notices, language, theme and sign-out. Between 60rem and 80rem the sidebar shows icons only, so the tables keep their full width.
- **Tables**: build rows with `tableRow()` and `rowActions()` (`core/ui/table.js`), and name things with `entity()` and `idTag()` (`core/dom.js`): the name first, the id small below it. A click on an id copies it in full.
- **Phone (60rem and below)**: its own layout, not a narrower laptop. A bar at the bottom opens the daily pages, and "More" opens the rest with language, theme and sign-out. Details cover the screen, and dialogs are sheets from the bottom. Filters after the first one fold behind a button.
- **Cards on a phone**: every `<th>` names the place of its column on the card with `data-slot`: `title`, `status` or `when` (top corner), `pair` (half a line), `wide`, `more`, `actions`, or `none` when the details show it. `web/phone_test.js` fails for a column without one.
- **Rows that open**: use `openRow()` with a `rowName()` button, so a tap anywhere and the keyboard both work.
- **People**: show staff with `staffTag(id)` (`core/staff.js`), which gives the name when the reviewer may read the staff list and the id otherwise.
- **Filters**: a list reloads as soon as a select or a date changes; text fields wait for Enter or the search button.

0. **Overview** (`/api/overview`, plus the totals of `/api/approvals` and `/api/payouts`): the queues that wait for someone, most urgent first (approval requests, stuck COD jobs, tickets nobody took, GPS disputes, payouts, verification, subscriptions), each opening its page with the right filter; then today's jobs by status and the account figures. A queue at zero moves to one line below the list. Figures from a backend that fails arrive as `unavailable` and are shown as such, never as 0.
   - **Comparisons** (`/api/overview/trends`, `pages/trends.js`): the last 7 days beside the 7 before (jobs, delivery rate and time, value of delivered jobs, customers, new accounts, time to resolve a ticket), the jobs of each of the last 14 days, key shares, and the businesses that delivered the most. The service sends counts and the page works out the rates. Each reviewer gets only the parts they have a permission for, and with a service older than this endpoint the page is the one without comparisons.

1. **Pending Submissions (KYC/KYB/KYE)** (`/api/queue`, `/api/review`, `/api/documents/view`):
   - Review pending identity documents for business owners (KYB) and couriers (KYE).
   - List + review side panel: pick a row to see the details, its documents and the approve/reject decision.
   - Keyboard shortcuts: `↑`/`↓` (or `j`/`k`) move the selection, `Enter` opens the panel, `a` approves, `r` rejects, `Esc` closes, `?` shows the hint.
   - Approvals and rejections with mandatory reason (1–1000 chars) and automated customer notification.
   - Secure byte-streaming document relay without exposing storage credentials.
2. **Accounts Directory & Suspensions** (`/api/accounts`, `/api/accounts/suspend`, `/api/accounts/reactivate`):
   - Universal account directory with search by username, email, or user ID.
   - Role and status filtering with pagination.
   - A row opens the **account page** (`#/account?id=`, `/api/accounts/{id}/profile`): everything collected from the person, with the documents already on the page. Only what the reader's permissions cover is sent, and the foot of the page names what was left out.
   - The page links both ways: an owner shows the company's services and people, an employee shows the company, and jobs, tickets, reviews and payouts open from there.
   - Account suspension with mandatory reason (1–1000 chars), JWT session invalidation, and notification dispatch.
3. **Jobs Lookup & Support Actions** (`/api/jobs`, `/api/jobs/{id}`, `/api/jobs/{id}/reveal-phones`, `/api/jobs/{id}/cancel`, `/api/jobs/{id}/complete-stuck-cod`):
   - Search jobs across tenants by job ID, customer, status and date range.
   - Full job model on demand (status history, addresses, escrow, reconciliation flags and phones). Support gets the phones masked; "Show phones" asks for a reason and reveals them (audited as `job.phone_reveal`).
   - Cancel a job with a mandatory reason (1–1000 chars) and repair a stuck COD job through the same path as the FIX-COD-RECON sweep.
4. **Disputes & Reconciliation** (`/api/reconciliation/queue`, `/api/reconciliation/resolve`):
   - Review disputed delivery jobs (`escrow_reconciliation_required`) flagged by GPS under-distance checks.
   - Inspect tracked vs booked route discrepancy and locked escrow amounts.
   - Resolve disputes via reviewer override (`release_to_employee` or `refund_to_customer`) with mandatory reason.
5. **Marketplace Services Moderation** (`/api/services`, `/api/services/{id}/hide`, `/api/services/{id}/unhide`, `/api/services/{id}/photo/remove`):
   - List business services with tenant/name/photo/visibility filters.
   - A row opens the **service page** (`#/service?id=`, `/api/services/{id}/profile`): the photo, prices, hours, owner, the people who work on it with their roles, and its jobs.
   - Hide or unhide a listing with a mandatory reason (the owner is notified).
   - Remove an inappropriate or infringing service photo (object storage deletion) with a mandatory reason.
6. **Subscriptions Management** (`/api/subscriptions/queue`, `/api/subscriptions`, `/api/subscriptions/activate`, `/api/subscriptions/revoke`):
   - Queue-first: the page opens on the pending upgrade requests awaiting manual payment verification (oldest first) — tenant, requested plan, request date and the owner contact (name, username, email, phone).
   - Manual plan activation with configurable duration (e.g. 30, 60, 90, 365 days) from the queue row and a mandatory reason (`{tenant_id, subscription_id, duration_days, reason}`).
   - A second view lists every subscription across all tiers (`pending_payment`, `free`, `paid`, `cancelled`) with its expiry and audit trail.
   - Plan revocation with mandatory reason (1–1000 chars) and audit logging.
   - The sidebar badge counts the upgrade queue, not the whole subscription table.
7. **Support Tickets Inbox & Resolution** (`/api/tickets`, `/api/tickets/resolve`, `/api/tickets/transfer`, `/api/staff`):
   - Universal support ticket inbox across all tenants and customers.
   - Status filtering (`pending`, `assigned`, `resolved`) and search.
   - Resolve tickets with mandatory resolution note (1–1000 chars), releasing assigned agents.
   - Managers transfer an open ticket to anyone who can sign in, themselves included, with a reason that goes to the audit log. The previous assignee loses the chat at once.
   - Only the assignee can open a ticket's chat. A dropped chat connection comes back by itself.
8. **Payout Requests** (`/api/payouts`, `/api/payouts/reject`, `/api/payouts/reveal-account`):
   - The payout account is masked; an admin reveals it with a reason (audited as `payout.account_reveal`).
   - Review business owners' payout requests.
   - Status filtering (`requested`, `approved`, `paid`, `rejected`) and pagination.
   - Payout rejection with mandatory reason (1–1000 chars), proxying to `user-service` (`POST /admin/payouts/reject`) to perform atomic Compare-and-Swap (CAS) state transition from `requested` to `rejected` and return the amount to the owner's wallet. No notification is sent.
9. **Audit Log Viewer** (`/api/audit` → auth-service `GET /admin/audit`):
   - One merged, newest-first view of every service's `admin_audit` records (auth, user, chat, notification, gateway).
   - Filters by reviewer (`actor_id`; a known name is turned into its id), action, target id and date range; every field is rendered as text.
   - A warning names every source that did not answer, so a partial log is never mistaken for a complete one.
10. **App Version Policy** (`/api/version` → api-gateway `GET|PUT /admin/version`):
   - Shows the latest release, the minimum supported version, the enforcement flag, the download URL and the policy revision. Only old installs, which do not say which app they are, still get this download URL; each current app gets the link to its own APK from the gateway.
   - Update the policy with a mandatory reason (1–1000 chars); the proxy validates the reason locally and forwards the policy fields untouched.
   - The gateway is reached over `GATEWAY_INTERNAL_URL` with the console's internal-CA client certificate (it answers 403 otherwise).
11. **Notifications & Announcements** (`/api/notifications/send`, `/api/notifications/sends`, `/api/notifications/sends/{id}` → notification-service):
   - Compose an admin announcement: audience (user / role / tenant / everyone), Arabic + English title and body, an optional in-app deep link, and the mandatory reason.
   - **Dry run** resolves the audience size without sending anything; a broadcast to everyone (or to 1,000+ users) must be confirmed with the resolved size before it is queued.
   - Optional safety knobs: send a test to one user, an idempotency key (double-click protection) and the confirmed audience size.
   - The send history lists every job with its status and delivery counters; a details dialog shows one job in detail.
   - The service owns the audience lookup, the fan-out and the rate limit (5 sends per reviewer and hour).

12. **Console Team** (`/api/team`, `/api/team/{id}/role`, `/api/team/{id}/stop`, `/api/team/{id}/token`, `/api/team/{id}/register` → auth-service, admins only):
   - Lists who may use the console, their role, access and authenticator app state (`none` / `waiting` / `registered`), token expiry (90 days after it was issued), and last sign-in time.
   - Add a member, change a role, stop access at once, or replace a token (which also issues a new QR); every change needs a reason and is audited (`team.*`). Admins are listed, but creating, renewing or registering any admin (including yourself) happens on the server only (`onboard-reviewer`).
   - Custom roles are made, changed and deleted here (`/api/roles`). The editor shows which pages the ticked permissions open; a role someone still has cannot be deleted.
   - Adding or renewing opens a three-step dialog showing the token, QR (`data:image/png;base64,` only), grouped manual key (copied without spaces) and a 6-digit code input to register the member's authenticator app right away. Closing, registering or signing out removes all secrets from the DOM. Waiting rows also have a `Register` button for completing registration later.
   - Everyone sees a banner in the last 14 days of their token (pointing admins to `onboard-reviewer` on the server), and an expired, stopped, unregistered or ended session says so on `/login`.

13. **Approval Requests** (`/api/approvals`, `/api/approvals/{id}/approve`, `/api/approvals/{id}/reject`, `/api/approvals/{id}/cancel` → auth-service):
   - Support sees the management actions as "Ask:" buttons, which send a request with a reason. Support follows and withdraws its own requests here.
   - A manager who approves does the action with their own token through its usual endpoint, and the request is then marked approved. Nobody answers their own request.
   - A notification to everyone and a forced app version wait for a second admin once the team has two. The second admin sees the exact text or version and carries it out.

## CI/CD

- `.github/workflows/ci.yml` — gofmt, build, vet, unit tests, web tests (`node --test web/*_test.js`), and gosec on every push/PR.
- `.github/workflows/release.yml` — on push to `main`, builds and publishes `ghcr.io/omarmaarouf18/kyc-reviewer-console` tagged with the commit SHA and `latest`.
- `.github/workflows/contract-sync.yml` — runs contract/integration tests when saas-core fires a `reviewer-api-contract` repository_dispatch on pushes touching reviewer endpoint surfaces.

## Repository Relationship to saas-core

This repo holds original code; it is NOT a subtree mirror of the monorepo. The connection is:

1. Runtime: this service proxies to `auth-service`, `user-service`, `chat-service`, `notification-service` and `api-gateway` over the internal network.
2. CI: saas-core → `repository_dispatch` → contract test run here.
3. Semantics: ADR-0013 / ADR-0021 boundary enforcement — no reviewer capability may ever be reintroduced into the consumer mobile app binary; all administrative interfaces live here.

