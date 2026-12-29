// 처음 온 손님 길 살펴보기(12-29 밤): 펜션 안내. 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);

const DOC = [
  '입실과 퇴실: 입실 15시, 퇴실 11시',
  '객실 요금: 주중 120,000원, 주말 160,000원 (기준 4인)',
  '인원 추가: 1인당 20,000원, 최대 6인',
  '바비큐: 숯과 그릴 30,000원, 18시~22시',
  '반려동물: 소형견 1마리 동반 가능, 1박 20,000원',
  '취사: 객실 안 취사 가능, 생선과 고기 굽기는 바비큐장에서',
  '환불: 7일 전 전액, 3일 전 50%, 2일 전부터 환불 불가',
].join('\n');

const CASES = [
  ['체크인 몇 시예요?', /15시/, /120,000/],
  ['체크아웃 시간 알려주세요', /11시/, /120,000/],
  ['주말 1박 얼마예요?', /160,000/, /30,000원, 18시/],
  ['바베큐 할 수 있어요?', /바비큐|30,000/, /120,000/],
  ['고기 구워 먹어도 돼요?', /바비큐|취사/, /120,000/],
  ['강아지 데려가도 돼요?', /소형견|반려동물/, /120,000/],
  ['애견 동반 되나요?', /소형견|반려동물/, /120,000/],
  ['6명 가도 돼요?', /6인|인원 추가/, /30,000원, 18시/],
  ['한 명 추가하면 얼마예요?', /20,000|인원 추가/, /160,000/],
  ['요리해 먹을 수 있어요?', /취사/, /120,000/],
  ['3일 전에 취소하면 환불 돼요?', /50%|환불/, /120,000/],
  ['수영장 있어요?', null, /\d[\d,]*원/],
  ['조식 있어요?', null, /\d[\d,]*원/],
  ['와이파이 돼요?', null, /\d[\d,]*원/],
  ['고양이 데려가도 돼요?', /소형견|반려동물/, /20,000원, 최대/],
];
store.resetKB();
const res = ingest.ingestDocument(DOC, { title: '가게 안내', category: '문서', maxChars: 500 });
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
let bad = 0;
let k = 0;
for (const [q, want, never] of CASES) {
  const r = chat.replyTo(q, `pp-${k++}`);
  const sug = (r.suggestions ?? []).map((s) => s.question).join(' | ');
  const ok = (want ? want.test(`${r.reply} || ${sug}`) : true) && !never.test(r.reply);
  if (!ok) bad += 1;
  console.log(`${ok ? '맞음' : '틀림'} | ${q} | ${r.reply.replace(/\s+/g, ' ').slice(0, 90)} | 후보: ${sug.slice(0, 80)}`);
}
console.log(`틀림 ${bad} / ${CASES.length}`);
