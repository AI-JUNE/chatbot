// 안경점 틀림 원인 확인(12-30 새벽).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const kn = await importLib('knowledge', NAMES.filter((n) => n !== 'knowledge'));
const DOC = [
  '영업시간: 평일 10시~21시, 일요일 11시~19시',
  '시력검사: 무료, 10분 정도',
  '안경 맞춤: 당일 30분 안에 완성',
  '렌즈 가격: 단초점 50,000원부터, 누진 200,000원부터',
  '콘택트렌즈: 원데이 30개 35,000원',
  'AS: 구매 후 1년 무상 수리',
  '주차: 건물 뒤 2대',
].join('\n');
store.resetKB();
const res = ingest.ingestDocument(DOC, { title: '가게 안내', category: '문서', maxChars: 500 });
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
const docs = store.listKB().filter((e) => e.id.startsWith('doc_'));
for (const e of docs) console.log(e.question, JSON.stringify(e.keywords));
for (const q of ['원데이 렌즈 가격', '수리 비용 있어요?', '수리 비용 있어요? 요금', '안경 닦는 거 무료예요?']) {
  const m = kn.matchKnowledge(q, 2, docs);
  console.log(q, '|', m ? `${m.entry.question} score=${m.score} ${JSON.stringify(m.matched)}` : null);
}
