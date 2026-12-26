// Support tickets (ADR-0023 Module B): inbox with status queue, live chat via
// WebSocket subprotocol auth, attachments, resolution with mandatory note.

import { api, isUnauthorized, tokenKey, WS_AUTH_PROTOCOL, readError } from '../core/api.js';
import { el, show, hide, detailRow } from '../core/dom.js';
import { formatBytes, formatDateTime } from '../core/format.js';
import { addTranslations, getLanguage, t } from '../core/i18n.js';
import { label } from '../core/labels.js';
import { askApproval, askText } from '../core/approvals.js';
import { can, isMe } from '../core/roles.js';
import state from '../core/state.js';
import { safeBlobUrl, openDocument } from './kyc.js';
import { openUserDocsDialog } from './kycdocs.js';
import { confirmWithReason, openDialog, closeDialog } from '../core/ui/dialog.js';
import { tableController, changePage } from '../core/ui/table.js';
import { toast } from '../core/ui/toast.js';
import { updateCodBanner } from '../core/cod-banner.js';

addTranslations('tickets', {
  ar: {
    search: 'رقم التذكرة أو معرف العميل أو المهمة',
    title: 'تذاكر الدعم والشكاوى',
    refresh: 'تحديث',
    filter: 'بحث',
    reset: 'مسح',
    empty: 'لا توجد تذاكر دعم.',
    loadFailed: 'فشل تحميل التذاكر: {error}',
    col: {
      id: 'رقم التذكرة',
      customer: 'معرف العميل',
      subject: 'السياق / الموضوع',
      status: 'الحالة',
      agent: 'الموظف المسؤول',
      created: 'تاريخ الإنشاء',
      action: 'إجراء',
    },
    subjectFallback: 'شكوى / دعم',
    general: 'عام',
    unassigned: '(غير معيّن)',
    accept: 'استلام التذكرة',
    accepting: 'جارٍ الاستلام…',
    openChat: 'فتح المحادثة',
    viewChat: 'عرض المحادثة',
    resolveAction: 'حل…',
    transferAction: 'تحويل…',
    resolving: 'جارٍ الحل…',
    resolvedBy: 'بواسطة {who}',
    resolved: 'تم الحل',
    accepted: 'تم استلام التذكرة.',
    resolvedToast: 'تم حل التذكرة.',
    acceptFailed: 'فشل استلام التذكرة: {error}',
    chat: {
      title: 'محادثة التذكرة',
      support: 'دعم',
      customer: 'العميل: {id} | الحالة: {status}',
      resolved: 'تم الحل',
      resolve: 'حل التذكرة…',
      loading: 'جارٍ تحميل سجل المحادثة…',
      empty: 'لا توجد رسائل في هذه التذكرة بعد.',
      historyFailed: 'فشل تحميل سجل المحادثة: {error}',
      resolvedPlaceholder: 'تم حل هذه التذكرة.',
      placeholder: 'اكتب رسالة للعميل…',
      heading: 'تذكرة #{id}: {subject}',
      docs: 'مستندات العميل',
      close: 'قفل المحادثة',
      send: 'إرسال',
      attach: 'إرفاق صورة أو PDF',
      removeFile: 'شيل المرفق',
      image: 'صورة مرفقة',
      openImage: 'افتح الصورة كاملة',
      document: 'ملف',
      attachmentFailed: 'المرفق ما اتفتحش.',
      uploadFailed: 'المرفق ما اترفعش: {error}',
      uploading: 'جارٍ الرفع…',
      notYours: 'المحادثة بتفتح للموظف المسؤول عن التذكرة بس.',
      notYoursManager: 'المحادثة بتفتح للموظف المسؤول عن التذكرة بس. لو محتاج تتابعها حوّلها ليك.',
      notSent: 'الاتصال مقطوع والرسالة ما اتبعتتش. جرّب تاني بعد لحظات.',
      connectionLost: 'الاتصال بالمحادثة اتقطع. اقفلها وافتحها تاني.',
    },
    transfer: {
      title: 'تحويل التذكرة لموظف تاني',
      target: 'تذكرة {id}، المسؤول دلوقتي: {agent}',
      nobody: 'لسه محدش استلمها',
      to: 'هتتحول لمين',
      choose: 'اختار موظف',
      you: '{name} (أنت)',
      person: '{name}، {level}',
      chooseRequired: 'اختار الموظف اللي هيستلمها.',
      reason: 'سبب التحويل',
      reasonHint: 'السبب بيتسجل في سجل العمليات، والعميل مش بيشوفه',
      reasonRequired: 'اكتب سبب التحويل.',
      submit: 'تحويل',
      cancel: 'إلغاء',
      none: 'مفيش موظف تاني يقدر يستلمها.',
      staffFailed: 'أسماء الموظفين ما اتحملتش',
      failed: 'التذكرة ما اتحولتش',
      done: 'التذكرة بقت مع {name}.',
      error: {
        invalid_assignee: 'الموظف ده ما يقدرش يدخل دلوقتي. اختار حد تاني.',
        same_assignee: 'التذكرة مع الموظف ده بالفعل.',
        already_resolved: 'التذكرة اتحلت خلاص.',
        not_found: 'التذكرة مش موجودة.',
      },
    },
    resolve: {
      title: 'حل تذكرة الدعم',
      target: 'تذكرة {id} (العميل: {customer})',
      context: 'معرف السياق',
      agent: 'الموظف المسؤول',
      created: 'تاريخ الإنشاء',
      note: 'ملاحظة الحل / الإجراء المتخذ',
      placeholder: 'المشكلة كانت إيه واتحلت إزاي',
      submit: 'تأكيد الحل',
      close: 'إلغاء',
      required: 'ملاحظة الحل مطلوبة.',
      failed: 'فشل حل التذكرة: {error}',
    },
  },
  en: {
    search: 'Ticket, customer or job ID',
    title: 'Support & complaint tickets',
    refresh: 'Refresh',
    filter: 'Filter',
    reset: 'Reset',
    empty: 'No support tickets found.',
    loadFailed: 'Failed to load tickets: {error}',
    col: {
      id: 'Ticket ID',
      customer: 'Customer ID',
      subject: 'Context / subject',
      status: 'Status',
      agent: 'Assigned agent',
      created: 'Created at',
      action: 'Action',
    },
    subjectFallback: 'Complaint / support',
    general: 'general',
    unassigned: '(unassigned)',
    accept: 'Accept ticket',
    accepting: 'Accepting…',
    openChat: 'Open chat',
    viewChat: 'View chat',
    resolveAction: 'Resolve…',
    transferAction: 'Transfer…',
    resolving: 'Resolving…',
    resolvedBy: 'By {who}',
    resolved: 'Resolved',
    accepted: 'The ticket was accepted.',
    resolvedToast: 'The ticket was resolved.',
    acceptFailed: 'Failed to accept the ticket: {error}',
    chat: {
      title: 'Ticket chat',
      support: 'Support',
      customer: 'Customer: {id} | Status: {status}',
      resolved: 'Resolved',
      resolve: 'Resolve ticket…',
      loading: 'Loading conversation history…',
      empty: 'No messages in this ticket yet.',
      historyFailed: 'Failed to load the chat history: {error}',
      resolvedPlaceholder: 'This ticket has been resolved.',
      placeholder: 'Type a message to the customer…',
      heading: 'Ticket #{id}: {subject}',
      docs: 'Customer documents',
      close: 'Close chat',
      send: 'Send',
      attach: 'Attach an image or PDF',
      removeFile: 'Remove the attachment',
      image: 'Attached image',
      openImage: 'Open the full image',
      document: 'File',
      attachmentFailed: 'The attachment could not be opened.',
      uploadFailed: 'The attachment was not uploaded: {error}',
      uploading: 'Uploading…',
      notYours: 'Only the staff member handling this ticket can open its chat.',
      notYoursManager: 'Only the staff member handling this ticket can open its chat. Transfer it to yourself to follow it.',
      notSent: 'The connection is down and the message was not sent. Try again in a moment.',
      connectionLost: 'The chat connection was lost. Close the chat and open it again.',
    },
    transfer: {
      title: 'Transfer the ticket',
      target: 'Ticket {id}, handled now by: {agent}',
      nobody: 'nobody yet',
      to: 'Transfer to',
      choose: 'Choose a staff member',
      you: '{name} (you)',
      person: '{name}, {level}',
      chooseRequired: 'Choose who takes the ticket.',
      reason: 'Reason for the transfer',
      reasonHint: 'The reason goes to the audit log. The customer does not see it',
      reasonRequired: 'Write the reason for the transfer.',
      submit: 'Transfer',
      cancel: 'Cancel',
      none: 'There is nobody else to take it.',
      staffFailed: 'Could not load the staff list',
      failed: 'The ticket was not transferred',
      done: 'The ticket is now with {name}.',
      error: {
        invalid_assignee: 'This staff member cannot sign in now. Choose someone else.',
        same_assignee: 'The ticket is already with this staff member.',
        already_resolved: 'The ticket is already resolved.',
        not_found: 'The ticket does not exist.',
      },
    },
    resolve: {
      title: 'Resolve support ticket',
      target: 'Ticket {id} (Customer: {customer})',
      context: 'Context ID',
      agent: 'Assigned agent',
      created: 'Created',
      note: 'Resolution note / action taken',
      placeholder: 'What was wrong and how it was solved',
      submit: 'Confirm Resolve',
      close: 'Cancel',
      required: 'A resolution note is required to resolve this ticket.',
      failed: 'Failed to resolve the ticket: {error}',
    },
  },
});

