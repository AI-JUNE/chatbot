// B32 — 최대 답변 길이를 80자로 두면 「단, 포장을 뜯은 상품은 환불되지 않습니다」가, 100자로 두어도
// 「금요일과 토요일은 40,000원이 추가됩니다」가 표시 없이 빠지던 것.
// 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const lib = () => importLib('botSettings', ['storage', 'normalize', 'prose', 'text']);
const REFUND = '구매 후 7일 안에 환불을 신청하시면 결제하신 카드로 전액 돌려드립니다. 처리에는 영업일로 3일에서 5일이 걸립니다. 단, 포장을 뜯은 상품과 주문 제작 상품은 환불되지 않습니다.';
const ROOM = '평일 1박 요금은 90,000원이고 기준 인원은 2명이며 조식이 들어 있습니다. 체크인은 오후 3시이고 체크아웃은 오전 11시입니다. 금요일과 토요일은 1박에 40,000원이 추가됩니다.';

test('B32: 줄여도 예외와 추가 요금 문장은 남는다', async () => {
  const m = await lib();
  for (const max of [80, 100]) {
    const a = m.shortenAtSentence(REFUND, max);
    assert.match(a, /단, 포장을 뜯은 상품/, `${max}자 환불: ${a}`);
    assert.match(a, /^구매 후 7일 안에/, '첫 문장이 빠졌다');
    const b = m.shortenAtSentence(ROOM, max);
    assert.match(b, /40,000원이 추가/, `${max}자 요금: ${b}`);
    assert.match(b, /90,000원/);
    assert.ok(b.length < ROOM.length, '줄이지 않았다');
  }
  // 「다만」, 「제외」, 「불가」도 남긴다.
  const c = m.shortenAtSentence('객실은 넓고 깨끗합니다. 바다가 보이는 방도 있습니다. 전망 좋은 테라스가 있습니다. 다만 반려동물 동반은 불가합니다.', 30);
  assert.match(c, /다만 반려동물 동반은 불가합니다/, c);
});

test('B32: 예외와 금액이 없는 긴 답, 설정을 끈 답, 문장 중간 자르기는 그대로', async () => {
  const m = await lib();
  assert.equal(m.shortenAtSentence(REFUND, 0), REFUND);
  assert.equal(m.shortenAtSentence('첫 문장입니다. 둘째 문장입니다. 셋째 문장입니다.', 20), '첫 문장입니다. 둘째 문장입니다.');
  assert.equal(m.shortenAtSentence('끊을 곳이 없는 아주 긴 한 문장이라서 그대로 둔다', 10), '끊을 곳이 없는 아주 긴 한 문장이라서 그대로 둔다');
  // 줄바꿈으로 나뉜 글은 줄바꿈을 지킨다.
  const lines = '주차는 건물 뒤에 있습니다.\n세차장도 있습니다.\n단, 대형차는 주차할 수 없습니다.';
  assert.equal(m.shortenAtSentence(lines, 25), '주차는 건물 뒤에 있습니다.\n단, 대형차는 주차할 수 없습니다.');
});
