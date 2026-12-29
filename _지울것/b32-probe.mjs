// B32 다시 봄 — 기대값은 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';
const m = await importLib('botSettings', ['storage', 'normalize', 'prose', 'text']);
const cases = [
  ['설정은 콘솔에서 바꿉니다. 화면 하단 버튼을 누르면 저장됩니다. 상단 메뉴에서 기록을 봅니다.', 20, (a) => a === '설정은 콘솔에서 바꿉니다.'],
  ['체크인은 오후 3시입니다. 수영장은 여름에만 엽니다. 바비큐장도 있습니다. 객실 안에서는 흡연할 수 없습니다.', 30, (a) => /흡연할 수 없습니다/.test(a)],
  ['배송은 다음 날 출발합니다. 포장은 꼼꼼히 합니다. 제주와 도서 지역은 배송이 제한됩니다.', 20, (a) => /제한됩니다/.test(a)],
  ['예약은 전화로 받습니다. 주말 예약은 빨리 마감됩니다. 당일 취소 시 환불해 드리지 않습니다.', 20, (a) => /환불해 드리지 않습니다/.test(a)],
  ['판단 기준은 약관입니다. 식단 구성은 매주 바뀝니다. 간단 문의는 채팅으로 주세요.', 15, (a) => a === '판단 기준은 약관입니다.'],
  ['회원 등급은 세 가지입니다. 등급은 매달 바뀝니다. 우수 회원은 무료 배송입니다.', 15, (a) => a === '회원 등급은 세 가지입니다.'],
];
let ok = 0;
for (const [t, max, want] of cases) {
  const a = m.shortenAtSentence(t, max);
  const good = want(a);
  if (good) ok++;
  console.log(`${good ? 'O' : 'X'} ${max}자 | ${a}`);
}
console.log(`맞음 ${ok}/${cases.length}`);
