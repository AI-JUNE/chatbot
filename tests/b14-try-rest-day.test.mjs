// B14 — 첫 화면 체험에서 「언제 쉬어요」, 「휴무일 언제예요」가 안내문에 쉬는 날이 있어도 「못 찾음」이던 것.
// 「쉬어요」는 동사라 핵심 낱말이 남지 않고, 「휴무」는 「쉽니다」로 적은 안내문과 이어지지 않았다.
// 질문은 결과를 보기 전에 정답과 함께 적었다(작업자가 붙인 정답이며 사람 검수 전).
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const DEPS = ['ingest', 'knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv'];
const load = () => importLib('tryAnswer', DEPS);

const DOCS = {
  bakery: `매일 오전 7시에 문을 열고 밤 9시에 닫습니다.
월요일은 쉽니다.
식빵은 오전 11시에 나옵니다.`,
  salon: `영업시간 10시부터 20시
커트 2만 원
주차 건물 뒤 2대
매주 화요일 휴무`,
  cafe: `# 영업 시간
매일 오전 8시부터 밤 10시까지 엽니다. 설날과 추석 당일은 쉽니다.

# 단체 주문
음료 20잔 이상 단체 주문은 하루 전까지 전화로 받습니다.`,
  vet: `진료 시간은 평일 오전 9시부터 오후 7시까지입니다. 일요일은 휴진입니다. 예방접종은 예약 없이 받을 수 있습니다.`,
  // 쉬는 날이 적혀 있지 않은 안내문
  florist: `영업은 오전 10시부터 저녁 7시까지입니다.
꽃다발은 2만 원부터 있습니다.`,
  // 「쉽니다」가 「쉽다(어렵지 않다)」인 안내문
  easy: `예약은 앱에서 하면 쉽니다.
주차는 2시간 무료입니다.`,
};

export const CASES = [
  ['bakery', '언제 쉬어요', ['월요일']],
  ['bakery', '휴무일 언제예요', ['월요일']],
  ['bakery', '쉬는 날 있어요', ['월요일']],
  ['bakery', '일요일에 쉬나요', null],
  ['salon', '언제 쉬어요', ['화요일']],
  ['salon', '쉬는 날이 언제예요', ['화요일']],
  ['cafe', '설날에 쉬나요', ['설날']],
  ['cafe', '휴무일 있어요', ['추석']],
  ['vet', '언제 쉬어요', ['일요일']],
  ['vet', '토요일에도 쉬나요', null],
  ['florist', '언제 쉬어요', null],
  ['florist', '휴무일 언제예요', null],
  ['easy', '언제 쉬어요', null],
];

// 고친 뒤 처음 쓴 질문 8개(고칠 때 보지 않음, 사람 검수 전)
const DENTAL = `진료는 평일 9시부터 18시까지입니다.
토요일은 오후 1시까지 진료하고, 일요일과 공휴일은 휴진합니다.
임플란트 상담은 무료입니다.`;
const PARCEL = '택배는 오후 3시까지 보내면 당일 출고됩니다.';
export const UNSEEN = [
  [DENTAL, '언제 쉬어요', ['일요일']],
  [DENTAL, '공휴일에 쉬나요', ['공휴일']],
  [DENTAL, '토요일에도 쉬나요', ['토요일']],
  [DENTAL, '휴진일 알려주세요', ['일요일']],
  [DENTAL, '여름휴가 언제예요', null],
  [DENTAL, '명절에 쉬나요', null],
  [PARCEL, '언제 쉬어요', null],
  [PARCEL, '주말에 쉬나요', null],
];

test('B14: 고친 뒤 처음 쓴 질문 8개(치과, 택배) — 지어낸 값 0건', async () => {
  const m = await load();
  const out = UNSEEN.map(([doc, q, want]) => [q, grade(m.tryAnswer(doc, q), want), m.tryAnswer(doc, q)]);
  console.log(`B14 새 질문: 맞음 ${out.filter((o) => o[1] === 'ok').length} / ${UNSEEN.length}`);
  for (const [q, g, r] of out) if (g !== 'ok') console.log(`  ${g} ${q} => ${r.found ? r.answer : '(못 찾음)'}`);
  assert.equal(out.filter((o) => o[1] === 'wrong').length, 0);
});

/** 채점: ok · miss(있는데 못 찾음) · wrong(없는데 답함, 엉뚱한 값) */
function grade(r, want) {
  if (want === null) return r.found ? 'wrong' : 'ok';
  if (!r.found) return 'miss';
  return want.every((w) => r.answer.includes(w)) ? 'ok' : 'wrong';
}

test('B14: 「언제 쉬어요」, 「휴무일 언제예요」 — 쉬는 날이 적혀 있으면 그 줄로, 없으면 못 찾음', async () => {
  const m = await load();
  const tally = { ok: 0, miss: 0, wrong: 0 };
  const bad = [];
  for (const [doc, q, want] of CASES) {
    const r = m.tryAnswer(DOCS[doc], q);
    const g = grade(r, want);
    tally[g] += 1;
    if (g !== 'ok') bad.push(`${g} ${doc}: ${q} => ${r.found ? r.answer.replace(/\n/g, ' / ') : '(못 찾음)'}`);
  }
  console.log(`B14 결과: 맞음 ${tally.ok}, 못 찾음 ${tally.miss}, 틀림 ${tally.wrong} / ${CASES.length}`);
  for (const b of bad) console.log('  ' + b);
  assert.equal(tally.wrong, 0, bad.join('\n'));
  assert.equal(tally.miss, 0, bad.join('\n'));
});
