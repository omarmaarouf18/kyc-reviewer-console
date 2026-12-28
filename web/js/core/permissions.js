// Names of the permissions of saas-core's reviewerauth, for the pages that
// speak about them: the custom roles, and what a page leaves out.

import { addTranslations, t } from './i18n.js';

// The permissions as [name, hint] in each language. The hint says what someone
// with only this one does with it.
const TEXT = {
  'accounts.view': ['الحسابات', 'يدوّر على أي حساب ويشوف بياناته', 'Accounts', 'Search the accounts and open one'],
  'contact.view': ['أرقام الموبايل والعناوين', 'الأرقام كاملة بدل المخفية، والعناوين المحفوظة', 'Phones and addresses', 'Full phone numbers, and saved addresses'],
  'documents.view': ['مستندات الهوية', 'يشوف صور البطايق وطلبات التوثيق', 'Identity documents', 'See ID photos and the verification requests'],
  'money.view': ['المحافظ وطلبات الصرف', 'يشوف الأرصدة والطلبات، وأرقام الحسابات مخفية', 'Wallets and payouts', 'See balances and requests, with account numbers masked'],
  'jobs.view': ['المهام', 'يدوّر على أي مهمة ويشوف تفاصيلها', 'Jobs', 'Search the jobs and open one'],
  'jobs.reveal_phones': ['إظهار أرقام مهمة', 'مهمة واحدة في المرة، وبسبب مكتوب', 'Show the phones of a job', 'One job at a time, with a reason'],
  'jobs.cancel': ['إلغاء مهمة لسه محدش استلمها', 'قبل ما أي مندوب ياخدها بس', 'Cancel a job nobody took', 'Only before a courier has it'],
  'tickets.view': ['تذاكر الدعم', 'يشوف قايمة التذاكر من غير ما يرد', 'Support tickets', 'See the list, without answering'],
  'tickets.reply': ['الرد على التذاكر', 'يستلم التذكرة ويرد ويقفل اللي معاه', 'Answer tickets', 'Take a ticket, reply and resolve their own'],
  'tickets.manage': ['إدارة التذاكر', 'ينقل أي تذكرة لحد تاني ويقفلها', 'Manage tickets', 'Move any ticket to someone else and resolve it'],
  'services.view': ['الخدمات', 'يشوف خدمات السوق وبياناتها', 'Services', 'See the marketplace services'],
  'disputes.view': ['النزاعات', 'يشوف النزاعات من غير ما يحلها', 'Disputes', 'See the disputes, without resolving them'],
  'subscriptions.view': ['الاشتراكات', 'يشوف الاشتراكات من غير ما يفعّل أو يلغي', 'Subscriptions', 'See them, without activating or revoking'],
  'notifications.view': ['سجل الإشعارات', 'يشوف اللي اتبعت من غير ما يبعت', 'Sent notifications', 'See what was sent, without sending'],
  'approvals.request': ['طلب موافقة', 'يطلب من الإدارة خطوة مش مسموحة ليه', 'Ask for approval', 'Ask management for an action they cannot do'],
  'accounts.stop': ['إيقاف وتشغيل الحسابات', 'يوقف أي حساب أو يرجعه', 'Suspend accounts', 'Suspend and reactivate any account'],
  'services.moderate': ['إخفاء وإظهار الخدمات', 'يخفي خدمة أو يحذف صورتها', 'Moderate services', 'Hide a service or remove its photo'],
};

const key = (permission) => permission.replace('.', '_');

for (const [lang, name] of [['ar', 0], ['en', 2]]) {
  const texts = {};
  for (const [permission, all] of Object.entries(TEXT)) texts[key(permission)] = { name: all[name], hint: all[name + 1] };
  addTranslations('permission', { [lang]: texts });
}

// A permission this console does not know yet keeps its own name.
export const permissionName = (p) => (Object.hasOwn(TEXT, p) ? t(`permission.${key(p)}.name`) : p);
export const permissionHint = (p) => (Object.hasOwn(TEXT, p) ? t(`permission.${key(p)}.hint`) : '');
