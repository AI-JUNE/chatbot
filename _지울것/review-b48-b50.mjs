// B48~B50 다시 보기(12-29 밤). 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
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
const GYM = [
  '운영시간: 평일 06시~24시, 주말 08시~20시, 명절 당일 휴관',
  '회원권: 1개월 70,000원, 3개월 180,000원, 12개월 600,000원',
  'PT: 10회 550,000원, 20회 1,000,000원',
  '일일권: 15,000원',
  '락커: 월 10,000원, 운동복 대여 월 10,000원',
  '주차: 건물 지하 2시간 무료',
].join('\n');
const CAFE = [
  '영업시간: 매일 10시~22시, 라스트오더 21시 30분',
  '아메리카노: 4,500원, 샷 추가 500원',
  '카페라떼: 5,000원, 오트밀크 변경 500원',
  '와이파이: 비밀번호는 영수증에 적혀 있어요',
  '콘센트: 창가 자리와 2층 바 자리에 있어요',
  '주차: 건물 앞 2대, 1시간 무료',
].join('\n');

// [문서, 질문, 맞음 기준(답 또는 후보), 나오면 안 되는 것]
const CASES = [
  [GYM, '일요일엔 해요?', /08시~20시|운영시간/, /550,000/],
  [GYM, '일요일에는 해요?', /08시~20시|운영시간/, /550,000/],
  [GYM, '주말엔 해요?', /08시~20시|운영시간/, /550,000/],
  [GYM, '토요일날도 해요?', /08시~20시|운영시간/, /550,000/],
  [GYM, '일요일도 하나요ㅠ', /08시~20시|운영시간/, /550,000/],
  [GYM, '일요일 몇 시까지 해요?', /08시~20시|운영시간/, /550,000/],
  [GYM, '피티 받으려면 얼마예요?', /550,000|PT/, /70,000/],
  [GYM, 'pt 비용 알려주세요', /550,000|PT/, /70,000/],
  [GYM, '사물함 따로 돈 내요?', /10,000|락커/, /550,000/],
  [GYM, '샤워실 있어요?', null, /\d[\d,]*원/],
  [CAFE, '아아 한 잔 얼마예요?', /4,500|아메리카노/, /5,000/],
  [CAFE, '아메리카노 있어요?', /4,500|아메리카노/, /콘센트|와이파이/],
  [CAFE, '와이파이 있어요?', /영수증|와이파이/, /콘센트/],
  [CAFE, '주차 없어요?', /1시간 무료|주차/, /4,500/],
  [CAFE, '일요일에도 해요?', /10시~22시|영업시간/, /4,500/],
  [CAFE, '아메리칸 브렉퍼스트 있어요?', null, /4,500/],
];
let bad = 0;
let sidN = 0;
for (const [doc, q, want, never] of CASES) {
  load(doc);
  const r = chat.replyTo(q, `rv-${sidN++}`);
  const sug = (r.suggestions ?? []).map((s) => s.question).join(' | ');
  const all = `${r.reply} || ${sug}`;
  const okWant = want ? want.test(all) : true;
  const okNever = !never.test(r.reply);
  const ok = okWant && okNever;
  if (!ok) bad += 1;
  console.log(`${ok ? '맞음' : '틀림'} | ${q} | ${r.reply.replace(/\s+/g, ' ').slice(0, 90)} | 후보: ${sug.slice(0, 80)}`);
}
console.log(`틀림 ${bad} / ${CASES.length}`);
