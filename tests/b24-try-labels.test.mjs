// B24(12-29 작업자가 더함) — 체험에 「[주차 안내]」, 「■ 주차」, 「▶ 오시는 길」처럼 괄호나 기호로 제목을 단 안내문을 붙이면
// 제목 줄만(「[주차 안내]」) 답으로 나가던 것. 고치기 전 13문항 중 6개 틀림(「전화번호 알려주세요」는 「전화:」 줄을 못 찾음).
// 질문과 기대값은 결과를 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const load = () => importLib('tryAnswer', ['ingest', 'knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv']);

const BR = '[영업시간]\n평일 10시~20시\n[주차 안내]\n건물 뒤 2대 무료\n[가격]\n커트 2만 원\n염색 5만 원';
const SQ = '■ 영업시간\n평일 10시~20시\n■ 주차\n건물 뒤 2대 무료\n■ 휴무\n매주 월요일';
const TRI = '▶ 오시는 길\n강남역 3번 출구 5분\n▶ 주차\n건물 뒤 2대';
const COLON = '영업시간: 평일 10시~20시\n주차: 건물 뒤 2대\n휴무: 매주 월요일\n전화: 02-123-4567';
const LIST = '● 주차 가능\n● 포장 가능\n● 반려견 동반 가능';
const PRICE = '● 커트 2만 원\n● 염색 5만 원';
const MULTI = '[주차 안내]\n건물 뒤 2대 무료\n주말은 1시간 2천 원\n[예약]\n전화로만 받습니다';
const ANGLE = '<오시는 길>\n강남역 3번 출구에서 5분\n<연락처>\n010-1234-5678';
const SENT = '■ 모든 메뉴는 포장됩니다.\n주차는 건물 뒤 2대';

// [안내문, 질문, 답에 들어야 할 글(null 이면 못 찾음)]
const CASES = [
  [BR, '주차 되나요', '건물 뒤'], [BR, '몇 시에 열어요', '10시'], [BR, '염색 얼마예요', '5만'], [BR, '커트 가격', '2만'], [BR, '배달 되나요', null],
  [SQ, '주차 되나요', '건물 뒤'], [SQ, '언제 쉬어요', '월요일'],
  [TRI, '오시는 길 알려주세요', '강남역'], [TRI, '주차 되나요', '2대'],
  [COLON, '주차 되나요', '건물 뒤'], [COLON, '전화번호 알려주세요', '02-123'], [COLON, '언제 쉬어요', '월요일'], [COLON, '몇 시에 열어요', '10시'],
  // 고칠 때 보지 않은 것
  [LIST, '포장 되나요', '포장 가능'], [LIST, '배달 되나요', null],
  [PRICE, '염색 얼마예요', '5만'],
  [MULTI, '주차 되나요', '주말'], [MULTI, '예약 어떻게 해요', '전화로만'], [MULTI, '와이파이 있나요', null],
  [ANGLE, '오시는 길', '강남역'], [ANGLE, '전화번호 알려주세요', '010'],
  [SENT, '포장 되나요', '포장됩니다'], [SENT, '주차 되나요', '건물 뒤'],
];

const LABEL_ONLY = /^\s*(\[[^\]]*\]|【[^】]*】|<[^>]*>|[■▶])\s*[^\n\d]*$/;

test('B24: 괄호·기호 제목 안내문 — 제목 줄만 답하지 않고 그 아래 글로 답함, 없는 것은 못 찾음', async () => {
  const { tryAnswer } = await load();
  const wrong = [];
  for (const [doc, q, want] of CASES) {
    const r = tryAnswer(doc, q);
    if (want === null) { if (r.found) wrong.push(`「${q}」 못 찾음이어야 함: ${r.answer}`); continue; }
    if (!r.found) { wrong.push(`「${q}」 못 찾음`); continue; }
    if (!r.answer.includes(want)) wrong.push(`「${q}」 에 「${want}」 없음: ${r.answer}`);
    if (LABEL_ONLY.test(r.answer) && !/[.]$/.test(r.answer)) wrong.push(`「${q}」 제목 줄만: ${r.answer}`);
  }
  assert.deepEqual(wrong, []);
});

test('B24 콘솔 쪽: 자료 가져오기도 괄호·기호 제목마다 자료 한 건, 목록·HTML 줄은 제목이 아님', async () => {
  const { ingestDocument } = await importLib('ingest', ['knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv']);
  const one = (doc) => ingestDocument(doc, { title: '안내', category: '문서', maxChars: 500 }).candidates;
  // 고치기 전: 글 전체가 자료 1건, 「주차」는 검색어에 없음
  const br = one(BR);
  assert.deepEqual(br.map((c) => c.answer), ['평일 10시~20시', '건물 뒤 2대 무료', '커트 2만 원 염색 5만 원']);
  assert.ok(br[1].keywords.includes('주차'));
  assert.deepEqual(one(SQ).map((c) => c.source), ['안내 — 영업시간', '안내 — 주차', '안내 — 휴무']);
  // 있던 # 제목 아래로 들어간다
  assert.deepEqual(one('# 매장 안내\n■ 주차\n건물 뒤 2대\n■ 휴무\n매주 월요일').map((c) => c.source), ['안내 — 매장 안내 > 주차', '안내 — 매장 안내 > 휴무']);
  // 같은 기호 목록, 「<br>」 같은 한글 없는 줄은 제목이 아니다 — 글 그대로 한 덩이
  const list = one('● 주차 가능\n● 포장 가능\n<br>\n● 커트 2만 원');
  assert.equal(list.length, 1);
  assert.match(list[0].answer, /주차 가능[\s\S]*포장 가능[\s\S]*커트 2만 원/);
});

test('B24: 제목에만 맞으면 제목 아래 글 전체, 줄 글에 맞으면 그 줄만, 다른 제목 아래 값은 섞지 않음', async () => {
  const { tryAnswer } = await load();
  assert.equal(tryAnswer(MULTI, '주차 되나요').answer, '건물 뒤 2대 무료\n주말은 1시간 2천 원');
  assert.equal(tryAnswer(BR, '염색 얼마예요').answer, '염색 5만 원');
  assert.match(tryAnswer(BR, '주차 되나요').source, /주차 안내/);
  assert.doesNotMatch(tryAnswer(MULTI, '예약 어떻게 해요').answer, /건물 뒤/);
  // 「주차비」처럼 안내문에 없는 낱말은 지금처럼 못 찾음(지어내지 않음)
  assert.equal(tryAnswer(MULTI, '주말 주차비 얼마예요').found, false);
  // 기호 없는 안내문은 그대로
  assert.equal(tryAnswer('영업시간 10시부터 20시\n커트 2만 원\n주차 건물 뒤 2대', '주차 되나요').answer, '주차 건물 뒤 2대');
});
