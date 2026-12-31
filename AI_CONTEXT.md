# AI Context: Reviewer & Operations Console

Persistent, model-agnostic single source of truth for this repository's
state. Update in the same commit as any change (mirrors saas-core's
convention).

## Project Summary

Standalone internal web console for administrative operations on the Quick
Delivery platform (KYB/KYE document review, accounts directory & suspensions,
disputes & reconciliation, subscriptions, support tickets, payout requests,
the merged audit log, the app version policy and admin announcements).
Implements the
Support Agent Console deferred by saas-core ADR-0013, scoped per ADR-0021,
ADR-0022, and ADR-0023, and rebuilt as a multi-page ops console by
CONSOLE-V2. The README's Features section describes every page.

- **Stack**: Go 1.26 (stdlib-only server) + vanilla HTML/JS/CSS UI.
- **Deployment**: inside the internal network (same compose network as the
  services). Holds `INTERNAL_SERVICE_TOKEN`; fails fast without it.
- **Auth**: two-step sign-in on a standalone public page (`web/login.html`):
  first an authenticator app code or backup code (`POST /api/login/code`,
  ticket stored in an HttpOnly `__Host-ticket` cookie), then the member's
  token (`POST /api/login/token`, which returns a session token and sets the
  signed `__Host-gate` and `__Host-device` cookies). Without a valid gate
  cookie, visitors see only `web/login.html` and its public assets; closed
  console assets return 404 and closed `/api/*` routes return 401. Once signed
  in, the browser holds the session token in `sessionStorage.session` and sends
  it in `X-Reviewer-Token`; the console injects `X-Internal-Token` server-side.
  Downstream services (`auth-service`, `user-service`, `chat-service`,
  `notification-service`, `api-gateway`) verify sessions via
  `GET /auth/reviewer/verify`. Staff levels support, manager and admin,
  enforced by the services (saas-core ADR-0033); admins are created and
  renewed only on the server (`onboard-reviewer`).

## What Exists Today

- `internal/config` — env config (`INTERNAL_SERVICE_TOKEN`, `AUTH_SERVICE_URL`,
  `USER_SERVICE_URL`, `CHAT_SERVICE_URL`, `NOTIFICATION_SERVICE_URL`,
  `GATEWAY_INTERNAL_URL`, `PORT`) with empty-secret fail-fast guard.
- `internal/gate` — HMAC-signed cookies (`__Host-gate`, `__Host-device`) and
  ticket cookie (`__Host-ticket`) gating access to console assets and API routes.
