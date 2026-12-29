import { load, talk } from 'file:///D:/Desktop/GOWON/Dev/_자동개발/boost_1223/재현_1229_08/chatbot/_load.mjs';
for (const doc of [
  '# 이용 안내\n구매 후 7일 안에 환불할 수 있습니다.\n\n# 예약 취소\n이용 3일 전까지 전액 환불, 당일은 환불되지 않습니다.',
  '# 구매 안내\n구매 후 7일 안에 전액 환불, 개봉 상품은 환불되지 않습니다.\n\n# 예약 취소\n이용 3일 전까지 전액 환불, 당일은 환불되지 않습니다.',
]) {
  const r = load('가게 안내', doc);
  console.log(r.candidates.map((c) => [c.question, c.keywords.join(',')]));
  talk('둘', ['환불 되나요']);
}
