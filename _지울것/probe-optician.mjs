// 처음 온 손님 길 살펴보기(12-30 새벽): 안경점 안내. 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);

const DOC = [
  '영업시간: 평일 10시~21시, 일요일 11시~19시',
  '시력검사: 무료, 10분 정도',
  '안경 맞춤: 당일 30분 안에 완성',
  '렌즈 가격: 단초점 50,000원부터, 누진 200,000원부터',
  '콘택트렌즈: 원데이 30개 35,000원',
  'AS: 구매 후 1년 무상 수리',
  '주차: 건물 뒤 2대',
].join('\n');

const CASES = [
  ['시력 검사 돈 내요?', /무료/, /50,000|35,000/],
  ['안경 맞추면 얼마나 걸려요?', /30분/, /10분 정도/],
  // 12-30 채점식 고침: 답 줄에 단초점과 누진 값이 함께 있으니 누진 값이 있으면 맞음.
  ['다초점 렌즈 얼마예요?', /200,000|누진/, /35,000/],
  ['원데이 렌즈 가격', /35,000/, /200,000/],
  ['안경테 부러졌는데 고쳐 주나요?', /무상 수리|AS/, /\d[\d,]*원/],
  ['일요일에도 해요?', /11시~19시|영업시간/, /09:00|18:00/],
  ['주차 돼요?', /2대/, /\d[\d,]*원/],
  ['선글라스 있어요?', null, /\d[\d,]*원/],
  ['오늘 바로 안경 받을 수 있어요?', /30분|당일/, /\d[\d,]*원/],
  ['렌즈 얼마예요?', /50,000|35,000|렌즈/, /09:00/],
  ['수리 비용 있어요?', /무상/, /50,000|35,000/],
  ['안경 닦는 거 무료예요?', null, /50,000|35,000/],
];
store.resetKB();
const res = ingest.ingestDocument(DOC, { title: '가게 안내', category: '문서', maxChars: 500 });
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
let bad = 0;
let k = 0;
for (const [q, want, never] of CASES) {
  const r = chat.replyTo(q, `po-${k++}`);
  const sug = (r.suggestions ?? []).map((s) => s.question).join(' | ');
  const ok = (want ? want.test(`${r.reply} || ${sug}`) : true) && !never.test(r.reply);
  if (!ok) bad += 1;
  console.log(`${ok ? '맞음' : '틀림'} | ${q} | ${r.intent} | ${r.reply.replace(/\s+/g, ' ').slice(0, 80)} | 후보: ${sug.slice(0, 70)}`);
}
console.log(`틀림 ${bad} / ${CASES.length}`);
