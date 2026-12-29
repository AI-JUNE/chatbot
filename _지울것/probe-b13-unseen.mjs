// B13 고친 뒤 처음 쓰는 질문 — 결과를 보기 전에 정답을 적었다(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const { tryAnswer } = await importLib('tryAnswer', ['ingest', 'knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv']);

const florist = `영업은 오전 10시부터 저녁 7시까지입니다.
꽃다발은 2만 원부터 있습니다.
당일 배달은 오후 2시 주문까지 됩니다.`;

const CASES = [
  ['몇 시에 열어요', ['오전 10시']],
  ['몇 시까지 영업해요', ['저녁 7시']],
  ['배달 몇 시까지 주문해야 해요', ['오후 2시']],
  ['언제 문 닫아요', ['저녁 7시']],
  ['꽃다발 몇 시에 받을 수 있어요', null],
  ['일요일에 몇 시에 열어요', null],
  ['화환 배달 몇 시까지 돼요', null],
  ['꽃다발 가격', ['2만 원']],
  ['언제 배달 와요', ['당일 배달']],
  ['몇 시간 걸려요', null],
];

let bad = 0;
for (const [q, want] of CASES) {
  const r = tryAnswer(florist, q);
  const ok = want === null ? !r.found : r.found && want.every((w) => r.answer.includes(w));
  if (!ok) bad += 1;
  console.log(ok ? '맞음' : (r.found ? '틀림' : '못 찾음'), JSON.stringify(q), '→', r.found ? JSON.stringify(r.answer) : '못 찾음');
}
console.log('맞지 않음', bad);
