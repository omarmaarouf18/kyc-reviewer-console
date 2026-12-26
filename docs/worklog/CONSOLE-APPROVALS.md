# CONSOLE-APPROVALS: approval requests

Follows saas-core CONSOLE-APPROVALS-1 (`/admin/approvals`, ADMIN_API § 15).

## Changed
- `web/js/pages/approvals.js`, `internal/proxy/approvals.go`: the requests page and its nav badge.
- `web/js/core/approvals.js`: the "Ask:" dialog, and the message when an action waits for a second admin.
- Support now sees the management actions as "Ask:" buttons instead of nothing. The subscription queue showed support a plain Activate button that the server refused; it asks too.
- `staffPicker()` in `tickets.js` is shared by the transfer dialog and the approval of a transfer request.

## Release order
After the saas-core services with `/admin/approvals`. Before them, "Ask:" and the page answer with an error and the rest works.
