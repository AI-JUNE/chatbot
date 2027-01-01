// 01-01(작업자가 더함) — 첫 화면 체험에 기호 없는 제목이 있는 안내문을 붙이면 제목 줄만(「포장과 배달」) 답으로 나가던 것.
// 운영 화면에서 식당 안내문 11문항 중 3개(강아지, 배달 범위, 포장)가 제목만 나왔다. 정답은 작업자가 붙인 것이며 사람 검수 전.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importLib } from './_compile.mjs';

const load = () => importLib('tryAnswer', ['ingest', 'knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv']);

const FOOD = `영업시간
평일 오전 10시부터 오후 9시까지, 주말은 오전 11시부터 오후 10시까지 엽니다. 매주 월요일은 쉽니다.

예약 안내
4명 이상은 전화로 예약해 주세요. 예약금은 1인 5천 원이고 방문하시면 음식값에서 뺍니다.

포장과 배달
모든 메뉴를 포장할 수 있습니다. 배달은 매장에서 2km 안까지 하고 배달비는 3천 원입니다.

반려동물
테라스 자리에 한해 반려동물과 함께 앉을 수 있습니다.`;
const TIGHT = '영업시간\n평일 10시부터 20시까지 엽니다.\n주차 안내\n건물 뒤에 2대 세울 수 있습니다.\n교환과 환불\n받은 날부터 7일 안에 됩니다.';
const SPACED = '오시는 길\n\n강남역 3번 출구에서 5분 걸립니다.\n\n주차\n\n건물 지하 2층 2시간 무료\n\n와이파이 비밀번호는 카운터에 있습니다.';
// 제목이 아닌 것 — 답 꼴 줄과 이름만 늘어놓은 목록은 아래 줄의 제목이 되면 안 된다.
const LIST = '주차 가능\n포장 용기 500원\n반려견 동반 가능\n와이파이 제공';
const MENU = '커트 2만 원\n염색\n파마 8만 원';

// [안내문, 질문, 답에 들어야 할 글(null 이면 못 찾음), 답에 없어야 할 글]
const CASES = [
  [FOOD, '포장 가능한가요', '포장할 수 있습니다'], [FOOD, '배달 어디까지 와요?', '2km'], [FOOD, '강아지 데려가도 돼요?', '테라스'],
  [FOOD, '배달비 얼마예요', '3천 원'], [FOOD, '몇 시에 닫아요?', '9시'], [FOOD, '월요일에 문 여나요?', '쉽니다'], [FOOD, '휴무일이 언제예요?', '월요일'],
  [FOOD, '와이파이 있나요?', null], [FOOD, '주차 되나요?', null],
  [TIGHT, '주차 되나요', '2대'], [TIGHT, '환불 되나요', '7일'], [TIGHT, '몇 시에 열어요', '10시'], [TIGHT, '배달 되나요', null],
  [SPACED, '주차 되나요', '지하 2층', '와이파이'], [SPACED, '오시는 길 알려주세요', '강남역'], [SPACED, '와이파이 비밀번호 뭐예요', '카운터'],
  [LIST, '주차 되나요', '주차 가능', '500원'], [LIST, '반려견 되나요', '동반 가능', '와이파이'],
  // 값이 없는 메뉴 이름을 되풀이하는 것은 전부터 있던 동작이라 그대로 두고, 아래 줄의 값으로 답하지 않는지만 본다.
  [MENU, '염색 얼마예요', '염색', '8만'], [MENU, '파마 얼마예요', '8만'],
];

test('기호 없는 제목 안내문 — 제목만 답하지 않고 그 아래 글로 답하며, 없는 것은 못 찾음', async () => {
  const { tryAnswer } = await load();
  const wrong = [];
  for (const [doc, q, want, not] of CASES) {
    const r = tryAnswer(doc, q);
    const got = r.found ? r.answer : null;
    const ok = want === null ? got === null : got !== null && got.includes(want) && !(not && got.includes(not));
    if (!ok) wrong.push(`${q}: ${JSON.stringify(got)}`);
  }
  assert.deepEqual(wrong, []);
});

test('검색에 알리는 기본 주소가 지금 쓰는 주소다', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  for (const p of ['src/lib/site.ts', 'src/lib/notify.ts']) {
    assert.match(read(p), /https:\/\/chat\.gowon\.co\.kr/);
    assert.ok(!read(p).includes('chatbot-gowon.vercel.app'), `${p} 에 옛 주소가 남아 있다`);
  }
});
