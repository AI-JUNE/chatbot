// B4 상담 접수와 넘김: 답을 못 찾으면 접수로 이어지고, 접수가 콘솔 목록에 빠짐없이 보이는지(실패 경로 포함).
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const DEPS = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit'];
const ALL = ['chat', ...DEPS];
const lib = (name) => importLib(name, ALL.filter((d) => d !== name));

let n = 0;
const sid = () => `b4-${++n}`;

test('B4 모르는 질문은 상담사 안내와 함께 접수로 이어진다', async () => {
  const chat = await lib('chat');
  const esc = await lib('escalation');
  esc.resetTickets();
  const r = chat.replyTo('사은품으로 제주 감귤을 보내 주시나요?', sid());
  assert.equal(r.escalate, true);
  assert.ok(r.reply.length > 0, '답이 비지 않는다');
  assert.doesNotMatch(r.reply, /감귤을 보내/, '지어내지 않는다');
});

test('B4 상담사 요청 한 마디는 접수번호가 생기고 콘솔 목록에 보인다', async () => {
  const chat = await lib('chat');
  const esc = await lib('escalation');
  esc.resetTickets();
  const r = chat.replyTo('상담원 연결해 주세요', sid());
  assert.ok(r.ticketId);
  const page = esc.queryTickets();
  assert.equal(page.total, 1);
  assert.equal(page.tickets[0].id, r.ticketId);
  assert.equal(page.tickets[0].status, 'open');
});

test('B4 목록이 상한을 넘어도 대기·상담 중 접수는 빠지지 않고, 잘렸다고 말한다', async () => {
  const esc = await lib('escalation');
  esc.resetTickets();
  // 오래된 대기 1건 + 완료 30건.
  const first = esc.createTicket({ sessionId: 'old-open', tenant: null, reason: 'no_answer', message: '오래된 대기' });
  for (let i = 0; i < 30; i++) {
    const { ticket } = esc.createTicket({ sessionId: `done-${i}`, tenant: null, reason: 'user_request', message: `완료 ${i}` });
    esc.updateTicket(ticket.id, { status: 'resolved' });
  }
  const page = esc.queryTickets(10);
  assert.equal(page.total, 31);
  assert.equal(page.truncated, true);
  assert.equal(page.tickets.length, 10);
  assert.ok(page.tickets.some((t) => t.id === first.ticket.id), '대기 중인 접수가 상한 때문에 사라지면 안 된다');
  // 잘못된 상한 값은 기본값으로.
  for (const bad of [0, -5, NaN, Infinity]) {
    assert.equal(esc.queryTickets(bad).total, 31);
  }
});

test('B4 접수 실패 경로: 없는 접수, 잘못된 상태, 오래된 화면은 거절되고 값이 바뀌지 않는다', async () => {
  const esc = await lib('escalation');
  esc.resetTickets();
  const { ticket } = esc.createTicket({ sessionId: sid(), tenant: null, reason: 'user_request', message: '문의', contact: '010-1234-5678' });
  const gone = esc.updateTicket('ESC-9999', { status: 'resolved' });
  assert.equal(gone.ok, false);
  assert.equal(gone.conflict, 'gone');
  const bad = esc.updateTicket(ticket.id, { status: 'whatever' });
  assert.equal(bad.ok, false);
  assert.equal(esc.getTicket(ticket.id).status, 'open', '거절되면 상태가 그대로');
  const stale = esc.updateTicket(ticket.id, { status: 'in_progress', baseRev: 'old-rev' });
  assert.equal(stale.ok, false);
  assert.equal(stale.conflict, 'changed');
  assert.equal(esc.getTicket(ticket.id).status, 'open');
});

test('B4 끝난 접수 뒤의 새 문의는 새 번호로 접수된다(옛 접수에 묻히지 않는다)', async () => {
  const esc = await lib('escalation');
  esc.resetTickets();
  const s = sid();
  const a = esc.createTicket({ sessionId: s, tenant: null, reason: 'user_request', message: '첫 문의', contact: '010-1234-5678' });
  esc.updateTicket(a.ticket.id, { status: 'resolved' });
  const b = esc.createTicket({ sessionId: s, tenant: null, reason: 'user_request', message: '새 문의' });
  assert.equal(b.created, true);
  assert.notEqual(b.ticket.id, a.ticket.id);
  assert.equal(esc.queryTickets().total, 2);
});

test('B4 빈 세션·빈 본문·긴 본문·연락처 번호가 있어도 접수가 만들어지고 번호는 가려진다', async () => {
  const esc = await lib('escalation');
  esc.resetTickets();
  const empty = esc.createTicket({ sessionId: '', tenant: null });
  assert.equal(empty.created, true);
  assert.equal(empty.ticket.reason, 'user_request');
  esc.resetTickets();
  const long = esc.createTicket({ sessionId: sid(), tenant: null, message: '가'.repeat(50000) });
  assert.ok(long.ticket.message.length < 50000, '본문은 상한에서 잘린다');
  const pii = esc.createTicket({ sessionId: sid(), tenant: null, message: '제 번호는 010-9999-8888 입니다' });
  assert.doesNotMatch(pii.ticket.message, /9999-8888/, '본문 속 번호는 가려진다');
});

test('B4 접수 알림이 꺼져 있어도 접수는 저장된다(알림은 접수에 영향 없음)', async () => {
  delete process.env.NOTIFY_EMAIL_ENABLED;
  const esc = await lib('escalation');
  esc.resetTickets();
  const { ticket, created } = esc.createTicket({ sessionId: sid(), tenant: null, reason: 'no_answer', message: '알림 꺼짐' });
  assert.equal(created, true);
  assert.equal(esc.getTicket(ticket.id).id, ticket.id);
});
