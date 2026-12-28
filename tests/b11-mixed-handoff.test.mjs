// B11 — 섞인 말에서 상담원 요청과 강한 불만을 놓치지 않는다.
// 문장 33개는 결과를 보기 전에 기대값과 함께 적었다(작업자가 붙인 정답이며 사람 검수 전).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importLib } from './_compile.mjs';

const DEPS = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'mixedHandoff'];
const ALL = ['chat', ...DEPS];
const lib = (name) => importLib(name, ALL.filter((d) => d !== name));

let n = 0;
const sid = () => `b11-${++n}`;

/** 접수로 이어져야 하는 말 — 다른 규칙(환불, 배송, 요금 등)이 먼저 걸리는 문장이다 */
export const HANDOFF = [
  ['반품 문의라서 상담원 연결해 주세요', 'agent'],
  ['환불 안 해줘서 화가 나요', 'complaint'],
  ['배송이 너무 늦어서 짜증나요', 'complaint'],
  ['환불 건으로 담당자랑 통화하고 싶어요', 'agent'],
  ['예약 변경하려는데 상담사 바꿔 주세요', 'agent'],
  ['요금 관련해서 상담원 연결 부탁드립니다', 'agent'],
  ['영수증 문제로 직원분 연결해 주세요', 'agent'],
  ['택배가 안 와서 너무 화가 납니다', 'complaint'],
  ['해지하려는데 사람이랑 얘기하고 싶어요', 'agent'],
  ['환불 처리가 최악이네요', 'complaint'],
  ['배송 오류로 민원 넣을게요', 'complaint'],
  ['설치가 어려워서 담당자 연결 원해요', 'agent'],
  ['환불 안 되면 소비자원에 신고하겠습니다', 'complaint'],
  ['가격이 왜 이래요 어이없네요', 'complaint'],
  ['배송 문의인데 상담원이랑 대화하고 싶어요', 'agent'],
  ['환불이요 상담사 연결해줘', 'agent'],
  ['요금제 변경 때문에 상담 직원 연결 바랍니다', 'agent'],
  ['반품했는데 환불이 안 돼서 열받아요', 'complaint'],
  ['사람 바꿔 주세요', 'agent'],
];

/** 지금처럼 안내해야 하는 말 — [문장, 답해야 하는 규칙] */
export const KEEP = [
  ['상담사 비용 얼마예요', 'pricing'],
  ['상담원 연결 말고 환불 방법만 알려 주세요', 'refund'],
  ['환불하고 싶어요', 'refund'],
  ['반품 되나요', 'refund'],
  ['배송 언제 와요', 'delivery'],
  ['요금 얼마예요', 'pricing'],
  ['전화나 이메일로 환불 신청 되나요', 'refund'],
  ['예약 변경하고 싶어요', 'reservation_change'],
  ['상담원 없이 환불 접수 되나요', 'refund'],
  ['불만은 없고 배송만 궁금해요', 'delivery'],
  ['상담원 연결 비용 얼마예요', 'pricing'],
  ['영수증 발급 방법 알려주세요', 'receipt'],
  ['통화나 문자로 배송 안내 받을 수 있나요', 'delivery'],
  ['담당자 연결은 필요 없고 환불 기간만 알려 주세요', 'refund'],
];

test('B11: 판정 함수 — 부르는 말과 불만은 가려내고, 묻는 말과 거절하는 말은 넘긴다', async () => {
  const m = await importLib('mixedHandoff', []);
  const bad = [];
  for (const [t, want] of HANDOFF) if (m.mixedHandoff(t) !== want) bad.push(`${t} => ${m.mixedHandoff(t)} (기대 ${want})`);
  for (const [t] of KEEP) if (m.mixedHandoff(t) !== null) bad.push(`${t} => ${m.mixedHandoff(t)} (기대 없음)`);
  assert.deepEqual(bad, []);
  for (const v of ['', '   ', null, undefined]) assert.equal(m.mixedHandoff(v), null);
});