export async function loadTickets() {
  hide(document.getElementById('tickets-error'));
  const st = state.ticketsState;
  const params = new URLSearchParams();
  if (st.status) params.set('status', st.status);
  if (st.search) params.set('search', st.search);
  params.set('page', st.page);
  params.set('limit', st.limit);

  let data;
  try {
    const res = await api(`/api/tickets?${params.toString()}`);
    if (!res.ok) throw new Error(`tickets request failed (${res.status})`);
    data = await res.json();
  } catch (e) {
    if (isUnauthorized(e)) return;
    const err = document.getElementById('tickets-error');
    if (err) {
      err.textContent = t('tickets.loadFailed', { error: e.message });
      show(err);
    }
    return;
  }

  const tickets = Array.isArray(data.tickets) ? data.tickets : [];
  st.total = data.total || 0;
  st.rows = tickets;

  const table = tableController({
    tbody: document.querySelector('#tickets-table tbody'),
    countText: document.getElementById('tickets-count'),
    pageInfo: document.getElementById('tickets-page-info'),
    prevBtn: document.getElementById('tickets-prev-btn'),
    nextBtn: document.getElementById('tickets-next-btn'),
  });

  table.renderRows({
    rows: tickets,
    colCount: 7,
    emptyText: t('tickets.empty'),
    renderRow: ticketRow,
  });

  table.updatePagination({ items: tickets.length, total: st.total, page: st.page, limit: st.limit });
}

