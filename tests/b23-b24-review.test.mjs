// B23·B24 다시 봄(12-29) — 경계 입력의 기대값은 결과를 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
// 고치기 전 재현: 홍보 글의 「머리 손질이 고민이신가요?」를 표시 없는 질문으로 읽어 그 아래 영업시간·주차 줄까지 답 한 덩이가 되어
// 「주차 되나요」, 「몇 시에 열어요」에 세 줄이 함께 나감. 콘솔 가져오기도 「염색이 걱정되시나요?」 자료의 답에 영업시간·주차가 붙음.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const DEPS = ['knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv'];
const PROMO = '고원 미용실에 오신 것을 환영합니다.\n머리 손질이 고민이신가요?\n전문 디자이너가 상담해 드립니다.\n영업시간 10시~20시\n주차 건물 뒤 2대';

// [안내문, 질문, 들어야 할 글, 들면 안 되는 글]
const CASES = [
  [PROMO, '주차 되나요', '건물 뒤', '영업시간'],
  [PROMO, '몇 시에 열어요', '10시', '주차'],
  ['주차 되나요?\n건물 뒤 2대입니다.\n포장 되나요?\n됩니다.\n\n영업시간 10시~20시', '몇 시에 열어요', '10시', '됩니다'],
  ['Q. 카드 되나요?\nA. 네? 물론입니다. 모든 카드 됩니다.\nQ. 포장 되나요?\nA. 됩니다.', '카드 되나요', '모든 카드', null],
  ['[주차]\n위치:\n건물 뒤 2대\n[예약]\n전화로만', '주차 되나요', '건물 뒤', '전화로만'],
  ['[영업 안내]\n평일 10시~20시\n주차 건물 뒤 2대', '주차 되나요', '주차 건물 뒤', '10시'],
  ['고원 카페 안내\n[주차]\n건물 뒤 2대', '주차 되나요', '건물 뒤', null],
  ['★ 이번 달 할인 행사\n커트 20% 할인\n★ 주차\n건물 뒤 2대', '할인 행사 있나요', '20%', '건물 뒤'],
];

test('B23·B24 다시 봄: 홍보 글의 물음 줄이 아래 줄을 가져가지 않고, 괄호·기호 제목 경계도 제 줄로 답함', async () => {
  const { tryAnswer } = await importLib('tryAnswer', ['ingest', ...DEPS]);
  const wrong = [];
  for (const [doc, q, want, not] of CASES) {
    const r = tryAnswer(doc, q);
    const got = r.found ? r.answer : '';
    if (!got.includes(want) || (not && got.includes(not))) wrong.push(`「${q}」 → ${got || '못 찾음'}`);
  }
  assert.deepEqual(wrong, []);
  // 질문 줄에 맞으면 표시 없는 쌍의 답(여러 줄)은 그대로
  const multi = '예약 취소 되나요?\n하루 전까지 됩니다.\n당일 취소는 예약금이 환불되지 않습니다.\n주차 되나요?\n2대 됩니다.';
  assert.equal(tryAnswer(multi, '예약 취소 되나요').answer, '하루 전까지 됩니다.\n당일 취소는 예약금이 환불되지 않습니다.');
});

test('B23 다시 봄: 콘솔 가져오기는 답이 두 줄을 넘는 표시 없는 쌍이 있으면 FAQ 로 보지 않음(B23 전과 같음)', async () => {
  const { ingestDocument } = await importLib('ingest', DEPS);
  const one = (doc) => ingestDocument(doc, { title: '안내', category: '문서', maxChars: 500 }).candidates;
  const promo = one('머리 손질이 고민이신가요?\n전문 디자이너가 상담해 드립니다.\n\n염색이 걱정되시나요?\n두피에 순한 약을 씁니다.\n영업시간 10시~20시\n주차 건물 뒤 2대');
  assert.equal(promo.some((c) => c.question === '염색이 걱정되시나요?'), false);
  assert.ok(promo.some((c) => c.answer.includes('주차 건물 뒤 2대')));
  // 짧은 답의 물음표 FAQ 는 B23 대로 쌍마다 한 건
  assert.equal(one('주차 되나요?\n건물 뒤 2대입니다.\n포장 되나요?\n됩니다.').length, 2);
});
