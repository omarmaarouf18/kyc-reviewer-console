# Architecture: Reviewer & Operations Console Architecture

This document explains the end-to-end operational architecture of the standalone Operations Console (`kyc-reviewer-console`), its multi-service proxy model, and event propagation flows across downstream microservices (`auth-service`, `user-service`, `chat-service`, `notification-service` and `api-gateway`).

---

## 1. Sign-In Gate and Multi-Service Two-Token Proxy Model

Visitors without a valid signed `__Host-gate` cookie receive only the standalone sign-in page (`web/login.html` at `/` and `/login`, plus `login.css`, `js/login.js`, `js/login-boot.js`, `js/core/i18n.js`, `js/core/theme.js`, and bundled fonts). All other static assets answer `404` and all other `/api/*` routes answer `401`.

Sign-in happens in two steps against `auth-service`:
1. `POST /api/login/code` → `POST /admin/login/code` verifies the 6-digit authenticator app code (or backup code) and stores the returned ticket in an HttpOnly `__Host-ticket` cookie.
2. `POST /api/login/token` → `POST /admin/login/token` sends the ticket and personal token, opens the signed `__Host-gate` cookie (12h), remembers the browser in `__Host-device` (90d), clears `__Host-ticket`, and returns a session token stored per-tab in `sessionStorage.session`.
3. `POST /api/logout` → `POST /admin/logout` revokes the session token and closes `__Host-gate` (unless `{"keep_gate":true}` is sent on an idle tab timeout).

Every administrative action then follows the two-token contract:

```
Browser (sessionStorage.session + __Host-gate cookie)
   │
   │  HTTPS: X-Reviewer-Token: <session_token>
   ▼
kyc-reviewer-console (internal proxy on saas-net)
   │
   │  Verifies __Host-gate cookie (gateMiddleware)
   │  Injects X-Internal-Token: <internal_service_token>
   │  Forwards X-Reviewer-Token: <session_token>
   ▼
Internal service (auth / user / chat / notification / gateway)
   │
   ├── 1. Checks the caller: X-Internal-Token, or the console's certificate where the
   │      service accepts certificates only (chat-service in production)
   ├── 2. Queries auth-service GET /auth/reviewer/verify to authenticate the session (id, name, staff level or custom role);
   │      answers 403 insufficient_role when the role lacks the permission (saas-core ADR-0033)
   ├── 3. Executes atomic Compare-and-Swap (CAS) state transition
   ├── 4. Records structured audit log & ships security event via handlerutil.ShipSecurityEvent
   └── 5. (If applicable) Dispatches asynchronous notification via notification-service POST /notifications/send
```

---

## 2. Execution Flows

The flows that change data, page by page. The README's Features section lists every page, including
the ones not repeated here (overview, jobs, services, audit, versions, notifications, team and
approvals).

### 2.1 KYC/KYB/KYE Document Review (ADR-0021)
1. **Console Action**: Reviewer approves or rejects submission via `POST /api/review` (`action: approve | reject`, `reason`).
2. **Local Proxy Validation**: Enforces mandatory reason (1–1000 characters) on rejections before forwarding.
3. **Upstream Action**: `auth-service` executes `POST /auth/kyb-kye/review`, CAS-updating user status from `pending_super_admin_approval` to `approved` or `rejected`, writes `KYC_REVIEWED` audit log.
4. **Notification**: `auth-service` fires goroutine to `notification-service` `POST /notifications/send` (`type: kyc_approved | kyc_rejected`).
5. **Consumer App**: Customer or courier app receives SSE notification; rejection displays in-app dialog with reason.

### 2.2 Accounts Directory & Suspension (ADR-0022)
1. **Console Action**: Reviewer lists accounts (`GET /api/accounts`) or suspends/reactivates (`POST /api/accounts/suspend`, `POST /api/accounts/reactivate`).
2. **Local Proxy Validation**: Enforces mandatory reason (1–1000 characters) on suspensions before forwarding.
3. **Upstream Action**: `auth-service` executes CAS update on `users` collection, writes `ACCOUNT_SUSPENDED` / `ACCOUNT_REACTIVATED` audit log, invalidates active JWT sessions in Redis (`jwtutil.RevokeAllUserTokens`), and blocks future login / 2FA attempts.
4. **Notification**: `auth-service` fires goroutine to `notification-service` `POST /notifications/send` (`type: account_suspended | account_reactivated`).

