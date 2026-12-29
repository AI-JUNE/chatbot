// B51(12-29 밤 작업자가 더함, 처음 온 손님 길 살펴보기) — 식당 안내 7줄을 올리고 결과 보기 전에 정답을 적은 15문장 중
// 실제 결함 3개(채점 기준을 잘못 적은 1개 제외): 「테이크아웃 되나요?」, 「회식 자리 있어요?」가 못 찾음,
// 「비건 메뉴 있어요?」가 「메뉴」 한 낱말로 대표 메뉴 값을 확답(그런 메뉴가 있는 것처럼 읽힘).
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
const sid = () => `b51-${Date.now()}-${n++}`;
const FOOD = [
  '영업시간: 매일 11시~22시, 브레이크타임 15시~17시, 매주 월요일 휴무',
  '대표 메뉴: 김치찌개 9,000원, 된장찌개 9,000원, 제육볶음 11,000원',
  '포장: 모든 메뉴 포장 가능, 포장 시 1,000원 할인',
  '배달: 배달앱으로 주문, 최소 주문 15,000원',
  '단체석: 최대 20명, 하루 전 예약',
  '주차: 가게 뒤 공영주차장, 1시간 무료',
].join('\n');
const shows = (r, re) => re.test(r.reply) || (r.suggestions ?? []).some((s) => re.test(s.question));

test('B51: 「테이크아웃」은 포장 대목, 「회식 자리」는 단체석 대목을 답하거나 후보로 묻는다', async () => {
  const chat = await fresh(FOOD);
  const a = chat.replyTo('테이크아웃 되나요?', sid());
  assert.ok(shows(a, /포장/), `${a.reply} / ${JSON.stringify(a.suggestions)}`);
  assert.doesNotMatch(a.reply, /배달앱/);
  const b = chat.replyTo('회식 자리 있어요?', sid());
  assert.ok(shows(b, /단체석/), `${b.reply} / ${JSON.stringify(b.suggestions)}`);
  assert.doesNotMatch(b.reply, /9,000/);
});

test('B51: 안내에 없는 메뉴(비건, 어린이, 할랄)는 메뉴판 값으로 확답하지 않는다', async () => {
  const chat = await fresh(FOOD);
  for (const q of ['비건 메뉴 있어요?', '어린이 메뉴 있어요?', '할랄 메뉴 돼요?']) {
    assert.doesNotMatch(chat.replyTo(q, sid()).reply, /\d[\d,]*원/, q);
  }
});

test('B51: 메뉴를 그냥 묻거나 문서에 있는 말을 붙이면 그대로 답한다', async () => {
  const chat = await fresh(FOOD);
  for (const q of ['메뉴 뭐 있어요?', '대표 메뉴 뭐예요?', '김치찌개 얼마예요?']) {
    assert.match(chat.replyTo(q, sid()).reply, /김치찌개 9,000원/, q);
  }
  assert.match(chat.replyTo('포장 돼요?', sid()).reply, /1,000원 할인/);
  assert.match(chat.replyTo('주차 돼요?', sid()).reply, /공영주차장/);
});
