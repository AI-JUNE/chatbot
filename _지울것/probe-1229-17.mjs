// B39~B42 다시 보기 재현(12-29 17시 반). 기대는 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);

function load(doc) {
  store.resetKB();
  const res = ingest.ingestDocument(doc, { title: '가게 안내', category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
}
let n = 0;
const CASES = [
  // [문서, 질문, 기대: 답에 있어야 할 것(정규식) 또는 null, 답에 없어야 할 것]
  ['커피: 4,500원\n차: 5,000원\n영업시간: 매일 10시~22시', '주차비 얼마예요?', null, /5,000/],
  ['커피: 4,500원\n차: 5,000원\n영업시간: 매일 10시~22시', '차 가격 얼마예요?', /5,000/, null],
  ['커피: 4,500원\n차: 5,000원\n주차: 건물 뒤 3대, 1시간 2,000원', '주차 요금 얼마예요?', /2,000/, /4,500|5,000원\s*$/],
  ['룸: 1시간 30,000원\n홀: 자리 40석\n영업시간: 매일 11시~23시', '화장실 이용료 있어요?', null, /30,000/],
  ['반려견: 동반 가능(소형견)\n아기 의자: 있음(2개)\n영업시간: 매일 11시~21시', '아이 데리고 가도 돼요?', null, /반려견/],
  ['커트: 남성 18,000원\n펌: 70,000원부터\n예약: 전화 예약 우선, 예약 없이 방문도 가능', '예약 꼭 하고 가야 돼요?', /예약 없이|전화 예약/, /성함|이름/],
  ['커트: 남성 18,000원\n펌: 70,000원부터\n예약: 전화 예약 우선, 예약 없이 방문도 가능', '예약하고 가야 하나요?', /예약 없이|전화 예약/, /성함|이름/],
  ['커트: 남성 18,000원\n펌: 70,000원부터\n예약: 전화 예약 우선, 예약 없이 방문도 가능', '예약 안하면 못 가요?', /예약 없이|전화 예약/, /성함|이름/],
  ['커트: 남성 18,000원\n펌: 70,000원부터\n예약: 전화 예약 우선, 예약 없이 방문도 가능', '내일 예약하고 싶어요', /성함|이름|날짜|예약/, null],
  ['커트: 남성 18,000원\n펌: 70,000원부터\n염색: 60,000원부터', '펌프 고장났어요', null, /70,000/],
  ['영업시간: 매일 10시~20시\n브레이크타임: 15시~17시', '점심시간 언제예요?', /15시/, null],
];
for (const [doc, q, want, bad] of CASES) {
  load(doc);
  const r = chat.replyTo(q, `p17-${n++}`);
  const reply = r.reply.replace(/\s+/g, ' ').slice(0, 160);
  const ok = (!want || want.test(r.reply)) && (!bad || !bad.test(r.reply));
  console.log(ok ? '맞음' : '틀림', '|', q, '|', r.source, r.intent, '|', reply, '| 후보', (r.suggestions ?? []).map((s) => s.question).join(' / '));
}
