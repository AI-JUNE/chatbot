// 다시 봄(12-30): 「바베큐 가격」이 객실 요금으로 가는 길 확인.
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);
const norm = await importLib('normalize', []);
const kn = await importLib('knowledge', NAMES.filter((n) => n !== 'knowledge'));
store.resetKB();
const res = ingest.ingestDocument(['입실: 15시', '퇴실: 11시', '객실 요금: 120,000원', '인원 추가: 1인 20,000원', '바비큐: 1세트 30,000원'].join('\n'), { title: '가게 안내', category: '문서', maxChars: 500 });
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
console.log('variants', norm.variantsOf('바비큐'), norm.variantsOf('바베큐'));
const docs = store.listKB().filter((e) => e.id.startsWith('doc_'));
for (const e of docs) console.log(e.id, e.question, JSON.stringify(e.keywords));
for (const q of ['바베큐 가격', '바비큐 가격', '바베큐 얼마예요?', 'bbq 가격']) {
  const m = kn.matchKnowledge(q, 2, docs);
  const r = chat.replyTo(q, `bb-${q}`);
  console.log(q, '| match', m ? `${m.entry.question} ${JSON.stringify(m.matched)}` : null, '| reply', r.reply.slice(0, 40));
}
