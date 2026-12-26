# CONSOLE-LEVELS: staff levels in the console

Follows saas-core ADR-0033 (support, manager, admin).

## Changed
- `web/js/core/roles.js`: the signed-in reviewer's level and what it may use. Pages, buttons and
  notification audiences above the level are hidden; the services still enforce every level.
- The identity is read before the first page renders, because the page depends on the level.
- Activating a subscription asks for a reason, which saas-core makes mandatory with ADR-0033.
- Job phones and payout accounts arrive masked and are revealed with a reason
  (`/api/jobs/{id}/reveal-phones`, `/api/payouts/reveal-account`).
- Action errors go through `readError()`, so a `403 insufficient_role` reads the same everywhere.
- Reasons are limited to 1000 characters, no longer 1000 bytes: Arabic text was cut off at about 500.
- Signing out also clears the job detail dialog, which holds phones.

## Release order
This console works with the current services: without a `role` it shows everything, and they ignore the
activation reason. **Deploy it before the saas-core release of ADR-0033**, which refuses an activation
without a reason.
