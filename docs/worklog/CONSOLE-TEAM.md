# CONSOLE-TEAM: manage the console staff

Follows saas-core CONSOLE-TEAM-1 (`/admin/team`, ADMIN_API § 14).

## Changed
- `web/js/pages/team.js`, `internal/proxy/team.go`: admins list, add, stop and re-level staff and renew tokens.
- A new token lives in memory and in one dialog only. Logging out now removes every dynamic dialog.
- Shell: a banner in the last 14 days of the reviewer's token. A `401` with `reviewer_token_expired` or
  `reviewer_stopped` explains itself on the sign-in page.
- `confirmWithReason()` takes `extra` fields, and `readError()` a map of messages per error code.
- `formatDate()` writes dates in the console language.

## Shared style fix
- Text inputs in dialogs had no styling. This also changes the app version dialog.

## Release order
The page needs the auth-service with `/admin/team`; before it, the page shows an error and the rest works.
