// The pages of the console and what each one takes, as roles.js allowed()
// reads it. The menu, the router and the custom role editor go by this list.
// The first page someone may open is where they land.

export const PAGE_NEEDS = {
  overview: 'level',
  tickets: 'tickets.view',
  jobs: 'jobs.view',
  accounts: 'accounts.view',
  queue: 'documents.view',
  reconciliation: 'disputes.view',
  services: 'services.view',
  subscriptions: 'subscriptions.view',
  payouts: 'money.view',
  notifications: 'notifications.view',
  approvals: 'approvals.request approvals.decide',
  versions: 'versions.manage',
  audit: 'level',
  team: 'team.manage',
  // Opened from their lists, not from the menu.
  account: 'accounts.view',
  service: 'services.view',
};

// pagesOf lists the menu pages that a custom role with these permissions opens.
export function pagesOf(permissions) {
  return Object.keys(PAGE_NEEDS).filter((page) => page !== 'account' && page !== 'service' &&
    PAGE_NEEDS[page].split(' ').some((need) => permissions.includes(need)));
}
