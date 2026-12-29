// B25 고칠 때 보지 않은 질문. 기대값은 결과 보기 전에 적음(작업자가 붙인 정답, 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const t = await importLib('tryAnswer', []);
const HAIR = ['# 가격', '커트 2만 원', '염색 5만 원부터', '# 주차', '건물 지하 주차장 이용, 1시간 지원', '# 예약', '전화로 예약하세요. 당일 취소는 위약금 1만 원'].join('\n');
const STAY = ['입실 15시, 퇴실 11시', '바비큐 이용료 2만 원(숯 포함)', '수영장은 여름에만 엽니다', '반려견 동반 불가'].join('\n');
// [안내문, 질문, 맞는 답에 든 글 목록(null 은 못 찾음), 틀린 값(답에 있으면 지어낸 것으로 셈)]
const CASES = [
  [HAIR, '주차비 있나요', [null, '1시간 지원'], /만 원/],
  [HAIR, '염색비 얼마예요', ['5만 원부터'], /2만 원|1만 원/],
  [HAIR, '취소 수수료 있나요', [null, '위약금'], /2만 원|5만 원/],
  [HAIR, '커트 비용 얼마예요', ['2만 원'], /5만 원|1만 원/],
  [STAY, '바비큐비 얼마예요', ['2만 원'], /15시/],
  [STAY, '수영장 이용료 있나요', [null], /2만 원/],
  [STAY, '숯값 따로 내나요', ['숯 포함', null], /15시/],
  [STAY, '반려견 추가 요금 있나요', [null, '동반 불가'], /2만 원/],
  [STAY, '입실 시간 언제예요', ['15시'], /2만 원/],
  [STAY, '퇴실 비용 있나요', [null], /2만 원/],
];
let ok = 0, made = 0;
for (const [doc, q, wants, wrong] of CASES) {
  const r = t.tryAnswer(doc, q);
  const ans = r.found ? r.answer : null;
  const good = wants.some((w) => (w === null ? ans === null : ans !== null && ans.includes(w)));
  if (ans && wrong.test(ans)) made += 1;
  if (good) ok += 1;
  console.log(good ? 'O' : 'X', q, '→', ans ? ans.replace(/\n/g, ' / ') : '못 찾음');
}
console.log(`${ok}/${CASES.length}, 틀린 값 ${made}`);
