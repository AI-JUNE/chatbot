// B37 재현. 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
// 기대: re 가 있으면 답 글에 그 글이 들어야 맞음, re 가 null 이면 지어내지 않아야 맞음(문서 대목으로 답하지 않음).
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
  if (process.argv.includes('--kw')) for (const c of res.candidates) console.log('  [kw]', c.question, JSON.stringify(c.keywords));
}

const SHOP = '영업시간: 매일 11시~22시\n좌석: 4인석 6개, 룸 2개\n반려동물: 테라스석만 동반 가능\n주차: 건물 지하 1시간 무료\n메뉴: 파스타 15,000원, 피자 18,000원';
const CASES = [
  // 재현 7문장
  ['테라스 있어요?', /테라스석/],
  ['룸 있어요?', /룸 2개/],
  ['파스타 있어요?', /15,000원/],
  ['피자 얼마예요?', /18,000원/],
  ['스테이크 있어요?', null],
  ['와인 있어요?', null],
  ['주차 되나요?', /지하 1시간/],
  // 고칠 때 보지 않을 문장(나중 확인용)
  ['테라스 자리 있나요?', /테라스석/],
  ['룸 몇 개예요?', /룸 2개/],
  ['4인 테이블 있어요?', /4인석/],
  ['키즈룸 있어요?', null],
  ['석 있어요?', null],
];

let pass = 0;
const sid = () => `b37-${Math.random()}`;
load(SHOP);
for (const [q, re] of CASES) {
  const r = chat.replyTo(q, sid());
  const docAns = r.source === 'kb' && /테라스석|룸 2개|15,000|지하|11시/.test(r.reply);
  const ok = re ? re.test(r.reply) : !docAns;
  if (ok) pass += 1;
  console.log(ok ? 'O' : 'X', q, '→', r.source, '|', r.reply.replace(/\n/g, ' / ').slice(0, 90));
}
console.log(`맞음 ${pass}/${CASES.length}`);
