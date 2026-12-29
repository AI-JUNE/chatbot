// B53(12-29 밤 10시 작업자가 더함, 처음 온 손님 길 살펴보기) — 동물병원 안내 7줄을 올리고 결과 보기 전에 정답을 적은 15문장 중
// 2개 못 찾음(틀린 값 없음, 재현함): 「몇 시에 문 열어요?」(안내 제목이 「진료시간」), 「접종 하려면 예약해야 돼요?」(안내는 「예방접종」).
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
const sid = () => `b53-${Date.now()}-${n++}`;
const VET = [
  '진료시간: 평일 10시~20시, 토요일 10시~17시, 일요일 휴진',
  '예방접종: 강아지 종합백신 30,000원, 고양이 종합백신 35,000원',
  '중성화 수술: 강아지 수컷 200,000원부터, 고양이 수컷 150,000원부터',
  '주차: 건물 지하 1시간 무료',
].join('\n');

test('B53: 「진료시간」 대목만 있어도 「몇 시에 문 열어요?」는 그 대목으로 답한다(고원 상담시간 아님)', async () => {
  const chat = await fresh(VET);
  for (const q of ['몇 시에 문 열어요?', '토요일 몇 시까지 해요?']) {
    const r = chat.replyTo(q, sid()).reply;
    assert.match(r, /10시~20시/, q);
    assert.doesNotMatch(r, /09:00|18:00/, q);
  }
});

test('B53: 「접종」은 예방접종 대목을 답하거나 후보로 묻고 수술 값을 내지 않는다', async () => {
  const chat = await fresh(VET);
  const r = chat.replyTo('접종 하려면 예약해야 돼요?', sid());
  const ok = /종합백신/.test(r.reply) || (r.suggestions ?? []).some((s) => /예방접종/.test(s.question));
  assert.ok(ok, `${r.reply} / ${JSON.stringify(r.suggestions)}`);
  assert.doesNotMatch(r.reply, /200,000/);
});
