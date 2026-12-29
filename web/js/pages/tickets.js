// Support tickets (ADR-0023 Module B): inbox with status queue, live chat via
// WebSocket subprotocol auth, attachments, resolution with mandatory note.

import { api, isUnauthorized, tokenKey, WS_AUTH_PROTOCOL, readError } from '../core/api.js';
import { badge, detailRow, el, entity, hide, idTag, setBadge, show } from '../core/dom.js';
import { formatAgo, formatBytes, formatDateTime } from '../core/format.js';
import { addTranslations, getLanguage, t } from '../core/i18n.js';
import { label } from '../core/labels.js';
import { askApproval, askText, orAsk } from '../core/approvals.js';
import { can, isMe } from '../core/roles.js';
import { loadStaff, staffName, staffTag } from '../core/staff.js';
import state from '../core/state.js';
import { safeBlobUrl } from '../core/documents.js';
import { openViewer } from '../core/ui/viewer.js';
import { filterFromLink } from '../core/filters.js';
import { accountLink, jobLink, loadPeople, person } from '../core/links.js';
import { confirmWithReason, openDialog, closeDialog } from '../core/ui/dialog.js';
import { changePage, rowActions, tableController, tableRow } from '../core/ui/table.js';
import { toast } from '../core/ui/toast.js';
import { updateCodBanner } from '../core/cod-banner.js';

