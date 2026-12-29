// 처음 온 손님 질문 살펴보기. 기대는 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);
const DOC = '영업시간: 매일 10시~21시, 월요일 휴무\n위치: 서울 마포구 성미산로 12, 3층\n주차: 건물 지하 2시간 무료\n포장: 가능, 포장 용기 500원\n배달: 하지 않습니다\n결제: 카드, 현금, 계좌이체\n와이파이: 무료\n예약: 전화로만 받습니다(02-123-4567)';
store.resetKB();
const res = ingest.ingestDocument(DOC, { title: '가게 안내', category: '문서', maxChars: 500 });
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
const CASES = [
  ['포장 돼요?', /포장 용기|가능/],
  ['배달 되나요?', /하지 않습니다/],
  ['카드 돼요?', /카드, 현금/],
  ['와이파이 있어요?', /와이파이: 무료/],
  ['몇 층이에요?', /3층/],
  ['어디에 있어요?', /성미산로/],
  ['예약은 어떻게 해요?', /전화로만/],
  ['월요일에 문 열어요?', /월요일 휴무/],
  ['계좌이체 되나요?', /계좌이체/],
  ['전화번호 알려주세요', /02-123-4567/],
  ['포장 용기 값 따로 받아요?', /500원/],
  ['배달 안 해요?', /하지 않습니다/],
];
let pass = 0;
for (const [q, re] of CASES) {
  const r = chat.replyTo(q, `fp-${Math.random()}`);
  const ok = re.test(r.reply);
  if (ok) pass += 1;
  console.log(ok ? 'O' : 'X', q, '→', r.source, r.intent, '|', r.reply.replace(/\n/g, ' / ').slice(0, 80));
}
console.log(`맞음 ${pass}/${CASES.length}`);
