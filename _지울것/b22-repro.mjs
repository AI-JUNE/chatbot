// B21·B22 다시 보기 재현(기대값은 돌리기 전에 적음, 작업자가 붙인 정답이며 사람 검수 전)
import { importLib } from '../tests/_compile.mjs';

const ingest = await importLib('ingest', ['knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv']);
const { tryAnswer } = await importLib('tryAnswer', ['ingest', 'knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv']);
const one = (doc) => ingest.ingestDocument(doc, { title: 'FAQ', category: '문서', maxChars: 500 }).candidates;
const show = (name, doc) => {
  const c = one(doc);
  console.log(`== ${name}: ${c.length}건`);
  for (const k of c) console.log(`  Q[${k.question}] A[${k.answer}]`);
};

show('R1 번호 열', '번호: 1\n질문: 주차 되나요\n답변: 건물 뒤 2대\n\n번호: 2\n질문: 카드 되나요\n답변: 모든 카드 됩니다');
show('R2 분류 열', '분류: 시설\n질문: 주차 되나요\n답변: 건물 뒤 2대\n\n분류: 결제\n질문: 카드 되나요\n답변: 모든 카드 됩니다');
show('R3 비고 열', '질문: 주차 되나요\n답변: 2대\n비고: 주말 제외\n\n질문: 포장 되나요\n답변: 됩니다\n비고: 없음');
show('R4 꼬리 글', 'Q. 주차 되나요?\nA. 2대 됩니다.\nQ. 포장 되나요?\nA. 됩니다.\n\n그 밖의 문의는 02-123-4567 로 전화 주세요.');
show('R6 비타민 A.', 'Q. 비타민 A. 들어 있나요?\nA. 네, 하루 권장량이 들어 있습니다.\nQ. 포장 되나요?\nA. 됩니다.');
const t = (doc, q) => console.log(`try 「${q}」 →`, JSON.stringify(tryAnswer(doc, q).answer ?? '못 찾음'));
t('번호: 1\n질문: 주차 되나요\n답변: 건물 뒤 2대\n\n번호: 2\n질문: 카드 되나요\n답변: 모든 카드 됩니다', '주차 되나요');
t('Q. 주차 되나요?\nA. 2대 됩니다.\nQ. 포장 되나요?\nA. 됩니다.\n\n그 밖의 문의는 02-123-4567 로 전화 주세요.', '포장 되나요');
t('Q. 주차 되나요?\nA. 2대 됩니다.\nQ. 포장 되나요?\nA. 됩니다.\n\n그 밖의 문의는 02-123-4567 로 전화 주세요.', '전화번호 알려주세요');
t('Q. 비타민 A. 들어 있나요?\nA. 네, 하루 권장량이 들어 있습니다.', '비타민 들어 있나요');
