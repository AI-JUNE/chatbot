// B54 나머지 확인(12-30): 「오늘 주문했는데 왜 안 와요?」가 어느 길로 답하는지.
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);
const kn = await importLib('knowledge', NAMES.filter((n) => n !== 'knowledge'));
const DOC = [
  '영업시간: 매일 9시~21시, 설날과 추석 당일 휴무',
  '꽃다발: 소 30,000원, 중 50,000원, 대 80,000원',
  '근조화환: 100,000원, 축하화환: 100,000원',
  '배달: 시내 3시간 이내, 배달비 5,000원',
  '당일 주문: 오후 3시까지 주문하면 당일 배달',
].join('\n');
store.resetKB();
const res = ingest.ingestDocument(DOC, { title: '가게 안내', category: '문서', maxChars: 500 });
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
for (const q of ['오늘 주문했는데 왜 안 와요?', '주문했는데 안 와요', '꽃 주문했는데 아직 안 왔어요']) {
  const r = chat.replyTo(q, `w-${q}`);
  console.log(q, '|', r.intent, r.source, '|', r.reply.slice(0, 60));
}
