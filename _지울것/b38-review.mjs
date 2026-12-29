// B38 다시 봄 재현. 기대값은 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);

const CASES = [
  ['영업시간: 매일 10시~21시\n위치: 서울 마포구 성미산로 12 2F\n주차: 건물 지하 2시간 무료', '몇 층이에요?', /2F/],
  ['위치: 서울 마포구 성미산로 12, 3층\n주차장: 지하 1층~지하 2층, 2시간 무료', '주차장 몇 층이에요?', /지하 1층/],
  ['위치: 서울 마포구 성미산로 12, 3층\n주차장: 지하 1층~지하 2층, 2시간 무료', '몇 층이에요?', /3층/],
  ['영업시간: 매일 10시~21시\n위치: 서울 마포구 성미산로 12, 3층', '어느 층이에요?', /3층/],
  ['영업시간: 매일 10시~21시\n위치: 서울 마포구 성미산로 12, 3층', '몇층에 있나요', /3층/],
  ['영업시간: 매일 10시~21시\n위치: 서울 마포구 성미산로 12 B1', '몇 층이에요?', /B1/],
  ['회의실: 최대 8인, B2B 상담 가능\n영업시간: 9시~18시', '몇 층이에요?', 'fallback'],
  ['화장실: 2층에 있습니다\n위치: 서울 마포구 성미산로 12, 1층', '화장실 몇 층이에요?', /화장실|2층에 있습니다/],
];

let i = 0;
let ok = 0;
for (const [doc, q, want] of CASES) {
  store.resetKB();
  const res = ingest.ingestDocument(doc, { title: '가게 안내', category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  const r = chat.replyTo(q, `rv-${i++}`);
  const pass = want === 'fallback' ? r.source === 'fallback' : want.test(r.reply);
  if (pass) ok++;
  console.log(pass ? '맞음' : '틀림', q, '=>', r.source, JSON.stringify(r.reply.slice(0, 90)));
}
console.log(`${ok}/${CASES.length}`);
