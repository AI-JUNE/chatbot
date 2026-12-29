// B39 — 가게 안내를 올려도 「역에서 얼마나 걸려요?」에 고원 기본 자료(도입 기간 「2~3주」)가 나가고,
// 「지하철역에서 가까워요?」는 「이해하지 못했습니다」로 가던 것(재현함, 처음 온 손님 질문 16개 살펴보기).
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
  if (doc) {
    const res = ingest.ingestDocument(doc, { title: '가게 안내', category: '문서', maxChars: 500 });
    store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  }
  return chat;
}

let n = 0;
const sid = () => `b39-${Date.now()}-${n++}`;
const SHOP = [
  '영업시간: 평일 11시~22시',
  '위치: 서울 마포구 성미산로 12, 2층 (망원역 2번 출구 도보 5분)',
  '주차: 건물 뒤 공영주차장, 1시간 무료',
  '배달: 하지 않습니다',
].join('\n');

test('B39: 찾아가는 길을 물으면 올린 위치 대목으로 답한다', async () => {
  const chat = await fresh(SHOP);
  for (const q of ['역에서 얼마나 걸려요?', '지하철역에서 가까워요?', '몇 번 출구로 나가요?', '버스 타고 가도 돼요?']) {
    const r = chat.replyTo(q, sid());
    assert.equal(r.source, 'kb', `${q} => ${r.reply}`);
    assert.match(r.reply, /망원역/, q);
  }
});

test('B39: 위치 대목이 없으면 고원 기본 자료로 넓히지 않는다(후보도 문서에서만)', async () => {
  const chat = await fresh('영업시간: 평일 11시~22시\n주차: 건물 뒤 공영주차장, 1시간 무료');
  const r = chat.replyTo('역에서 얼마나 걸려요?', sid());
  assert.doesNotMatch(r.reply, /2~3주|구축|도입/);
  assert.notEqual(r.source, 'kb');
});

test('B39: 위치 대목이 주소뿐이면(「역삼동」, 「지역」 포함) 「역에서 몇 분」에 주소로 답하지 않는다', async () => {
  const chat = await fresh('영업시간: 평일 11시~22시\n위치: 서울 강남구 역삼동 123, 지역 상가 2층');
  const r = chat.replyTo('지하철역에서 걸어서 몇 분이에요?', sid());
  assert.doesNotMatch(r.reply, /역삼동|2~3주|구축/);
  assert.notEqual(r.source, 'kb');
});

test('B39: 길 물음이 아닌 말은 그대로 — 「지역에서」, 고원 도입 기간', async () => {
  const chat = await fresh(SHOP);
  assert.match(chat.replyTo('이 지역에서 배달 돼요?', sid()).reply, /하지 않습니다/);
  assert.match(chat.replyTo('구축 기간 얼마나 걸려요?', sid()).reply, /2~3주/);
});
