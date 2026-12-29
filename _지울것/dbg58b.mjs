import { importLib } from '../tests/_compile.mjs';
const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);
const know = await importLib('knowledge', ['normalize']);
const doc = process.argv[2] === 'o'
  ? ['영업시간: 평일 10시~21시, 일요일 11시~19시', '시력검사: 무료, 10분 정도', '렌즈 가격: 단초점 50,000원부터, 누진 200,000원부터', 'AS: 구매 후 1년 무상 수리', '안경 맞춤: 테를 고른 뒤 렌즈 가공에 30분'].join('\n')
  : ['당일 배달: 오후 2시 전 주문 시 당일 배달', '꽃다발 가격: 30,000원부터', '영업시간: 매일 9시~19시', '화환: 근조 80,000원, 축하 70,000원'].join('\n');
store.resetKB();
const res = ingest.ingestDocument(doc, { title: '가게 안내', category: '문서', maxChars: 500 });
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
const dk = store.listKB().filter((e) => e.id.startsWith('doc_'));
for (const q of process.argv.slice(3)) {
  const m = know.matchKnowledge(q, 2, dk);
  console.log(q, 'match=', m && m.entry.question, JSON.stringify(m?.matched), 'missesCore=', m && know.soleWordMissesCore(q, m, dk));
  const r = chat.replyTo(q, 'dbg-' + Math.random());
  console.log('  intent=', r.intent, 'source=', r.source, 'reply=', r.reply.slice(0, 50));
}
