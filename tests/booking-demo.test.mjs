// B5 업무를 끝까지 처리하는 흐름: 견본 예약 시스템으로 조회, 변경, 취소. 실제 외부 연동 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const DEPS = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'bookingDemo'];
const ALL = ['chat', ...DEPS];
const lib = (name) => importLib(name, ALL.filter((d) => d !== name));

let n = 0;
const sid = () => `b5-${++n}`;

async function setup(backend) {
  process.env.CHAT_BOOKING_DEMO = 'true';
  const bd = await lib('bookingDemo');
  bd.setBookingBackend(backend);
  const esc = await lib('escalation');
  esc.resetTickets();
  const chat = await lib('chat');
  return { bd, esc, chat };
}

/** 실패나 시간 초과를 흉내 내는 업무 시스템(조회는 견본 그대로). */
async function failing(reason) {
  const bd = await lib('bookingDemo');
  const base = bd.createSampleBackend();
  let calls = 0;
  return { get: base.get, apply: () => { calls++; return { ok: false, reason }; }, calls: () => calls };
}

test('B5 스위치가 꺼져 있으면 종전 대화 그대로(견본 예약이 섞이지 않는다)', async () => {
  const { chat } = await setup();
  delete process.env.CHAT_BOOKING_DEMO;
  const r = chat.replyTo('예약 조회하고 싶어요', sid());
  assert.doesNotMatch(r.reply, /샘플 데이터/);
});

test('B5 정상: 조회 → 본인 확인 → 변경 내용 다시 보여 주고 「네」 → 한 번만 적용', async () => {
  const { bd, chat } = await setup();
  const backend = bd.createSampleBackend();
  bd.setBookingBackend(backend);
  const s = sid();
  const start = chat.replyTo('예약 변경하고 싶어요', s);
  assert.match(start.reply, /\[샘플 데이터\]/);
  assert.match(start.reply, /실제 예약 시스템과 연결되어 있지 않습니다/);
  const askPhone = chat.replyTo('R-1001', s);
  assert.doesNotMatch(askPhone.reply, /체험 수업|1월 15일/, '본인 확인 전에는 예약 내용을 보이지 않는다');
  const ok = chat.replyTo('1234', s);
  assert.match(ok.reply, /체험 수업/);
  assert.match(ok.reply, /2027년 1월 15일 14:00/);
  chat.replyTo('변경', s);
  const confirm = chat.replyTo('1월 22일 15시 반', s);
  assert.match(confirm.reply, /변경 전: 2027년 1월 15일 14:00/);
  assert.match(confirm.reply, /변경 후: 2027년 1월 22일 15:30/);
  assert.equal(backend.appliedCount(), 0, '「네」 전에는 적용하지 않는다');
  const done = chat.replyTo('네', s);
  assert.match(done.reply, /예약을 바꿨습니다/);
  assert.equal(backend.appliedCount(), 1);
  // 「네」를 한 번 더(연타·재전송) 보내도 다시 적용되지 않는다.
  const again = chat.replyTo('네', s);
  assert.doesNotMatch(again.reply, /바꿨습니다/);
  assert.equal(backend.appliedCount(), 1);
  assert.equal(backend.get('R-1001').date, '2027-01-22');
});

test('B5 같은 요청 열쇠는 업무 시스템에 한 번만 적용된다', async () => {
  const bd = await lib('bookingDemo');
  const b = bd.createSampleBackend();
  const op = { kind: 'cancel', no: 'R-1002' };
  const a = b.apply(op, 'k1');
  const c = b.apply(op, 'k1');
  assert.equal(a.ok, true);
  assert.deepEqual(c, a);
  assert.equal(b.appliedCount(), 1);
});

test('B5 취소: 「아니요」면 그대로, 「네」면 취소, 이미 취소된 예약은 다시 못 건드림', async () => {
  const { bd, chat } = await setup();
  const backend = bd.createSampleBackend();
  bd.setBookingBackend(backend);
  const s = sid();
  chat.replyTo('예약 취소할게요', s);
  chat.replyTo('R-1002 5678', s);
  const ask = chat.replyTo('예약 취소', s);
  assert.match(ask.reply, /다음 예약을 취소합니다/);
  const no = chat.replyTo('아니요', s);
  assert.match(no.reply, /예약은 그대로입니다/);
  assert.equal(backend.get('R-1002').status, 'booked');
  chat.replyTo('예약 취소', s);
  const yes = chat.replyTo('네', s);
  assert.match(yes.reply, /예약을 취소했습니다/);
  assert.equal(backend.get('R-1002').status, 'cancelled');
  const twice = chat.replyTo('예약 취소', s);
  assert.match(twice.reply, /이미 취소된 예약/);
  assert.equal(backend.appliedCount(), 1);
});

