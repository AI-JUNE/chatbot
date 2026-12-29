// B3 문항 중 틀린 것만 찍는다(B34·B35 다시 봄 진단).
import { importLib } from '../tests/_compile.mjs';
import { DOC, SET1, SET2 } from '../tests/b3-questions.mjs';
import { gradeOne } from '../tests/b3-grade.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);
store.resetKB();
const c = ingest.ingestDocument(DOC, { title: '오름 필라테스 안내', category: '문서', maxChars: 500 }).candidates;
console.log('대목:', c.map((x) => x.question).join(' | '));
store.bulkUpsertKB(c.map(({ chunkIndex, ...e }) => e));
for (const item of [...SET1, ...SET2]) {
  const r = chat.previewReply(item.q);
  const err = gradeOne(item, r);
  if (err) console.log(item.kind, item.q, '→', err, JSON.stringify(String(r.reply).slice(0, 60)));
}
