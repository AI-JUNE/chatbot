// B49(12-29 20시 반 작업자가 더함, B48 남은 것) — 헬스장 안내(「운영시간: 평일 06시~24시, 주말 08시~20시」)를 올려도
// 「일요일에도 해요?」가 「이해하지 못했습니다」로 갔다(재현함). B34 의 「주말에도 해요?」 꼴에 요일 낱말이 없었다.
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
const sid = () => `b49-${Date.now()}-${n++}`;
const GYM = [
  '운영시간: 평일 06시~24시, 주말 08시~20시, 명절 당일 휴관',
  'PT: 10회 550,000원, 20회 1,000,000원',
  '주차: 건물 지하 2시간 무료',
].join('\n');

test('B49: 요일(일요일, 토요일, 월요일, 일욜)로 여는지 물으면 올린 영업시간 대목으로 답한다', async () => {
  const chat = await fresh(GYM);
  for (const q of ['일요일에도 해요?', '토요일도 하나요?', '월요일에 해요?', '일욜에도 해요?']) {
    assert.match(chat.replyTo(q, sid()).reply, /08시~20시/, q);
  }
});

test('B49 다시 봄(12-29 밤): 「엔」, 「에는」, 「날도」를 붙여 물어도 영업시간 대목으로 답한다', async () => {
  const chat = await fresh(GYM);
  for (const q of ['일요일엔 해요?', '일요일에는 해요?', '토요일날도 해요?', '일요일날 하나요?']) {
    assert.match(chat.replyTo(q, sid()).reply, /08시~20시/, q);
  }
  // 대목이 없으면 그대로 지어내지 않는다
  const noHours = await fresh('PT: 10회 550,000원\n주차: 건물 지하 2시간 무료');
  assert.doesNotMatch(noHours.replyTo('일요일엔 해요?', sid()).reply, /09:00|18:00|\d+시/);
});

test('B49 남은 것(12-29 20시 50분): 「문 닫는 시간이 언제예요?」는 운영시간 대목을 답하거나 후보로 묻는다', async () => {
  const chat = await fresh(GYM);
  const r = chat.replyTo('일요일 문 닫는 시간이 언제예요?', sid());
  const ok = /08시~20시/.test(r.reply) || (r.suggestions ?? []).some((s) => /운영시간/.test(s.question));
  assert.ok(ok, `${r.reply} / ${JSON.stringify(r.suggestions)}`);
  assert.doesNotMatch(r.reply, /550,000/);
});

test('B49: 요일에 다른 것을 하는 물음과 영업시간 대목이 없는 문서는 그대로(지어내지 않음)', async () => {
  const chat = await fresh(GYM);
  assert.doesNotMatch(chat.replyTo('일요일에 뭐 해요?', sid()).reply, /08시~20시/);
  const noHours = await fresh('PT: 10회 550,000원\n주차: 건물 지하 2시간 무료');
  assert.doesNotMatch(noHours.replyTo('일요일에도 해요?', sid()).reply, /09:00|18:00|\d+시/);
});
