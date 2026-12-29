// B29 — 「예약자 성함과 기존 예약 일시를 입력해 주시면」, 「주문번호를 남겨 주시면」이라고 안내해 놓고
// 손님이 적으면 「질문을 정확히 이해하지 못했습니다」로 답하고 접수가 0건이던 것(예약 변경·취소, 배송,
// 환불, 해지, 요금). 기대값은 결과를 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];

async function load() {
  process.env.STORAGE_DRIVER = 'memory';
  const ALL = ['chat', ...NAMES];
  const esc = await importLib('escalation', ALL.filter((n) => n !== 'escalation'));
  const chat = await importLib('chat', NAMES);
  return { chat, esc };
}

let n = 0;
const sid = () => `b29-${Date.now()}-${n++}`;
const count = (esc) => esc.listTickets().length;

test('B29: 안내가 받겠다고 한 답을 적으면 접수 1건과 접수번호, 손님이 쓴 말', async () => {
  const { chat, esc } = await load();
  for (const [first, detail, keep] of [
    ['예약 취소해 주세요', '홍길동, 1월 5일 오후 2시요', '홍길동'],
    ['예약 변경하고 싶어요', '김영희고 1월 7일 11시 예약이에요', '1월 7일 11시'],
    ['배송 어디까지 왔어요', '주문번호 20261229-0001이요', '20261229-0001'],
    ['환불하고 싶어요', '12월 3일에 결제했고 주문번호 20261203-0007이에요', '20261203-0007'],
    ['해지하고 싶어요', '1월 31일이요', '1월 31일'],
    ['요금 얼마예요', '고객 문의 응대용이고 월 3000건이요', '3000건'],
  ]) {
    const s = sid();
    chat.replyTo(first, s);
    const before = count(esc);
    const r = chat.replyTo(detail, s);
    assert.equal(count(esc) - before, 1, `${first} → ${detail}: ${r.reply}`);
    assert.ok(r.ticketId && r.reply.includes(r.ticketId), r.reply);
    assert.match(r.reply, /전화번호나 이메일/, '연락처를 묻지 않았다');
    assert.ok(r.reply.includes(keep), `답에 남긴 내용이 없다: ${r.reply}`);
    const t = esc.getTicket(r.ticketId);
    assert.ok(t.message.includes(keep), `접수에 손님 말이 없다: ${t.message}`);
    // 이어서 보낸 번호는 그 접수의 연락처가 된다.
    const c = chat.replyTo('010-1234-5678', s);
    assert.equal(c.ticketId, r.ticketId, c.reply);
    assert.equal(esc.getTicket(r.ticketId).contact, '010-1234-5678');
  }
});

test('B29: 답에 연락처까지 적으면 다시 묻지 않는다', async () => {
  const { chat, esc } = await load();
  const s = sid();
  chat.replyTo('배송 어디까지 왔어요', s);
  const r = chat.replyTo('주문번호 20261229-0001, 010-2222-3333 입니다', s);
  assert.ok(r.ticketId, r.reply);
  assert.equal(esc.getTicket(r.ticketId).contact, '010-2222-3333');
  assert.doesNotMatch(r.reply, /전화번호나 이메일을 입력해/);
});

test('B33 다시 봄: 주문번호를 물은 뒤 번호만 보내도 접수에 그 번호가 남는다', async () => {
  const { chat, esc } = await load();
  for (const [first, bare] of [['배송 어디까지 왔어요', '20261229-0001'], ['환불하고 싶어요', '20261203-0007이요']]) {
    const s = sid();
    chat.replyTo(first, s);
    const r = chat.replyTo(bare, s);
    assert.ok(r.ticketId, r.reply);
    assert.match(esc.getTicket(r.ticketId).message, /주문번호 2026120?\d{2}-000\d/, esc.getTicket(r.ticketId).message);
    assert.match(r.reply, /남기신 내용: 주문번호 2026/);
  }
  // 전화번호 꼴은 주문번호로 적지 않고 연락처로 받는다.
  const s = sid();
  chat.replyTo('배송 어디까지 왔어요', s);
  const r = chat.replyTo('010-1234-5678', s);
  assert.doesNotMatch(r.reply, /주문번호 010/);
});

test('B33 다시 봄: 요금 안내 뒤 「상담원 3명 규모예요」는 규모 답으로 접수, 연결 부탁은 상담사 연결', async () => {
  const { chat } = await load();
  let s = sid();
  chat.replyTo('요금 얼마예요', s);
  const r = chat.replyTo('상담원 3명 규모예요', s);
  assert.equal(r.intent, 'rule:pricing:detail', r.reply);
  assert.match(r.reply, /남기신 내용: 상담원 3명 규모예요/);
  s = sid();
  chat.replyTo('요금 얼마예요', s);
  const p = chat.replyTo('상담원 3명이랑 통화하고 싶어요', s);
  assert.notEqual(p.intent, 'rule:pricing:detail', p.reply);
  assert.equal(p.escalate, true);
});

test('B29: 안내 뒤 다른 질문, 맞장구, 물음은 접수하지 않는다', async () => {
  const { chat, esc } = await load();
  for (const [first, next, intent] of [
    ['배송 어디까지 왔어요', '영업시간 알려주세요', 'hours'],
    ['배송 어디까지 왔어요', '네 알겠어요', null],
    ['환불하고 싶어요', '3일 지나도 환불 돼요?', null],
    ['해지하고 싶어요', '1월에 해지하면 위약금 얼마예요?', null],
    ['요금 얼마예요', '견적은 언제 받을 수 있나요', null],
  ]) {
    const s = sid();
    chat.replyTo(first, s);
    const before = count(esc);
    const r = chat.replyTo(next, s);
    assert.equal(count(esc) - before, 0, `${first} → ${next}: ${r.reply}`);
    assert.doesNotMatch(String(r.intent), /:detail$/);
    if (intent) assert.equal(r.intent, intent);
  }
  // 한 턴을 건너뛴 뒤의 날짜는 앞 안내의 답이 아니다.
  const s = sid();
  chat.replyTo('배송 어디까지 왔어요', s);
  chat.replyTo('영업시간 알려주세요', s);
  const before = count(esc);
  chat.replyTo('12월 3일', s);
  assert.equal(count(esc) - before, 0);
});

test('B29: 사람을 찾는 말은 상담사 연결로 간다(안내 답으로 접수하지 않음)', async () => {
  const { chat } = await load();
  const s = sid();
  chat.replyTo('예약 취소해 주세요', s);
  const r = chat.replyTo('상담사 연결해 주세요', s);
  assert.doesNotMatch(String(r.intent), /:detail$/);
  assert.equal(r.escalate, true, r.reply);
});

test('B29: 이름을 붙인 주문번호는 가리지 않고, 전화번호와 계좌는 그대로 가린다', async () => {
  const pii = await importLib('pii', []);
  assert.equal(pii.maskPii('주문번호 20261229-0001이요').text, '주문번호 20261229-0001이요');
  assert.equal(pii.maskPii('계약 번호: 12345678').text, '계약 번호: 12345678');
  assert.doesNotMatch(pii.maskPii('주문번호 010-1234-5678').text, /1234/);
  assert.doesNotMatch(pii.maskPii('계좌 110212345678').text, /110212345678/);
});
