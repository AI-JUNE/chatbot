// B13 — 첫 화면 체험에서 가장 흔한 질문(「몇 시에 문 열어요」, 「언제 문 닫아요」)이 안내문에 시각이 있어도
// 「못 찾음」으로 가던 것. 「몇 시에」의 「시에」가 핵심 낱말로 남아 어느 대목에도 없었다.
// 안내문 3개와 질문은 결과를 보기 전에 정답과 함께 적었다(작업자가 붙인 정답이며 사람 검수 전).
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

// b9 시험의 안내문 가운데 시각이 든 것(그 파일을 불러오면 그 시험까지 다시 돌므로 옮겨 적음)
const OLD = {
  salon: `영업시간 10시부터 20시
커트 2만 원
주차 건물 뒤 2대
매주 화요일 휴무
펌은 예약 손님만 받습니다. 단, 평일 오후 3시 전에는 예약 없이도 됩니다.`,
  cafe: `# 영업 시간
매일 오전 8시부터 밤 10시까지 엽니다. 설날과 추석 당일은 쉽니다.

# 단체 주문
음료 20잔 이상 단체 주문은 하루 전까지 전화로 받습니다.`,
  gym: `# 이용 요금
1개월 7만 원, 3개월 18만 원, 6개월 30만 원입니다. 가입비는 없습니다.

# 운영 시간
평일 오전 6시부터 밤 11시, 주말은 오전 9시부터 오후 6시까지입니다.`,
  pension: `# 입실과 퇴실
입실은 오후 3시, 퇴실은 오전 11시입니다.

# 바비큐
바비큐는 숯과 그릴 포함 3만 원이며 밤 9시까지 이용할 수 있습니다.`,
  vet: `진료 시간은 평일 오전 9시부터 오후 7시까지입니다. 일요일은 휴진입니다. 예방접종은 예약 없이 받을 수 있습니다.`,
  laundry: `운영 시간은 평일 오전 8시부터 오후 9시까지입니다.
와이셔츠 한 벌 2천 원, 정장 한 벌 1만 2천 원입니다.
이불 세탁은 3일 걸립니다. 다만 극세사 이불은 받지 않습니다.`,
};

/** 채점(b9 와 같음): ok · miss(있는데 못 찾음) · wrong(없는데 답함, 엉뚱한 값) */
function grade(r, want, not = []) {
  if (want === null) return r.found ? 'wrong' : 'ok';
  if (!r.found) return 'miss';
  if (!want.every((w) => r.answer.includes(w))) return 'wrong';
  if (not.some((w) => r.answer.includes(w))) return 'wrong';
  return 'ok';
}

const DEPS = ['ingest', 'knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv'];
const load = () => importLib('tryAnswer', DEPS);

const NEW = {
  bakery: `매일 오전 7시에 문을 열고 밤 9시에 닫습니다.
월요일은 쉽니다.
식빵은 오전 11시에 나옵니다.
케이크 예약은 사흘 전까지 받습니다.`,
  nail: `# 영업 안내
평일 오전 11시부터 오후 8시, 토요일은 오후 5시까지 합니다.

# 가격
젤네일 기본 4만 원, 제거는 1만 원입니다.

# 예약
예약은 전화로만 받습니다.`,
  // 시각이 적혀 있지 않은 안내문
  book: `중고책 매입은 1권에 500원부터입니다.
택배 매입도 받습니다.`,
};

export const CASES = [
  ['bakery', '몇 시에 문 열어요', ['오전 7시']],
  ['bakery', '몇 시에 닫아요', ['밤 9시']],
  ['bakery', '언제 문 열어요', ['오전 7시']],
  ['bakery', '식빵 몇 시에 나와요', ['오전 11시'], ['케이크']],
  ['bakery', '케이크 몇 시까지 예약해요', ['사흘 전']],
  ['bakery', '일요일 몇 시에 열어요', null],
  ['bakery', '택배 언제 와요', null],
  ['nail', '몇 시에 문 열어요', ['오전 11시']],
  ['nail', '토요일 몇 시까지 해요', ['오후 5시']],
  ['nail', '언제 문 닫아요', ['오후 8시']],
  ['nail', '젤네일 몇 시간 걸려요', null],
  ['nail', '예약 몇 시까지 받아요', null],
  ['nail', '몇 시간 전에 예약해야 해요', null],
  ['book', '몇 시에 문 열어요', null],
  ['book', '언제 문 열어요', null],
  ['cafe', '몇 시에 문 열어요', ['오전 8시']],
  ['salon', '몇 시에 문 닫아요', ['20시'], ['주차']],
  ['pension', '몇 시에 입실해요', ['오후 3시']],
  ['vet', '몇 시에 문 열어요', ['오전 9시']],
  ['gym', '토요일 몇 시에 열어요', null],
  ['laundry', '몇 시까지 해요', ['오후 9시']],
];