function ticketRow(ticket) {
  const tr = document.createElement('tr');

  // Ticket ID
  const idTd = document.createElement('td');
  idTd.appendChild(el('strong', '', `#${String(ticket.ticket_id).slice(-8)}`));
  idTd.appendChild(el('br'));
  idTd.appendChild(el('code', 'id-tag', ticket.ticket_id));
  tr.appendChild(idTd);

  // Customer ID
  const custTd = document.createElement('td');
  custTd.appendChild(el('code', '', ticket.customer_id));
  tr.appendChild(custTd);

  // Context / Subject
  const contextTd = document.createElement('td');
  contextTd.appendChild(el('strong', '', ticket.subject || t('tickets.subjectFallback')));
  contextTd.appendChild(el('br'));
  contextTd.appendChild(ticket.context_id ? el('code', 'muted small', ticket.context_id) : el('span', 'muted small', t('tickets.general')));
  tr.appendChild(contextTd);

  // Status
  const statusTd = document.createElement('td');
  let badgeClass = 'badge-pending';
  if (ticket.status === 'assigned') badgeClass = 'badge-assigned';
  else if (ticket.status === 'resolved') badgeClass = 'badge-resolved';
  statusTd.appendChild(el('span', `badge ${badgeClass}`, label('ticket', ticket.status || 'pending')));
  tr.appendChild(statusTd);

  // Assigned Agent
  const agentTd = document.createElement('td');
  agentTd.appendChild(ticket.assigned_agent_id ? el('code', 'nowrap', ticket.assigned_agent_id) : el('span', 'muted', t('tickets.unassigned')));
  tr.appendChild(agentTd);

  // Created At
  const createdTd = document.createElement('td');
  createdTd.className = 'small';
  createdTd.textContent = formatDateTime(ticket.created_at);
  tr.appendChild(createdTd);

  // Action
  const actionTd = document.createElement('td');
  if (ticket.status === 'pending') {
    const acceptBtn = document.createElement('button');
    acceptBtn.type = 'button';
    acceptBtn.className = 'btn-sm';
    acceptBtn.textContent = t('tickets.accept');
    acceptBtn.addEventListener('click', async () => acceptTicket(acceptBtn, ticket));
    actionTd.appendChild(acceptBtn);
    actionTd.appendChild(transferButton(ticket));
  } else if (ticket.status === 'assigned') {
    const chatBtn = document.createElement('button');
    chatBtn.type = 'button';
    chatBtn.className = 'btn-sm secondary';
    chatBtn.textContent = t('tickets.openChat');
    chatBtn.style.marginRight = '0.35rem';
    chatBtn.addEventListener('click', () => openTicketChat(ticket));
    actionTd.appendChild(chatBtn);

    const resolveBtn = document.createElement('button');
    resolveBtn.type = 'button';
    resolveBtn.className = 'btn-sm';
    resolveBtn.textContent = t('tickets.resolveAction');
    resolveBtn.addEventListener('click', () => openResolveTicketDialog(ticket));
    if (canResolve(ticket)) actionTd.appendChild(resolveBtn);
    actionTd.appendChild(transferButton(ticket));
  } else {
    const chatBtn = document.createElement('button');
    chatBtn.type = 'button';
    chatBtn.className = 'btn-sm secondary';
    chatBtn.textContent = t('tickets.viewChat');
    chatBtn.style.marginRight = '0.35rem';
    chatBtn.addEventListener('click', () => openTicketChat(ticket));
    actionTd.appendChild(chatBtn);

    const noteSpan = document.createElement('span');
    noteSpan.className = 'muted small';
    noteSpan.textContent = ticket.resolved_by
      ? t('tickets.resolvedBy', { who: ticket.resolved_by })
      : t('tickets.resolved');
    actionTd.appendChild(noteSpan);
  }
  tr.appendChild(actionTd);

  return tr;
}

