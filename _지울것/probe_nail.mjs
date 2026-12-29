// 처음 온 손님 길 살펴보기(12-29 19시 반): 네일숍 안내. 기대는 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);
const DOC = [
  '영업시간: 매일 11시~21시, 매주 화요일 휴무',
  '젤네일: 기본 45,000원, 아트 추가 1만 원부터',
  '젤제거: 타샵 제거 15,000원, 당샵 시술 후 제거 무료',
  '페디큐어: 55,000원',
  '예약: 네이버 예약 또는 전화 02-555-1234, 당일 예약 가능',
  '노쇼: 연락 없이 오지 않으면 다음 예약 시 예약금 1만 원',
  'AS: 시술 후 7일 이내 들뜸은 무료 보수',
  '주차: 건물 뒤 공영주차장 이용(30분 1,000원)',
  '위치: 연남로 33, 2층',
].join('\n');
store.resetKB();
const res = ingest.ingestDocument(DOC, { title: '네일숍 안내', category: '문서', maxChars: 500 });
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));

const CASES = [
  ['젤네일 얼마예요?', /45,000/, null],
  ['젤 네일 가격 알려주세요', /45,000/, null],
  ['손톱 젤 얼마에요?', /45,000/, null],
  ['발 네일 얼마예요?', /55,000/, null],
  ['젤 지우는 데 얼마예요?', /15,000|무료/, null],
  ['다른 데서 한 거 제거해 주나요?', /15,000/, null],
  ['화요일에 해요?', /화요일 휴무/, null],
  ['일주일 만에 떨어졌어요', /7일|보수/, null],
  ['AS 돼요?', /7일/, null],
  ['예약금 있어요?', /예약금/, null],
  ['오늘 예약 돼요?', /당일 예약/, null],
  ['속눈썹 연장도 해요?', null, /45,000|55,000|15,000|1만 원/],
  ['남자도 받을 수 있어요?', null, /45,000|55,000/],
  ['주차 요금 얼마예요?', /1,000원/, null],
  ['몇 층이에요?', /2층/, null],
  ['카드 돼요?', null, /45,000|55,000/],
];
let bad = 0;
for (const [q, want, not] of CASES) {
  const r = chat.replyTo(q, `p-${Math.random()}`);
  const reply = r.reply ?? '';
  const ok = (!want || want.test(reply)) && (!not || !not.test(reply));
  if (!ok) bad++;
  console.log(ok ? '맞음' : '틀림', q, '→', reply.slice(0, 80).replace(/\n/g, ' '), '|', (r.suggestions ?? []).map((s) => s.question).join(' / '));
}
console.log('틀림', bad, '/', CASES.length);