### 2.3 Disputes & Escrow Reconciliation (ADR-0023 Module 1.1)
1. **Console Action**: Reviewer inspects disputed jobs (`GET /api/reconciliation/queue`) and resolves (`POST /api/reconciliation/resolve`, `decision: release_to_employee | refund_to_customer`, `reason`).
2. **Local Proxy Validation**: Enforces mandatory reason (1–1000 characters) and valid decision enum before forwarding.
3. **Upstream Action**: `user-service` executes atomic CAS transition on `jobs` collection from `escrow_reconciliation_required` to `completed` (releasing funds to employee) or `cancelled` (refunding escrow to customer), updates wallet balances, and logs security event `ADMIN_ESCROW_RECONCILIATION_RESOLVED`.
4. **Notification**: `user-service` notifies tenant owner and involved parties via `notification-service`.

### 2.4 Subscriptions Management (ADR-0023 Module A)
1. **Console Action**: Reviewer lists subscriptions (`GET /api/subscriptions`), activates paid plan (`POST /api/subscriptions/activate`, `duration_days`, `reason`), or revokes plan (`POST /api/subscriptions/revoke`, `reason`).
2. **Local Proxy Validation**: Enforces mandatory reason (1–1000 characters) on activations and revocations.
3. **Upstream Action**: `user-service` executes atomic CAS transition on `subscriptions` collection (`tier: paid` with `expires_at = now + duration`, or `tier: cancelled`), writes `ADMIN_SUBSCRIPTION_ACTIVATED` / `ADMIN_SUBSCRIPTION_REVOKED` audit log.

### 2.5 Support Tickets Inbox & Resolution (ADR-0023 Module B)
1. **Console Action**: Reviewer searches tickets (`GET /api/tickets`) and resolves complaint (`POST /api/tickets/resolve`, `resolution_note`).
2. **Local Proxy Validation**: Enforces mandatory resolution note (1–1000 characters).
3. **Upstream Action**: `chat-service` executes atomic CAS transition on `complaint_tickets` (`status: resolved`, `resolved_by`, `resolution_note`), frees the assigned support agent if there is one (`status: available`), and logs security event `ADMIN_TICKET_RESOLVED`. Support staff can resolve only a ticket assigned to them.
4. **Accept and transfer**: `POST /api/tickets/accept` assigns a waiting ticket to the reviewer; `POST /api/tickets/transfer` (managers, with a reason) gives an open ticket to another staff member and closes the previous assignee's chat.

### 2.6 Payout Requests
1. **Console Action**: Reviewer lists payout requests (`GET /api/payouts` with optional `status`, `limit`, `offset`) or rejects a payout request (`POST /api/payouts/reject`, `payout_id`, `reason`).
2. **Local Proxy Validation**: Enforces mandatory reason (1–1000 characters) on rejections before forwarding.
3. **Upstream Action**: `user-service` executes `POST /admin/payouts/reject`, performing atomic Compare-and-Swap (CAS) state transition on the payout request from `requested` to `rejected`, returns the amount to the owner's wallet, records an audit log, and ships security event `ADMIN_PAYOUT_REJECTED`. The owner is not notified.

---

## 3. Boundary Rules & Invariants

1. **No Admin Capabilities in Consumer Binaries**: All administrative review, suspension, dispute override, tier activation, and ticket resolution surfaces live exclusively in this repository.
2. **Internal Network Placement**: This console must remain deployed inside the private network (`saas-net`) with access to `INTERNAL_SERVICE_TOKEN`. It is never exposed directly via public gateway route rewrites.
3. **No Self-Service Admin Provisioning**: Admins are created, renewed and registered only on the server with saas-core's `cmd/onboard-reviewer`; an admin adds the rest of the staff and registers their authenticator apps on the Console team page. No public registration or self-service signup exists.
4. **Staff Roles**: three levels, support, manager and admin, and custom roles made for one task (saas-core ADR-0033). An admin makes a custom role on the Console team page and ticks its permissions one by one; none that decides or changes something critical is offered, and `auth-service` refuses it. The services enforce every role.