// canResolve: support resolves only the tickets assigned to them.
function canResolve(ticket) {
  return can('manager') || isMe(ticket.assigned_agent_id) || isMe(ticket.assigned_reviewer);
}

function transferButton(ticket) {
  const btn = el('button', 'btn-sm secondary', askText(t('tickets.transferAction')));
  btn.type = 'button';
  btn.style.marginInlineStart = '0.35rem';
  btn.addEventListener('click', () => openTransferDialog(ticket));
  return btn;
}

// staffPicker loads who can take a ticket, for a manager to choose from.
// current is the id of who has it now. It throws when nobody can take it.
export async function staffPicker(current = '') {
  const res = await api('/api/staff');
  if (!res.ok) throw new Error(await readError(res, t('tickets.transfer.staffFailed')));
  let staff = (await res.json()).staff || [];
  const holder = staff.find((s) => s.id === current)?.name || current || t('tickets.transfer.nobody');
  staff = staff.filter((s) => s.id !== current).sort((a, b) => Number(isMe(b.id)) - Number(isMe(a.id)));
  if (staff.length === 0) throw new Error(t('tickets.transfer.none'));

  const select = document.createElement('select');
  select.id = 'transfer-ticket-to';
  const choose = el('option', '', t('tickets.transfer.choose'));
  choose.value = '';
  select.appendChild(choose);
  for (const s of staff) {
    const name = s.name || s.id;
    const option = el('option', '', isMe(s.id)
      ? t('tickets.transfer.you', { name })
      : t('tickets.transfer.person', { name, level: t(`api.role.${s.role}`) }));
    option.value = s.id;
    select.appendChild(option);
  }
  const wrap = el('div', 'field-group');
  const toLabel = el('label', '', t('tickets.transfer.to'));
  toLabel.setAttribute('for', select.id);
  wrap.appendChild(toLabel);
  wrap.appendChild(select);
  const value = () => {
    if (!select.value) throw new Error(t('tickets.transfer.chooseRequired'));
    return select.value;
  };
  return { wrap, holder, value };
}

// openTransferDialog lets a manager give an open ticket to anyone who can
// sign in; support asks for it.
export async function openTransferDialog(ticket) {
  if (!can('manager')) {
    askApproval({ action: 'ticket.transfer', targetId: ticket.ticket_id });
    return;
  }
  let picker;
  try {
    picker = await staffPicker(ticket.assigned_reviewer || ticket.assigned_agent_id);
  } catch (e) {
    if (!isUnauthorized(e)) toast(e.message, 'error');
    return;
  }

  confirmWithReason({
    id: 'transfer-ticket-dialog',
    title: t('tickets.transfer.title'),
    description: t('tickets.transfer.target', { id: ticket.ticket_id, agent: picker.holder }),
    extra: picker.wrap,
    reasonLabel: t('tickets.transfer.reason'),
    reasonPlaceholder: t('tickets.transfer.reasonHint'),
    requiredText: t('tickets.transfer.reasonRequired'),
    submitLabel: t('tickets.transfer.submit'),
    cancelLabel: t('tickets.transfer.cancel'),
    onConfirm: async ({ reason }) => {
      const assignee = picker.value();
      const res = await api('/api/tickets/transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket_id: ticket.ticket_id, assignee_id: assignee, reason }),
      });
      if (!res.ok) {
        const texts = {};
        for (const code of TRANSFER_ERRORS) texts[code] = t(`tickets.transfer.error.${code}`);
        throw new Error(await readError(res, t('tickets.transfer.failed'), texts));
      }
      const data = await res.json();
      transferred(data.ticket || ticket, data.assignee || { id: assignee });
    },
  });
}

const TRANSFER_ERRORS = ['invalid_assignee', 'same_assignee', 'already_resolved', 'not_found'];

// transferred opens the chat of a ticket the manager took over, and closes
// the chat of one that went to someone else.
function transferred(ticket, assignee) {
  toast(t('tickets.transfer.done', { name: assignee.name || assignee.id }), 'ok');
  if (isMe(assignee.id)) openTicketChat(ticket);
  else if (state.activeChatTicket?.ticket_id === ticket.ticket_id) closeTicketChat();
  loadTickets();
  refreshBadgeCounts();
}

async function acceptTicket(acceptBtn, ticket) {
  try {
    acceptBtn.disabled = true;
    acceptBtn.textContent = t('tickets.accepting');
    const res = await api('/api/tickets/accept', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket_id: ticket.ticket_id }),
    });
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || `HTTP ${res.status}`);
    }
    const data = await res.json();
    const updated = data.ticket || { ...ticket, status: 'assigned' };
    toast(t('tickets.accepted'), 'ok');
    await loadTickets();
    refreshBadgeCounts();
    openTicketChat(updated);
  } catch (e) {
    if (isUnauthorized(e)) return;
    toast(t('tickets.acceptFailed', { error: e.message }), 'error');
    acceptBtn.disabled = false;
    acceptBtn.textContent = t('tickets.accept');
  }
}

