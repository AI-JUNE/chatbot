// 다시 봄(12-30, B51~B54): 처음 보는 눈으로 15문장을 결과 보기 전에 적어 재니 3개 틀림(작업자가 붙인 정답이며 사람 검수 전).
// 「바베큐 가격」에 「객실 요금: 120,000원」(틀린 값 — 가격 규칙이 규칙 이름 「요금」을 붙여 다시 찾아 객실 요금을 고름),
// 「오늘 받은 물건 반품돼요?」, 「오늘 도착한 상품이 깨졌어요」에 당일 발송 안내(B54 나머지가 이미 받은 말까지 잡음).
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
const sid = () => `b5154r-${Date.now()}-${n++}`;
const PENSION = ['입실: 15시', '퇴실: 11시', '객실 요금: 120,000원', '인원 추가: 1인 20,000원', '바비큐: 1세트 30,000원'].join('\n');
const MALL = ['배송: 오후 2시 전 결제하면 당일 발송, 다음 날 도착', '반품: 받은 날부터 7일 안', '영업시간: 평일 9시~18시'].join('\n');

test('다시 봄: 다른 말로 부른 가격 대목(바베큐 → 바비큐)은 규칙 이름을 붙인 재검색의 객실 요금보다 먼저다', async () => {
  const chat = await fresh(PENSION);
  for (const q of ['바베큐 가격', '바베큐 얼마예요?', 'bbq 가격']) {
    const r = chat.replyTo(q, sid());
    assert.match(r.reply, /30,000원/, q);
    assert.doesNotMatch(r.reply, /120,000/, q);
  }
  // 종전 길: 제목을 그대로 부른 말과 수 세는 말
  assert.match(chat.replyTo('바비큐 가격', sid()).reply, /30,000원/);
  assert.match(chat.replyTo('세 명 추가하면 얼마예요?', sid()).reply, /20,000원/);
  assert.match(chat.replyTo('객실 요금 얼마예요?', sid()).reply, /120,000원/);
});

test('다시 봄: 이미 받은 물건을 말하면 당일 발송 안내로 답하지 않는다', async () => {
  const chat = await fresh(MALL);
  for (const q of ['오늘 받은 물건 반품돼요?', '오늘 도착한 상품이 깨졌어요']) {
    assert.doesNotMatch(chat.replyTo(q, sid()).reply, /당일 발송/, q);
  }
  for (const q of ['오늘 시키면 언제 와요?', '당일 배송 돼요?']) {
    assert.match(chat.replyTo(q, sid()).reply, /당일 발송/, q);
  }
  assert.match(chat.replyTo('오늘 영업해요?', sid()).reply, /9시~18시/);
});
