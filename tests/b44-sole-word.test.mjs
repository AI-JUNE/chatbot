// B44 — 치과 안내의 「임플란트: 1개 120만 원부터, 상담 후 확정」이 「교정 상담 받을 수 있어요?」에 「상담」 하나로 답하던 것(재현함).
// 낱말 하나로만 맞았고 그 낱말이 제목이 아니며, 손님이 말한 다른 핵심 낱말이 대목에 없으면 확답하지 않는다.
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
  const res = ingest.ingestDocument(doc, { title: '치과 안내', category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  return chat;
}

let n = 0;
const sid = () => `b44-${Date.now()}-${n++}`;
const DENTAL = [
  '진료시간: 평일 9시 30분~18시 30분, 토요일 9시 30분~14시',
  '스케일링: 건강보험 적용 시 약 15,000원 (연 1회)',
  '임플란트: 1개 120만 원부터, 상담 후 확정',
  '주차: 건물 지하 주차장 2시간 무료',
].join('\n');

test('B44: 손님이 말한 핵심 낱말이 대목에 없으면 겹친 낱말 하나로 답하지 않는다', async () => {
  const chat = await fresh(DENTAL);
  const r = chat.replyTo('교정 상담 받을 수 있어요?', sid());
  assert.doesNotMatch(r.reply, /120만/, r.reply);
  assert.doesNotMatch(r.reply, /챗봇|견적|도입/, '고원 기본 자료로 넓히지 않는다');
  for (const s of r.suggestions ?? []) assert.match(s.id, /^doc_/);
});

test('B44: 두 낱말이 맞거나, 다른 낱말이 대목에 있거나(보험 → 건강보험), 어찌씨·동사 꼴이면 그대로 답한다', async () => {
  const chat = await fresh(DENTAL);
  assert.match(chat.replyTo('임플란트 상담 받을 수 있어요?', sid()).reply, /120만/);
  assert.match(chat.replyTo('스케일링 보험 돼요?', sid()).reply, /건강보험/);
  assert.match(chat.replyTo('주차 따로 해야 하나요?', sid()).reply, /지하 주차장/);
  assert.match(chat.replyTo('차 가져가면 주차 돼요?', sid()).reply, /지하 주차장/);
});

// 첫 판은 대목 하나만 보아 「당일 진료 돼요?」(진료는 진료시간 대목에 있음)가 답에서 후보로 내려갔다 — 문서 전체에 없는 낱말만 친다.
test('B44: 문서 다른 대목에 있는 흔한 말(「진료」)은 빠진 낱말로 치지 않는다', async () => {
  const chat = await fresh(`${DENTAL}\n예약: 전화 02-333-5555, 당일 방문도 가능`);
  assert.match(chat.replyTo('당일 진료 돼요?', sid()).reply, /당일 방문/);
});
