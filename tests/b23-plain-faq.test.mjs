// B23(12-29 작업자가 더함) — 「Q.」 표시 없이 물음표로 끝나는 질문 줄 다음에 답을 적은 FAQ 를 체험에 붙이면 답이 아니라
// 질문 줄(「주차 되나요?」)로 답하던 것. 처음 온 손님이 가장 흔히 가진 FAQ 꼴이다. 고치기 전 9문항 중 7개가 질문 줄로 답함.
// 질문과 기대값은 결과를 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const DEPS = ['knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv'];
const tryLib = () => importLib('tryAnswer', ['ingest', ...DEPS]);

const QMARK = '주차 되나요?\n건물 지하에 2시간 무료입니다.\n포장 되나요?\n모든 메뉴 포장됩니다.\n예약 받나요?\n10명 이상만 받습니다.';
const NUM = '1. 주차 되나요?\n건물 지하에 2시간 무료입니다.\n2. 포장 되나요?\n모든 메뉴 포장됩니다.';
const ONE = '주차 되나요? 건물 지하에 2시간 무료입니다.\n포장 되나요? 모든 메뉴 포장됩니다.';
const MIX = '영업시간 10시~20시\n주차 되나요?\n건물 뒤 2대 가능합니다.\n카드 되나요?\n모든 카드 됩니다.';
const MULTI = '예약 취소 되나요?\n하루 전까지 됩니다.\n당일 취소는 예약금이 환불되지 않습니다.\n주차 되나요?\n2대 됩니다.';
const NOANS = '주차 되나요?\n포장 되나요?\n모든 메뉴 포장됩니다.';
const FULLW = '반려동물 동반 가능한가요？\n소형견만 됩니다.\n와이파이 되나요？\n비밀번호는 영수증에 있습니다.';

// [안내문, 질문, 답에 들어야 할 글(null 이면 못 찾음)]
const CASES = [
  [QMARK, '주차 되나요', '지하'], [QMARK, '포장 되나요', '모든 메뉴'], [QMARK, '예약 되나요', '10명'], [QMARK, '와이파이 있나요', null],
  [NUM, '주차 되나요', '지하'], [NUM, '포장 되나요', '모든 메뉴'],
  [ONE, '주차 되나요', '지하'], [ONE, '포장 되나요', '모든 메뉴'],
  // 고칠 때 보지 않은 것
  [MIX, '몇 시에 열어요', '10시'], [MIX, '주차 되나요', '건물 뒤'], [MIX, '배달 되나요', null],
  [MULTI, '예약 취소 되나요', '당일 취소'], [MULTI, '주차 되나요', '2대'],
  [NOANS, '주차 되나요', null], [NOANS, '포장 되나요', '모든 메뉴'],
  [FULLW, '강아지 데려가도 되나요', '소형견'], [FULLW, '와이파이 되나요', '영수증'],
];

test('B23: 표시 없는 물음표 질문 FAQ — 답 줄로 답하고 질문 줄로 답하지 않음, 없는 것은 못 찾음', async () => {
  const { tryAnswer } = await tryLib();
  const wrong = [];
  for (const [doc, q, want] of CASES) {
    const r = tryAnswer(doc, q);
    if (want === null) { if (r.found) wrong.push(`「${q}」 못 찾음이어야 함: ${r.answer}`); continue; }
    if (!r.found) { wrong.push(`「${q}」 못 찾음`); continue; }
    if (!r.answer.includes(want)) wrong.push(`「${q}」 에 「${want}」 없음: ${r.answer}`);
    if (/[?？]/.test(r.answer)) wrong.push(`「${q}」 답에 질문 글: ${r.answer}`);
  }
  assert.deepEqual(wrong, []);
  // 안내문에 없는 낱말(「결제」)이 든 질문은 지금처럼 못 찾음(B9 규칙, 지어내지 않음)
  assert.equal(tryAnswer(MIX, '카드 결제 되나요').found, false);
});

test('B23: 물음표 질문이 없는 글, 주소 안의 물음표, 답 없는 물음표 줄 하나는 종전 그대로', async () => {
  const { tryAnswer } = await tryLib();
  assert.equal(tryAnswer('영업시간 10시부터 20시\n커트 2만 원\n주차 건물 뒤 2대', '주차 되나요').answer, '주차 건물 뒤 2대');
  const url = tryAnswer('예약은 https://example.com/book?shop=1 에서 받습니다.\n주차 건물 뒤 2대', '예약 어디서 해요');
  assert.match(url.answer ?? '', /example\.com/);
  // 맨 끝의 답 없는 물음표 줄은 쌍이 아니다 — 글은 그대로 남는다
  assert.equal(tryAnswer('주차 건물 뒤 2대\n더 궁금하신가요?', '주차 되나요').answer, '주차 건물 뒤 2대');
});

test('B23: 자료 가져오기도 같은 읽기 — 물음표 질문마다 자료 한 건, 대표 질문은 그 질문', async () => {
  const { ingestDocument } = await importLib('ingest', DEPS);
  const c = ingestDocument(QMARK, { title: 'FAQ', category: '문서', maxChars: 500 }).candidates;
  assert.deepEqual(c.map((k) => [k.question, k.answer]), [
    ['주차 되나요?', '건물 지하에 2시간 무료입니다.'],
    ['포장 되나요?', '모든 메뉴 포장됩니다.'],
    ['예약 받나요?', '10명 이상만 받습니다.'],
  ]);
  // 물음표 질문이 하나뿐인 글은 행으로 바꾸지 않는다(B22 와 같은 기준)
  const single = ingestDocument('주차 되나요?\n건물 뒤 2대 됩니다.', { title: 'FAQ', category: '문서', maxChars: 500 }).candidates;
  assert.equal(single.length, 1);
  assert.match(single[0].answer, /건물 뒤 2대/);
});
