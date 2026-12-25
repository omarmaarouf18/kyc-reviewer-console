# CONSOLE-ARABIC: one language per page

## Changed
- `web/js/core/labels.js`: shared texts for statuses, roles, paging and audit actions. A value the
  console does not know keeps the name the service sent.
- `web/index.html`: every text comes from the translations. Two new tests in `web/i18n_test.js` fail on a
  text or a placeholder without one, and on a key missing in either language. They found the payout
  rejection dialog, which showed "title", "reason" and "submit" as its texts.
- Dates follow the console language and always have the month in words. Native date inputs still follow
  the browser.
- The audit log filters by action from a list; before, the exact name had to be typed.
- The job detail lists its review notes as sentences instead of JSON.
- Suspending and reactivating an account now confirm with a toast.
- Opening a ticket chat scrolls to it: the card is below the table.

## Shared style changes
- Refresh is a secondary button, and red buttons inside tables are quieter than the one that confirms.
- Ids and phones no longer break at a hyphen, which moved it to the wrong side in Arabic.
- The console is called "Admin Console" / "كونسول الإدارة", since it covers more than identity review.
