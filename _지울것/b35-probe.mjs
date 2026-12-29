// 처음 온 손님 흔한 질문 재기 — 기대값은 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';
const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);
let n = 0;
const DOC = '영업시간: 매일 11시~22시\n예약: 전화 02-555-1234 로 받습니다\n결제: 카드와 현금 모두 됩니다\n메뉴: 파스타 15,000원, 피자 18,000원\n주차: 건물 지하 1시간 무료\n단체: 20명까지 가능';
store.resetKB();
store.bulkUpsertKB(ingest.ingestDocument(DOC, { title: '가게 안내', category: '문서', maxChars: 500 }).candidates.map(({ chunkIndex, ...e }) => e));
let ok = 0, bad = 0;
for (const [q, re] of [
  ['예약 어떻게 해요?', /02-555|전화/],
  ['예약 되나요?', /전화/],
  ['카드 돼요?', /카드와 현금/],
  ['현금 결제 되나요', /현금/],
  ['가격이 얼마예요?', /15,000|메뉴/],
  ['파스타 얼마예요', /15,000/],
  ['메뉴 뭐 있어요?', /파스타/],
  ['단체 예약 되나요', /20명/],
  ['몇 명까지 돼요?', /20명/],
  ['주차비 있나요?', /무료/],
]) {
  const r = chat.replyTo(q, `p-${n++}`);
  const good = re.test(r.reply);
  good ? ok++ : bad++;
  console.log(`${good ? 'O' : 'X'} ${q} | ${r.intent} ${r.source} | ${String(r.reply).replace(/\n/g, ' / ').slice(0, 100)}`);
}
console.log(`맞음 ${ok} / 틀림 ${bad}`);