addTranslations('tickets', {
  ar: {
    openJob: 'تفاصيل المهمة',
    search: 'رقم التذكرة أو معرف العميل أو المهمة',
    title: 'تذاكر الدعم والشكاوى',
    refresh: 'تحديث',
    filter: 'بحث',
    reset: 'مسح',
    empty: 'لا توجد تذاكر دعم.',
    loadFailed: 'فشل تحميل التذاكر: {error}',
    col: {
      customer: 'العميل',
      subject: 'التذكرة',
      job: 'المهمة',
      status: 'الحالة',
      agent: 'مع مين',
      created: 'اتفتحت',
      action: 'إجراء',
    },
    subjectFallback: 'شكوى / دعم',
    general: 'مش مرتبطة بمهمة',
    unassigned: 'محدش استلمها',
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
      customer: 'العميل:',
      resolved: 'تم الحل',
      resolve: 'حل التذكرة…',
      loading: 'جارٍ تحميل سجل المحادثة…',
      empty: 'لا توجد رسائل في هذه التذكرة بعد.',
      historyFailed: 'فشل تحميل سجل المحادثة: {error}',
      resolvedPlaceholder: 'تم حل هذه التذكرة.',
      placeholder: 'اكتب رسالة للعميل…',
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
    openJob: 'Job details',
    search: 'Ticket, customer or job ID',
    title: 'Support & complaint tickets',
    refresh: 'Refresh',
    filter: 'Filter',
    reset: 'Reset',
    empty: 'No support tickets found.',
    loadFailed: 'Failed to load tickets: {error}',
    col: {
      customer: 'Customer',
      subject: 'Ticket',
      job: 'Job',
      status: 'Status',
      agent: 'Handled by',
      created: 'Opened',
      action: 'Action',
    },
    subjectFallback: 'Complaint / support',
    general: 'No job',
    unassigned: 'Nobody yet',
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
      customer: 'Customer:',
      resolved: 'Resolved',
      resolve: 'Resolve ticket…',
      loading: 'Loading conversation history…',
      empty: 'No messages in this ticket yet.',
      historyFailed: 'Failed to load the chat history: {error}',
      resolvedPlaceholder: 'This ticket has been resolved.',
      placeholder: 'Type a message to the customer…',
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

// showTickets is the page; #/tickets?search= finds a ticket or a customer's.
export function showTickets(params) {
  if (filterFromLink('tickets', params, { search: 'tickets-search-input' })) applyFilters({ load: false });
  return loadTickets();
}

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
    await Promise.all([loadStaff(), loadPeople((data.tickets || []).map((k) => k.customer_id))]);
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

const TICKET_BADGE = { assigned: 'badge-assigned', resolved: 'badge-resolved' };

function ticketRow(ticket) {
  const status = ticket.status || 'pending';
  const actions = !can('tickets.reply') ? () => [transferAction(ticket)] : {
    pending: () => [
      [t('tickets.accept'), '', (btn) => acceptTicket(btn, ticket)],
      transferAction(ticket),
    ],
    assigned: () => [
      [t('tickets.openChat'), '', () => openTicketChat(ticket)],
      canResolve(ticket) && [t('tickets.resolveAction'), 'secondary', () => openResolveTicketDialog(ticket)],
      transferAction(ticket),
    ],
  }[status] || (() => [[t('tickets.viewChat'), 'secondary', () => openTicketChat(ticket)]]);

  const agent = ticket.assigned_agent_id ? staffTag(ticket.assigned_agent_id) : el('span', 'muted', t('tickets.unassigned'));
  const created = el('span', 'nowrap', formatAgo(ticket.created_at));
  created.title = formatDateTime(ticket.created_at);

  const tr = tableRow(
    entity(ticket.subject || t('tickets.subjectFallback'), idTag(ticket.ticket_id)),
    person(ticket.customer_id),
    ticket.context_id ? jobLink(ticket.context_id, t('tickets.openJob')) : el('span', 'muted', t('tickets.general')),
    badge(TICKET_BADGE[status] || 'badge-pending', label('ticket', status)),
    [agent, status === 'resolved' && ticket.resolved_by && ticket.resolved_by !== ticket.assigned_agent_id
      ? el('div', 'muted small', t('tickets.resolvedBy', { who: staffName(ticket.resolved_by) })) : null],
    created,
    rowActions(...actions()),
  );
  tr.dataset.ticket = ticket.ticket_id;
  tr.classList.toggle('selected', ticket.ticket_id === state.activeChatTicket?.ticket_id);
  return tr;
}

// markOpenTicket highlights the row whose chat is open beside the list.
function markOpenTicket() {
  for (const tr of document.querySelectorAll('#tickets-table tbody tr')) {
    tr.classList.toggle('selected', Boolean(state.activeChatTicket) && tr.dataset.ticket === state.activeChatTicket.ticket_id);
  }
}

// canResolve: without tickets.manage, only the tickets assigned to them.
function canResolve(ticket) {
  return can('tickets.manage') || isMe(ticket.assigned_agent_id) || isMe(ticket.assigned_reviewer);
}

const transferAction = (ticket) => ticket.status !== 'resolved' &&
  orAsk(can('tickets.manage'), [t('tickets.transferAction'), 'secondary', () => openTransferDialog(ticket)]);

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
  if (!can('tickets.manage')) {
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
  markOpenTicket();
}

export async function openTicketChat(ticket) {
  state.activeChatTicket = ticket;
  const card = document.getElementById('ticket-chat-card');
  show(card);
  markOpenTicket();

  const title = document.getElementById('chat-ticket-title');
  if (title) title.textContent = ticket.subject || t('tickets.subjectFallback');
  const meta = document.getElementById('chat-ticket-meta');
  if (meta) {
    meta.textContent = `${t('tickets.chat.customer')} `;
    meta.appendChild(accountLink(ticket.customer_id));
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
  transferBtn.hidden = !transferAction(ticket);
  transferBtn.textContent = askText(t('tickets.transferAction'), can('tickets.manage'));
  transferBtn.onclick = () => openTransferDialog(ticket);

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
  chatNotice(t(can('tickets.manage') ? 'tickets.chat.notYoursManager' : 'tickets.chat.notYours'));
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
      img.addEventListener('click', () => openAttachment(msg.attachment_url, img.alt));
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
      docBtn.textContent = `${msg.attachment_name || t('tickets.chat.document')}${sizeStr}`;
      docBtn.addEventListener('click', () => openAttachment(msg.attachment_url, msg.attachment_name));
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
      can('documents.view') ? api('/api/queue').then(r => r.ok ? r.json() : []) : [],
      can('disputes.view') && api('/api/reconciliation/queue?page=1&limit=1').then(r => r.ok ? r.json() : {}),
      can('subscriptions.view') && api('/api/subscriptions/queue?page=1&limit=1').then(r => r.ok ? r.json() : {}),
      can('tickets.view') && api('/api/tickets?status=pending&page=1&limit=1').then(r => r.ok ? r.json() : {}),
      can('money.view') ? api('/api/payouts?status=requested&page=1&limit=1').then(r => r.ok ? r.json() : {}) : {},
      can('jobs.view') && api('/api/overview').then(r => r.ok ? r.json() : {}),
    ]);

    if (state.sessionEnded || !sessionStorage.getItem(tokenKey)) return;
    if (queueRes.status === 'fulfilled' && Array.isArray(queueRes.value)) {
      setBadge('queue-badge', queueRes.value.length);
    }
    if (reconRes.status === 'fulfilled' && reconRes.value) {
      setBadge('reconciliation-badge', reconRes.value.total ?? (reconRes.value.disputes?.length || 0));
    }
    if (subsRes.status === 'fulfilled' && subsRes.value) {
      // The badge counts the upgrade requests awaiting verification.
      setBadge('subscriptions-badge', subsRes.value.total ?? (subsRes.value.queue?.length || 0));
    }
    if (ticketsRes.status === 'fulfilled' && ticketsRes.value) {
      setBadge('tickets-badge', ticketsRes.value.total ?? (ticketsRes.value.tickets?.length || 0));
    }
    if (payoutsRes.status === 'fulfilled' && payoutsRes.value) {
      setBadge('payouts-badge', payoutsRes.value.total ?? (payoutsRes.value.payouts?.length || 0));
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

// openAttachment shows an attachment in the viewer, over the chat.
export async function openAttachment(signedUrl, name) {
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
    const blob = await res.blob();
    const url = safeBlobUrl(blob);
    openViewer([{ name: name || t('tickets.chat.document'), type: blob.type, url }], 0, () => URL.revokeObjectURL(url));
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
        fileName.textContent = `${f.name} (${formatBytes(f.size)})`;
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

// applyFilters reads the filter form into the state of the page.
export function applyFilters({ load = true } = {}) {
  const st = state.ticketsState;
  st.search = document.getElementById('tickets-search-input').value.trim();
  st.status = document.getElementById('tickets-status-filter').value;
  st.page = 1;
  if (load) loadTickets();
}
