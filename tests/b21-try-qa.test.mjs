// B21 — 첫 화면 체험에 「Q. / A.」 꼴의 질문 답변 글을 붙이면 답 줄이 아니라 질문 줄(「주차 되나요?」)로 답하던 것.
// 질문과 기대값은 결과를 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const DEPS = ['ingest', 'knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv'];
const load = () => importLib('tryAnswer', DEPS);

const DOCS = {
  dot: `Q. 주차 되나요?
A. 건물 지하에 2시간 무료로 주차하실 수 있습니다.
Q. 반려견 동반 되나요?
A. 소형견만 이동장에 넣어 오시면 됩니다.
그 외 대형견은 테라스석만 가능합니다.
Q. 단체 예약 받나요?`,
  colon: `Q: 영업시간이 어떻게 되나요?
A: 오전 10시부터 오후 9시까지입니다.
Q: 카드 결제 되나요?
A: 모든 카드 결제가 됩니다.`,
  korean: `질문: 환불 되나요?
답변: 구매 후 7일 안에 영수증을 가져오시면 환불됩니다.

질문: 배송은 얼마나 걸려요?
답변: 주문 다음 날 출발해 보통 2~3일 걸립니다.`,
  paren: `문) 주차 가능한가요?
답) 건물 뒤 공영주차장을 이용해 주세요.
문) 예약해야 하나요?
답) 주말은 예약하셔야 합니다.`,
  inline: `카페 고원 자주 묻는 질문
Q. 콘센트 있나요? A. 창가 자리마다 콘센트가 있습니다.`,
  heading: `# 자주 묻는 질문
Q. 주차 되나요?
A. 2시간 무료입니다.

# 오시는 길
강남역 3번 출구에서 5분입니다.`,
  numbered: `Q1. 주차 되나요?
A1. 매장 앞 2대까지 됩니다.
Q2. 포장 되나요?
A2. 모든 메뉴를 포장해 드립니다.`,
};

// [안내문, 질문, 답에 들어야 할 글들(null 이면 못 찾음)]
export const CASES = [
  ['dot', '주차 되나요', ['지하']],
  ['dot', '강아지 데려가도 되나요', ['소형견', '테라스']],
  ['dot', '단체 예약 되나요', null],
  ['dot', '와이파이 있나요', null],
  ['colon', '몇 시에 열어요', ['오전 10시']],
  ['colon', '카드 되나요', ['모든 카드']],
  ['korean', '반품 되나요', ['7일']],
  ['korean', '배송 얼마나 걸려요', ['2~3일']],
  ['paren', '주차 되나요', ['공영주차장']],
  ['paren', '예약 필요해요', ['주말']],
  ['inline', '콘센트 있나요', ['창가']],
  ['heading', '주차 되나요', ['2시간 무료']],
  ['heading', '오시는 길', ['강남역']],
  ['numbered', '주차 되나요', ['2대']],
  ['numbered', '포장 되나요', ['모든 메뉴']],
];

const QUESTION_LINE = /^\s*([Qq]\s*\d*\s*[.:)]|질문\s*[:)]|문\s*[).:])/m;
const ANSWER_MARK = /^\s*([Aa]\s*\d*\s*[.:)]|답변\s*[:)]|답\s*[).:])/;

test('B21: Q./A., Q:/A:, 질문:/답변:, 문)/답) 꼴에서 답 줄로 답하고 질문 줄만 돌려주지 않음', async () => {
  const { tryAnswer } = await load();
  const wrong = [];
  for (const [doc, q, want] of CASES) {
    const r = tryAnswer(DOCS[doc], q);
    if (want === null) {
      if (r.found) wrong.push(`${doc} 「${q}」 못 찾음이어야 함: ${r.answer}`);
      continue;
    }
    if (!r.found) { wrong.push(`${doc} 「${q}」 못 찾음`); continue; }
    for (const w of want) if (!r.answer.includes(w)) wrong.push(`${doc} 「${q}」 에 「${w}」 없음: ${r.answer}`);
    if (QUESTION_LINE.test(r.answer)) wrong.push(`${doc} 「${q}」 답에 질문 줄: ${r.answer}`);
    if (ANSWER_MARK.test(r.answer)) wrong.push(`${doc} 「${q}」 답 표시가 그대로: ${r.answer}`);
    if (/되나요\?|있나요\?|하나요\?|가능한가요\?/.test(r.answer)) wrong.push(`${doc} 「${q}」 답에 질문 글: ${r.answer}`);
  }
  assert.deepEqual(wrong, []);
});

