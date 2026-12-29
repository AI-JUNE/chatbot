import { importLib } from '../tests/_compile.mjs';
const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);
const PENSION = process.argv[2] === '--pension';
if (PENSION) process.argv.splice(2, 1);
const DOC = PENSION ? [
  '입실과 퇴실: 입실 15시, 퇴실 11시',
  '객실 요금: 주중 120,000원, 주말 160,000원 (기준 4인)',
  '인원 추가: 1인당 20,000원, 최대 6인',
  '바비큐: 숯과 그릴 30,000원, 18시~22시',
].join('\n') : [
  '영업시간: 매일 11시~22시, 브레이크타임 15시~17시, 매주 월요일 휴무',
  '대표 메뉴: 김치찌개 9,000원, 된장찌개 9,000원, 제육볶음 11,000원',
  '포장: 모든 메뉴 포장 가능, 포장 시 1,000원 할인',
  '주차: 가게 뒤 공영주차장, 1시간 무료',
].join('\n');
store.resetKB();
const res = ingest.ingestDocument(DOC, { title: '가게 안내', category: '문서', maxChars: 500 });
for (const c of res.candidates) console.log(c.question, '=>', c.keywords.join(','));
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
let k = 0;
for (const q of process.argv.slice(2)) {
  const r = chat.replyTo(q, `pv-${k++}`);
  const { reply, ...rest } = r;
  console.log('---', q, '\n', reply, '\n', JSON.stringify(rest).slice(0, 400));
}
