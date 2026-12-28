// B25 재현: 「주차비」, 「배송비」, 「이용료」처럼 「비·료」가 붙은 말과 「무료」로 적은 값. 기대값은 결과 보기 전에 적음.
import { importLib } from '../tests/_compile.mjs';

const t = await importLib('tryAnswer', []);
const CAFE = ['영업시간 매일 10시부터 22시까지', '주차 건물 뒤 2대, 1시간 무료', '배송 주문 다음 날 출발합니다', '포장 용기 500원 추가'].join('\n');
const GYM = ['1개월 이용료 7만 원', 'PT 10회 50만 원', '샤워실과 수건은 무료입니다', '주차는 2시간까지 무료, 이후 30분마다 1,000원'].join('\n');
// [안내문, 질문, 답에 있어야 할 글(null 이면 못 찾음)]
const CASES = [
  [CAFE, '주차비 얼마예요', '1시간 무료'],
  [CAFE, '주차료 있나요', '1시간 무료'],
  [CAFE, '배송비 얼마예요', null],
  [CAFE, '포장비 얼마예요', '500원'],
  [CAFE, '입장료 얼마예요', null],
  [CAFE, '주차 요금 얼마예요', '1시간 무료'],
  [GYM, '이용료 얼마예요', '7만 원'],
  [GYM, '주차비 있어요', '30분마다'],
  [GYM, '수건 요금 따로 있나요', '수건은 무료'],
  [GYM, '락커 사용료 얼마예요', null],
  [GYM, 'PT 비용 얼마예요', '50만 원'],
  [GYM, '샤워비 있나요', '샤워실'],
];
let ok = 0;
for (const [doc, q, want] of CASES) {
  const r = t.tryAnswer(doc, q);
  const found = r.found === true;
  const text = found ? r.answer.replace(/\n/g, ' / ') : '못 찾음';
  const good = want === null ? !found : found && r.answer.includes(want) && r.answer.split('\n').length === 1;
  if (good) ok += 1;
  console.log(good ? 'O' : 'X', q, '→', text);
}
console.log(`${ok}/${CASES.length}`);
