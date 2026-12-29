// 상담원 답장: 접수에 대화가 쌓이고, 두 번 보내도 한 번만 남고, 끝난 상담은 받지 않고, 기간이 지나면 지워진다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const DEPS = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'num'];
const load = () => importLib('escalation', DEPS);

async function ticket(esc, sessionId) {
  esc.resetTickets();
  return esc.createTicket({ sessionId, tenant: null, reason: 'user_request', message: '상담원 연결' }).ticket;
}

test('상담원의 첫 답장은 상담 중으로 바꾸고, 같은 열쇠는 한 번만 쌓인다', async () => {
  const esc = await load();
  const t = await ticket(esc, 'r1');
  assert.equal(esc.addTicketMessage(t.id, 'agent', '안녕하세요. 02-123-4567로도 됩니다', 'k1').ok, true);
  esc.addTicketMessage(t.id, 'agent', '안녕하세요. 02-123-4567로도 됩니다', 'k1');
  const now = esc.getTicket(t.id);
  assert.equal(now.status, 'in_progress');
  assert.equal(now.thread.length, 1);
  assert.match(now.thread[0].text, /02-123-4567/, '상담원이 안내한 번호는 가리지 않는다');
});

test('고객의 말은 가려서 쌓고 상태는 바꾸지 않는다', async () => {
  const esc = await load();
  const t = await ticket(esc, 'r2');
  esc.addTicketMessage(t.id, 'customer', '제 번호는 010-1234-5678 입니다', 'c1');
  const now = esc.getTicket(t.id);
  assert.equal(now.status, 'open');
  assert.doesNotMatch(now.thread[0].text, /1234-5678/);
});

test('끝난 상담과 빈 말은 받지 않는다', async () => {
  const esc = await load();
  const t = await ticket(esc, 'r3');
  assert.equal(esc.addTicketMessage(t.id, 'agent', '   ', 'e').code, 'empty');
  esc.updateTicket(t.id, { status: 'resolved' });
  assert.equal(esc.addTicketMessage(t.id, 'customer', '더 물어볼게요', 'x').code, 'closed');
  assert.equal(esc.addTicketMessage('ESC-9999', 'agent', '안녕', 'y').code, 'gone');
});

test('끝난 상담의 대화는 보관 기간이 지나면 지우고, 열린 상담은 남긴다', async () => {
  const esc = await load();
  const t = await ticket(esc, 'r4');
  esc.addTicketMessage(t.id, 'agent', '답장', 'k');
  const later = Date.now() + 31 * 86_400_000;
  assert.equal(esc.purgeThreads(later), 0, '열린 상담은 지우지 않는다');
  esc.updateTicket(t.id, { status: 'resolved' });
  assert.equal(esc.purgeThreads(Date.now()), 0);
  assert.equal(esc.purgeThreads(later), 1);
  const gone = esc.getTicket(t.id);
  assert.equal(gone.thread, undefined);
  assert.equal(gone.message, '', '접수 내용도 함께 지운다');
  assert.equal(gone.status, 'resolved', '접수 기록은 남는다');
});

test('백업에서 되살려도 대화가 남는다', async () => {
  const esc = await load();
  const t = await ticket(esc, 'r5');
  esc.addTicketMessage(t.id, 'agent', '답장', 'k');
  const snap = esc.exportTickets();
  esc.resetTickets();
  assert.equal(esc.importTickets(JSON.parse(JSON.stringify(snap))).ok, true);
  assert.equal(esc.getTicket(t.id).thread.length, 1);
});

test('상담 요청만 저장하는 스위치는 대화 기록을 함께 열지 않는다', async () => {
  const storage = await importLib('storage', DEPS.filter((d) => d !== 'storage'));
  const before = { t: process.env.PERSIST_TICKETS, p: process.env.PERSIST_PII };
  delete process.env.PERSIST_PII;
  process.env.PERSIST_TICKETS = 'true';
  try {
    assert.equal(storage.ticketPersistApproved(), true);
    assert.equal(storage.piiPersistApproved(), false);
    assert.equal(storage.loadJson('convlog').reason, 'awaiting_approval');
    assert.notEqual(storage.loadJson('tickets').reason, 'awaiting_approval');
  } finally {
    for (const [k, v] of [['PERSIST_TICKETS', before.t], ['PERSIST_PII', before.p]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});
