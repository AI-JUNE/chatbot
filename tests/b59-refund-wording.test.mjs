// B59(12-30) — 「돈 돌려받아요?」가 환불 대목을 찾기(B58 에서 못 찾던 5건 중 하나).
// 정답은 결과를 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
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
const sid = () => `b59-${Date.now()}-${n++}`;

const ACADEMY = ['수강료: 초등 월 200,000원, 중등 월 250,000원', '수업시간: 평일 오후 4시~9시', '환불: 수강 시작 전 전액, 시작 후에는 일할 계산', '상담: 무료 레벨테스트 가능'].join('\n');

// [질문, 있어야 하는 것, 있으면 안 되는 것]
const CASES = [
  ['수강 시작하고 나서 돌려받아요?', /일할 계산/, /200,000|250,000|오후 4시/],
  ['시작 전에 취소하면 돌려받을 수 있나요', /전액/, /200,000|오후 4시/],
  ['환불되나요', /일할 계산/, null],
  ['중학생 수강료', /250,000/, /일할 계산/],
  ['수업시간 알려주세요', /오후 4시/, /일할 계산/],
];

test('B59: 「돌려받」이 환불로 이어지고 다른 질문의 답은 그대로다', async () => {
  const chat = await fresh(ACADEMY);
  const wrong = [];
  for (const [q, must, mustNot] of CASES) {
    const r = chat.replyTo(q, sid());
    if (must && !must.test(r.reply)) wrong.push(`${q} → 있어야 ${must}: ${r.reply.slice(0, 60)}`);
    if (mustNot && mustNot.test(r.reply)) wrong.push(`${q} → 있으면 안 됨 ${mustNot}: ${r.reply.slice(0, 60)}`);
  }
  assert.deepEqual(wrong, []);
});
