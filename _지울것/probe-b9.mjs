// B9 다시 봄 — 결과를 보기 전에 정답을 적었다(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const { tryAnswer } = await importLib('tryAnswer', ['ingest', 'knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv']);

const card = '삼성카드, 현대카드는 3개월 무이자 할부가 됩니다.\n주차는 2시간 무료입니다.';
const staff = '사원증을 보여 주시면 할인해 드립니다.\n주차는 건물 뒤에 있습니다.';
const branch = '일원동 지점은 주차가 됩니다.\n구원 약국 옆 건물입니다.';
const price = '커트 2만 원\n염색 5만 원부터';

const CASES = [
  [card, '우리카드 할부 되나요', null],
  [card, '삼성카드 할부 되나요', '무이자'],
  [card, '보통 주차 몇 시간 무료예요', '2시간'],
  [staff, '가격 얼마예요', null],
  [staff, '할인 되나요', '사원증'],
  [branch, '가격 얼마예요', null],
  [branch, '요금 얼마예요', null],
  [price, '가격 얼마예요', '원'],
  [price, '염색 가격', '5만 원'],
  [price, '???', null],
  [price, '   ', null],
  ['', '가격', null],
];

let bad = 0;
for (const [doc, q, want] of CASES) {
  const r = tryAnswer(doc, q);
  const ok = want === null ? !r.found : r.found && r.answer.includes(want);
  if (!ok) bad += 1;
  console.log(ok ? '맞음' : '틀림', JSON.stringify(q), '→', r.found ? JSON.stringify(r.answer) : '못 찾음');
}

// 큰 값: 5,000자 안내문, 200자 질문
const big = Array.from({ length: 250 }, (_, i) => `항목${i} 값 ${i}천 원`).join('\n').slice(0, 5000);
const t0 = Date.now();
const r = tryAnswer(big, '항목12 값 얼마예요 '.repeat(15).slice(0, 200));
console.log('큰 값', Date.now() - t0, 'ms', r.found ? r.answer : '못 찾음');
console.log('틀림', bad);
