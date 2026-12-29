// 처음 온 손님 길 살펴보기(12-29 20시 40분): 카페 안내. 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';
const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);
store.resetKB();
const CAFE = [
  '영업시간: 매일 10시~22시, 라스트오더 21시 30분',
  '아메리카노: 4,500원, 샷 추가 500원',
  '카페라떼: 5,000원, 오트밀크 변경 500원',
  '디저트: 크로플 6,500원, 치즈케이크 7,000원',
  '와이파이: 비밀번호는 영수증에 적혀 있어요',
  '콘센트: 창가 자리와 2층 바 자리에 있어요',
  '주차: 건물 앞 2대, 1시간 무료',
  '단체 예약: 10명 이상은 하루 전 전화 예약',
  '반려동물: 소형견 동반 가능(테라스만)',
].join('\n');
const res = ingest.ingestDocument(CAFE, { title: '가게 안내', category: '문서', maxChars: 500 });
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
const CASES = [
  ['아아 얼마예요?', /4,500/, null],
  ['라떼 가격 알려주세요', /5,000/, null],
  ['두유로 바꿀 수 있어요?', null, /\d[\d,]*원/],
  ['와이파이 비번 뭐예요?', /영수증/, null],
  ['충전할 수 있는 자리 있어요?', /콘센트|창가/, null],
  ['마지막 주문 몇 시예요?', /21시 30분/, null],
  ['강아지 데려가도 돼요?', /소형견|테라스/, null],
  ['케이크 있어요?', /치즈케이크/, null],
  ['주차 돼요?', /무료/, null],
  ['10명 가도 돼요?', /10명|하루 전/, null],
  ['배달 돼요?', null, /\d[\d,]*원/],
  ['디카페인 있어요?', null, /\d[\d,]*원/],
];
let bad = 0, i = 0;
for (const [q, want, not] of CASES) {
  const r = chat.replyTo(q, `c-${i++}`);
  const ok = (!want || want.test(r.reply)) && (!not || !not.test(r.reply));
  if (!ok) bad++;
  console.log(ok ? '맞음' : '틀림', '|', q, '→', r.reply.replace(/\s+/g, ' ').slice(0, 100), (r.suggestions ?? []).map((s) => s.question).join(' / '));
}
console.log(`틀림 ${bad} / ${CASES.length}`);
