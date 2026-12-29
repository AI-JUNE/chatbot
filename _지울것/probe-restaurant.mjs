// 처음 온 손님 길 살펴보기(12-29 밤): 식당 안내. 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);

const DOC = [
  '영업시간: 매일 11시~22시, 브레이크타임 15시~17시, 매주 월요일 휴무',
  '대표 메뉴: 김치찌개 9,000원, 된장찌개 9,000원, 제육볶음 11,000원',
  '포장: 모든 메뉴 포장 가능, 포장 시 1,000원 할인',
  '배달: 배달앱으로 주문, 최소 주문 15,000원',
  '단체석: 최대 20명, 하루 전 예약',
  '주차: 가게 뒤 공영주차장, 1시간 무료',
  '아이 의자: 있어요, 2개',
].join('\n');

const CASES = [
  ['김치찌개 얼마예요?', /9,000/, /11,000/],
  ['제육 얼마예요?', /11,000/, /김치찌개 9,000원$/],
  ['포장 돼요?', /포장/, /배달앱/],
  ['테이크아웃 되나요?', /포장/, /배달앱으로 주문/],
  ['배달 돼요?', /배달/, /포장 시/],
  ['브레이크타임 있어요?', /15시~17시/, /9,000/],
  ['쉬는 시간 언제예요?', /15시~17시|영업시간/, /9,000/],
  ['월요일에 해요?', /월요일 휴무|영업시간/, /9,000/],
  ['20명 예약 되나요?', /20명|단체석/, /9,000/],
  ['회식 자리 있어요?', /단체석|20명/, /9,000/],
  ['아기 의자 있어요?', /아이 의자/, /9,000/],
  ['주차 돼요?', /공영주차장/, /9,000/],
  ['냉면 있어요?', null, /\d[\d,]*원/],
  ['비건 메뉴 있어요?', null, /\d[\d,]*원/],
  ['몇 시까지 해요?', /22시/, /9,000/],
];
store.resetKB();
const res = ingest.ingestDocument(DOC, { title: '가게 안내', category: '문서', maxChars: 500 });
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
let bad = 0;
let k = 0;
for (const [q, want, never] of CASES) {
  const r = chat.replyTo(q, `pr-${k++}`);
  const sug = (r.suggestions ?? []).map((s) => s.question).join(' | ');
  const ok = (want ? want.test(`${r.reply} || ${sug}`) : true) && !never.test(r.reply);
  if (!ok) bad += 1;
  console.log(`${ok ? '맞음' : '틀림'} | ${q} | ${r.reply.replace(/\s+/g, ' ').slice(0, 90)} | 후보: ${sug.slice(0, 80)}`);
}
console.log(`틀림 ${bad} / ${CASES.length}`);
