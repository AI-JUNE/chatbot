// B35 — 가게 안내에 「메뉴: 파스타 15,000원」을 올려도 「가격이 얼마예요?」에 고원 요금 안내(「이용 규모에 따라… 견적을 안내합니다」)가
// 나가던 것(재현함). 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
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
  if (doc) {
    const res = ingest.ingestDocument(doc, { title: '가게 안내', category: '문서', maxChars: 500 });
    store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  }
  return chat;
}

let n = 0;
const sid = () => `b35-${Date.now()}-${n++}`;
const SHOP = '영업시간: 매일 11시~22시\n예약: 전화로 받습니다\n결제: 카드와 현금 모두 됩니다\n메뉴: 파스타 15,000원, 피자 18,000원\n주차: 건물 지하 1시간 무료';

test('B35: 가격을 물으면 올린 메뉴·가격 대목으로 답하고 고원 요금 안내를 내지 않는다', async () => {
  let chat = await fresh(SHOP);
  for (const q of ['가격이 얼마예요?', '가격 알려주세요', '요금 어떻게 돼요?']) {
    const r = chat.replyTo(q, sid());
    assert.match(r.reply, /15,000원/, `${q}: ${r.reply}`);
    assert.doesNotMatch(r.reply, /견적|이용 규모/, q);
  }
  // 제목 꼴(고칠 때 보지 않은 안내문)
  chat = await fresh('# 가격표\n커트 20,000원\n염색 50,000원부터\n\n# 위치\n역 앞 2층');
  assert.match(chat.replyTo('가격이 얼마예요?', sid()).reply, /20,000원/);
});

test('B35: 다른 것의 요금은 그 대목으로, 가격 대목이 없거나 자료가 없으면 종전 안내', async () => {
  let chat = await fresh(SHOP);
  const park = chat.replyTo('주차 요금 얼마예요?', sid()).reply;
  assert.match(park, /1시간 무료/, park);
  assert.doesNotMatch(park, /파스타/);
  chat = await fresh('영업시간: 매일 11시~22시\n주소: 부산 해운대구 1층');
  assert.match(chat.replyTo('가격이 얼마예요?', sid()).reply, /견적/);
  chat = await fresh(null);
  assert.match(chat.replyTo('가격이 얼마예요?', sid()).reply, /견적/);
});
