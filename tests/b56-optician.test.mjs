// B56(12-30 새벽 작업자가 더함, 처음 온 손님 길 살펴보기) — 안경점 안내 7줄을 올리고 결과 보기 전에 정답을 적은 12문장 중
// 실제 4개 틀림(재현함, 채점식 잘못 1개 제외): 「수리 비용 있어요?」, 「원데이 렌즈 가격」에 렌즈 가격(틀린 값),
// 「안경테 부러졌는데 고쳐 주나요?」 못 찾음, 「안경 닦는 거 무료예요?」에 안경 맞춤(뜻 다른 답).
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
const sid = () => `b56-${Date.now()}-${n++}`;
const OPTICIAN = [
  '영업시간: 평일 10시~21시, 일요일 11시~19시',
  '시력검사: 무료, 10분 정도',
  '렌즈 가격: 단초점 50,000원부터, 누진 200,000원부터',
  'AS: 구매 후 1년 무상 수리',
  '주차: 건물 뒤 2대',
].join('\n');
const shows = (r, re) => re.test(r.reply) || (r.suggestions ?? []).some((s) => re.test(s.question));

test('B56: 「수리 비용 있어요?」는 찾은 AS 대목을 제목에 가격이 든 대목으로 바꾸지 않는다', async () => {
  const chat = await fresh(OPTICIAN);
  for (const q of ['수리 비용 있어요?', '수리 가격 알려주세요']) {
    const r = chat.replyTo(q, sid());
    assert.match(r.reply, /무상 수리/, `${q}: ${r.reply}`);
    assert.doesNotMatch(r.reply, /50,000/, q);
  }
  // 종전 길: 값만 물으면 가격 대목
  assert.match(chat.replyTo('렌즈 얼마예요?', sid()).reply, /50,000원/);
  assert.match(chat.replyTo('가격 알려주세요', sid()).reply, /50,000원/);
});

test('B56: 「고쳐 주나요」는 AS 대목을 답하거나 후보로, 「다초점」은 누진 값이 든 대목으로 답한다', async () => {
  const chat = await fresh(OPTICIAN);
  const r = chat.replyTo('안경테 부러졌는데 고쳐 주나요?', sid());
  assert.ok(shows(r, /AS|무상 수리/), `${r.reply} / ${JSON.stringify(r.suggestions)}`);
  assert.match(chat.replyTo('다초점 렌즈 얼마예요?', sid()).reply, /누진 200,000원/);
});

// B56 나머지(12-30): 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
const WITH_CONTACT = `${OPTICIAN}\n콘택트렌즈: 원데이 30개 35,000원, 한 달용 2개 40,000원`;

test('B56: 「원데이 렌즈 가격」은 렌즈 가격 대목이 아니라 원데이가 적힌 콘택트렌즈 대목으로 답한다', async () => {
  const chat = await fresh(WITH_CONTACT);
  for (const q of ['원데이 렌즈 가격', '원데이 렌즈 얼마예요?']) {
    const r = chat.replyTo(q, sid());
    assert.match(r.reply, /35,000원/, `${q}: ${r.reply}`);
  }
  // 손님 말이 다 든 대목은 그대로(단초점 → 렌즈 가격), 핵심 낱말이 하나뿐이면 그대로
  assert.match(chat.replyTo('단초점 렌즈 가격', sid()).reply, /단초점 50,000원/);
  assert.match(chat.replyTo('렌즈 가격', sid()).reply, /단초점 50,000원/);
});

test('B56: 핵심 낱말을 다 담은 다른 대목이 둘이거나 없으면 바꾸지 않는다', async () => {
  const chat = await fresh(`${WITH_CONTACT}\n이벤트: 원데이 렌즈 2박스 구매 시 1박스 증정`);
  const r = chat.replyTo('원데이 렌즈 가격', sid());
  // 둘(콘택트렌즈, 이벤트)이 다 담으면 새 판정은 고르지 않는다 — 검색이 다 담은 대목(이벤트)을 고른 종전 답 그대로이고,
  // 낱말을 빠뜨린 렌즈 가격 값은 나가지 않는다.
  assert.doesNotMatch(r.reply, /^콘택트렌즈:|단초점 50,000/);
  const chat2 = await fresh(OPTICIAN);
  assert.doesNotMatch(chat2.replyTo('원데이 렌즈 가격', sid()).reply, /35,000/);
});

test('B56: 주소를 물으면 맞은 낱말이 주제 낱말일 때 제목이 주소인 대목으로 바꾸는 길은 그대로다(B27)', async () => {
  const chat = await fresh(['이메일: 주소는 shop@example.com', '주소: 마포구 성미산로 12'].join('\n'));
  assert.match(chat.replyTo('주소가 어디예요?', sid()).reply, /성미산로/);
});
