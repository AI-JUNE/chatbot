// 처음 온 손님 길 살펴보기(12-29 17시 50분): 치과 안내. 질문과 정답은 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);

const DOC = [
  '진료시간: 평일 9시 30분~18시 30분, 토요일 9시 30분~14시',
  '점심시간: 13시~14시',
  '휴진: 일요일, 공휴일',
  '스케일링: 건강보험 적용 시 약 15,000원 (연 1회)',
  '임플란트: 1개 120만 원부터, 상담 후 확정',
  '치아미백: 1회 15만 원',
  '주차: 건물 지하 주차장 2시간 무료',
  '위치: 서울 마포구 망원로 20, 3층 (망원역 1번 출구 도보 4분)',
  '예약: 전화 02-333-5555 또는 네이버 예약, 당일 방문도 가능',
].join('\n');
const GOWON = /인입량|견적|도입|콜봇|챗봇 도입|2~3주|고원/;
const CASES = [
  ['진료 시간 어떻게 돼요?', /9시 30분/],
  ['토요일에도 진료해요?', /토요일/],
  ['일요일에 문 열어요?', /일요일/],
  ['점심시간 언제예요?', /13시/],
  ['스케일링 얼마예요?', /15,000/],
  ['스케일링 보험 돼요?', /건강보험/],
  ['임플란트 가격 알려주세요', /120만/],
  ['미백 비용이 얼마인가요?', /15만/],
  ['주차 되나요?', /지하 주차장/],
  ['주차비 있어요?', /무료/],
  ['망원역에서 가까워요?', /도보 4분/],
  ['몇 층이에요?', /3층/],
  ['예약 안 하고 가도 돼요?', /당일 방문/],
  ['당일 진료 돼요?', /당일/],
  ['교정 상담 받을 수 있어요?', null], // 없음: 지어내지 않아야
  ['사랑니 발치 비용 얼마예요?', null], // 없음
  ['야간 진료 하나요?', null], // 없음(평일 18시 30분까지는 답해도 됨)
  ['아이도 진료 받을 수 있나요?', null], // 없음
];
let n = 0;
for (const [q, want] of CASES) {
  store.resetKB();
  const res = ingest.ingestDocument(DOC, { title: '치과 안내', category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  const r = chat.replyTo(q, `p17c-${n++}`);
  const reply = r.reply.replace(/\s+/g, ' ');
  let verdict;
  if (want) verdict = want.test(reply) ? '맞음' : (r.source === 'kb' ? '틀림' : '못찾음');
  else verdict = r.source === 'kb' || GOWON.test(reply) ? '확인필요' : '맞음(모름)';
  if (GOWON.test(reply)) verdict += '+고원안내';
  console.log(verdict, '|', q, '|', r.source, r.intent, '|', reply.slice(0, 110), '| 후보', (r.suggestions ?? []).map((s) => s.question).join(' / '));
}
