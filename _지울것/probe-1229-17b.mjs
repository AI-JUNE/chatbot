// B41·B39 다시 보기 재현 2(12-29 17시 반). 기대는 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전).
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
let n = 0;
const CAFE = '커피: 4,500원\n차: 5,000원\n영업시간: 매일 10시~22시';
const SALON = '커트: 남성 18,000원\n펌: 70,000원부터\n염색: 60,000원부터';
const PC = '룸: 1시간 30,000원\n음료: 3,000원\n영업시간: 매일 11시~23시';
const CASES = [
  [CAFE, '주차 가격 얼마예요?', null, /5,000/],
  [CAFE, '주차 요금 있어요?', null, /5,000/],
  [CAFE, '세차 비용 얼마예요?', null, /5,000/],
  [CAFE, '녹차 가격 얼마예요?', /5,000/, null],
  [CAFE, '커피 얼마예요?', /4,500/, null],
  [SALON, '남자 커트 얼마예요?', /18,000/, null],
  [SALON, '펌 가격이요', /70,000/, null],
  [SALON, '두피 케어 가격 얼마예요?', null, /18,000|70,000|60,000/],
  [PC, '파티룸 대관 가격 얼마예요?', null, /30,000/],
  [PC, '룸 가격 얼마예요?', /30,000/, null],
  [PC, '음료 반입 비용 있어요?', null, /3,000원/],
  ['위치: 망원역 2번 출구 도보 3분\n영업시간: 매일 10시~22시', '역에서 얼마나 걸려요?', /도보 3분/, null],
  ['위치: 서울 마포구 망원로 10\n영업시간: 매일 10시~22시', '역에서 얼마나 걸려요?', null, /2~3주|도입/],
];
for (const [doc, q, want, bad] of CASES) {
  load(doc);
  const r = chat.replyTo(q, `p17b-${n++}`);
  const reply = r.reply.replace(/\s+/g, ' ').slice(0, 120);
  const ok = (!want || want.test(r.reply)) && (!bad || !bad.test(r.reply));
  console.log(ok ? '맞음' : '틀림', '|', q, '|', r.source, r.intent, '|', reply, '| 후보', (r.suggestions ?? []).map((s) => s.question).join(' / '));
}