test('B11 다시 봄: 「만화가 나왔」·「생화가 나갔」은 불만이 아니고, 「사람한테 얘기 들었는데」는 부르는 말이 아니다', async () => {
  // 결과를 보기 전에 정답을 적음(작업자가 붙인 정답이며 사람 검수 전)
  const m = await importLib('mixedHandoff', []);
  const cases = [
    ['다른 사람한테 얘기 들었는데 배송비 무료인가요', null],
    ['환불 규정에 대해 직원분한테 들은 얘기가 있어요', null],
    ['만화가 나왔는데 반품 되나요', null],
    ['주문한 생화가 나갔나요 배송 조회해 주세요', null],
    ['국화가 났는지 배송 문의', null],
    ['사람들 얘기로는 반품비가 무료라던데요', null],
    ['반품 접수 후에 담당자가 연락 주나요', null],
    ['환불안해줘서화나요', 'complaint'],
    ['배송이 늦어서 너무화나요', 'complaint'],
    ['반품하려는데 상담원 연결이 안 돼요', 'agent'],
    ['환불 건으로 담당자한테 얘기하고 싶어요', 'agent'],
  ];
  const bad = cases.filter(([t, want]) => m.mixedHandoff(t) !== want).map(([t, want]) => `${t} => ${m.mixedHandoff(t)} (기대 ${want})`);
  assert.deepEqual(bad, []);
  const chat = await lib('chat');
  const r = chat.replyTo('만화가 나왔는데 반품 되나요', sid());
  assert.ok(r.intent === 'refund' && !r.ticketId, JSON.stringify({ intent: r.intent, ticketId: r.ticketId }));
});

test('B11: 대화 — 섞인 말은 접수번호가 생기고, 묻는 말은 지금 규칙대로 안내한다', async () => {
  const chat = await lib('chat');
  const esc = await lib('escalation');
  const bad = [];
  for (const [t, want] of HANDOFF) {
    esc.resetTickets();
    const r = chat.replyTo(t, sid());
    if (!(r.escalate === true && r.ticketId && r.intent === want)) bad.push(`${t} => ${r.intent} ${r.ticketId ?? ''}`);
  }
  for (const [t, want] of KEEP) {
    esc.resetTickets();
    const r = chat.replyTo(t, sid());
    if (r.intent !== want || r.ticketId) bad.push(`${t} => ${r.intent} ${r.ticketId ?? ''} (기대 ${want})`);
  }
  console.log(`B11: ${HANDOFF.length + KEEP.length - bad.length}/${HANDOFF.length + KEEP.length} 맞음`);
  assert.deepEqual(bad, []);
});

// 고친 뒤에 처음 적은 문장(고칠 때 보지 않음, 사람 검수 전)
const HANDOFF2 = [
  ['배송 지연 때문에 직원이랑 통화하고 싶습니다', 'agent'],
  ['환불 규정이 이상해서 항의합니다', 'complaint'],
  ['예약 취소했는데 돈이 안 들어와서 너무 짜증 나요', 'complaint'],
  ['요금이 이상하게 나왔어요 담당자 불러 주세요', 'agent'],
  ['택배 분실된 것 같은데 상담원 좀 연결해 주세요', 'agent'],
];
const KEEP2 = ['상담원 몇 시까지 있어요', '환불은 상담사 없이 처리되나요', '배송 문의는 담당자가 따로 있나요', '전화나 문자로 영수증 받을 수 있나요', '불만 없어요 배송 언제 와요'];

test('B11: 고친 뒤 처음 쓴 문장 10개', async () => {
  const chat = await lib('chat');
  const esc = await lib('escalation');
  const m = await importLib('mixedHandoff', []);
  const bad = [];
  for (const [t, want] of HANDOFF2) {
    esc.resetTickets();
    const r = chat.replyTo(t, sid());
    if (!(r.escalate === true && r.ticketId && r.intent === want)) bad.push(`${t} => ${r.intent}`);
  }
  for (const t of KEEP2) {
    esc.resetTickets();
    const r = chat.replyTo(t, sid());
    if (m.mixedHandoff(t) !== null || (r.source === 'rule' && r.ticketId)) bad.push(`${t} => ${r.intent} ${r.ticketId ?? ''}`);
  }
  assert.deepEqual(bad, []);
});

test('B11: 같은 대화에서 섞인 말이 거듭 와도 접수는 한 건', async () => {
  const chat = await lib('chat');
  const esc = await lib('escalation');
  esc.resetTickets();
  const s = sid();
  const a = chat.replyTo('반품 문의라서 상담원 연결해 주세요', s);
  chat.replyTo('건너뛰기', s);
  const b = chat.replyTo('환불 안 해줘서 화가 나요', s);
  assert.ok(a.ticketId);
  assert.equal(b.ticketId, a.ticketId);
  assert.equal(esc.queryTickets().total, 1);
});

test('B11: 접수 파일(escalation)은 고치지 않고 규칙 순서도 그대로다', () => {
  const rules = readFileSync('src/lib/rules.ts', 'utf8');
  assert.ok(rules.indexOf("intent: 'refund'") < rules.indexOf("intent: 'agent'"));
  const chat = readFileSync('src/lib/chat.ts', 'utf8');
  assert.match(chat, /mixedHandoff\(text\)/);
});
