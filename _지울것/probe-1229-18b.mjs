// 「초등학생 수강료」 점수 들여다보기
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const kn = await importLib('knowledge', NAMES.filter((x) => x !== 'knowledge'));
const DOC = ['수업 시간: 평일 15시~22시, 토요일 10시~17시', '초등반: 주 3회 월 28만 원', '중등반: 주 3회 월 35만 원', '환불: 수강 시작 전 전액, 1/3 경과 전 2/3 환불'].join('\n');
store.resetKB();
const res = ingest.ingestDocument(DOC, { title: '학원 안내', category: '문서', maxChars: 500 });
const rows = res.candidates.map(({ chunkIndex, ...e }) => e);
for (const e of rows) console.log(e.id, e.question, JSON.stringify(e.keywords));
const rules = await importLib('rules', ['normalize', 'text']);
for (const q of ['초등학생 수강료 얼마예요?', '중학생 학원비 얼마예요?', '초등부 수업료 알려주세요']) {
  const m = kn.matchKnowledge(q, 2, rows);
  console.log(q, '=>', m && m.entry.question, m && m.score, m && JSON.stringify(m.matched), 'miss', m && kn.soleWordMissesCore(q, m, rows));
  console.log('  rule', rules.RULES.find((r) => (!r.deny || !r.deny.test(q)) && r.test.test(q))?.intent);
  console.log('  search', kn.searchKnowledge(q, 3, rows).map((e) => e.question).join(' / '));
}