export function openResolveTicketDialog(ticket) {
  state.targetTicket = ticket;
  const target = document.getElementById('resolve-ticket-target');
  if (target) {
    target.textContent = t('tickets.resolve.target', { id: ticket.ticket_id, customer: ticket.customer_id });
  }
  const detailsEl = document.getElementById('resolve-ticket-details');
  detailsEl.textContent = '';
  detailsEl.appendChild(detailRow(t('tickets.resolve.context'), ticket.context_id || '—', 'code'));
  detailsEl.appendChild(detailRow(t('tickets.resolve.agent'), ticket.assigned_agent_id || '—', 'code'));
  detailsEl.appendChild(detailRow(t('tickets.resolve.created'), formatDateTime(ticket.created_at), 'span'));
  document.getElementById('resolve-ticket-note').value = '';
  hide(document.getElementById('resolve-ticket-error'));
  openDialog('resolve-ticket-dialog');
}

export async function submitResolveTicket() {
  if (!state.targetTicket) return;
  const note = document.getElementById('resolve-ticket-note').value.trim();
  if (!note) {
    const err = document.getElementById('resolve-ticket-error');
    if (err) {
      err.textContent = t('tickets.resolve.required');
      show(err);
    }
    return;
  }

  const submitBtn = document.getElementById('resolve-ticket-submit');
  try {
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = t('tickets.resolving');
    }

    const res = await api('/api/tickets/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticket_id: state.targetTicket.ticket_id,
        resolution_note: note,
      }),
    });

    if (!res.ok) {
      const msg = await readError(res, t('label.failed'));
      const err = document.getElementById('resolve-ticket-error');
      if (err) {
        err.textContent = msg;
        show(err);
      }
      return;
    }

    closeDialog('resolve-ticket-dialog');
    toast(t('tickets.resolvedToast'), 'ok');
    if (state.activeChatTicket && state.targetTicket && state.activeChatTicket.ticket_id === state.targetTicket.ticket_id) {
      state.activeChatTicket.status = 'resolved';
      const resolveBtn = document.getElementById('chat-resolve-btn');
      if (resolveBtn) {
        resolveBtn.disabled = true;
        resolveBtn.textContent = t('tickets.chat.resolved');
      }
      const input = document.getElementById('ticket-chat-input');
      if (input) {
        input.disabled = true;
        input.placeholder = t('tickets.chat.resolvedPlaceholder');
      }
      const sendBtn = document.getElementById('ticket-chat-send-btn');
      if (sendBtn) sendBtn.disabled = true;
    }
    loadTickets();
    refreshBadgeCounts();
  } catch (e) {
    if (isUnauthorized(e)) return;
    const err = document.getElementById('resolve-ticket-error');
    const msg = t('tickets.resolve.failed', { error: e.message || t('label.network') });
    if (err) {
      err.textContent = msg;
      show(err);
    } else {
      toast(msg, 'error');
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = t('tickets.resolve.submit');
    }
  }
}

function closeChatSocket() {
  const ws = state.activeChatWs;
  state.activeChatWs = null; // first: a socket that is not the active one does not reconnect
  if (ws) {
    try { ws.close(); } catch { /* ignore */ }
  }
}

export function closeTicketChat() {
  closeChatSocket();
  state.activeChatTicket = null;
  hide(document.getElementById('ticket-chat-card'));
}

export async function openTicketChat(ticket) {
  state.activeChatTicket = ticket;
  const card = document.getElementById('ticket-chat-card');
  show(card);
  // The card is below the table, often off the screen.
  card.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });

  const title = document.getElementById('chat-ticket-title');
  if (title) title.textContent = t('tickets.chat.heading', { id: ticket.ticket_id.slice(-8), subject: ticket.subject || t('tickets.chat.support') });
  const meta = document.getElementById('chat-ticket-meta');
  if (meta) {
    meta.textContent = t('tickets.chat.customer', {
      id: ticket.customer_id,
      status: label('ticket', ticket.status),
    });
  }

  const resolveBtn = document.getElementById('chat-resolve-btn');
  resolveBtn.hidden = ticket.status !== 'resolved' && !canResolve(ticket);
  if (ticket.status === 'resolved') {
    resolveBtn.disabled = true;
    resolveBtn.textContent = t('tickets.chat.resolved');
  } else {
    resolveBtn.disabled = false;
    resolveBtn.textContent = t('tickets.chat.resolve');
    resolveBtn.onclick = () => openResolveTicketDialog(ticket);
  }

  const transferBtn = document.getElementById('chat-transfer-btn');
  transferBtn.hidden = ticket.status === 'resolved';
  transferBtn.textContent = askText(t('tickets.transferAction'));
  transferBtn.onclick = () => openTransferDialog(ticket);

  const kycDocsBtn = document.getElementById('chat-kyc-docs-btn');
  if (kycDocsBtn) {
    kycDocsBtn.hidden = !can('manager');
    kycDocsBtn.onclick = () => openUserDocsDialog({ id: ticket.customer_id, username: ticket.customer_id });
  }

  // Reset file attachment input and preview
  const fileInput = document.getElementById('ticket-chat-file-input');
  if (fileInput) fileInput.value = '';
  const filePreview = document.getElementById('ticket-chat-file-preview');
  if (filePreview) hide(filePreview);

  const chatInput = document.getElementById('ticket-chat-input');
  const sendBtn = document.getElementById('ticket-chat-send-btn');
  if (ticket.status === 'resolved') {
    chatInput.disabled = true;
    chatInput.placeholder = t('tickets.chat.resolvedPlaceholder');
    sendBtn.disabled = true;
  } else {
    chatInput.disabled = false;
    chatInput.placeholder = t('tickets.chat.placeholder');
    sendBtn.disabled = false;
  }

  const messagesContainer = document.getElementById('ticket-chat-messages');
  messagesContainer.textContent = '';
  messagesContainer.appendChild(el('div', 'muted small chat-notice', t('tickets.chat.loading')));

  closeChatSocket();
  if (await loadChatHistory(ticket)) connectChat(ticket, 0);
}

