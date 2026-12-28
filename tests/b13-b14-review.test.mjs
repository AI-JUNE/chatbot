// B13·B14 다시 봄(12-29) — 처음 보는 눈으로 경계 문장을 결과 보기 전에 정답과 함께 적었다(작업자가 붙인 정답이며 사람 검수 전).
// 고치기 전 맞음 5, 못 찾음 3, 틀림 4 → 고친 뒤 12, 0, 0. 찾은 것:「10:00」처럼 「시」 없이 적은 시각을 못 읽어 「몇 시에 열어요」가 「소요 시간」 줄로 답함, 「공휴일도 정상 영업」 줄이
// 「언제 쉬어요」에 먼저 나감, 「연중무휴」·「쉬는 날 없이」를 쉬는 날 안내로 못 읽음, 「공휴일」 안의 「휴일」을 묻는 말로 지워 버림.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const DEPS = ['ingest', 'knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv'];
const load = () => importLib('tryAnswer', DEPS);

const DOCS = {
  // 공휴일은 영업, 쉬는 날은 월요일
  open: `평일 10시부터 20시까지 영업합니다.
공휴일도 정상 영업합니다.
매주 월요일은 쉽니다.`,
  // 쉬는 날 없음
  always: `연중무휴로 운영합니다.
오전 9시부터 오후 6시까지 엽니다.`,
  // 「시」 없이 적은 시각과 걸리는 시간
  colon: `영업 10:00~20:00
커트 소요 시간 약 1시간`,
  noRest: `쉬는 날 없이 매일 영업합니다.
포장 주문은 전화로 받습니다.`,
};

export const CASES = [
  ['open', '언제 쉬어요', ['월요일']],
  ['open', '공휴일에 쉬나요', ['공휴일']],
  ['open', '몇 시간 걸려요', null],
  ['always', '언제 쉬어요', ['연중무휴']],
  ['always', '휴무일 있어요', ['연중무휴']],
  ['always', '몇 시에 닫아요', ['오후 6시']],
  ['colon', '몇 시에 열어요', ['10:00']],
  ['colon', '몇 시까지 해요', ['20:00']],
  ['colon', '언제 문 열어요', ['10:00']],
  ['colon', '몇 시간 걸려요', ['1시간']],
  ['colon', '언제 쉬어요', null],
  ['noRest', '쉬는 날 있어요', ['매일']],
];

// 고친 뒤 처음 쓴 질문 6개(고칠 때 보지 않음, 사람 검수 전) — 제목이 있는 안내문
const SHOP = `# 영업 시간
평일 09:30~18:30

# 배송
오후 2시까지 주문하면 당일 발송합니다.

# 휴무
토요일, 일요일, 공휴일은 쉽니다.`;
export const UNSEEN = [
  [SHOP, '몇 시에 열어요', ['09:30']],
  [SHOP, '몇 시에 닫아요', ['18:30']],
  [SHOP, '토요일에 쉬나요', ['토요일']],
  [SHOP, '공휴일에 쉬나요', ['공휴일']],
  [SHOP, '몇 시까지 주문하면 당일 발송돼요', ['오후 2시']],
  [SHOP, '몇 시간 걸려요', null],
];

test('B13·B14 다시 봄: 고친 뒤 처음 쓴 질문 6개 — 틀림 0', async () => {
  const m = await load();
  const out = UNSEEN.map(([doc, q, want]) => { const r = m.tryAnswer(doc, q); return [q, grade(r, want), r]; });
  console.log(`B13·B14 다시 봄 새 질문: 맞음 ${out.filter((o) => o[1] === 'ok').length} / ${UNSEEN.length}`);
  for (const [q, g, r] of out) if (g !== 'ok') console.log(`  ${g} ${q} => ${r.found ? r.answer.replace(/\n/g, ' / ') : '(못 찾음)'}`);
  assert.equal(out.filter((o) => o[1] === 'wrong').length, 0);
});

function grade(r, want) {
  if (want === null) return r.found ? 'wrong' : 'ok';
  if (!r.found) return 'miss';
  return want.every((w) => r.answer.includes(w)) ? 'ok' : 'wrong';
}

test('B13·B14 다시 봄: 경계 문장 12개 — 틀림 0, 못 찾음 0', async () => {
  const m = await load();
  const tally = { ok: 0, miss: 0, wrong: 0 };
  const bad = [];
  for (const [doc, q, want] of CASES) {
    const r = m.tryAnswer(DOCS[doc], q);
    const g = grade(r, want);
    tally[g] += 1;
    if (g !== 'ok') bad.push(`${g} ${doc}: ${q} => ${r.found ? r.answer.replace(/\n/g, ' / ') : '(못 찾음)'}`);
  }
  console.log(`B13·B14 다시 봄: 맞음 ${tally.ok}, 못 찾음 ${tally.miss}, 틀림 ${tally.wrong} / ${CASES.length}`);
  for (const b of bad) console.log('  ' + b);
  assert.equal(tally.wrong, 0, bad.join('\n'));
  assert.equal(tally.miss, 0, bad.join('\n'));
});
