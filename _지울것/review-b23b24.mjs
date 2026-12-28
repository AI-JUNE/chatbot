// B23·B24 다시 보기 경계(기대값은 돌리기 전에 적음, 작업자가 붙인 정답이며 사람 검수 전)
import { importLib } from '../tests/_compile.mjs';

const DEPS = ['knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv'];
const { tryAnswer } = await importLib('tryAnswer', ['ingest', ...DEPS]);
const ingest = await importLib('ingest', DEPS);
// [이름, 안내문, 질문, 들어야 할 글, 들면 안 되는 글]
const CASES = [
  ['홍보 물음 줄', '고원 미용실에 오신 것을 환영합니다.\n머리 손질이 고민이신가요?\n전문 디자이너가 상담해 드립니다.\n영업시간 10시~20시\n주차 건물 뒤 2대', '주차 되나요', '건물 뒤', '영업시간'],
  ['홍보 물음 줄', '고원 미용실에 오신 것을 환영합니다.\n머리 손질이 고민이신가요?\n전문 디자이너가 상담해 드립니다.\n영업시간 10시~20시\n주차 건물 뒤 2대', '몇 시에 열어요', '10시', '주차'],
  ['물음 FAQ 뒤 일반 줄', '주차 되나요?\n건물 뒤 2대입니다.\n포장 되나요?\n됩니다.\n\n영업시간 10시~20시', '몇 시에 열어요', '10시', '됩니다'],
  ['물음표 답', 'Q. 카드 되나요?\nA. 네? 물론입니다. 모든 카드 됩니다.\nQ. 포장 되나요?\nA. 됩니다.', '카드 되나요', '모든 카드', null],
  ['제목 뒤 쌍점 줄', '[주차]\n위치:\n건물 뒤 2대\n[예약]\n전화로만', '주차 되나요', '건물 뒤', '전화로만'],
  ['제목 하나뿐', '[영업 안내]\n평일 10시~20시\n주차 건물 뒤 2대', '주차 되나요', '주차 건물 뒤', '10시'],
  ['제목 앞 글', '고원 카페 안내\n[주차]\n건물 뒤 2대', '주차 되나요', '건물 뒤', null],
  ['별표 강조 문장', '★ 이번 달 할인 행사\n커트 20% 할인\n★ 주차\n건물 뒤 2대', '할인 행사 있나요', '20%', '건물 뒤'],
];
for (const [name, doc, q, want, not] of CASES) {
  const r = tryAnswer(doc, q);
  const got = r.found ? r.answer : '';
  const ok = got.includes(want) && !(not && got.includes(not));
  console.log(`${ok ? '맞음' : '틀림'} ${name} 「${q}」 → ${JSON.stringify(got || '못 찾음')}`);
}
const one = (doc) => ingest.ingestDocument(doc, { title: '안내', category: '문서', maxChars: 500 }).candidates;
const show = (name, doc) => { console.log(`== ${name}`); for (const c of one(doc)) console.log(`  Q[${c.question}] A[${JSON.stringify(c.answer)}]`); };
// 기대: 「주차」 자료에 영업시간이 붙지 않음, 소개 글이 사라지지 않음
show('콘솔 홍보 물음 두 줄', '머리 손질이 고민이신가요?\n전문 디자이너가 상담해 드립니다.\n\n염색이 걱정되시나요?\n두피에 순한 약을 씁니다.\n영업시간 10시~20시\n주차 건물 뒤 2대');
