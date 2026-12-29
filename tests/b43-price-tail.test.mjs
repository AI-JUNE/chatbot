// B43 — 치과 안내(「치아미백: 1회 15만 원」)를 올려도 「미백 비용이 얼마인가요?」가 못 찾던 것(재현함, 치과 18문장 중 1개).
// 가격 물음에서 제목 전체가 안 맞으면 한글 제목의 뒷부분(두 글자 이상, 낱말 처음)이 맞는 대목이 하나일 때만 답한다.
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
const sid = () => `b43-${Date.now()}-${n++}`;
const GOWON_PRICE = /인입량|견적|이용 규모/;

test('B43: 제목 뒷부분(「치아미백」의 「미백」, 「생맥주」의 「맥주」)으로 값을 물으면 그 대목', async () => {
  let chat = await fresh('진료시간: 평일 9시 30분~18시 30분\n임플란트: 1개 120만 원부터\n치아미백: 1회 15만 원');
  let r = chat.replyTo('미백 비용이 얼마인가요?', sid());
  assert.equal(r.source, 'kb', r.reply);
  assert.match(r.reply, /15만 원/);
  chat = await fresh('안주: 15,000원부터\n생맥주: 5,000원\n영업시간: 매일 17시~새벽 2시');
  assert.match(chat.replyTo('맥주 가격 얼마예요?', sid()).reply, /5,000원/);
});

test('B43: 뒷부분이 둘 이상에 맞거나, 값 말(요금)뿐이거나, 다른 낱말 속이면 확답하지 않는다', async () => {
  let chat = await fresh('남성커트: 18,000원\n여성커트: 25,000원\n영업시간: 매일 10시~20시');
  let r = chat.replyTo('커트 얼마예요?', sid());
  assert.ok(!(r.source === 'kb' && /18,000원/.test(r.reply) && !/25,000원/.test(r.reply)), r.reply);
  assert.doesNotMatch(r.reply, GOWON_PRICE);
  chat = await fresh('기본요금: 3,000원\n배달요금: 2,000원\n영업시간: 매일 11시~21시');
  r = chat.replyTo('요금 얼마예요?', sid());
  assert.doesNotMatch(r.reply, GOWON_PRICE);
  chat = await fresh('치아미백: 1회 15만 원\n진료시간: 평일 9시~18시');
  r = chat.replyTo('자가미백 키트 가격 얼마예요?', sid());
  assert.doesNotMatch(r.reply, /15만 원/);
});
