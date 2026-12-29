// B48(12-29 20시 40분 작업자가 더함, 처음 온 손님 길 살펴보기) — 헬스장 안내 15문장을 결과 보기 전에 정답과 함께 적어 재니
// 5개 틀림(모두 「못 찾음」, 틀린 값은 없음). 「피티 가격 알려주세요」가 「PT: 10회 550,000원」을, 「사물함 있어요?」가 「락커」 대목을 못 찾았다.
// 다른 말 묶음에 피티·PT, 락커·사물함, 일일권·하루권을 더함. 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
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
  return { chat, store };
}
let n = 0;
const sid = () => `b48-${Date.now()}-${n++}`;
const GYM = [
  '운영시간: 평일 06시~24시, 주말 08시~20시, 명절 당일 휴관',
  '회원권: 1개월 70,000원, 3개월 180,000원, 12개월 600,000원',
  'PT: 10회 550,000원, 20회 1,000,000원',
  '일일권: 15,000원',
  '락커: 월 10,000원, 운동복 대여 월 10,000원',
  '주차: 건물 지하 2시간 무료',
].join('\n');

test('B48: 「피티」는 PT 대목, 「하루권」은 일일권 대목으로 답한다', async () => {
  const { chat } = await fresh(GYM);
  assert.match(chat.replyTo('피티 가격 알려주세요', sid()).reply, /550,000/);
  assert.match(chat.replyTo('하루권 얼마예요?', sid()).reply, /15,000/);
});

test('B48: 「사물함 있어요?」는 락커 대목을 답하거나 그 대목을 후보로 묻고, 다른 값을 지어내지 않는다', async () => {
  const { chat } = await fresh(GYM);
  const r = chat.replyTo('사물함 있어요?', sid());
  const inReply = /락커/.test(r.reply);
  const inSuggest = (r.suggestions ?? []).some((s) => /락커/.test(s.question));
  assert.ok(inReply || inSuggest, `${r.reply} / ${JSON.stringify(r.suggestions)}`);
  assert.doesNotMatch(r.reply, /70,000|550,000|15,000원/);
});

test('B48: 안내에 없는 것(수영장, 요가)은 값으로 답하지 않는다', async () => {
  const { chat } = await fresh(GYM);
  for (const q of ['수영장 있어요?', '요가 수업 있어요?']) {
    assert.doesNotMatch(chat.replyTo(q, sid()).reply, /\d[\d,]*원/, q);
  }
});
