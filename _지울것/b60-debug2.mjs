import { importLib } from '../tests/_compile.mjs';
const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const k = await importLib('knowledge', NAMES.filter((n) => n !== 'knowledge'));
const DOCS = {
  SHOP: ['배송: 주문 후 2~3일 소요, 3만원 이상 무료배송', '환불과 교환: 수령 후 7일 이내 가능, 단순 변심은 배송비 3,000원', '고객센터: 평일 10시~17시'].join('\n'),
  ACADEMY: ['수강료: 초등 월 200,000원, 중등 월 250,000원', '수업시간: 평일 오후 4시~9시', '환불: 수강 시작 전 전액, 시작 후에는 일할 계산', '상담: 무료 레벨테스트 가능'].join('\n'),
  FLOWER: ['당일 배달: 오후 2시 전 주문 시 당일 배달', '꽃다발 가격: 30,000원부터', '영업시간: 매일 9시~19시', '화환: 근조 80,000원, 축하 70,000원'].join('\n'),
};
for (const [d, q] of [['SHOP', '사이즈 교환돼요?'], ['SHOP', '오늘 주문하면 내일 와요?'], ['ACADEMY', '고등학생 한 달에 얼마예요?'], ['ACADEMY', '한 달에 얼마예요?'], ['ACADEMY', '고등학생 얼마예요?'], ['FLOWER', '오늘 꽃 받을 수 있나요']]) {
  store.resetKB();
  const res = ingest.ingestDocument(DOCS[d], { title: '가게 안내', category: '문서', maxChars: 500 });
  const entries = res.candidates.map(({ chunkIndex, ...e }) => e);
  const m = k.matchKnowledge(q, 2, entries);
  console.log(q, '=> match', m && m.entry.question, m && JSON.stringify(m.matched), m && m.score);
  if (m) console.log('   soleMiss', k.soleWordMissesCore(q, m, entries), 'fuller', k.fullerDocEntry(q, m.entry, entries)?.question);
  console.log('   keywords', entries.map((e) => e.question + ':' + e.keywords.join('/')).join(' || '));
}
