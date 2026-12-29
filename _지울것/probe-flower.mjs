// 처음 온 손님 길 살펴보기(12-29 밤 10시 10분): 꽃집 안내. 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);

const DOC = [
  '영업시간: 매일 9시~21시, 설날과 추석 당일 휴무',
  '꽃다발: 소 30,000원, 중 50,000원, 대 80,000원',
  '꽃바구니: 70,000원부터',
  '근조화환: 100,000원, 축하화환: 100,000원',
  '배달: 시내 3시간 이내, 배달비 5,000원',
  '당일 주문: 오후 3시까지 주문하면 당일 배달',
  '리본 문구: 무료로 넣어 드림',
].join('\n');

const CASES = [
  ['꽃다발 얼마예요?', /30,000|꽃다발/, /100,000/],
  ['장례식 화환 보내고 싶어요', /근조화환|100,000/, /30,000원, 중/],
  ['개업 축하 화환 얼마예요?', /100,000|축하화환/, /30,000원, 중/],
  ['배달비 얼마예요?', /5,000|배달/, /30,000/],
  ['오늘 받을 수 있어요?', /당일|3시/, /100,000/],
  ['꽃바구니 가격', /70,000/, /30,000/],
  ['리본에 글씨 써 주나요?', /리본|무료/, /\d[\d,]*원/],
  ['추석에도 해요?', /추석|영업시간/, /09:00|18:00/],
  ['몇 시까지 주문해야 오늘 와요?', /3시까지|당일 배달/, /09:00|18:00|영업시간/],
  // 12-30 더함(결과 보기 전에 적음): 받는 날 물음이 아닌 말은 당일 대목으로 가지 않는다.
  ['오늘 영업해요?', /영업시간/, /당일 배달/],
  ['오늘 가도 돼요?', null, /당일 배달/],
  ['당일 배송 되나요?', /당일 배달|3시까지/, /30,000/],
  ['화분 있어요?', null, /\d[\d,]*원/],
  ['프로포즈 꽃 추천해 주세요', null, /100,000/],
  ['큰 꽃다발 얼마예요?', /80,000|꽃다발/, /100,000/],
  ['카드 결제 돼요?', null, /견적|계약서/],
  ['몇 시에 문 닫아요?', /21시|영업시간/, /09:00|18:00/],
];
store.resetKB();
const res = ingest.ingestDocument(DOC, { title: '가게 안내', category: '문서', maxChars: 500 });
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
let bad = 0;
let k = 0;
for (const [q, want, never] of CASES) {
  const r = chat.replyTo(q, `pf-${k++}`);
  const sug = (r.suggestions ?? []).map((s) => s.question).join(' | ');
  const ok = (want ? want.test(`${r.reply} || ${sug}`) : true) && !never.test(r.reply);
  if (!ok) bad += 1;
  console.log(`${ok ? '맞음' : '틀림'} | ${q} | ${r.reply.replace(/\s+/g, ' ').slice(0, 90)} | 후보: ${sug.slice(0, 80)}`);
}
console.log(`틀림 ${bad} / ${CASES.length}`);
