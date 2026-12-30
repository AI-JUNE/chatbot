// B63(12-30) — 「배송비 얼마예요?」가 반품 배송비로 답하던 것, 「~는요?」로 이어 물으면 모른다고 하던 것.
// 정답은 결과를 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전). 문서에 없는 것을 이어 물으면 다른 값을 대지 않는 것이 정답이다.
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
  const res = ingest.ingestDocument(doc, { title: '이용 안내', category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  return chat;
}
let n = 0;
const sid = () => `b63-${Date.now()}-${n++}`;
const say = (chat, s, q) => chat.replyTo(q, s).reply.replace(/\s+/g, ' ');

const SHOP = `[배송 안내]
- 평일 오후 2시 이전 주문은 당일 출고됩니다
- 배송비 3,000원, 50,000원 이상 무료배송
- 제주/도서산간은 추가 3,500원
[교환 및 반품]
- 받으신 날부터 7일 안에 신청해 주세요
- 단순 변심 반품 배송비는 왕복 6,000원입니다
- 불량이나 오배송은 저희가 배송비를 부담합니다
[적립금]
- 구매 금액의 1%가 적립되고 5,000원부터 쓸 수 있습니다`;
const MOVE = `Q. 견적은 어떻게 받나요?
A. 방문 견적은 무료이며 사진을 보내 주시면 당일 안에 대략의 금액을 알려 드립니다.
Q. 계약금은 얼마인가요?
A. 전체 금액의 10%입니다. 이사 3일 전까지 취소하시면 계약금을 돌려드립니다.
Q. 에어컨도 옮겨 주나요?
A. 에어컨 이전 설치는 별도이며 스탠드형 150,000원, 벽걸이형 90,000원입니다.`;

test('B63: 「배송비 얼마예요?」는 배송 대목, 「반품 배송비 누가 내요?」는 반품 대목 그대로', async () => {
  const chat = await fresh(SHOP);
  assert.match(say(chat, sid(), '배송비 얼마예요?'), /3,000원/);
  assert.doesNotMatch(say(chat, sid(), '배송비 얼마예요?'), /6,000원/);
  assert.match(say(chat, sid(), '반품 배송비 누가 내요?'), /6,000원/);
  assert.match(say(chat, sid(), '배송비 얼마 이상 무료예요?'), /50,000원/);
});

test('B63: 「~는요?」는 바로 앞 질문의 묻는 값을 이어받아 문서의 대목으로 답한다', async () => {
  const shop = await fresh(SHOP);
  const s1 = sid();
  say(shop, s1, '배송비 얼마예요?');
  assert.match(say(shop, s1, '제주도는요?'), /3,500원/);
  const move = await fresh(MOVE);
  const s2 = sid();
  say(move, s2, '벽걸이 에어컨 옮기는 거 얼마예요?');
  assert.match(say(move, s2, '스탠드는요?'), /150,000원/);
});

test('B63: 문서에 그 낱말이 없으면 이어받지 않고 모른다고 한다(다른 값을 대지 않음)', async () => {
  const move = await fresh(MOVE);
  const s = sid();
  say(move, s, '벽걸이 에어컨 옮기는 거 얼마예요?');
  const r = say(move, s, '피아노는요?');
  assert.doesNotMatch(r, /150,000|90,000|10%/);
  const shop = await fresh(SHOP);
  const s2 = sid();
  say(shop, s2, '배송비 얼마예요?');
  assert.doesNotMatch(say(shop, s2, '해외는요?'), /3,000원|3,500원|6,000원|5,000원/);
});

test('B63: 앞 질문이 값을 묻는 말이 아니거나 처음 하는 말이면 이어받지 않는다', async () => {
  const shop = await fresh(SHOP);
  assert.doesNotMatch(say(shop, sid(), '제주도는요?'), /3,500원/);
  const s = sid();
  say(shop, s, '마음에 안 들면 반품돼요?');
  assert.doesNotMatch(say(shop, s, '제주도는요?'), /3,500원/);
});

test('B63: 다른 주제로 넘어간 뒤에는 이어받지 않는다(바로 앞 질문만 본다)', async () => {
  const shop = await fresh(SHOP);
  const s = sid();
  say(shop, s, '배송비 얼마예요?');
  say(shop, s, '마음에 안 들면 반품돼요?');
  assert.doesNotMatch(say(shop, s, '제주도는요?'), /3,500원/);
});

test('B63: 빈 말, 아주 긴 낱말, 한 글자 낱말은 깨지지 않는다', async () => {
  const shop = await fresh(SHOP);
  const s = sid();
  say(shop, s, '배송비 얼마예요?');
  assert.doesNotMatch(say(shop, s, '는요?'), /3,500원/);
  assert.doesNotMatch(say(shop, s, '가는요?'), /3,500원/);
  assert.ok(say(shop, s, `${'가'.repeat(40)}는요?`).length > 0);
});