test('B13: 「몇 시에 문 열어요」, 「언제 문 닫아요」 — 시각이 있으면 그 줄로, 없으면 못 찾음(지어낸 값 0건)', async () => {
  const m = await load();
  const docs = { ...OLD, ...NEW };
  const tally = { ok: 0, miss: 0, wrong: 0 };
  const bad = [];
  for (const [doc, q, want, not] of CASES) {
    const r = m.tryAnswer(docs[doc], q);
    const g = grade(r, want, not);
    tally[g] += 1;
    if (g !== 'ok') bad.push(`${g} ${doc}: ${q} => ${r.found ? r.answer.replace(/\n/g, ' / ') : '(못 찾음)'}`);
  }
  console.log(`B13 결과: 맞음 ${tally.ok}, 못 찾음 ${tally.miss}, 틀림 ${tally.wrong} / ${CASES.length}`);
  for (const b of bad) console.log('  ' + b);
  assert.equal(tally.wrong, 0, bad.join('\n'));
  assert.ok(tally.ok >= CASES.length - 2, `맞음 ${tally.ok}`);
});

// 고친 뒤 처음 쓴 질문 10개(고칠 때 보지 않음, 사람 검수 전). 처음 잼: 9/10, 「몇 시간 걸려요」에 영업시간 줄로 답함
// (B13 전부터 있던 것 — 「몇 시간」을 시각과 같이 봄)을 고친 뒤 10/10.
const FLORIST = `영업은 오전 10시부터 저녁 7시까지입니다.
꽃다발은 2만 원부터 있습니다.
당일 배달은 오후 2시 주문까지 됩니다.`;
const UNSEEN = [
  ['몇 시에 열어요', ['오전 10시']],
  ['몇 시까지 영업해요', ['저녁 7시']],
  ['배달 몇 시까지 주문해야 해요', ['오후 2시']],
  ['언제 문 닫아요', ['저녁 7시']],
  ['꽃다발 몇 시에 받을 수 있어요', null],
  ['일요일에 몇 시에 열어요', null],
  ['화환 배달 몇 시까지 돼요', null],
  ['꽃다발 가격', ['2만 원']],
  ['언제 배달 와요', ['당일 배달']],
  ['몇 시간 걸려요', null],
];

test('B13: 고친 뒤 처음 쓴 질문 10개(꽃집) — 지어낸 값 0건', async () => {
  const m = await load();
  const bad = UNSEEN.filter(([q, want]) => grade(m.tryAnswer(FLORIST, q), want) !== 'ok').map(([q]) => q);
  assert.deepEqual(bad, []);
});

test('B13: 「몇 시간」은 「2시간」, 「30분」처럼 길이가 적힌 대목에만 맞는다', async () => {
  const m = await load();
  const r = m.tryAnswer('주차는 2시간 무료입니다.\n영업은 오전 10시부터입니다.', '주차 몇 시간 무료예요');
  assert.ok(r.found && r.answer.includes('2시간'), JSON.stringify(r));
  const c = m.tryAnswer('영업은 오전 10시부터입니다.\n컷은 30분 걸립니다.', '컷 몇 시간 걸려요');
  assert.ok(c.found && c.answer.includes('30분'), JSON.stringify(c));
  assert.equal(m.tryAnswer(OLD.salon, '몇 시간 걸려요').found, false, '영업시간 줄로 답하지 않는다');
});

test('B13: 「몇 시간」은 시각 질문으로 바꾸지 않고, 「택배 언제 와요」는 종전대로 배송 줄로 답한다', async () => {
  const m = await load();
  const t = await importLib('trySamples', []);
  const shop = t.TRY_SAMPLES[2];
  const r = m.tryAnswer(shop.text, '택배 언제 와요');
  assert.ok(r.found && r.answer.includes('2일에서 3일'), JSON.stringify(r));
  assert.equal(m.tryAnswer(NEW.nail, '젤네일 몇 시간 걸려요').found, false);
});
