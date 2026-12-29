// B34·B35 다시 봄(12-29 11시) — 처음 보는 눈으로 경계를 재니 15개 중 5개만 맞음(재현함).
// B34: 「주문 여러 개」, 「질문 여쭤봐도」, 「창문 열어도」, 「방문 열심히」의 「문 여·열」을 문을 여는 물음으로 보고 영업시간으로 답함.
// B35: 손님이 쓴 말과 상관없이 「요금」이 든 첫 대목(「주차 요금」, 「배달 요금」, 「추가 요금」)이 메뉴·이용 요금보다 먼저 나감.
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
const sid = () => `b3435-${Date.now()}-${n++}`;
const SHOP = '영업시간: 평일 10시~20시, 토요일 10시~17시\n휴무: 매주 일요일\n주소: 서울 강남구 테헤란로 1\n주차: 건물 뒤 2대\n메뉴: 파스타 15,000원';

test('B34 다시 봄: 「주문·질문·창문·방문」의 「문」은 문을 여는 물음이 아니다', async () => {
  const chat = await fresh(SHOP);
  for (const q of ['주문 여러 개 해도 돼요?', '질문 여쭤봐도 될까요?', '주문 여기서 하나요?', '창문 열어도 되나요?', '방문 열심히 할게요']) {
    assert.doesNotMatch(chat.replyTo(q, sid()).reply, /10시~20시/, q);
  }
  for (const q of ['가게 문 열었나요?', '문 여나요?', '오늘 문 열어요?', '가게문 열었어요?', '매장 문 몇 시에 열어요?']) {
    assert.match(chat.replyTo(q, sid()).reply, /10시~20시/, q);
  }
});

test('B35 다시 봄: 다른 것의 요금 대목으로 가격을 답하지 않는다', async () => {
  let chat = await fresh('# 주차 요금\n30분 1,000원\n\n# 메뉴\n파스타 15,000원\n\n# 위치\n역 앞 2층');
  assert.match(chat.replyTo('가격이 얼마예요?', sid()).reply, /15,000원/);
  assert.match(chat.replyTo('가격 알려주세요', sid()).reply, /15,000원/);
  const park = chat.replyTo('주차 요금 얼마예요?', sid()).reply;
  assert.match(park, /30분 1,000원/);
  assert.doesNotMatch(park, /파스타/);

  chat = await fresh('배달 요금: 3,000원\n메뉴: 짜장면 7,000원, 짬뽕 8,000원\n영업시간: 매일 11시~21시');
  assert.match(chat.replyTo('가격이 얼마예요?', sid()).reply, /7,000원/);
  assert.match(chat.replyTo('요금 어떻게 돼요?', sid()).reply, /7,000원/);
  assert.match(chat.replyTo('배달 요금 얼마예요?', sid()).reply, /3,000원/);

  chat = await fresh('# 추가 요금\n주말 10,000원 추가\n\n# 이용 요금\n1시간 20,000원');
  assert.match(chat.replyTo('요금이 얼마예요?', sid()).reply, /20,000원/);
});

test('B35 다시 봄: 고칠 때 보지 않은 꼴 — 「메뉴 및 가격」은 가격 대목, 다른 요금뿐이면 그 값으로 답하지 않음', async () => {
  let chat = await fresh('# 메뉴 및 가격\n김밥 3,000원\n\n# 포장 요금\n용기 500원');
  assert.match(chat.replyTo('가격 얼마예요?', sid()).reply, /3,000원/);
  assert.match(chat.replyTo('포장 요금 얼마예요?', sid()).reply, /500원/);
  chat = await fresh('배달 요금: 3,000원\n영업시간: 매일 11시~21시');
  assert.doesNotMatch(chat.replyTo('가격이 얼마예요?', sid()).reply, /3,000원/);
});
