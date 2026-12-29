// B41 — 미용실 안내(「펌: 70,000원부터」, 「커트: 남성 18,000원」)를 올려도 「파마 가격 알려주세요」,
// 「남자 머리 자르는 데 얼마예요?」에 고원 요금 안내(「월 인입량… 견적」)가 나가던 것(재현함, 12문장 중 2개).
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
const sid = () => `b41-${Date.now()}-${n++}`;
const SALON = [
  '영업시간: 매일 10시~20시',
  '커트: 남성 18,000원, 여성 25,000원',
  '펌: 70,000원부터 (기장 추가 10,000원)',
  '염색: 60,000원부터',
].join('\n');
const GOWON_PRICE = /인입량|견적|이용 규모/;

test('B41: 제목의 다른 말로 값을 물으면 그 대목으로 답한다', async () => {
  const chat = await fresh(SALON);
  let r = chat.replyTo('파마 가격 알려주세요', sid());
  assert.equal(r.source, 'kb', r.reply);
  assert.match(r.reply, /70,000/);
  r = chat.replyTo('남자 머리 자르는 데 얼마예요?', sid());
  assert.match(r.reply, /18,000/);
});

test('B41: 값이 적힌 문서가 있으면 가격 물음에 고원 요금 안내를 내지 않는다(후보도 문서에서만)', async () => {
  const chat = await fresh(SALON);
  for (const q of ['탈색 가격 얼마예요?', '가격 알려주세요']) {
    const r = chat.replyTo(q, sid());
    assert.doesNotMatch(r.reply, GOWON_PRICE, q);
    for (const s of r.suggestions ?? []) assert.match(s.id, /^doc_/, q);
  }
});

// 다시 봄(12-29 17시 반): 한 글자 제목이 다른 낱말 속 글자로 맞아 그 값을 답했다(재현함). 기대값은 결과 보기 전에 적었다.
test('B41 다시 봄: 한 글자 제목은 낱말 처음일 때만(「세차」, 「파티룸」에 차·룸 값을 내지 않음)', async () => {
  let chat = await fresh('커피: 4,500원\n차: 5,000원\n영업시간: 매일 10시~22시');
  let r = chat.replyTo('세차 비용 얼마예요?', sid());
  assert.doesNotMatch(r.reply, /5,000/);
  assert.doesNotMatch(r.reply, GOWON_PRICE);
  assert.match(chat.replyTo('차 가격 얼마예요?', sid()).reply, /5,000/);
  chat = await fresh('룸: 1시간 30,000원\n음료: 3,000원\n영업시간: 매일 11시~23시');
  r = chat.replyTo('파티룸 대관 가격 얼마예요?', sid());
  assert.doesNotMatch(r.reply, /30,000/);
  assert.match(chat.replyTo('룸 가격 얼마예요?', sid()).reply, /30,000/);
  chat = await fresh(SALON);
  assert.match(chat.replyTo('투블럭커트 얼마예요?', sid()).reply, /18,000/);
});

test('B41: 문서가 없거나 값이 없는 문서면 고원 요금 안내 그대로', async () => {
  let chat = await fresh(null);
  assert.match(chat.replyTo('가격 알려주세요', sid()).reply, GOWON_PRICE);
  chat = await fresh('영업시간: 매일 10시~20시\n주차: 건물 앞 2대 가능');
  assert.match(chat.replyTo('가격 알려주세요', sid()).reply, GOWON_PRICE);
});
