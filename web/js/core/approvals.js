// Asking someone else for an action (saas-core ADR-0033, ADMIN_API § 15).
//
// Support, and a custom role that may ask, see the management actions as "ask
// for" buttons: they send a request to the approvals page instead of doing the
// action. An admin's action that takes two admins becomes a request by itself;
// the service says so with `approval_required`.

import { api, readError } from './api.js';
import { addTranslations, t } from './i18n.js';
import { can } from './roles.js';
import { confirmWithReason } from './ui/dialog.js';
import { toast } from './ui/toast.js';

addTranslations('ask', {
  ar: {
    button: 'اطلب: {action}',
    title: 'طلب موافقة: {action}',
    description: 'الخطوة دي محتاجة الإدارة. طلبك هيوصلهم، والرد هتلاقيه في صفحة طلبات الموافقة.',
    target: 'على {id}',
    reason: 'ليه محتاجها؟',
    placeholder: 'اكتب اللي يساعد الإدارة تقرر',
    required: 'اكتب السبب.',
    submit: 'ابعت الطلب',
    cancel: 'إلغاء',
    sent: 'الطلب اتبعت للإدارة.',
    failed: 'الطلب ما اتبعتش',
    alreadyRequested: 'إنت طلبت نفس الحاجة دي قبل كدا ولسه مستنية رد.',
    secondAdmin: 'لسه ما اتنفذش. اتبعت طلب، ولازم أدمن تاني يوافق عليه من صفحة طلبات الموافقة.',
    action: {
      'account.suspend': 'إيقاف حساب',
      'account.reactivate': 'إعادة تفعيل حساب',
      'job.cancel': 'إلغاء مهمة',
      'job.complete_stuck_cod': 'إتمام مهمة كاش عالقة',
      'reconciliation.resolve': 'حل نزاع',
      'service.hide': 'إخفاء خدمة',
      'service.unhide': 'إظهار خدمة',
      'service.photo_remove': 'حذف صورة خدمة',
      'subscription.activate': 'تفعيل اشتراك',
      'subscription.revoke': 'إلغاء اشتراك',
      'ticket.transfer': 'تحويل تذكرة',
      'notification.send': 'إشعار لكل المستخدمين',
      'version.update': 'إجبار تحديث التطبيق',
      'team.add': 'إضافة أدمن',
      'team.role_change': 'ترقية موظف لأدمن',
      'team.token_renew': 'توكن جديد لأدمن',
    },
  },
  en: {
    button: 'Ask: {action}',
    title: 'Ask for approval: {action}',
    description: 'This step needs management. They will get your request, and the answer appears on the Approval requests page.',
    target: 'On {id}',
    reason: 'Why is it needed?',
    placeholder: 'Write what helps management decide',
    required: 'Write the reason.',
    submit: 'Send the request',
    cancel: 'Cancel',
    sent: 'The request was sent to management.',
    failed: 'The request was not sent',
    alreadyRequested: 'You already asked for this and it is still waiting.',
    secondAdmin: 'Not done yet. A request was created, and another admin has to approve it on the Approval requests page.',
    action: {
      'account.suspend': 'Suspend an account',
      'account.reactivate': 'Reactivate an account',
      'job.cancel': 'Cancel a job',
      'job.complete_stuck_cod': 'Complete a stuck cash job',
      'reconciliation.resolve': 'Resolve a dispute',
      'service.hide': 'Hide a service',
      'service.unhide': 'Show a service',
      'service.photo_remove': 'Remove a service photo',
      'subscription.activate': 'Activate a subscription',
      'subscription.revoke': 'Revoke a subscription',
      'ticket.transfer': 'Transfer a ticket',
      'notification.send': 'Notify everyone',
      'version.update': 'Force an app update',
      'team.add': 'Add an admin',
      'team.role_change': 'Make a member an admin',
      'team.token_renew': 'New token for an admin',
    },
  },
});

const REQUESTS = [
  'account.suspend',
  'account.reactivate',
  'job.cancel',
  'job.complete_stuck_cod',
  'reconciliation.resolve',
  'service.hide',
  'service.unhide',
  'service.photo_remove',
  'subscription.activate',
  'subscription.revoke',
  'ticket.transfer',
  'notification.send',
  'version.update',
  'team.add',
  'team.role_change',
  'team.token_renew',
];

// requestLabel names a requested action; an unknown one keeps its own name.
export const requestLabel = (action) => (REQUESTS.includes(action) ? t(`ask.action.${action}`) : String(action));

// askText is the label of an action: its own text for who may do it, "ask for"
// it for the others.
export const askText = (text, allowed) => (allowed ? text : t('ask.button', { action: text }));

// orAsk is an action for rowActions: as it is for who may do it, as a request
// for who may ask, and nothing for the others.
export const orAsk = (allowed, [text, kind, onClick]) => (allowed || can('approvals.request')) && [askText(text, allowed), kind, onClick];

// askApproval opens the request dialog. action is the audit name and params
// what the action needs besides its target and a reason; extra is a node with
// further fields, read by the params function on submit.
export function askApproval({ action, targetId, params = () => ({}), extra }) {
  return confirmWithReason({
    id: 'ask-approval-dialog',
    title: t('ask.title', { action: requestLabel(action) }),
    description: `${t('ask.description')} ${t('ask.target', { id: targetId })}`,
    extra,
    reasonLabel: t('ask.reason'),
    reasonPlaceholder: t('ask.placeholder'),
    requiredText: t('ask.required'),
    submitLabel: t('ask.submit'),
    cancelLabel: t('ask.cancel'),
    onConfirm: async ({ reason }) => {
      const res = await api('/api/approvals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, target_id: targetId, params: params(), reason }),
      });
      if (!res.ok) throw new Error(await readError(res, t('ask.failed'), { already_requested: t('ask.alreadyRequested') }));
      toast(t('ask.sent'), 'ok');
    },
  });
}

// waitsForSecondAdmin reports whether the service turned the action into a
// request for another admin, and tells the reviewer. It leaves res unread.
export async function waitsForSecondAdmin(res) {
  if (res.status !== 409) return false;
  try {
    if ((await res.clone().json()).code !== 'approval_required') return false;
  } catch {
    return false;
  }
  toast(t('ask.secondAdmin'), 'info');
  return true;
}
