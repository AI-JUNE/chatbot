// B32 다시 봄 — 경계 6개를 결과 보기 전에 적어 잼(작업자가 붙인 정답이며 사람 검수 전). 고치기 전 1/6.
// 틀린 것: 「하단 버튼」, 「판단 기준」, 「간단 문의」의 「단」을 예외로 읽어 줄이지 않음,
// 「흡연할 수 없습니다」, 「배송이 제한됩니다」, 「환불해 드리지 않습니다」를 보통 문장으로 보고 뺌.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const lib = () => importLib('botSettings', ['storage', 'normalize', 'prose', 'text']);

test('B32 다시 봄: 낱말 안의 「단」은 예외 문장이 아니다', async () => {
  const m = await lib();
  assert.equal(m.shortenAtSentence('설정은 콘솔에서 바꿉니다. 화면 하단 버튼을 누르면 저장됩니다. 상단 메뉴에서 기록을 봅니다.', 20), '설정은 콘솔에서 바꿉니다.');
  assert.equal(m.shortenAtSentence('판단 기준은 약관입니다. 식단 구성은 매주 바뀝니다. 간단 문의는 채팅으로 주세요.', 15), '판단 기준은 약관입니다.');
  assert.equal(m.shortenAtSentence('회원 등급은 세 가지입니다. 등급은 매달 바뀝니다. 우수 회원은 무료 배송입니다.', 15), '회원 등급은 세 가지입니다.');
  // 문장 처음의 「단,」은 그대로 남긴다.
  assert.match(m.shortenAtSentence('주차는 건물 뒤입니다. 세차장도 있습니다. 단 대형차는 들어올 수 없습니다.', 15), /단 대형차/);
});

test('B32 다시 봄: 할 수 없음·제한·하지 않음 문장은 줄여도 남는다', async () => {
  const m = await lib();
  assert.equal(m.shortenAtSentence('체크인은 오후 3시입니다. 수영장은 여름에만 엽니다. 바비큐장도 있습니다. 객실 안에서는 흡연할 수 없습니다.', 30), '체크인은 오후 3시입니다. 객실 안에서는 흡연할 수 없습니다.');
  assert.equal(m.shortenAtSentence('배송은 다음 날 출발합니다. 포장은 꼼꼼히 합니다. 제주와 도서 지역은 배송이 제한됩니다.', 20), '배송은 다음 날 출발합니다. 제주와 도서 지역은 배송이 제한됩니다.');
  assert.equal(m.shortenAtSentence('예약은 전화로 받습니다. 주말 예약은 빨리 마감됩니다. 당일 취소 시 환불해 드리지 않습니다.', 20), '예약은 전화로 받습니다. 당일 취소 시 환불해 드리지 않습니다.');
});
