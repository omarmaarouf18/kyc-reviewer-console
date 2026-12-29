// Labels shared by several pages: statuses, roles, filters, paging, audit
// actions. Page modules keep the texts that only they use.

import { addTranslations, t } from './i18n.js';

addTranslations('label', {
  ar: {
    prev: 'السابق',
    next: 'التالي',
    page: 'صفحة {page} من {pages}',
    showing: 'ظاهر {items} من {total}',
    updatedAt: 'آخر تحديث {time}',
    copied: 'المعرف اتنسخ.',
    copyHint: '{id} (دوس للنسخ)',
    all: 'الكل',
    allStatuses: 'كل الحالات',
    cancel: 'إلغاء',
    close: 'إغلاق',
    from: 'من تاريخ',
    to: 'لحد تاريخ',
    network: 'مفيش اتصال بالسيرفر',
    failed: 'ما اتنفذش',
    reasonPlaceholder: 'السبب هيتسجل باسمك',
    role: { owner: 'صاحب نشاط', employee: 'مندوب', user: 'عميل' },
    account: { active: 'نشط', suspended: 'موقوف' },
    verification: { approved: 'متوثق', rejected: 'مرفوض', pending: 'قيد المراجعة', none: 'مش متوثق' },
    ticket: { pending: 'مستنية', assigned: 'مع موظف', resolved: 'اتحلت' },
    payout: { requested: 'مستني', approved: 'اتوافق عليه', paid: 'اتصرف', rejected: 'مرفوض' },
    payoutMethod: { instapay: 'إنستاباي', bank_transfer: 'تحويل بنكي', bank: 'تحويل بنكي', wallet: 'محفظة موبايل', vodafone_cash: 'فودافون كاش' },
    tier: { pending_payment: 'مستني الدفع', paid: 'مدفوع', free: 'مجاني', cancelled: 'ملغي', pro: 'برو' },
    subStatus: { heading_to_pickup: 'رايح يستلم', picked_up: 'استلم الطلب' },
    payment: { cod: 'كاش عند الاستلام', wallet: 'محفظة' },
    category: { delivery: 'توصيل', shipping: 'شحن', transport: 'نقل' },
    service: { visible: 'ظاهرة', hidden: 'مخفية', closed: 'مقفولة' },
    source: { 'auth-service': 'الحسابات', 'user-service': 'المهام والاشتراكات', 'chat-service': 'التذاكر', 'notification-service': 'الإشعارات', 'api-gateway': 'الإصدارات' },
    target: { job: 'مهمة', service: 'خدمة', subscription: 'اشتراك', payout: 'طلب صرف', ticket: 'تذكرة', notification_send: 'إشعار', version_policy: 'سياسة الإصدارات', user: 'حساب', document: 'مستند', reviewer: 'موظف', reviewer_role: 'رول', approval: 'طلب موافقة' },
    action: {
      'job.search': 'بحث في المهام',
      'job.view': 'فتح مهمة',
      'job.phone_reveal': 'إظهار أرقام مهمة',
      'job.cancel': 'إلغاء مهمة',
      'job.complete_stuck_cod': 'إتمام مهمة كاش عالقة',
      'service.hide': 'إخفاء خدمة',
      'service.unhide': 'إظهار خدمة',
      'service.photo_remove': 'حذف صورة خدمة',
      'subscription.activate': 'تفعيل اشتراك',
      'subscription.revoke': 'إلغاء اشتراك',
      'payout.reject': 'رفض طلب صرف',
      'payout.account_reveal': 'إظهار حساب صرف',
      'reconciliation.resolve': 'حل نزاع',
      'ticket.accept': 'استلام تذكرة',
      'ticket.resolve': 'حل تذكرة',
      'ticket.transfer': 'تحويل تذكرة',
      'notification.send': 'إرسال إشعار',
      'version.update': 'تغيير سياسة الإصدارات',
      'kyc.review': 'مراجعة توثيق',
      'account.suspend': 'إيقاف حساب',
      'account.reactivate': 'إعادة تفعيل حساب',
      'user_documents.view': 'طلب مستندات عميل',
      'document.view': 'فتح مستند',
      'account.view': 'فتح حساب',
      'role.add': 'إضافة رول',
      'role.change': 'تغيير رول',
      'role.delete': 'حذف رول',
      'team.add': 'إضافة موظف',
      'team.role_change': 'تغيير مستوى موظف',
      'team.stop': 'إيقاف موظف',
      'team.token_renew': 'تجديد توكن موظف',
      'approval.request': 'طلب موافقة',
      'approval.approve': 'الموافقة على طلب',
      'approval.reject': 'رفض طلب',
      'approval.cancel': 'سحب طلب',
    },
  },
  en: {
    prev: 'Previous',
    next: 'Next',
    page: 'Page {page} of {pages}',
    showing: 'Showing {items} of {total}',
    updatedAt: 'Updated {time}',
    copied: 'ID copied.',
    copyHint: '{id} (click to copy)',
    all: 'All',
    allStatuses: 'All statuses',
    cancel: 'Cancel',
    close: 'Close',
    from: 'From date',
    to: 'To date',
    network: 'Network error',
    failed: 'It was not done',
    reasonPlaceholder: 'The reason is recorded under your name',
    role: { owner: 'Business owner', employee: 'Courier', user: 'Customer' },
    account: { active: 'Active', suspended: 'Suspended' },
    verification: { approved: 'Verified', rejected: 'Rejected', pending: 'Under review', none: 'Not verified' },
    ticket: { pending: 'Waiting', assigned: 'Assigned', resolved: 'Resolved' },
    payout: { requested: 'Requested', approved: 'Approved', paid: 'Paid', rejected: 'Rejected' },
    payoutMethod: { instapay: 'InstaPay', bank_transfer: 'Bank transfer', bank: 'Bank transfer', wallet: 'Mobile wallet', vodafone_cash: 'Vodafone Cash' },
    tier: { pending_payment: 'Pending payment', paid: 'Paid', free: 'Free', cancelled: 'Cancelled', pro: 'Pro' },
    subStatus: { heading_to_pickup: 'Heading to pickup', picked_up: 'Picked up' },
    payment: { cod: 'Cash on delivery', wallet: 'Wallet' },
    category: { delivery: 'Delivery', shipping: 'Shipping', transport: 'Transport' },
    service: { visible: 'Visible', hidden: 'Hidden', closed: 'Closed' },
    source: { 'auth-service': 'Accounts', 'user-service': 'Jobs and subscriptions', 'chat-service': 'Tickets', 'notification-service': 'Notifications', 'api-gateway': 'Versions' },
    target: { job: 'Job', service: 'Service', subscription: 'Subscription', payout: 'Payout', ticket: 'Ticket', notification_send: 'Notification', version_policy: 'Version policy', user: 'Account', document: 'Document', reviewer: 'Staff member', reviewer_role: 'Role', approval: 'Approval request' },
    action: {
      'job.search': 'Searched jobs',
      'job.view': 'Opened a job',
      'job.phone_reveal': 'Showed job phones',
      'job.cancel': 'Cancelled a job',
      'job.complete_stuck_cod': 'Completed a stuck COD job',
      'service.hide': 'Hid a service',
      'service.unhide': 'Unhid a service',
      'service.photo_remove': 'Removed a service photo',
      'subscription.activate': 'Activated a subscription',
      'subscription.revoke': 'Revoked a subscription',
      'payout.reject': 'Rejected a payout',
      'payout.account_reveal': 'Showed a payout account',
      'reconciliation.resolve': 'Resolved a dispute',
      'ticket.accept': 'Accepted a ticket',
      'ticket.resolve': 'Resolved a ticket',
      'ticket.transfer': 'Transferred a ticket',
      'notification.send': 'Sent a notification',
      'version.update': 'Changed the version policy',
      'kyc.review': 'Reviewed a verification',
      'account.suspend': 'Suspended an account',
      'account.reactivate': 'Reactivated an account',
      'user_documents.view': 'Requested customer documents',
      'document.view': 'Opened a document',
      'account.view': 'Opened an account',
      'role.add': 'Added a role',
      'role.change': 'Changed a role',
      'role.delete': 'Deleted a role',
      'team.add': 'Added a staff member',
      'team.role_change': 'Changed a staff level',
      'team.stop': 'Stopped a staff member',
      'team.token_renew': 'Renewed a staff token',
      'approval.request': 'Asked for approval',
      'approval.approve': 'Approved a request',
      'approval.reject': 'Rejected a request',
      'approval.cancel': 'Withdrew a request',
    },
  },
});

