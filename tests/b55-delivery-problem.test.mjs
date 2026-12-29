// B55(12-30 새벽 작업자가 더함, B51~B54 다시 보기에서 찾음) — 가게 안내(배송, 반품, 당일 주문)를 올려도
// 「주문했는데 안 와요」에 당일 주문 안내(「주문」 한 낱말), 「오늘 받은 물건 반품돼요?」에 고원 환불 안내(「물건」이 문서에 없어
// 문서 답을 버림)가 나갔다. 문제 신고는 접수(주문번호 받기)로, 반품 물음은 올린 반품 대목으로.
// 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];

async function fresh(doc) {
  process.env.STORAGE_DRIVER = 'memory';
  const ALL = ['chat', ...NAMES];
  const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
  const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
  const chat = await importLib('chat', NAMES);
  store.resetKB();
  const res = ingest.ingestDocument(doc, { title: '가게 안내', category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  return chat;
}
let n = 0;
const sid = () => `b55-${Date.now()}-${n++}`;
const MALL = [
  '배송: 오후 2시 전 결제하면 당일 발송, 다음 날 도착',
  '반품: 받은 날부터 7일 안, 왕복 배송비 6,000원',
  '당일 주문: 오후 3시까지 주문하면 당일 배달',
  '영업시간: 평일 9시~18시',
].join('\n');

test('B55: 주문한 것이 안 왔다는 말은 올린 배송·당일 대목으로 덮지 않고 주문번호를 받는 배송 안내로 간다', async () => {
  const chat = await fresh(MALL);
  for (const q of ['주문했는데 안 와요', '시킨 게 아직 안 왔어요', '택배가 아직 안 왔어요', '배송이 너무 늦어요', '오늘 도착한 상품이 깨졌어요', '받은 꽃이 상했어요']) {
    const r = chat.replyTo(q, sid());
    assert.equal(r.intent, 'delivery', `${q}: ${r.intent} ${r.reply}`);
    assert.match(r.reply, /주문번호/, q);
    assert.doesNotMatch(r.reply, /당일 (?:발송|배달)/, q);
  }
});

test('B55: 안 왔다는 말 다음에 주문번호를 남기면 접수된다(B33 길 그대로)', async () => {
  const chat = await fresh(MALL);
  const id = sid();
  chat.replyTo('주문했는데 안 와요', id);
  const r = chat.replyTo('주문번호 20261229-0012 입니다', id);
  assert.ok(r.ticketId, r.reply);
});

test('B55: 배송 안내를 묻는 말은 종전대로 올린 배송 대목으로 답한다', async () => {
  const chat = await fresh(MALL);
  assert.match(chat.replyTo('배송 얼마나 걸려요?', sid()).reply, /다음 날 도착/);
  assert.match(chat.replyTo('오늘 받을 수 있어요?', sid()).reply, /당일 배달|당일 발송/);
});

test('B55: 「물건」, 「상품」처럼 무엇이든 가리키는 말이 붙어도 올린 반품 대목으로 답한다', async () => {
  const chat = await fresh(MALL);
  for (const q of ['오늘 받은 물건 반품돼요?', '상품 반품 되나요?']) {
    const r = chat.replyTo(q, sid());
    assert.match(r.reply, /7일/, `${q}: ${r.reply}`);
  }
  // 문서에 없는 다른 것(「가구」)은 여전히 확답하지 않는다(B44·B51 그대로).
  assert.doesNotMatch(chat.replyTo('가구 반품 되나요?', sid()).reply, /^반품:/);
});
