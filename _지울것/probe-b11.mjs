// B11 다시 봄 — 결과를 보기 전에 정답을 적었다(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const { mixedHandoff } = await importLib('mixedHandoff', []);

const CASES = [
  ['환불 관련해서 담당자랑 통화하고 싶어요', 'agent'],
  ['배송이 너무 늦어요 사람 좀 바꿔 주세요', 'agent'],
  ['반품하려는데 상담원 연결이 안 돼요', 'agent'],
  ['환불을 3주째 안 해 주니 정말 어이가 없네요', 'complaint'],
  ['배송 최악이에요', 'complaint'],
  ['반품 안 해주면 소비자원에 신고할 거예요', 'complaint'],
  ['환불안해줘서화나요', 'complaint'],
  ['직원이 환불은 된다고 얘기했는데 맞나요', null],
  ['사람들 얘기로는 반품비가 무료라던데요', null],
  ['다른 사람한테 얘기 들었는데 배송비 무료인가요', null],
  ['환불 문의는 상담원 연결 없이 여기서 되나요', null],
  ['반품 접수 후에 담당자가 연락 주나요', null],
  ['만화가 나왔는데 반품 되나요', null],
  ['주문한 생화가 나갔나요 배송 조회해 주세요', null],
  ['국화가 났는지 배송 문의', null],
  ['환불 규정에 대해 직원분한테 들은 얘기가 있어요', null],
];

let bad = 0;
for (const [q, want] of CASES) {
  const got = mixedHandoff(q);
  if (got !== want) bad += 1;
  console.log(got === want ? '맞음' : '틀림', JSON.stringify(q), '→', got, '(정답', want, ')');
}
console.log('틀림', bad);