test('B21: 재현 — 「Q. 주차 되나요?」 다음 「A. …」 이면 답 줄 그대로', async () => {
  const { tryAnswer } = await load();
  const r = tryAnswer('Q. 주차 되나요?\nA. 건물 지하에 2시간 무료로 주차하실 수 있습니다.', '주차 되나요');
  assert.equal(r.found, true);
  assert.equal(r.answer, '건물 지하에 2시간 무료로 주차하실 수 있습니다.');
});

test('B21: 여러 줄 답은 다음 질문 앞까지 한 덩이, 답 없는 질문만 있으면 못 찾음', async () => {
  const { tryAnswer } = await load();
  const r = tryAnswer(DOCS.dot, '반려견 동반 되나요');
  assert.equal(r.found, true);
  assert.equal(r.answer, '소형견만 이동장에 넣어 오시면 됩니다.\n그 외 대형견은 테라스석만 가능합니다.');
  assert.deepEqual(tryAnswer('Q. 주차 되나요?\nQ. 포장 되나요?', '주차 되나요'), { found: false });
  assert.deepEqual(tryAnswer('Q. 주차 되나요?\nA.', '주차 되나요'), { found: false });
});

// 고칠 때 보지 않은 경계 문장(결과 보기 전에 적음, 사람 검수 전)
const EDGE = [
  ['Q. 주차 되나요?\nA. 네, 가능합니다.\nQ. 주차비는 얼마예요?\nA. 1시간 3,000원입니다.', '주차비 얼마예요', ['3,000원']],
  ['Q. 주차 되나요?\nA. 네, 가능합니다.\nQ. 주차비는 얼마예요?\nA. 1시간 3,000원입니다.', '주차 되나요', ['가능합니다']],
  ['영업시간 10시부터 20시\nQ. 포장 되나요?\nA. 모든 메뉴 됩니다.', '몇 시에 열어요', ['10시']],
  ['영업시간 10시부터 20시\nQ. 포장 되나요?\nA. 모든 메뉴 됩니다.', '포장 되나요', ['모든 메뉴']],
  ['Q. 예약 취소 되나요?\n\nA. 하루 전까지 취소할 수 있습니다.\n\nQ. 노쇼는 어떻게 되나요?\n\nA. 예약금이 환불되지 않습니다.', '예약 취소 되나요', ['하루 전']],
  ['q. 수리 되나요?\na. A/S 센터에서 수리합니다.', '수리 되나요', ['A/S 센터']],
  ['질문 1: 환불 되나요?\n답변 1: 7일 안에 됩니다.', '환불 되나요', ['7일']],
  ['Q. 주차 되나요?\nA. 2대 됩니다.', '와이파이 비밀번호', null],
];

test('B21: 고칠 때 보지 않은 경계 문장 — 질문 줄로 답하지 않고 지어낸 값 0건', async () => {
  const { tryAnswer } = await load();
  const wrong = [];
  for (const [doc, q, want] of EDGE) {
    const r = tryAnswer(doc, q);
    if (want === null) { if (r.found) wrong.push(`「${q}」 못 찾음이어야 함: ${r.answer}`); continue; }
    if (!r.found) { wrong.push(`「${q}」 못 찾음`); continue; }
    for (const w of want) if (!r.answer.includes(w)) wrong.push(`「${q}」 에 「${w}」 없음: ${r.answer}`);
    if (QUESTION_LINE.test(r.answer) || ANSWER_MARK.test(r.answer)) wrong.push(`「${q}」 표시가 그대로: ${r.answer}`);
  }
  assert.deepEqual(wrong, []);
});

test('B21: Q/A 표시가 없는 안내문은 그대로(물은 줄만)', async () => {
  const { tryAnswer } = await load();
  const r = tryAnswer('영업시간 10시부터 20시\n커트 2만 원\n주차 건물 뒤 2대', '주차 되나요');
  assert.equal(r.found, true);
  assert.equal(r.answer, '주차 건물 뒤 2대');
  // 「문의:」, 「답례품」처럼 「문」·「답」으로 시작하는 말은 표시가 아니다.
  const s = tryAnswer('문의: 02-123-4567\n답례품은 1만 원부터 있습니다.', '답례품 가격');
  assert.equal(s.found, true);
  assert.equal(s.answer, '답례품은 1만 원부터 있습니다.');
});
