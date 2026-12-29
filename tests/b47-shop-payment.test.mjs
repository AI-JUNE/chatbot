// B47(12-29 19시 반 작업자가 더함, B46 남은 것) — 네일숍 안내를 올려도 「카드 돼요?」에 고원 자체 결제 안내
// (「결제 방법, 청구 시점, 세금계산서 발행은 견적과 계약서에서 정해요」)가 나갔다(재현함). 기대값은 결과 보기 전에 적었다(사람 검수 전).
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
const sid = () => `b47-${Date.now()}-${n++}`;
const NAIL = [
  '영업시간: 매일 11시~21시, 매주 화요일 휴무',
  '젤네일: 기본 45,000원, 아트 추가 1만 원부터',
  '주차: 건물 뒤 공영주차장 이용(30분 1,000원)',
].join('\n');

test('B47: 올린 문서에 결제 대목이 없으면 결제 수단 물음에 고원 결제 안내를 내지 않는다(후보도 문서에서만)', async () => {
  const chat = await fresh(NAIL);
  for (const q of ['카드 돼요?', '카드 결제 되나요?', '할부 돼요?', '카카오페이 돼요?', '현금 결제 할인 있어요?']) {
    const r = chat.replyTo(q, sid());
    assert.doesNotMatch(r.reply, /계약서|견적|세금계산서/, `${q} → ${r.reply}`);
    for (const s of r.suggestions ?? []) assert.match(s.id, /^doc_/, q);
  }
});

test('B47: 결제 대목이 있으면 그 대목, 문서가 없으면 고원 결제 안내 그대로', async () => {
  const shop = await fresh(`${NAIL}\n결제: 카드, 현금, 지역화폐 가능(할부는 5만 원 이상)`);
  assert.match(shop.replyTo('카드 돼요?', sid()).reply, /지역화폐/);
  assert.match(shop.replyTo('할부 돼요?', sid()).reply, /5만 원 이상/);
  const none = await fresh('');
  assert.match(none.replyTo('카드 결제 되나요?', sid()).reply, /계약서/);
});

test('B47 다시 봄(12-29 20시 반): 「결제 어떻게 해요?」도 가게 문서가 있으면 고원 결제 안내가 아니라 결제 대목이나 못 찾음', async () => {
  const plain = await fresh(NAIL);
  for (const q of ['결제 어떻게 해요?', '결제 방법 알려주세요']) {
    assert.doesNotMatch(plain.replyTo(q, sid()).reply, /계약서|견적/, q);
  }
  const shop = await fresh(`${NAIL}\n결제: 카드, 현금, 지역화폐 가능(할부는 5만 원 이상)`);
  assert.match(shop.replyTo('결제 어떻게 해요?', sid()).reply, /지역화폐/);
  const none = await fresh('');
  assert.match(none.replyTo('결제 방법 알려주세요', sid()).reply, /계약서/);
});