const isOpenChat = (ticket) => state.activeChatTicket?.ticket_id === ticket.ticket_id;

function chatNotice(text, className = 'muted small') {
  const container = document.getElementById('ticket-chat-messages');
  container.textContent = '';
  container.appendChild(el('div', `${className} chat-notice`, text));
}

// chatRefused: the ticket is with someone else, or was transferred to them.
function chatRefused() {
  closeChatSocket();
  chatNotice(t(can('manager') ? 'tickets.chat.notYoursManager' : 'tickets.chat.notYours'));
  document.getElementById('ticket-chat-input').disabled = true;
  document.getElementById('ticket-chat-send-btn').disabled = true;
}

// loadChatHistory shows the last messages. It returns false when the chat
// should not connect: refused, signed out, or no longer the open one.
async function loadChatHistory(ticket) {
  try {
    const res = await api(`/api/tickets/history?channel=ticket:${encodeURIComponent(ticket.ticket_id)}&limit=50`);
    if (!isOpenChat(ticket)) return false;
    if (res.status === 403) {
      chatRefused();
      return false;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const msgs = await res.json();
    if (!isOpenChat(ticket)) return false;
    if (Array.isArray(msgs) && msgs.length > 0) {
      document.getElementById('ticket-chat-messages').textContent = '';
      const sorted = [...msgs].sort((a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0));
      for (const m of sorted) appendChatMessage(m);
    } else {
      chatNotice(t('tickets.chat.empty'));
    }
  } catch (err) {
    if (isUnauthorized(err) || !isOpenChat(ticket)) return false;
    chatNotice(t('tickets.chat.historyFailed', { error: err.message }), 'error');
  }
  return true;
}

const MAX_CHAT_RETRIES = 5;

// connectChat follows the ticket's channel. A dropped connection comes back
// by itself, after a check that the ticket is still this reviewer's.
function connectChat(ticket, attempt) {
  const token = sessionStorage.getItem(tokenKey) || '';
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const channel = `ticket:${ticket.ticket_id}`;
  let ws;
  try {
    ws = new WebSocket(`${proto}//${location.host}/api/chat/ws`, [WS_AUTH_PROTOCOL, token]);
  } catch (e) {
    console.error('Failed to initialize WebSocket', e);
    return;
  }
  state.activeChatWs = ws;
  ws.onopen = () => ws.send(JSON.stringify({ action: 'subscribe', channel }));
  ws.onmessage = (event) => {
    if (state.activeChatWs !== ws) return;
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch (e) {
      console.error('Error handling WS message', e);
      return;
    }
    if (msg.channel !== channel) return;
    if (msg.type === 'error') {
      if (/not authorized/.test(msg.error || '')) chatRefused();
      else toast(msg.message || msg.error, 'error');
      return;
    }
    if (msg.type === 'subscribed' || msg.type === 'unsubscribed') return;
    const notice = document.querySelector('#ticket-chat-messages .chat-notice');
    if (notice) notice.remove();
    appendChatMessage(msg);
  };
  const started = Date.now();
  ws.onclose = () => {
    if (state.activeChatWs !== ws || !isOpenChat(ticket)) return;
    if (Date.now() - started > 30000) attempt = 0; // it worked for a while
    if (attempt >= MAX_CHAT_RETRIES) {
      state.activeChatWs = null;
      chatNotice(t('tickets.chat.connectionLost'), 'error');
      return;
    }
    setTimeout(async () => {
      if (state.activeChatWs !== ws || !isOpenChat(ticket)) return;
      if (await loadChatHistory(ticket) && state.activeChatWs === ws) connectChat(ticket, attempt + 1);
    }, Math.min(1000 * 2 ** attempt, 10000));
  };
}

export function appendChatMessage(msg) {
  const container = document.getElementById('ticket-chat-messages');
  if (!container) return;

  if (msg.type === 'system') {
    const sys = document.createElement('div');
    sys.className = 'chat-system-message';
    sys.textContent = msg.content;
    container.appendChild(sys);
    container.scrollTop = container.scrollHeight;
    return;
  }

  const isReviewer = (state.currentReviewer && msg.sender_id === state.currentReviewer.id) ||
    (msg.sender_username && msg.sender_username.includes('Reviewer'));
  const bubble = document.createElement('div');
  bubble.className = `chat-bubble ${isReviewer ? 'reviewer' : 'customer'}`;

  const sender = document.createElement('div');
  sender.className = 'sender';
  sender.textContent = msg.sender_username || msg.sender_id || 'User';
  bubble.appendChild(sender);

  const text = document.createElement('div');
  text.className = 'text';
  text.textContent = msg.content || '';
  bubble.appendChild(text);

  if (msg.attachment_key || msg.attachment_url) {
    const attachContainer = document.createElement('div');
    attachContainer.className = 'attachment-container';
    const attachType = msg.attachment_type || '';
    if (attachType.startsWith('image/')) {
      const img = document.createElement('img');
      img.className = 'attachment-img';
      img.alt = msg.attachment_name || t('tickets.chat.image');
      img.title = t('tickets.chat.openImage');
      img.addEventListener('click', () => openAttachment(msg.attachment_url));
      (async () => {
        try {
          const urlToken = new URL(msg.attachment_url, location.href).searchParams.get('token');
          if (urlToken) {
            const r = await api(`/api/chat/attachments/view?token=${encodeURIComponent(urlToken)}`);
            if (r.ok) img.src = safeBlobUrl(await r.blob());
          }
        } catch { /* ignore */ }
      })();
      attachContainer.appendChild(img);
    } else {
      const docBtn = document.createElement('button');
      docBtn.type = 'button';
      docBtn.className = 'attachment-doc';
      const sizeStr = msg.attachment_size ? ` (${formatBytes(msg.attachment_size)})` : '';
      docBtn.textContent = `📄 ${msg.attachment_name || t('tickets.chat.document')}${sizeStr}`;
      docBtn.addEventListener('click', () => openAttachment(msg.attachment_url));
      attachContainer.appendChild(docBtn);
    }
    bubble.appendChild(attachContainer);
  }

  if (msg.timestamp) {
    const timeEl = document.createElement('div');
    timeEl.className = 'time';
    timeEl.textContent = new Date(msg.timestamp).toLocaleTimeString(getLanguage() === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
    bubble.appendChild(timeEl);
  }

  container.appendChild(bubble);
  container.scrollTop = container.scrollHeight;
}

export async function refreshBadgeCounts() {
  if (!sessionStorage.getItem(tokenKey)) return;
  try {
    const [queueRes, reconRes, subsRes, ticketsRes, payoutsRes, codRes] = await Promise.allSettled([
      can('manager') ? api('/api/queue').then(r => r.ok ? r.json() : []) : [],
      api('/api/reconciliation/queue?page=1&limit=1').then(r => r.ok ? r.json() : {}),
      api('/api/subscriptions/queue?page=1&limit=1').then(r => r.ok ? r.json() : {}),
      api('/api/tickets?status=pending&page=1&limit=1').then(r => r.ok ? r.json() : {}),
      can('manager') ? api('/api/payouts?status=requested&page=1&limit=1').then(r => r.ok ? r.json() : {}) : {},
      api('/api/overview').then(r => r.ok ? r.json() : {}),
    ]);

    if (queueRes.status === 'fulfilled' && Array.isArray(queueRes.value)) {
      const b = document.getElementById('queue-badge');
      if (b) b.textContent = `${queueRes.value.length}`;
    }
    if (reconRes.status === 'fulfilled' && reconRes.value) {
      const b = document.getElementById('reconciliation-badge');
      if (b) b.textContent = `${reconRes.value.total ?? (reconRes.value.disputes?.length || 0)}`;
    }
    if (subsRes.status === 'fulfilled' && subsRes.value) {
      // The badge counts the upgrade requests awaiting verification.
      const b = document.getElementById('subscriptions-badge');
      if (b) b.textContent = `${subsRes.value.total ?? (subsRes.value.queue?.length || 0)}`;
    }
    if (ticketsRes.status === 'fulfilled' && ticketsRes.value) {
      const b = document.getElementById('tickets-badge');
      if (b) b.textContent = `${ticketsRes.value.total ?? (ticketsRes.value.tickets?.length || 0)}`;
    }
    if (payoutsRes.status === 'fulfilled' && payoutsRes.value) {
      const b = document.getElementById('payouts-badge');
      if (b) b.textContent = `${payoutsRes.value.total ?? (payoutsRes.value.payouts?.length || 0)}`;
    }
    // The shell banner mirrors the stuck-COD counter (the overview endpoint
    // only returns counts — it writes no admin_audit record).
    if (codRes.status === 'fulfilled' && codRes.value) {
      updateCodBanner(codRes.value.stuck_cod_jobs, 'refresh');
    }
  } catch {
    // Non-critical background count sync
  }
}

export async function openAttachment(signedUrl) {
  try {
    const token = new URL(signedUrl, location.href).searchParams.get('token');
    if (!token) {
      toast(t('tickets.chat.attachmentFailed'), 'error');
      return;
    }
    const res = await api(`/api/chat/attachments/view?token=${encodeURIComponent(token)}`);
    if (!res.ok) {
      toast(t('tickets.chat.attachmentFailed'), 'error');
      return;
    }
    const url = safeBlobUrl(await res.blob());
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) {
    if (isUnauthorized(err)) return;
    console.error('Failed to open attachment:', err);
    toast(t('tickets.chat.attachmentFailed'), 'error');
  }
}

export async function sendTicketAttachment(ticketId, file, content) {
  const formData = new FormData();
  formData.append('file', file);
  if (content) {
    formData.append('content', content);
  }
  // Through api() so a 401 here ends the session like every other call.
  const res = await api(`/api/tickets/attachment?ticket_id=${encodeURIComponent(ticketId)}`, {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || `HTTP ${res.status}`);
  }
  return await res.json();
}

export function wire() {
  const refresh = document.getElementById('refresh-tickets-btn');
  if (refresh) refresh.addEventListener('click', loadTickets);

  const form = document.getElementById('tickets-filter-form');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      applyFilters();
    });
  }
  const reset = document.getElementById('tickets-reset-btn');
  if (reset) reset.addEventListener('click', () => {
    document.getElementById('tickets-search-input').value = '';
    document.getElementById('tickets-status-filter').value = '';
    applyFilters();
  });

  const prev = document.getElementById('tickets-prev-btn');
  if (prev) prev.addEventListener('click', () => changePage(state.ticketsState, -1, loadTickets));
  const next = document.getElementById('tickets-next-btn');
  if (next) next.addEventListener('click', () => changePage(state.ticketsState, +1, loadTickets));

  const resolveCancel = document.getElementById('resolve-ticket-cancel');
  if (resolveCancel) resolveCancel.addEventListener('click', () => closeDialog('resolve-ticket-dialog'));
  const resolveSubmit = document.getElementById('resolve-ticket-submit');
  if (resolveSubmit) resolveSubmit.addEventListener('click', submitResolveTicket);

  const closeChat = document.getElementById('chat-close-btn');
  if (closeChat) closeChat.addEventListener('click', closeTicketChat);

  const attachBtn = document.getElementById('ticket-chat-attach-btn');
  const fileInput = document.getElementById('ticket-chat-file-input');
  const filePreview = document.getElementById('ticket-chat-file-preview');
  const fileName = document.getElementById('ticket-chat-file-name');
  const fileRemove = document.getElementById('ticket-chat-file-remove');

  if (attachBtn && fileInput) {
    attachBtn.addEventListener('click', () => fileInput.click());
  }

  if (fileInput && filePreview && fileName) {
    fileInput.addEventListener('change', () => {
      if (fileInput.files && fileInput.files[0]) {
        const f = fileInput.files[0];
        fileName.textContent = `📎 ${f.name} (${formatBytes(f.size)})`;
        show(filePreview);
      } else {
        hide(filePreview);
      }
    });
  }

  if (fileRemove && fileInput && filePreview) {
    fileRemove.addEventListener('click', () => {
      fileInput.value = '';
      hide(filePreview);
    });
  }

  const ticketChatForm = document.getElementById('ticket-chat-form');
  if (ticketChatForm) {
    ticketChatForm.addEventListener('submit', (e) => onChatSubmit(e));
  }
}