test('B5 본인 확인: 없는 번호와 틀린 뒷자리를 가르지 않고, 세 번 틀리면 상담 접수', async () => {
  const { chat, esc } = await setup();
  const s = sid();
  chat.replyTo('예약 확인하고 싶어요', s);
  const wrongNo = chat.replyTo('R-9999 1234', s);
  const wrongPhone = chat.replyTo('R-1001 0000', s);
  const strip = (t) => t.replace(/남은 횟수 \d번/, '');
  assert.equal(strip(wrongNo.reply), strip(wrongPhone.reply), '없는 번호인지 알려 주지 않는다');
  assert.doesNotMatch(wrongPhone.reply, /체험 수업/);
  const third = chat.replyTo('R-1001 1111', s);
  assert.equal(third.escalate, true);
  assert.ok(third.ticketId);
  assert.match(third.reply, /접수번호는/);
  assert.equal(esc.queryTickets().total, 1);
});

test('B5 업무 시스템 실패: 바뀐 것 없다고 말하고 접수, 시간 초과: 처리 여부 모름이라 다시 시도하지 않고 접수', async () => {
  for (const [reason, said] of [['fail', /예약은 바뀌지 않았습니다/], ['timeout', /처리 여부를 확인하지 못했습니다/]]) {
    const backend = await failing(reason);
    const { chat, esc } = await setup(backend);
    const s = sid();
    chat.replyTo('예약 취소하고 싶어요', s);
    chat.replyTo('R-1001 1234', s);
    chat.replyTo('예약 취소', s);
    const r = chat.replyTo('네', s);
    assert.match(r.reply, said);
    assert.doesNotMatch(r.reply, /취소했습니다/);
    assert.equal(r.escalate, true);
    assert.ok(r.ticketId);
    assert.equal(backend.calls(), 1, '다시 시도하지 않는다');
    assert.equal(esc.queryTickets().total, 1);
    // 흐름은 끝났다 — 「네」를 또 보내도 업무 시스템을 다시 부르지 않는다.
    chat.replyTo('네', s);
    assert.equal(backend.calls(), 1);
  }
});

test('B5 날짜 읽기: 달력에 없는 날, 시각 없음, 같은 시각은 받지 않는다', async () => {
  const bd = await lib('bookingDemo');
  assert.deepEqual(bd.parseNewSlot('2027-01-22 15:00', 2027), { date: '2027-01-22', time: '15:00' });
  assert.deepEqual(bd.parseNewSlot('2월 3일 9시', 2027), { date: '2027-02-03', time: '09:00' });
  assert.equal(bd.parseNewSlot('2월 30일 9시', 2027), null);
  assert.equal(bd.parseNewSlot('1월 22일', 2027), null);
  assert.equal(bd.parseNewSlot('1월 22일 25시', 2027), null);
  const { chat } = await setup();
  const s = sid();
  chat.replyTo('예약 변경', s);
  chat.replyTo('R-1001 1234', s);
  chat.replyTo('변경', s);
  assert.match(chat.replyTo('1월 15일 14시', s).reply, /같은 날짜와 시각/);
  assert.match(chat.replyTo('아무 때나요', s).reply, /읽지 못했습니다/);
});

test('B5 그만과 상담사 요청은 흐름을 끝낸다', async () => {
  const { chat } = await setup();
  const s = sid();
  chat.replyTo('예약 조회', s);
  assert.match(chat.replyTo('그만', s).reply, /마쳤습니다/);
  const s2 = sid();
  chat.replyTo('예약 조회', s2);
  const agent = chat.replyTo('상담원 연결해 주세요', s2);
  assert.equal(agent.escalate, true);
  assert.doesNotMatch(agent.reply, /예약번호를 입력/);
});