- `internal/proxy` — proxy handlers, one group per page:
  0. Sign-in & Sign-out (`POST /api/login/code`, `POST /api/login/token`, `POST /api/logout` in `internal/proxy/login.go`), plus `Gate()` shared with the route middleware.
  1. KYC Queue & Review (`/api/queue`, `/api/review`, `/api/documents/view`)
  2. Accounts Directory & Suspensions (`/api/accounts`, `/api/accounts/{id}` and its `activity`, `/api/accounts/suspend`, `/api/accounts/reactivate`)
  3. Disputes & Escrow Reconciliation (`/api/reconciliation/queue`, `/api/reconciliation/resolve`)
  4. Subscriptions Management (`/api/subscriptions`, `/api/subscriptions/queue`, `/api/subscriptions/activate`, `/api/subscriptions/revoke`)
  5. Support Tickets (`/api/tickets`, `/api/tickets/resolve`, `/api/tickets/accept`, `/api/tickets/transfer`, `/api/tickets/history`, `/api/tickets/attachment`, `/api/chat/ws`)
  6. Payout Requests (`/api/payouts`, `/api/payouts/reject`, `/api/payouts/reveal-account`): proxying to `user-service` (`/admin/payouts`, `/admin/payouts/reject`), with mandatory rejection reason (1–1000 chars) and wallet balance restoration.
  7. Audit Log (`/api/audit`): proxying to `auth-service` (`GET /admin/audit`, the merged fan-out of every service's `admin_audit` records with a per-source `ok`/`unavailable` map).
  8. App Version Policy (`/api/version`): proxying to the `api-gateway` over `GATEWAY_INTERNAL_URL` (`GET|PUT /admin/version`); the reason is validated locally (1-1000 chars) and the policy fields are forwarded untouched. The gateway only answers on the internal network and only with the internal-CA client certificate.
  9. Admin Announcements (`/api/notifications/send`, `/api/notifications/sends`, `/api/notifications/sends/{id}`): proxying to `notification-service` (`/admin/notifications/send`, `/admin/notifications/sends`, `/admin/notifications/sends/{id}`). The reason, the bilingual title/body, the deep link and the audience selection are validated locally (the service's own contract); the service owns the audience lookup, the fan-out, the idempotency replay and the 5-sends-per-hour rate limit.
  10. Overview (`/api/overview`), Jobs (`/api/jobs`, `/api/jobs/{id}` and its cancel, reveal-phones and complete-stuck-cod actions) and Services (`/api/services` and its hide, unhide and photo/remove actions).
  11. Console Team (`/api/team`, `/api/team/{id}/register`, `internal/proxy/team.go`), Approval Requests (`/api/approvals`, `internal/proxy/approvals.go`), the staff list (`/api/staff`) and the signed-in reviewer (`/api/me`). The full route list is `apiRoutes` in `cmd/server/routes.go`.
  All destructive and override operations enforce local input validation (mandatory reasons, 1–1000 characters) before forwarding to upstream services.
- `cmd/server` — HTTP server with timeouts, CR/LF-sanitized logging, sign-in gate middleware (`gateMiddleware`), static UI serving (`/` and `/login` with `Cache-Control: no-store`; other assets in `staticFiles` with `Cache-Control: no-cache` and startup SHA-256 ETags), and route registration for all `/api/*` endpoints (`Cache-Control: no-store`). Only `publicFiles` (`/`, `/login`, `/login.css`, `/js/login.js`, `/js/login-boot.js`, `/js/core/i18n.js`, `/js/core/theme.js`, and bundled woff2 fonts), the two `/api/login*` endpoints, and `POST /api/logout` are reachable without a valid gate cookie.
- `web/` — vanilla UI as native ES modules under `web/js/`: a standalone sign-in page (`web/login.html`, `web/login.css`, `web/js/login-boot.js`, `web/js/login.js`) and the gated console (`web/index.html` wiring `web/js/boot.js`; `web/js/core/` incl. `theme.js` (light/dark, `theme` in `localStorage`) and `i18n.js` (Arabic default/RTL, English, `lang` in `localStorage`); bundled IBM Plex Sans Arabic woff2 in `web/fonts/`; `web/style.css` is token-based (navy #0D1321, gold #FFC107; light/dark via `html[data-theme]`); no build step; `web/js/pages/overview.js` renders `GET /api/overview` counters, the landing page of the console; `web/js/pages/kyc.js` is the queue list + review side panel with keyboard shortcuts (arrows/j/k, Enter, a, r, Esc, ?); `web/js/pages/accounts.js` is the accounts list, `account.js` and `service.js` the page of one account and one service (built on `core/ui/profile.js`), and `roles.js` the custom roles of the team page; `web/js/pages/team.js` manages team members, authenticator app registration (`POST /api/team/{id}/register`), QR/manual key setup dialog, app state and last sign-in; `web/js/pages/jobs.js` is the jobs search + detail dialog with cancel / complete-stuck-COD (`/api/jobs/{id}`); `web/js/pages/services.js` is the marketplace moderation list with hide / unhide / photo-removal actions; `web/js/pages/subscriptions.js` is queue-first (upgrade queue default, all subscriptions second view; activation posts `{tenant_id, subscription_id, duration_days}`); `web/js/pages/disputes.js`, `tickets.js` and `payouts.js` share the console UI kit (core/ui/table.js, core/ui/dialog.js, core/ui/toast.js) with AR/EN strings; `web/js/core/cod-banner.js` renders the shell-level stuck-COD banner (overview `stuck_cod_jobs`); `web/js/pages/audit.js` is the merged audit viewer (filters by actor/action/target/date plus the per-source status strip); `web/js/pages/versions.js` shows the app version policy card and its update dialog (`PUT /api/version`, mandatory reason); `web/js/pages/notifications.js` is the announcement composer (audience/title/body/deep link/reason, dry run, test user, confirmed audience size, idempotency key) plus the send history and its detail dialog; `core/i18n.js` flattens nested translation groups into dotted keys) with tab-scoped session storage (`session`, `last_activity`), search toolbars, status filters, pagination controls, dynamic badge counters, and action dialog modals.
- CI: `.github/workflows/ci.yml` (gofmt, build, vet, test, web tests, gosec);
  `.github/workflows/contract-sync.yml` responding to saas-core's `reviewer-api-contract` repository_dispatch.
- `scripts/smoke.mjs` — dependency-free browser smoke test (real Go binary + stub upstream + headless Chrome over CDP on `http://localhost`): verifies the gate before sign-in, signs in through `web/login.html`, renders every page, checks the Team setup dialog, signs out and verifies `/` returns to the sign-in page; writes `docs/screens/login-ar.png`, `docs/screens/console-ar-light.png`, `docs/screens/team-register-ar.png`, and `docs/screens/console-en-dark.png`.
- `docs/worklog/` — one file per task: `CONSOLE-SEC.md` (the hardening pass), `CONSOLE-V2.md` (the rebuild), `CONSOLE-CACHE.md` (static revalidation and strong ETags), `CONSOLE-LEVELS.md` (staff levels), `CONSOLE-TEAM.md`, `CONSOLE-APPROVALS.md` and `CONSOLE-ARABIC.md`.

## Recent Changes

Each entry describes the console as it was when the change was made.

### CONSOLE-TOTP: browser sign-in page, gated console session and Team app registration

- **Server clean-up**: `Gate` is built once in `proxy.NewWithAllServices` and
  exposed via `p.Gate()`; `SetGate` and the third parameter of `newHandler`
  were removed (`newHandler` panics if `p.Gate()` is nil). On the public
  sign-in routes, `relayAuthRefusal` remaps `reviewer_token_expired` →
  `token_expired` and `reviewer_stopped` → `access_stopped` so strangers see
  no internal names (`TestPublicFiles_NoSensitiveWords` enforces this across
  every public text file).
- **Storage keys**: renamed `localStorage` `console_lang` → `lang`,
  `console_theme` → `theme`; `sessionStorage` `reviewer_token` → `session`,
  `reviewer_last_activity` → `last_activity`.
- **Sign-in page & console session**: removed `#login-view` from `index.html`,
  `onLoginSubmit` from `main.js`, and sign-in CSS from `style.css`. Added
  `code_used_up` and `app_not_registered` handling in `web/js/login.js` and
  full unit tests in `web/login_test.js` (`loadLogin` in `web/testdom.js`).
  `session.js` now leaves via `leave(reason)` (`sessionStorage.login_message`
  + `location.replace('/login')`); every exit calls `POST /api/logout` (a public
  route taking the session from `X-Reviewer-Token` or the JSON body's `token`
  field, returning `502 session_not_ended` on any upstream error or non-2xx
  status) with `keepalive: true`: Sign out clears the screen at once, sends
  `{}`, and waits up to 3s (leaving a warning in `login_message` if not
  confirmed); idle timeout and 401 send `{"keep_gate":true}` without waiting,
  and concurrent 401s trigger a single `/api/logout` and redirect keeping the
  first reason. `core/api.js` maps `session_ended`, `code_required`, and
  `app_not_registered`. `login.js` clears and logs out any leftover `session`
  on boot, strips invisible/whitespace characters from pasted tokens and backup
  codes, and treats `invalid_body` as wrong input.
- **Team page**: added authenticator app registration (`POST /api/team/{id}/register`).
  Adding or renewing opens a numbered three-step dialog showing the token, PNG
  QR (`data:image/png;base64,` only), grouped manual key (copied without
  spaces), and 6-digit code input (Arabic/Persian digits accepted). Waiting
  rows have a `Register` button; the table shows app state under the access
  badge (including `unregistered`), last sign-in time, and no renew/restore/register
  actions on any admin row (including one's own). `shell.tokenExpiryAdmin`
  points admins to `onboard-reviewer` on the server.
- **Smoke test**: `scripts/smoke.mjs` now runs on `http://localhost`, signs in
  through `web/login.html`, checks closed assets/API before sign-in, captures
  `login-ar.png` and `team-register-ar.png`, and verifies sign-out closes the
  gate.

### CONSOLE-FIX-1: misplaced pages and wrong actions

- The audit, versions and notifications sections were outside `<main>`, so
  they rendered as a second column beside the stuck-COD banner. Every page
  section must stay inside `<main id="console-main">` (`web/shell_test.js`).
- Sign-in checks the token with `GET /api/me`. It used `/api/queue`, which
  signs every pending applicant's document URLs.
- The header shows the reviewer's `name` (`/auth/reviewer/verify` answers
  `{id, name}`).
- Job cancel and complete-stuck-COD are offered only in the statuses
  user-service accepts. The job detail reads the live response shape: `price`
  as an object, `package` as `{size, notes}`, history time in `at`.
- The tickets and payouts badges count waiting items (`status=pending`,
  `status=requested`) and no longer follow the page's filter.
- `alert()` is gone from the page modules; failures use the toast.
- An i18n key must not be both a string and a group: `tickets.resolve` was,
  and the button showed the raw key.

### CONSOLE-CACHE: static asset revalidation and content ETags

- **Item 1 (Static revalidation)**: Every static UI response served by
  `staticHandler` (`index.html`, `style.css`, every `/js/**` module, and
  woff2 fonts) now sets `Cache-Control: no-cache`. This instructs browsers
  to revalidate cached assets with the server before every use, preventing
  heuristic stale cache execution across deployments while preserving 304
  caching benefits. API responses (`/api/*`) maintain `Cache-Control: no-store`.
- **Item 2 (Strong content ETags)**: Strong ETags (`"<hex>"`, first 16 hex
  characters of content SHA-256) are computed once at startup for every
  `staticFiles` entry (`staticETags`) and set on the response before
  calling `http.ServeFile`. `ServeFile` handles `If-None-Match` preconditions
  automatically, answering with `304 Not Modified` and no body. If a file is
  missing on disk at startup, it is omitted from the cache and continues to 404
  at request time via `ServeFile`.
- **Item 3 (Tests)**: Unit tests in `cmd/server/routes_test.go`
  (`TestStatic_RevalidateAndETag`, `TestStatic_ChangedFileDifferentETag`,
  `TestStatic_SecurityHeadersAndCacheControl`) verify that every static path
  answers with `Cache-Control: no-cache` and a quoted 16-hex ETag, repeat requests
  with `If-None-Match` answer 304 with an empty body, changed file contents yield
  different ETags, and `/api/*` keeps `no-store` while static files carry all
  security headers. Browser smoke suite (`scripts/smoke.mjs`, 24 checks) passes
  unmodified.
- **Item 4 (Documentation & deploy notes)**: `README.md` Security section and this
  file updated with caching rationale and invariants; created
  `docs/worklog/CONSOLE-CACHE.md` detailing the browser heuristic cache root cause,
  startup vs request-time missing file choice, verification outputs, and VM/Caddy
  deployment notes.
- **Fix-up (gosec & local dev docs)**: `staticETags` reads through `fs.ReadFile(os.DirFS(webDir), relPath)`
  scoping reads to the web root, eliminating gosec G304 (file inclusion) findings
  without needing `#nosec`. Added notice in `README.md` local development section
  that ETags are computed once at startup, requiring server restart after editing `web/`.

### CONSOLE-V2 item 10: audit viewer and app version policy

- **Audit viewer**: `GET /api/audit` proxies `auth-service`'s `GET /admin/audit`
  (the merged fan-out over every service's own `admin_audit` collection). The
  page filters by `actor_id`, `action`, `target_id`, `from` and `to`, renders
  every field as text, and shows a per-source status strip (`ok` /
  `unavailable`) so a partial log is never mistaken for a complete one.
- **Version policy**: `GET /api/version` / `PUT /api/version` proxy the
  `api-gateway`'s `GET|PUT /admin/version` over `GATEWAY_INTERNAL_URL` — the
  gateway answers only on the internal network and only with the internal-CA
  client certificate (the console's TLS client presents it; without it the
  gateway returns 403). The update needs a mandatory reason (validated in the
  proxy, 1-1000 chars); the policy fields are forwarded untouched.
- **Config**: `NOTIFICATION_SERVICE_URL` (default
  `https://notification-service:3004`) and `GATEWAY_INTERNAL_URL` (default
  `https://api-gateway:8080`); `proxy.NewWithAllServices` wires them.
- **Tests**: `web/audit_test.js` (7 tests), `internal/proxy/proxy_test.go`
  (audit forwarding + query, version GET/PUT + reason validation + untouched
  body), `cmd/server/routes_test.go` (route -> upstream path).

### CONSOLE-V2 item 11: admin announcements

- **Send contract**: `POST /api/notifications/send` proxies
  `notification-service`'s `POST /admin/notifications/send`. The console
  validates the mandatory reason (1-1000 chars), the bilingual title
  (max 120 chars each) and body (max 1000 chars each), the in-app deep link
  (only `/orders/{id}`, `/jobs/{id}`, `/plan`, `/verification`, `/tickets/{id}`
  and their documented siblings) and the audience selection
  (user needs an identifier, role needs a role, tenant needs a tenant id)
  before anything reaches the service.
- **History**: `GET /api/notifications/sends` lists the send jobs and
  `GET /api/notifications/sends/{id}` opens the granular delivery status of
  one job.
- **Safety flow**: the composer has a dry run that resolves the audience
  size without sending; a broadcast to "everyone" (or to 1,000+ users) is
  answered by the service with `confirmation_required` and the resolved
  size, which the console shows and pre-fills in the confirmation field.
  The rate limit (5 sends per reviewer and hour) is reported in the page.
- **Tests**: `web/notifications_test.js` (11 tests), `internal/proxy/proxy_test.go`
  (forwarding, the validation table, the allowed deep links, list + detail),
  `cmd/server/routes_test.go` (route -> upstream paths).

### CONSOLE-V2 item 12: reviewer client IP, browser smoke test and worklog

- **Reviewer client IP**: auth-service keys its per-IP reviewer rate limit
  on `X-Console-Client-IP` (only with a valid `X-Internal-Token` and a
  value that parses as an IP), never on `X-Forwarded-For` / `X-Real-IP`.
  The console derives the reviewer's browser IP from the **edge-set**
  `X-Forwarded-For` (the left-most entry that parses as an IP; Caddy sets
  it) and sends it upstream as `X-Console-Client-IP` on every request
  (`forwardToService`, `forwardMultipartToService` and the chat WebSocket
  `Director`). `X-Forwarded-For` and `X-Real-IP` are **never** forwarded
  upstream, so a browser cannot pick another reviewer's rate-limit key. An
  unknown IP sends no header and the services fall back to the TCP peer.
  Helpers: `consoleClientIP`, `parseForwardedIP`, `setConsoleClientIP` in
  `internal/proxy/proxy.go`. On the WebSocket path the outbound
  `X-Forwarded-For` is set to a **nil** value (Go issue 38079): with the
  `Director` API, `ReverseProxy` would otherwise append the console's own
  peer IP after the Director ran, and every reviewer would share that key
  upstream. Tests: `internal/proxy/proxy_test.go`
  (`TestConsoleClientIP_ForwardsTheEdgeClientIP`,
  `TestConsoleClientIP_ReachesEveryService`) and
  `internal/proxy/websocket_test.go`
  (`TestChatWebSocket_CarriesTheReviewerIPOnly`). Note: Go canonicalizes
  the header key, so tests read it with
  `http.CanonicalHeaderKey("X-Console-Client-IP")`.
- **Static allow-list fix**: `/js/core/theme.js` was imported by
  `main.js` / `app.js` but missing from the allow-list in
  `cmd/server/routes.go` — the module graph 404'd and the console booted
  nothing in the browser (the Go and DOM tests could not see it: they
  read the modules from disk). `TestStatic_EveryImportedModuleIsServed`
  (`cmd/server/routes_test.go`) now walks the ES module graph under
  `web/js` and fails when an imported module is not in the allow-list.
- **Browser smoke test**: `scripts/smoke.mjs` builds the real Go binary,
  starts it against a stub of the internal services and drives a headless
  Chrome over the DevTools protocol (Node >= 24 global `WebSocket`, no npm
  dependency, no Playwright). 24 checks: the shell boots, the overview is
  the landing page, the AR/RTL + light defaults, the language and theme
  toggles (and that the open page is re-rendered in the new language),
  every page renders, the API is proxied and no console error, exception
  or CSP violation was logged. It writes `docs/screens/console-ar-light.png`
  and `docs/screens/console-en-dark.png`. Run: `node scripts/smoke.mjs`.
- **Language toggle**: the page content is rendered by the page modules,
  not by the shell translation pass, so the toggle now calls
  `router.render()` to re-render the open route
  (`web/js/main.js`; test in `web/i18n_test.js`).
- **Worklog**: `docs/worklog/CONSOLE-V2.md` — the item table, the
  verification output and the endpoint-differences table against
  saas-core's `ADMIN_API.md` (the subscriptions activate body, the
  notification send statuses, `is_test_send`, the audience validation, the
  deep-link allow-list and the overview field names).

### CONSOLE-SEC: stored-XSS fix and console hardening

- **XSS rule (item 1)**: API data (names, emails, ids, notes, reasons, ticket
  messages, file names, enums) reaches the DOM only through `textContent`,
  via the `el()` / `badge()` / `detailRow()` helpers in `web/js/core/dom.js`.
  `innerHTML` remains only for static markup with no interpolation. Badge
  classes come from fixed maps, never from API values. Documents and chat
  attachments open from blob: URLs re-typed by `safeBlobUrl()`: only
  images/PDF render inline, anything else (e.g. `text/html`) becomes a
  download, because a blob: page would run in the console origin.
- **Web tests run the real app**: `web/testdom.js` is a dependency-free DOM
  that parses `web/index.html` and loads the `web/js/` ES modules with a DOM shim;
  `web/xss_test.js` renders every table/dialog with
  `<img src=x onerror=alert(1)>` payloads and asserts no element or `on*`
  attribute was created. Run: `node --test web/*_test.js`.
- **Security headers (item 2)**: `cmd/server/routes.go` (`newHandler`)
  wraps every response with a strict CSP (`default-src 'self'; script-src
  'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'`
  plus `wss://<host>` — and `ws://<host>` on plain HTTP — for the chat
  socket; `frame-src blob:` (PDF files in the media viewer);
  `object-src 'none'; frame-ancestors 'none'; base-uri 'none';
  form-action 'self'`), `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, `Permissions-Policy` (camera, microphone,
  geolocation off), `X-Frame-Options: DENY`, and `Cache-Control: no-store`
  on `/api/*`. The Host header is validated before it is echoed into the
  CSP. No inline script, handler or style attribute may be added to
  `web/` (CSP blocks them). Static serving is an allow-list (`/`,
  `/index.html`, `/style.css`, explicit `/js/*.js` entries) so test files under `web/` are
  never served. Tests: `cmd/server/routes_test.go`.
- **Session hygiene (item 3)**: idle sign-out after `IDLE_TIMEOUT_MS`
  (30 min, `web/js/core/session.js`) without pointer/keyboard activity, checked every
  30 s and on page load (last activity is kept in sessionStorage so a
  reload does not extend a stale session). Every 401 (all calls go through
  `api()`, including attachment upload) and "Sign out" run the same
  `logout()`: `sessionStorage.clear()`, chat socket closed, every
  in-memory target/filter reset, rendered tables/dialogs/chat/inputs
  emptied. The reviewer token is never in a URL: the chat socket offers
  it as the second WebSocket subprotocol (`kyc-console-auth, <token>`);
  `ChatWebSocket` takes it from there, drops any client query string and
  builds the upstream `?token=` server-side (chat-service only accepts
  the query — saas-core follow-up), and echoes `kyc-console-auth` on 101.
  Deprecated fallback: a client offering no subprotocol may still send
  `?token=` (saas-core `tests/e2e` `ConnectConsoleWS` does); remove it once
  that suite dials with `Subprotocols: ["kyc-console-auth", token]`.
  Upstream error logs no longer print `*url.Error` text or query strings
  (`upstreamErrText`, `stripQuery`). Tests: `web/session_test.js`,
  `internal/proxy/websocket_test.go`.
- **Proxy hardening (item 4)**: every JSON POST body is capped at 64 KB
  (`maxJSONBody`, `decodeJSON` → 413), ticket attachments at 10 MB +
  framing (`maxUploadBody` → 413 instead of the old silent truncation);
  GET bodies are no longer forwarded. Routes are one table
  (`apiRoutes` in `cmd/server/routes.go`) with a per-route method
  allow-list (405 + `Allow`). The unused `/admin/payouts` and
  `/admin/payouts/reject` console aliases are gone (the UI calls
  `/api/payouts*`; user-service's upstream paths are unchanged). Upstream
  error responses (>= 400) are reduced to the JSON error contract
  (`error`, `message`, `code`, `request_id`); any other body becomes
  `{"error":"upstream error"}` with the same status. Tests:
  `internal/proxy/hardening_test.go`, `cmd/server/routes_test.go`.
- **UI fixes (item 5)**: the disputes table/dialog show only fields the
  user-service queue item (`AdminReconciliationJobItem`) actually carries
  — no pickup/dropoff address or category exist, so the "Job & Route" /
  "Category" columns became "Job" / "Service"; dialog rows with no value
  are omitted (the courier row appears only when `employee_id`, which is
  `omitempty`, is present). Payout amounts are shown in EGP (were "$"),
  and payout status badges/filter use saas-core's `requested`,
  `approved`, `paid`, `rejected` (the UI had a non-existent `processed`).
  CI now runs the web tests (`node --test web/*_test.js`, Node 24).
  Tests: `web/ui_test.js`.
- **Docs (item 6)**: README "Security" section (XSS rule, CSP, headers,
  blob type allow-list, idle timeout, socket auth, proxy limits) and CI/CD
  list (web tests, release.yml). Deploy: release.yml publishes
  `ghcr.io/omarmaarouf18/kyc-reviewer-console:<sha>` on push to `main`; on
  the VM set `KYC_CONSOLE_IMAGE_TAG=<sha>` (not `latest`) in
  `/home/deploybot/.env` and redeploy only that service.
- **Saas-core follow-ups** (not done here): chat-service `/chat/ws` should
  accept the token from a header so the console can stop putting it in
  the upstream query; saas-core e2e `ConnectConsoleWS` should dial with
  the `kyc-console-auth` subprotocol so the console's deprecated `?token=`
  fallback can be removed; the reconciliation queue item lacks
  pickup/dropoff address, category and route points if the console should
  show them.

### KYC User Documents Admin Access & Support Ticket File Attachments

- **Feature Summary**:
  - **Part A (KYC Document Admin Access)**: Added proxy route `GET /api/documents/user?user_id=...&reason=...` relaying to `auth-service` `GET /auth/reviewer/user-documents`. Enforces reviewer authentication, mandatory audit reason (1–1000 characters), and surfaces out-of-band KYC/KYE identity documents for any user directly in the Accounts Directory and Ticket Chat header with refreshable signed URLs.
  - **Part B (Support Ticket Chat File Upload)**: Added proxy routes `POST /api/tickets/attachment` (relaying multipart/form-data up to 10MB to `chat-service` `POST /chat/tickets/{id}/attachment`) and `GET /api/chat/attachments/view?token=...` (relaying decrypted attachment streaming). Updated Web UI (`web/index.html`, `web/app.js`, `web/style.css`) with file attachment input, attachment badge/preview, clickable image thumbnails, and PDF document cards.
- **Verification Evidence**:
  - Unit tests in `internal/proxy/proxy_test.go`: `TestUserDocuments_ValidationsAndForwarding`, `TestTicketAttachment_ValidationsAndForwarding`, `TestAttachmentView_ValidationsAndForwarding`.
  - Node.js tests in `web/app_test.js`: formatBytes formatting, retrieveUserDocs mandatory reason validation, and sendTicketAttachment multipart FormData with reviewer token.
  - All tests passing 100% (`go test -v ./...` and `node --test web/app_test.js`).

### Payout Requests & Rejection Flow (`f5b7b6a`)

- **Feature Summary**: Added Tab 6 for reviewing pending courier/owner payout requests (`/api/payouts`, `/admin/payouts`) and rejecting requests with a mandatory reason (1–1000 characters) via `POST /api/payouts/reject`.
- **Backend Proxying**: Console proxies calls to `user-service` (`GET /admin/payouts` and `POST /admin/payouts/reject`), attaching `X-Internal-Token` and forwarding reviewer credentials. Rejections execute an atomic Compare-and-Swap (CAS) state transition from `pending` to `rejected`, logging audit events and automatically restoring the user's withdrawable wallet balance.
- **Verification Evidence**:
  - Full unit test coverage in `internal/proxy/proxy_test.go` (`TestPayouts_ForwardedToUserService`, `TestRejectPayout_ForwardedToUserService`, `TestRejectPayout_ValidationErrors`).
  - Web UI integration verified with 6-tab navigation, modal rejection dialog, and dynamic badge counts.

### Ticket Resolve & Dialog Unhandled Rejection Prevention and Transient Error Handling

- **Unhandled Promise Rejection & Reviewer Kickout**:
  - *Root Cause*: `submitResolveTicket()` called `await api('/api/tickets/resolve', ...)` without a `try...catch` block. When `api()` encountered an HTTP 401 (caused by upstream transient auth failure or token expiry), it cleared session and threw `new Error('unauthorized')`. The unhandled rejection manifested as a browser crash while the reviewer was kicked out to the login view. Additionally, other action dialogs (`openDocument`, `submitReview`, `submitSuspend`, `submitReactivate`, `submitResolveDispute`, `submitActivateSub`, `submitRevokeSub`) lacked `try...catch` guards around `api()` calls.
  - *Fix*: Wrapped `submitResolveTicket()` and all sibling dialog submit handlers in `try...catch...finally` blocks. Documented session policy in `api()`: only genuine 401s invoke `logout()`, while transient 503/502/429 codes return to callers for in-app retryable messaging. Added button loading state (`Resolving...` -> `Confirm Resolve`) and error rendering in `#resolve-ticket-error`.
- **Verification Evidence**:
  - Node.js test suite (`web/app_test.js`) verifying 401 logout, 503 retryable non-logout, and `submitResolveTicket` crash prevention passed 100% (`node --test web/app_test.js`).
  - Go proxy tests in `internal/proxy/proxy_test.go` (`Upstream 503 Service Unavailable Relayed As 503`, `Upstream 401 Unauthorized Relayed As 401`) passed 100% (`go test -count=1 ./...`).

### CSS Hidden-Specificity Fix & chat-service Port Alignment (`a1c12c7`)

- **CSS Specificity Bug**:
  - *Root Cause*: `web/style.css` defined `#login-view { display: grid; ... }` with ID-selector specificity, overriding the User Agent stylesheet's `[hidden] { display: none; }` default. When `app.js` executed `hide(document.getElementById('login-view'))`, the element retained `display: grid`, causing the login card to render over the dashboard.
  - *Fix*: Added global `[hidden] { display: none !important; }` rule near the top of `web/style.css`.
- **chat-service Port Misconfiguration**:
  - *Root Cause*: `internal/config/config.go` and `internal/proxy/proxy.go` defaulted `ChatServiceURL` to `https://chat-service:3005`, but `chat-service` listens on port `3001`. This caused `GET /api/tickets` to fail with HTTP 502 (`dial tcp 172.20.0.8:3005: connect: connection refused`).
  - *Fix*: Corrected fallback default to `https://chat-service:3001` across config loaders, proxy constructors, `README.md`, and unit tests.
- **Dynamic Badge Counters & Session Bootstrap**:
  - Added `refreshBadgeCounts()` in `web/app.js` to query `/api/queue`, `/api/reconciliation/queue`, `/api/subscriptions`, and `/api/tickets` in parallel, updating all tab pill counters immediately upon sign-in.
  - Added session bootstrap check on page reload for authenticated reviewer tokens.
- **Verification Evidence**:
  - All Go unit tests passing (`go test -v ./...`).
  - Headless Chromium CDP browser automation test proved pre-login `#login-view: grid` / `#app-view: none` and post-login `#login-view: none` / `#app-view: block` computed styles (0 overlap).
  - All 5 routes (`/api/queue`, `/api/accounts`, `/api/reconciliation/queue`, `/api/subscriptions`, `/api/tickets`) return `200 OK` on production stack (`quickdelivery-vm`).

## Standing Rules

- API data never goes into `innerHTML` / template-literal HTML; use
  `textContent` via `el()` / `badge()` / `detailRow()` (README "Security").
- No inline script, event-handler attribute or `style="..."` in `web/` — the
  CSP blocks them.

- Every code change updates this file in the same commit.
- The internal service token must never be logged, embedded in the UI bundle, or sent anywhere except downstream internal microservices.
- Reviewer tokens are never persisted server-side by this console.
- Any change to downstream admin endpoint shapes must come with matching proxy updates here and clean contract tests.