async function onChatSubmit(e) {
  e.preventDefault();
  if (!state.activeChatTicket) return;
  const input = document.getElementById('ticket-chat-input');
  const content = input.value.trim();
  const fileInput = document.getElementById('ticket-chat-file-input');
  const filePreview = document.getElementById('ticket-chat-file-preview');

  if (fileInput && fileInput.files && fileInput.files[0]) {
    const file = fileInput.files[0];
    const sendBtn = document.getElementById('ticket-chat-send-btn');
    sendBtn.disabled = true;
    sendBtn.textContent = t('tickets.chat.uploading');
    try {
      await sendTicketAttachment(state.activeChatTicket.ticket_id, file, content);
      fileInput.value = '';
      hide(filePreview);
      input.value = '';
    } catch (err) {
      if (err.message !== 'unauthorized') toast(t('tickets.chat.uploadFailed', { error: err.message }), 'error');
    } finally {
      sendBtn.disabled = false;
      sendBtn.textContent = t('tickets.chat.send');
    }
    return;
  }

  if (!content) return;
  if (!state.activeChatWs || state.activeChatWs.readyState !== WebSocket.OPEN) {
    toast(t('tickets.chat.notSent'), 'error');
    return;
  }
  state.activeChatWs.send(JSON.stringify({
    action: 'message',
    channel: `ticket:${state.activeChatTicket.ticket_id}`,
    content: content,
  }));
  input.value = '';
}

function applyFilters() {
  const st = state.ticketsState;
  st.search = document.getElementById('tickets-search-input').value.trim();
  st.status = document.getElementById('tickets-status-filter').value;
  st.page = 1;
  loadTickets();
}