const KINDS = {
  role: ['owner', 'employee', 'user'],
  ticket: ['pending', 'assigned', 'resolved'],
  payout: ['requested', 'approved', 'paid', 'rejected'],
  payoutMethod: ['instapay', 'bank_transfer', 'bank', 'wallet', 'vodafone_cash'],
  tier: ['pending_payment', 'paid', 'free', 'cancelled', 'pro'],
  subStatus: ['heading_to_pickup', 'picked_up'],
  payment: ['cod', 'wallet'],
  category: ['delivery', 'shipping', 'transport'],
  source: ['auth-service', 'user-service', 'chat-service', 'notification-service', 'api-gateway'],
  target: ['job', 'service', 'subscription', 'payout', 'ticket', 'notification_send', 'version_policy', 'user', 'document', 'reviewer', 'reviewer_role', 'approval'],
};

// label names an API value in the console language. A value that the console
// does not know yet is shown as the service sent it.
export function label(kind, value, fallback = '—') {
  if (!value) return fallback;
  return KINDS[kind].includes(value) ? t(`label.${kind}.${value}`) : String(value);
}

// ACTIONS are the audit actions the services write (saas-core ADMIN_API § 10).
export const ACTIONS = [
  'job.search',
  'job.view',
  'job.phone_reveal',
  'job.cancel',
  'job.complete_stuck_cod',
  'service.hide',
  'service.unhide',
  'service.photo_remove',
  'subscription.activate',
  'subscription.revoke',
  'payout.reject',
  'payout.account_reveal',
  'reconciliation.resolve',
  'ticket.accept',
  'ticket.resolve',
  'ticket.transfer',
  'notification.send',
  'version.update',
  'kyc.review',
  'account.suspend',
  'account.reactivate',
  'user_documents.view',
  'document.view',
  'account.view',
  'role.add',
  'role.change',
  'role.delete',
  'team.add',
  'team.role_change',
  'team.stop',
  'team.token_renew',
  'approval.request',
  'approval.approve',
  'approval.reject',
  'approval.cancel',
];

// actionLabel names an audit action; an unknown one keeps its own name.
export function actionLabel(action) {
  if (!action) return '—';
  return ACTIONS.includes(action) ? t(`label.action.${action}`) : String(action);
}

// verificationOf is the state of a business's or courier's documents. A
// customer has no verification, so there is nothing to show for one.
export function verificationOf(account) {
  if (account.role === 'owner') return { status: account.kyc_status };
  if (account.role === 'employee') return { status: account.kye_status };
  return null;
}

// verificationLabel names a KYC or KYE status.
export function verificationLabel(status) {
  if (status === 'approved' || status === 'rejected') return t(`label.verification.${status}`);
  if (status === 'pending' || status === 'pending_super_admin_approval') return t('label.verification.pending');
  return t('label.verification.none');
}
