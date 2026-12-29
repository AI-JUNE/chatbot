// 처음 온 손님 길 살펴보기(12-29 밤 10시): 동물병원 안내. 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);

const DOC = [
  '진료시간: 평일 10시~20시, 토요일 10시~17시, 일요일 휴진',
  '야간 응급: 진료하지 않음, 가까운 24시 병원 안내',
  '예방접종: 강아지 종합백신 30,000원, 고양이 종합백신 35,000원',
  '중성화 수술: 강아지 수컷 200,000원부터, 고양이 수컷 150,000원부터',
  '건강검진: 기본 검진 100,000원',
  '미용: 하지 않음',
  '주차: 건물 지하 1시간 무료',
].join('\n');

const CASES = [
  ['진료 몇 시까지 해요?', /10시~20시|진료시간/, /09:00|18:00/],
  ['일요일에도 진료해요?', /일요일 휴진|진료시간/, /09:00|18:00/],
  ['밤에 응급으로 가도 돼요?', /야간 응급|24시/, /09:00|18:00/],
  ['강아지 예방접종 얼마예요?', /30,000/, /200,000/],
  ['고양이 백신 비용', /35,000|예방접종/, /150,000/],
  ['고양이 중성화 얼마예요?', /150,000|중성화/, /35,000원, /],
  ['건강검진 비용 알려주세요', /100,000/, /30,000/],
  ['미용도 해요?', /하지 않음|미용/, /\d[\d,]*원/],
  ['주차 돼요?', /지하/, /\d[\d,]*원/],
  ['스케일링 해요?', null, /\d[\d,]*원/],
  ['토요일 몇 시까지 해요?', /17시|진료시간/, /09:00|18:00/],
  ['접종 하려면 예약해야 돼요?', /예방접종|예약/, /200,000/],
  ['고양이 건강검진 얼마예요?', /100,000|건강검진/, /35,000|150,000/],
  ['토끼도 진료하나요?', null, /\d[\d,]*원/],
  ['몇 시에 문 열어요?', /10시|진료시간/, /09:00|18:00/],
];
store.resetKB();
const res = ingest.ingestDocument(DOC, { title: '가게 안내', category: '문서', maxChars: 500 });
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
let bad = 0;
let k = 0;
for (const [q, want, never] of CASES) {
  const r = chat.replyTo(q, `pv-${k++}`);
  const sug = (r.suggestions ?? []).map((s) => s.question).join(' | ');
  const ok = (want ? want.test(`${r.reply} || ${sug}`) : true) && !never.test(r.reply);
  if (!ok) bad += 1;
  console.log(`${ok ? '맞음' : '틀림'} | ${q} | ${r.reply.replace(/\s+/g, ' ').slice(0, 90)} | 후보: ${sug.slice(0, 80)}`);
}
console.log(`틀림 ${bad} / ${CASES.length}`);
