// 처음 온 손님 길 살펴보기(12-29 18시): 영어 학원 안내. 질문과 정답은 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);

const DOC = [
  '수업 시간: 평일 15시~22시, 토요일 10시~17시',
  '초등반: 주 3회 월 28만 원',
  '중등반: 주 3회 월 35만 원',
  '레벨 테스트: 무료, 30분 소요, 전화 예약',
  '차량 운행: 망원동, 합정동 지역 운행',
  '보강: 결석 시 같은 주 안에 1회 보강',
  '환불: 수강 시작 전 전액, 1/3 경과 전 2/3 환불',
  '위치: 서울 마포구 월드컵로 5, 2층',
].join('\n');
const GOWON = /인입량|견적|도입|챗봇|2~3주|고원|세금계산서/;
const CASES = [
  ['수업 몇 시에 해요?', /15시/],
  ['초등학생 수강료 얼마예요?', /28만/],
  ['중학생 학원비 얼마예요?', /35만/],
  ['레벨테스트 비용 있어요?', /무료/],
  ['레벨 테스트 얼마나 걸려요?', /30분/],
  ['셔틀 운행해요?', /망원동/],
  ['차량 운행 지역 어디예요?', /망원동/],
  ['빠지면 보강 해주나요?', /보강/],
  ['중간에 그만두면 환불 돼요?', /2\/3/],
  ['학원 위치 어디예요?', /월드컵로/],
  ['토요일 수업 있어요?', /토요일/],
  ['고등반 있어요?', null],
  ['원어민 선생님 있어요?', null],
  ['교재비 따로 내요?', null],
];
let n = 0;
for (const [q, want] of CASES) {
  store.resetKB();
  const res = ingest.ingestDocument(DOC, { title: '학원 안내', category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  const r = chat.replyTo(q, `p18-${n++}`);
  const reply = r.reply.replace(/\s+/g, ' ');
  let verdict;
  if (want) verdict = want.test(reply) ? '맞음' : (r.source === 'kb' ? '틀림' : '못찾음');
  else verdict = r.source === 'kb' || GOWON.test(reply) ? '확인필요' : '맞음(모름)';
  if (GOWON.test(reply)) verdict += '+고원안내';
  console.log(verdict, '|', q, '|', r.source, r.intent, '|', reply.slice(0, 100), '| 후보', (r.suggestions ?? []).map((s) => s.question).join(' / '));
}
