// B21·B22 다시 봄(12-29) — 처음 보는 눈으로 경계 입력을 넣어 본 것. 기대값은 결과를 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
// 고치기 전 재현: 엑셀·CSV 질문 답변 표에 「번호」·「분류」 열이 있으면 「번호: 1」만으로 자료 한 건이 생기고 다음 행의 「번호: 2」가
// 앞 행 답에 붙음, 「비고」 열이 답에 붙음, 마지막 답 뒤 빈 줄 다음 꼬리 글이 마지막 답에 붙음, 「Q. 비타민 A. 들어 있나요?」의
// 질문이 「비타민」이 됨. 체험(tryAnswer)도 같은 읽기를 써서 같은 결함이 있었다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const DEPS = ['knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv'];
const ingestLib = () => importLib('ingest', DEPS);
const tryLib = () => importLib('tryAnswer', ['ingest', ...DEPS]);
const pairs = async (doc) => {
  const { ingestDocument } = await ingestLib();
  return ingestDocument(doc, { title: 'FAQ', category: '문서', maxChars: 500 }).candidates.map((c) => [c.question, c.answer]);
};

const NUMBERED = '번호: 1\n질문: 주차 되나요\n답변: 건물 뒤 2대\n\n번호: 2\n질문: 카드 되나요\n답변: 모든 카드 됩니다';
const CATEGORY = '분류: 시설\n질문: 주차 되나요\n답변: 건물 뒤 2대\n\n분류: 결제\n질문: 카드 되나요\n답변: 모든 카드 됩니다';
const NOTE = '질문: 주차 되나요\n답변: 2대\n비고: 주말 제외\n\n질문: 포장 되나요\n답변: 됩니다\n비고: 없음';
const FOOTER = 'Q. 주차 되나요?\nA. 2대 됩니다.\nQ. 포장 되나요?\nA. 됩니다.\n\n그 밖의 문의는 02-123-4567 로 전화 주세요.';
const VITAMIN = 'Q. 비타민 A. 들어 있나요?\nA. 네, 하루 권장량이 들어 있습니다.\nQ. 포장 되나요?\nA. 됩니다.';

test('B22 다시 봄: 엑셀 질문 답변 표의 번호·분류·비고 열이 자료나 답에 섞이지 않는다', async () => {
  const want = [['주차 되나요', '건물 뒤 2대'], ['카드 되나요', '모든 카드 됩니다']];
  assert.deepEqual(await pairs(NUMBERED), want);
  assert.deepEqual(await pairs(CATEGORY), want);
  assert.deepEqual(await pairs(NOTE), [['주차 되나요', '2대'], ['포장 되나요', '됩니다']]);
});

test('B22 다시 봄: 마지막 답 뒤 빈 줄 다음 꼬리 글은 따로 남고 답에 붙지 않는다, 질문 안의 「A.」', async () => {
  const f = await pairs(FOOTER);
  assert.deepEqual(f.slice(0, 2), [['주차 되나요?', '2대 됩니다.'], ['포장 되나요?', '됩니다.']]);
  assert.equal(f.length, 3);
  assert.match(f[2][1], /02-123-4567/);
  assert.deepEqual(await pairs(VITAMIN), [['비타민 A. 들어 있나요?', '네, 하루 권장량이 들어 있습니다.'], ['포장 되나요?', '됩니다.']]);
  // 답 뒤 빈 줄 다음에 적은 목록, 다음 답 표시 줄은 종전처럼 답에 이어진다
  const list = await pairs('Q. 운영 시간은요?\nA. 아래와 같습니다.\n\n- 평일 10시~20시\n- 주말 11시~18시\nQ. 포장 되나요?\nA. 됩니다.');
  assert.match(list[0][1], /아래와 같습니다.*평일 10시.*주말 11시/);
  assert.equal(list.length, 2);
  // 같은 줄에 이어 적은 답, 질문과 답 사이 빈 줄은 그대로
  assert.deepEqual(await pairs('Q. 콘센트 있나요? A. 창가에 있습니다.\nQ. 주차 가능 A. 2대'), [['콘센트 있나요?', '창가에 있습니다.'], ['주차 가능', '2대']]);
  assert.deepEqual(await pairs('Q. 취소 되나요?\n\nA. 하루 전까지 됩니다.\n\nQ. 노쇼는요?\n\nA. 예약금이 환불되지 않습니다.'), [['취소 되나요?', '하루 전까지 됩니다.'], ['노쇼는요?', '예약금이 환불되지 않습니다.']]);
});

test('B21 다시 봄: 체험도 같은 읽기 — 번호 열, 꼬리 글, 질문 안의 「A.」', async () => {
  const { tryAnswer } = await tryLib();
  assert.equal(tryAnswer(NUMBERED, '주차 되나요').answer, '건물 뒤 2대');
  assert.equal(tryAnswer(CATEGORY, '카드 되나요').answer, '모든 카드 됩니다');
  assert.equal(tryAnswer(NOTE, '포장 되나요').answer, '됩니다');
  assert.equal(tryAnswer(FOOTER, '포장 되나요').answer, '됩니다.');
  assert.match(tryAnswer(FOOTER, '그 밖의 문의 전화').answer ?? '', /02-123-4567/);
  assert.equal(tryAnswer(VITAMIN, '비타민 들어 있나요').answer, '네, 하루 권장량이 들어 있습니다.');
  // 행에 없는 질문은 못 찾음
  assert.deepEqual(tryAnswer(NUMBERED, '와이파이 비밀번호'), { found: false });
});
