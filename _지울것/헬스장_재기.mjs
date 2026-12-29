// 처음 온 손님 길 살펴보기(12-29 20시 40분): 헬스장 안내. 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
async function fresh(doc) {
  process.env.STORAGE_DRIVER = 'memory';
  const ALL = ['chat', ...NAMES];
  const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
  const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
  const chat = await importLib('chat', NAMES);
  store.resetKB();
  const res = ingest.ingestDocument(doc, { title: '가게 안내', category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  return chat;
}
let n = 0;
const sid = () => `gym-${Date.now()}-${n++}`;
const GYM = [
  '운영시간: 평일 06시~24시, 주말 08시~20시, 명절 당일 휴관',
  '회원권: 1개월 70,000원, 3개월 180,000원, 12개월 600,000원',
  'PT: 10회 550,000원, 20회 1,000,000원',
  '일일권: 15,000원',
  '락커: 월 10,000원, 운동복 대여 월 10,000원',
  '샤워실: 남녀 구분, 수건과 샴푸 제공',
  '주차: 건물 지하 2시간 무료',
  '홀딩: 3개월 이상 회원권은 최대 30일까지 정지 가능',
  '환불: 이용 시작 후에는 이용 일수와 위약금 10%를 빼고 환불',
].join('\n');
// [질문, 있어야 할 것, 없어야 할 것]
const CASES = [
  ['한 달 회원권 얼마예요?', /70,000/, null],
  ['3개월 등록하면 얼마예요?', /180,000/, null],
  ['피티 가격 알려주세요', /550,000/, null],
  ['하루만 운동할 수 있어요?', /15,000/, null],
  ['사물함 있어요?', /락커|10,000/, null],
  ['운동복 빌려줘요?', /운동복/, null],
  ['수건 줘요?', /수건/, null],
  ['주말에 몇 시까지 해요?', /20시/, null],
  ['일요일에도 해요?', /주말|08시/, null],
  ['회원권 정지할 수 있어요?', /30일/, null],
  ['환불 되나요?', /위약금/, null],
  ['주차 돼요?', /무료/, null],
  ['수영장 있어요?', null, /\d[\d,]*원/],
  ['요가 수업 있어요?', null, /\d[\d,]*원/],
  ['GX 시간표 알려주세요', null, /06시|\d[\d,]*원/],
];
let bad = 0;
const chat = await fresh(GYM);
for (const [q, want, not] of CASES) {
  const r = chat.replyTo(q, sid());
  const ok = (!want || want.test(r.reply)) && (!not || !not.test(r.reply));
  if (!ok) bad++;
  console.log(ok ? '맞음' : '틀림', '|', q, '→', r.reply.replace(/\s+/g, ' ').slice(0, 110));
}
console.log(`틀림 ${bad} / ${CASES.length}`);
