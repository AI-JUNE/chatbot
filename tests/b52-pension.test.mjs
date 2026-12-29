// B52(12-29 밤 작업자가 더함, 처음 온 손님 길 살펴보기) — 펜션 안내 7줄을 올리고 결과 보기 전에 정답을 적은 15문장 중 5개 틀림(재현함):
// 「체크인 몇 시예요?」에 고원 상담 운영시간(평일 09:00~18:00, 틀린 값), 「체크아웃」, 「바베큐」(안내는 「바비큐」), 「요리」(안내는 「취사」)
// 못 찾음, 「한 명 추가하면 얼마예요?」에 추가 요금 대신 객실 요금. 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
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
const sid = () => `b52-${Date.now()}-${n++}`;
const STAY = [
  '입실과 퇴실: 입실 15시, 퇴실 11시',
  '객실 요금: 주중 120,000원, 주말 160,000원 (기준 4인)',
  '인원 추가: 1인당 20,000원, 최대 6인',
  '바비큐: 숯과 그릴 30,000원, 18시~22시',
  '취사: 객실 안 취사 가능, 생선과 고기 굽기는 바비큐장에서',
].join('\n');
const shows = (r, re) => re.test(r.reply) || (r.suggestions ?? []).some((s) => re.test(s.question));

test('B52: 올린 문서가 있으면 시각 물음에 고원 상담시간(09:00~18:00)으로 답하지 않는다', async () => {
  const chat = await fresh(STAY);
  for (const q of ['체크인 몇 시예요?', '체크아웃 시간 알려주세요', '몇 시에 문 열어요?']) {
    assert.doesNotMatch(chat.replyTo(q, sid()).reply, /09:00|18:00/, q);
  }
  const a = chat.replyTo('체크인 몇 시예요?', sid());
  assert.ok(shows(a, /15시|입실/), `${a.reply} / ${JSON.stringify(a.suggestions)}`);
  // 문서가 없으면 종전대로 고원 상담시간
  const none = await fresh(null);
  assert.match(none.replyTo('상담시간 알려주세요', sid()).reply, /09:00~18:00/);
});

test('B52: 「바베큐」, 「요리」는 바비큐·취사 대목을 답하거나 후보로 묻는다', async () => {
  const chat = await fresh(STAY);
  assert.ok(shows(chat.replyTo('바베큐 할 수 있어요?', sid()), /바비큐/));
  assert.ok(shows(chat.replyTo('요리해 먹을 수 있어요?', sid()), /취사/));
});

test('B52 다시 봄: 「아기 의자」는 「아이 의자」 대목으로 바로 답하고, 없는 메뉴는 여전히 확답하지 않는다', async () => {
  const chat = await fresh('대표 메뉴: 김치찌개 9,000원\n아이 의자: 있어요, 2개\n주차: 가게 뒤 공영주차장');
  assert.match(chat.replyTo('아기 의자 있어요?', sid()).reply, /2개/);
  assert.match(chat.replyTo('유아 의자 있어요?', sid()).reply, /2개/);
  assert.doesNotMatch(chat.replyTo('어린이 메뉴 있어요?', sid()).reply, /9,000원/);
});

test('B52: 「한 명 추가」, 「두명 추가」 값은 객실 요금이 아니라 인원 추가 대목으로 답한다', async () => {
  const chat = await fresh(STAY);
  for (const q of ['한 명 추가하면 얼마예요?', '두명 추가 얼마예요?', '세 명 추가 얼마예요?']) {
    const r = chat.replyTo(q, sid()).reply;
    assert.match(r, /1인당 20,000원/, q);
    assert.doesNotMatch(r, /120,000/, q);
  }
  assert.match(chat.replyTo('객실 요금 얼마예요?', sid()).reply, /120,000/);
  assert.match(chat.replyTo('주말 1박 얼마예요?', sid()).reply, /160,000/);
});
