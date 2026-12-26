// Support ticket tests: transferring a ticket to a colleague, and a chat that
// comes back after a dropped connection but not for a ticket that moved on.
// Run with: node --test web/*_test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, jsonResponse } = require('./testdom.js');

const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
const later = setTimeout; // loadApp replaces it with one that does not keep the test alive
const wait = (ms) => new Promise((r) => later(r, ms));

const TICKETS = [
  { ticket_id: 'tkt-new', customer_id: 'c1', status: 'pending' },
  { ticket_id: 'tkt-sara', customer_id: 'c2', status: 'assigned', assigned_agent_id: 'sara', assigned_reviewer: 'sara' },
  { ticket_id: 'tkt-done', customer_id: 'c3', status: 'resolved', resolved_by: 'sara' },
];
const STAFF = [
  { id: 'ali', name: 'Ali', role: 'support' },
  { id: 'mona', name: 'Mona', role: 'manager' },
  { id: 'sara', name: 'Sara', role: 'support' },
];

async function signIn({ role = 'manager', answers = {} } = {}) {
  const posts = [];
  const env = await loadApp({
    storage: new Map([['reviewer_token', 'tok'], ['reviewer_last_activity', String(Date.now())]]),
    fetch: async (url, options) => {
      if (options?.method === 'POST') posts.push({ url, body: JSON.parse(options.body) });
      const path = url.split('?')[0];
      if (answers[path]) return answers[path]();
      if (path === '/api/me') return jsonResponse({ id: 'mona', name: 'Mona', role });
      if (path === '/api/tickets') return jsonResponse({ tickets: TICKETS, total: TICKETS.length });
      if (path === '/api/tickets/history') return jsonResponse([]);
      if (path === '/api/staff') return jsonResponse({ staff: STAFF });
      return jsonResponse({});
    },
  });
  env.ctx.setLanguage('en');
  await settle();
  await env.ctx.loadTickets();
  return { env, posts, $: (id) => env.doc.getElementById(id) };
}

const rows = (env) => env.doc.querySelectorAll('#tickets-table tbody tr');
const button = (tr, text) => tr.querySelectorAll('button').find((b) => b.textContent === text);
const submit = async (dlg) => { dlg.querySelectorAll('menu button')[1].click(); await settle(); };

test('managers transfer open tickets, support does not see the button', async () => {
  const manager = await signIn();
  assert.deepEqual(rows(manager.env).map((tr) => Boolean(button(tr, 'Transfer…'))), [true, true, false]);
  const support = await signIn({ role: 'support' });
  assert.deepEqual(rows(support.env).map((tr) => Boolean(button(tr, 'Transfer…'))), [false, false, false]);
});

test('a transfer needs a colleague and a reason, and closes the open chat', async () => {
  const { env, posts, $ } = await signIn({
    answers: { '/api/tickets/transfer': () => jsonResponse({ ticket: { ...TICKETS[1], assigned_reviewer: 'ali' }, assignee: STAFF[0] }) },
  });
  await env.ctx.openTicketChat(TICKETS[1]);
  assert.equal($('chat-transfer-btn').hidden, false);
  $('chat-transfer-btn').onclick();
  await settle();
  const dlg = $('transfer-ticket-dialog');
  assert.deepEqual($('transfer-ticket-to').querySelectorAll('option').map((o) => o.textContent),
    ['Choose a staff member', 'Mona (you)', 'Ali, support'], 'whoever has it now is not offered');

  $('transfer-ticket-dialog-reason').value = 'Sara is off';
  await submit(dlg);
  assert.match(dlg.textContent, /Choose who takes the ticket/);
  $('transfer-ticket-to').value = 'ali';
  $('transfer-ticket-dialog-reason').value = '';
  await submit(dlg);
  assert.equal(posts.length, 0);

  $('transfer-ticket-dialog-reason').value = 'Sara is off';
  await submit(dlg);
  assert.deepEqual(posts, [{ url: '/api/tickets/transfer', body: { ticket_id: 'tkt-sara', assignee_id: 'ali', reason: 'Sara is off' } }]);
  assert.equal($('ticket-chat-card').hidden, true);
});

test('a manager who takes the ticket gets its chat, and a refusal is explained', async () => {
  let refuse = true;
  const { env, $ } = await signIn({
    answers: {
      '/api/tickets/transfer': () => (refuse
        ? jsonResponse({ error: 'already_resolved', code: 'already_resolved' }, 409)
        : jsonResponse({ ticket: { ...TICKETS[0], status: 'assigned', assigned_reviewer: 'mona' }, assignee: STAFF[1] })),
    },
  });
  button(rows(env)[0], 'Transfer…').click();
  await settle();
  const dlg = $('transfer-ticket-dialog');
  $('transfer-ticket-to').value = 'mona';
  $('transfer-ticket-dialog-reason').value = 'I will follow it';
  await submit(dlg);
  assert.match(dlg.textContent, /already resolved/);
  refuse = false;
  await submit(dlg);
  assert.equal($('ticket-chat-card').hidden, false);
  assert.equal($('ticket-chat-input').disabled, false);
});

test('the chat of a ticket with someone else says so instead of staying empty', async () => {
  const { env, $ } = await signIn({ answers: { '/api/tickets/history': () => jsonResponse({ error: 'not authorized for this channel' }, 403) } });
  await env.ctx.openTicketChat(TICKETS[1]);
  assert.match($('ticket-chat-messages').textContent, /Only the staff member handling this ticket/);
  assert.equal($('ticket-chat-input').disabled, true);
  assert.equal(env.sockets.length, 0);
});

test('a dropped chat reconnects, and stops when the ticket has moved on', async () => {
  let mine = true;
  const { env, $ } = await signIn({
    answers: {
      '/api/tickets/history': () => (mine
        ? jsonResponse([{ sender_id: 'c2', content: 'hello', timestamp: '2026-01-05T10:00:00Z' }])
        : jsonResponse({ error: 'not authorized for this channel' }, 403)),
    },
  });
  await env.ctx.openTicketChat(TICKETS[1]);
  const [first] = env.sockets;
  const channel = 'ticket:tkt-sara';
  first.onmessage({ data: JSON.stringify({ type: 'subscribed', channel }) });
  assert.equal($('ticket-chat-messages').querySelectorAll('.chat-bubble').length, 1, 'an acknowledgement is not a message');
  first.onmessage({ data: JSON.stringify({ type: 'message', channel, sender_id: 'c2', content: 'anyone?' }) });
  assert.equal($('ticket-chat-messages').querySelectorAll('.chat-bubble').length, 2);

  first.onclose();
  await wait(1100);
  await settle();
  assert.equal(env.sockets.length, 2, 'reconnected');

  mine = false;
  env.sockets[1].onclose();
  await wait(2100);
  await settle();
  assert.equal(env.sockets.length, 2, 'not for a ticket that is with someone else');
  assert.match($('ticket-chat-messages').textContent, /Only the staff member handling this ticket/);

  env.ctx.closeTicketChat();
  first.onclose();
  await wait(1100);
  assert.equal(env.sockets.length, 2, 'a closed chat stays closed');
});
