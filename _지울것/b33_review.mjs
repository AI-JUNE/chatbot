// B33(옛 B29) 경계 — 기대값은 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전). 접수 기대: 1 또는 0
import { talk, esc } from 'file:///D:/Desktop/GOWON/Dev/_자동개발/boost_1223/재현_1229_08/chatbot/_load.mjs';
const n = () => esc.listTickets().length;
const cases = [
  ['해지하고 싶어요', '다음 달 말일이요', 1],
  ['요금 얼마예요', '상담원 3명 규모예요', 1],
  ['환불하고 싶어요', '환불 규정 알려주세요', 0],
  ['배송 어디까지 왔어요', '아직 안 왔어요', 0],
  ['배송 어디까지 왔어요', '20261229-0001', 1],
  ['예약 취소해 주세요', '홍길동 / 2026-01-05 14:00', 1],
  ['예약 취소해 주세요', '취소할게요', 0],
  ['요금 얼마예요', '2번 요금제 얼마예요?', 0],
  ['환불하고 싶어요', '오늘 결제했어요', 1],
];
let ok = 0;
for (const [a, b, want] of cases) {
  const before = n();
  talk('경계', [a, b]);
  const got = n() - before;
  console.log('  => 접수', got, got === want ? '맞음' : '틀림');
  if (got === want) ok++;
}
console.log(`\n${ok}/${cases.length}`);
