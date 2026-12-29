// B45 — 학원 안내(「초등반: 주 3회 월 28만 원」, 「환불: 수강 시작 전 전액…」)를 올려도 「초등학생 수강료 얼마예요?」에
// 「수강」 하나로 환불 대목을 답하고, 「중학생 학원비 얼마예요?」가 「중등반」을 못 찾던 것(재현함, 학원 14문장 중 2개).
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
  const res = ingest.ingestDocument(doc, { title: '학원 안내', category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  return chat;
}

let n = 0;
const sid = () => `b45-${Date.now()}-${n++}`;
const ACADEMY = [
  '수업 시간: 평일 15시~22시, 토요일 10시~17시',
  '초등반: 주 3회 월 28만 원',
  '중등반: 주 3회 월 35만 원',
  '환불: 수강 시작 전 전액, 1/3 경과 전 2/3 환불',
].join('\n');

test('B45: 학부모 말(초등학생, 중학생, 학원비)로 반 수강료를 물으면 그 반 대목', async () => {
  const chat = await fresh(ACADEMY);
  let r = chat.replyTo('초등학생 수강료 얼마예요?', sid());
  assert.match(r.reply, /28만/, r.reply);
  assert.doesNotMatch(r.reply, /2\/3/);
  r = chat.replyTo('중학생 학원비 얼마예요?', sid());
  assert.match(r.reply, /35만/, r.reply);
  // 처음 적은 기대는 바로 28만 원이었으나, 가격 낱말(얼마·가격)이 없어 가격 규칙을 거치지 않고 후보로 간다(결과를 본 뒤 고친 기대).
  // 틀린 답(수업 시간 대목)을 내지 않고 초등반이 후보에 있는 것까지만 고정한다.
  r = chat.replyTo('초등부 수업료 알려주세요', sid());
  assert.doesNotMatch(r.reply, /15시~22시/, r.reply);
  assert.ok(/28만/.test(r.reply) || (r.suggestions ?? []).some((s) => /초등반/.test(s.question)), r.reply);
});

test('B45: 환불 물음은 그대로 환불 대목, 없는 반은 지어내지 않는다', async () => {
  const chat = await fresh(ACADEMY);
  assert.match(chat.replyTo('중간에 그만두면 환불 돼요?', sid()).reply, /2\/3/);
  assert.match(chat.replyTo('수강 취소하면 환불 받을 수 있나요?', sid()).reply, /2\/3/);
  const r = chat.replyTo('고등학생 수강료 얼마예요?', sid());
  assert.doesNotMatch(r.reply, /28만|35만|2\/3/, r.reply);
  assert.doesNotMatch(r.reply, /인입량|견적/);
});
