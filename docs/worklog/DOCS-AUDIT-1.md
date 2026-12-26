# DOCS-AUDIT-1: documentation against the code

Documentation only. Checked against `cmd/server/routes.go`, `internal/proxy`, and saas-core's
auth-service, user-service and trigger workflow.

- **README**: payout statuses are `requested`, `approved`, `paid`, `rejected`; payouts are the
  business owners' only, and a rejection sends no notification.
- **docs/ARCHITECTURE.md**: no longer says six tabs; correct event name for a resolved dispute;
  activating a subscription needs a reason; ticket accept and transfer; staff are added on the
  Console team page, and admins only on the server.
- **AI_CONTEXT.md**: staff levels instead of "single permission level"; the pages and routes added
  since CONSOLE-V2.
- **.github/CONTRACT_SYNC.md**: saas-core dispatches with a GitHub App token.

Fixed in pull request 9, which edits the same lines: the README's "No Self-Service Admin
Accounts" bullet, which said every reviewer account is created with the CLI.
