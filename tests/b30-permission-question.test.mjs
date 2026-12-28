// B30 — 「반려동물 안 되나요?」, 「카드 결제 안 되나요?」, 「아이 동반 안 되나요?」, 「흡연 안 되죠?」처럼
// 허용을 묻는 말이 장애 신고 접수를 시작하고, 이어서 「5살이요」라고 답하면 「증상: 5살이요」로 접수되던 것.
// 기대값은 결과를 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
const DOC = '# 반려동물\n반려동물은 5kg 이하만 함께 들어올 수 있습니다.\n\n# 카드 결제\n카드 결제와 계좌이체가 됩니다.\n\n# 아이 동반\n아이는 7세부터 입장할 수 있습니다.';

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
const sid = () => `b30-${Date.now()}-${n++}`;

test('B30: 허용을 묻는 말은 올린 자료로 답한다', async () => {
  const chat = await fresh(DOC);
  for (const [q, want] of [
    ['반려동물 안 되나요?', /5kg/],
    ['카드 결제 안 되나요?', /계좌이체/],
    ['아이 동반 안 되나요?', /7세/],
    ['반려동물 되나요?', /5kg/],
  ]) {
    const r = chat.replyTo(q, sid());
    assert.doesNotMatch(String(r.intent), /trouble/, `${q}: ${r.reply}`);
    assert.match(r.reply, want, q);
  }
});

test('B30: 자료가 없어도 허용을 묻는 말로 장애 접수를 시작하지 않는다', async () => {
  const chat = await fresh(null);
  for (const q of ['흡연 안 되죠?', '반려동물 안 되나요?', '아이 동반 안 될까요?', '주차 안 되는 건가요?']) {
    const s = sid();
    const r = chat.replyTo(q, s);
    assert.doesNotMatch(String(r.intent), /trouble/, `${q}: ${r.reply}`);
    const next = chat.replyTo('5살이요', s);
    assert.doesNotMatch(next.reply, /증상: 5살이요/, q);
  }
});

test('B30: 고장을 알리는 말은 지금처럼 장애 접수', async () => {
  const chat = await fresh(DOC);
  for (const q of ['로그인이 안 돼요', '로그인이 왜 안 돼요?', '접속이 안 됩니다', '결제가 안 돼요', '오류가 나요', '앱이 왜 안 되나요?', '로그인 오류로 안 되나요?']) {
    const r = chat.replyTo(q, sid());
    assert.match(String(r.intent), /trouble/, `${q}: ${r.reply}`);
  }
});
