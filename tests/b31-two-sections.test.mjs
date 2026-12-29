// B31 — 「환불 규정」 대목만 올리면 「환불 되나요」에 바르게 답하는데, 본문에 환불이 나오는 「예약 취소」 대목을
// 더하면 기본 안내로 답하고, 배송비 3,000원과 교환 왕복 6,000원을 올리면 「배송은 얼마예요」에 교환 배송비를 말하던 것.
// 기대값은 결과를 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
const REFUND = '# 환불 규정\n구매 후 7일 안에 환불할 수 있습니다. 단, 개봉한 상품은 환불되지 않습니다.';
const CANCEL = '\n\n# 예약 취소\n이용 3일 전까지 전액 환불, 당일은 환불되지 않습니다.';
const SHIP = '# 배송비\n배송비는 3,000원입니다. 5만 원 이상은 무료입니다.\n\n# 교환\n교환 배송은 왕복 6,000원입니다.';

async function fresh(doc) {
  process.env.STORAGE_DRIVER = 'memory';
  const ALL = ['chat', ...NAMES];
  const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
  const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
  const chat = await importLib('chat', NAMES);
  store.resetKB();
  if (doc) {
    const res = ingest.ingestDocument(doc, { title: '이용 안내', category: '문서', maxChars: 500 });
    store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  }
  return chat;
}

let n = 0;
const ask = (chat, q) => chat.replyTo(q, `b31-${Date.now()}-${n++}`);

test('B31: 같은 낱말이 든 대목이 둘이면 제목에 그 낱말이 든 대목이 답한다', async () => {
  for (const doc of [REFUND, REFUND + CANCEL]) {
    const chat = await fresh(doc);
    for (const q of ['환불 되나요', '환불하고 싶어요', '환불 가능해요?', '환불 규정 알려주세요']) {
      const r = ask(chat, q);
      assert.match(r.reply, /7일 안에/, `${q}: ${r.reply}`);
    }
  }
  const chat = await fresh(SHIP);
  for (const q of ['배송비 얼마예요', '배송은 얼마예요', '배송 되나요']) {
    assert.match(ask(chat, q).reply, /3,000원/, q);
  }
  // 두 낱말이 맞는 대목은 그대로 그 대목.
  assert.match(ask(chat, '교환 배송 얼마예요').reply, /6,000원/);
});

test('B31: 제목으로도 못 고르면 기본 안내로 덮지 않고 두 대목을 후보로 보인다', async () => {
  const chat = await fresh('# 구매 안내\n구매 후 7일 안에 전액 환불, 개봉 상품은 환불되지 않습니다.\n\n# 예약 취소\n이용 3일 전까지 전액 환불, 당일은 환불되지 않습니다.');
  const r = ask(chat, '환불 되나요');
  assert.notEqual(r.intent, 'refund', r.reply);
  assert.equal(r.intent, 'fallback', r.reply);
  assert.ok(r.suggestions && r.suggestions.length >= 2, JSON.stringify(r.suggestions));
  assert.ok(r.suggestions.every((s) => s.id.startsWith('doc_')), '고원 기본 자료가 후보에 끼었다');
});

test('B31: 자료가 없으면 기본 안내 그대로', async () => {
  const chat = await fresh(null);
  assert.equal(ask(chat, '환불하고 싶어요').intent, 'refund');
});
