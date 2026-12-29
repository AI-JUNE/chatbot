// B25 다시 봄 — 기대값은 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전). null = 못 찾음이어야 함.
import { importLib } from '../tests/_compile.mjs';
const t = await importLib('tryAnswer', []);
const cases = [
  ['캠핑장 이용료 2만 원\n바비큐 그릴 대여 가능', '캠핑장비 빌려주나요', (a) => a === null || !/2만 원/.test(a)],
  ['주차: 건물 뒤 2대(1시간 무료)\n영업 10시~20시', '주차비 얼마예요', (a) => /무료/.test(a ?? '')],
  ['포장 가능합니다\n배달은 3,000원', '포장비 있나요', (a) => a === null || !/3,000/.test(a)],
  ['택배는 다음 날 출발합니다\n택배비 3,000원(5만 원 이상 무료)', '택배비 따로 있어요', (a) => /3,000원/.test(a ?? '')],
  ['주차는 건물 지하 2층입니다\n커트 20,000원', '주차료 내야 하나요', (a) => a === null || !/20,000/.test(a)],
  ['헬스 1개월 7만 원\n운동복 대여 무료', '운동장비 빌려주나요', (a) => a === null],
  ['주방 설비 점검은 매달 합니다\n주방 이용 무료', '주방설비 있나요', (a) => a === null || !/무료/.test(a)],
  ['수영장 이용 무료\n바비큐 이용료 2만 원', '수영장 이용료 얼마예요', (a) => /수영장 이용 무료/.test(a ?? '') && !/2만/.test(a ?? '')],
];
let ok = 0;
for (const [doc, q, want] of cases) {
  const r = t.tryAnswer(doc, q);
  const a = r.found ? r.answer : null;
  const good = want(a);
  if (good) ok++;
  console.log(`${good ? 'O' : 'X'} ${q} | ${a}`);
}
console.log(`맞음 ${ok}/${cases.length}`);
