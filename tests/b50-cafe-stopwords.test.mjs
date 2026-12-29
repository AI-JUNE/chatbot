// B50(12-29 20시 50분 작업자가 더함, 처음 온 손님 길 살펴보기) — 카페 안내 12문장을 결과 보기 전에 정답과 함께 적어 재니
// 「아아 얼마예요?」가 아메리카노 값을 못 찾고, 「디카페인 있어요?」, 「두유로 바꿀 수 있어요?」에 콘센트·와이파이 대목이 후보로
// 나왔다(본문의 「있어요」에서 남은 「있어」가 검색어로 뽑힘, 재현함). 기대값은 결과 보기 전에 적었다(사람 검수 전).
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
  return { chat, ingest, res };
}
let n = 0;
const sid = () => `b50-${Date.now()}-${n++}`;
const CAFE = [
  '영업시간: 매일 10시~22시, 라스트오더 21시 30분',
  '아메리카노: 4,500원, 샷 추가 500원',
  '카페라떼: 5,000원, 오트밀크 변경 500원',
  '와이파이: 비밀번호는 영수증에 적혀 있어요',
  '콘센트: 창가 자리와 2층 바 자리에 있어요',
  '주차: 건물 앞 2대, 1시간 무료',
].join('\n');

test('B50: 본문의 「있어요」, 「적혀」는 검색어로 뽑지 않는다', async () => {
  const { res } = await fresh(CAFE);
  for (const c of res.candidates) {
    for (const k of ['있어', '없어', '적혀']) assert.ok(!c.keywords.includes(k), `${c.question}: ${c.keywords}`);
  }
});

test('B50: 안내에 없는 것을 「있어요?」로 물으면 상관없는 대목을 후보로 내지 않는다', async () => {
  const { chat } = await fresh(CAFE);
  for (const q of ['디카페인 있어요?', '두유로 바꿀 수 있어요?']) {
    const r = chat.replyTo(q, sid());
    assert.doesNotMatch(r.reply, /\d[\d,]*원/, q);
    for (const s of r.suggestions ?? []) assert.doesNotMatch(s.question, /콘센트|와이파이/, q);
  }
  // 있는 것은 그대로 찾는다
  assert.match(chat.replyTo('콘센트 있어요?', sid()).reply, /창가/);
  assert.match(chat.replyTo('와이파이 비번 뭐예요?', sid()).reply, /영수증/);
});

test('B50: 「아아 얼마예요?」는 아메리카노 값으로 답한다', async () => {
  const { chat } = await fresh(CAFE);
  assert.match(chat.replyTo('아아 얼마예요?', sid()).reply, /4,500/);
  assert.match(chat.replyTo('라떼 가격 알려주세요', sid()).reply, /5,000/);
});
