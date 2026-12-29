// B54(12-29 밤 10시 10분 작업자가 더함, 처음 온 손님 길 살펴보기) — 꽃집 안내 7줄을 올리고 결과 보기 전에 정답을 적은 14문장 중
// 3개 틀림(재현함): 「장례식 화환 보내고 싶어요」 못 찾음(안내는 「근조화환」), 「오늘 받을 수 있어요?」 못 찾음,
// 「몇 시까지 주문해야 오늘 와요?」에 당일 주문 마감 대신 영업시간. 이번에는 첫째만 고침(나머지는 표의 남은 것).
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
const sid = () => `b54-${Date.now()}-${n++}`;
const FLOWER = [
  '영업시간: 매일 9시~21시, 설날과 추석 당일 휴무',
  '꽃다발: 소 30,000원, 중 50,000원, 대 80,000원',
  '근조화환: 100,000원, 축하화환: 100,000원',
  '배달: 시내 3시간 이내, 배달비 5,000원',
].join('\n');

test('B54: 「장례식 화환」은 근조화환 대목을 답하거나 후보로 묻고, 꽃다발 값을 내지 않는다', async () => {
  const chat = await fresh(FLOWER);
  for (const q of ['장례식 화환 보내고 싶어요', '장례 화환 얼마예요?']) {
    const r = chat.replyTo(q, sid());
    const ok = /근조화환/.test(r.reply) || (r.suggestions ?? []).some((s) => /근조화환/.test(s.question));
    assert.ok(ok, `${q}: ${r.reply} / ${JSON.stringify(r.suggestions)}`);
    assert.doesNotMatch(r.reply, /30,000원, 중/, q);
  }
});

// B54 나머지(12-30): 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
const FLOWER_SAME_DAY = `${FLOWER}\n당일 주문: 오후 3시까지 주문하면 당일 배달`;

test('B54: 「오늘 받을 수 있어요?」, 「몇 시까지 주문해야 오늘 와요?」는 당일 주문 대목으로 답한다', async () => {
  const chat = await fresh(FLOWER_SAME_DAY);
  for (const q of ['오늘 받을 수 있어요?', '몇 시까지 주문해야 오늘 와요?', '당일 배송 되나요?', '오늘 안에 도착하나요?']) {
    const r = chat.replyTo(q, sid());
    assert.match(r.reply, /오후 3시까지 주문하면 당일 배달/, q);
  }
});

test('B54: 받는 날 물음이 아니거나 이미 주문한 것이 안 온 말은 당일 대목으로 답하지 않는다', async () => {
  const chat = await fresh(FLOWER_SAME_DAY);
  assert.match(chat.replyTo('오늘 영업해요?', sid()).reply, /매일 9시~21시/);
  for (const q of ['오늘 가도 돼요?', '오늘 받기로 했는데 아직 안 왔어요', '오늘 온다더니 왜 안 와요?']) {
    assert.doesNotMatch(chat.replyTo(q, sid()).reply, /당일 배달/, q);
  }
});

test('B54: 당일 대목이 없으면 지어내지 않고, 「추석 당일 휴무」만 있으면 그 대목으로 받는 날을 답하지 않는다', async () => {
  const chat = await fresh(FLOWER);
  const r = chat.replyTo('오늘 받을 수 있어요?', sid());
  assert.doesNotMatch(r.reply, /휴무|3시까지/);
});

test('B54: 당일 대목이 둘이면 어느 것인지 확답하지 않는다', async () => {
  const chat = await fresh(`${FLOWER}\n배송: 오후 2시 전 주문은 당일 발송\n퀵: 당일 퀵 배달 15,000원`);
  const r = chat.replyTo('오늘 받을 수 있어요?', sid());
  assert.doesNotMatch(r.reply, /^배송:|^퀵:/);
});

test('B54: 안내에 없는 것(화분)은 값으로 답하지 않는다', async () => {
  const chat = await fresh(FLOWER);
  assert.doesNotMatch(chat.replyTo('화분 있어요?', sid()).reply, /\d[\d,]*원/);
});
