// B36·B37 다시 보기 재현. 기대는 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);
function load(doc) {
  store.resetKB();
  const res = ingest.ingestDocument(doc, { title: '가게 안내', category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
}
// [문서, 질문, 답에 들면 안 되는 글(없으면 null), 답에 들어야 하는 글(없으면 null)]
const CASES = [
  ['영업시간: 11시~22시\n단체: 20명까지 예약 가능', '정원 있어요?', /20명/, null],
  ['TV: 55인치 대형 화면\n단체: 20명까지 예약 가능', '화면 몇 인치예요?', /20명/, /55인치/],
  ['메뉴: 1인당 15,000원\n영업시간: 11시~22시', '몇 명까지 돼요?', /15,000/, null],
  ['영업시간: 11시~22시\n단체: 20명까지 예약 가능', '인원 제한 있어요?', null, /20명/],
  ['영업시간: 11시~22시\n단체: 20명까지 예약 가능', '정원이 몇 명이에요?', null, /20명/],
  ['좌석: 4인석 6개, 룸 2개\n주차: 지하 1시간 무료', '룸은 있나요?', null, /룸 2개/],
  ['좌석: 4인석 6개, 룸 2개\n주차: 지하 1시간 무료', '주말에도 룸 돼요?', null, /룸 2개/],
];
let pass = 0;
for (const [doc, q, bad, good] of CASES) {
  load(doc);
  const r = chat.replyTo(q, `rv-${Math.random()}`);
  const ok = !(bad && bad.test(r.reply)) && !(good && !good.test(r.reply));
  if (ok) pass += 1;
  console.log(ok ? 'O' : 'X', q, '→', r.source, '|', r.reply.replace(/\n/g, ' / ').slice(0, 80));
}
console.log(`맞음 ${pass}/${CASES.length}`);
