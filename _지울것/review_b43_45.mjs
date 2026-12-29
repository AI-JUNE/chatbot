// B43~B45 다시 보기(12-29 19시). 기대값은 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);
function load(doc, title) {
  store.resetKB();
  const res = ingest.ingestDocument(doc, { title, category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
}
let n = 0;
const sid = () => `rv-${n++}`;

const DENTAL = [
  '진료시간: 평일 9시 30분~18시 30분, 토요일 9시 30분~14시',
  '스케일링: 건강보험 적용 시 약 15,000원 (연 1회)',
  '임플란트: 1개 120만 원부터, 상담 후 확정',
  '치아미백: 1회 15만 원',
  '주차: 건물 지하 주차장 2시간 무료',
].join('\n');
const ACADEMY = [
  '수업 시간: 평일 15시~22시, 토요일 10시~17시',
  '초등반: 주 3회 월 28만 원',
  '중등반: 주 3회 월 35만 원',
  '환불: 수강 시작 전 전액, 1/3 경과 전 2/3 환불',
].join('\n');

// [문서, 질문, 나와야 할 것(정규식|null), 나오면 안 되는 것]
const CASES = [
  [DENTAL, '교정상담 받을 수 있어요?', null, /120만/],
  [DENTAL, '인비절라인 상담 돼요?', null, /120만/],
  [DENTAL, 'invisalign 상담 돼요?', null, /120만/],
  [DENTAL, '미백 비용이 얼마인가요?'.normalize('NFD'), /15만/, null],
  [DENTAL, '치아 미백 비용 얼마예요?', /15만/, null],
  [DENTAL, '자가미백 키트 가격 얼마예요?', null, /15만 원/],
  [DENTAL, '임플란트 상담 받을 수 있어요?', /120만/, null],
  [DENTAL, '', null, null],
  [DENTAL, '미백 '.repeat(800) + '얼마예요?', null, null],
  [ACADEMY, '초등학교 근처예요?', null, /28만/],
  [ACADEMY, '초등학생 수강료 얼마예요?', /28만/, /2\/3/],
  [ACADEMY, '중학생 학원비 얼마예요?', /35만/, null],
  [ACADEMY, '병원비 얼마예요?', null, /28만|35만/],
  [ACADEMY, '초등반 수강료 얼마예요?', /28만/, null],
  [ACADEMY, '고등학생 수강료 얼마예요?', null, /28만|35만|2\/3|견적/],
];

let bad = 0;
for (const [doc, q, want, not] of CASES) {
  load(doc, doc === DENTAL ? '치과 안내' : '학원 안내');
  let r;
  const t0 = Date.now();
  try { r = chat.replyTo(q, sid()); } catch (e) { console.log('오류', JSON.stringify(q.slice(0, 30)), e.message); bad++; continue; }
  const ms = Date.now() - t0;
  const reply = r.reply ?? '';
  const ok = (!want || want.test(reply)) && (!not || !not.test(reply));
  if (!ok) bad++;
  console.log(ok ? '맞음' : '틀림', `${ms}ms`, JSON.stringify(q.slice(0, 30)), '→', reply.slice(0, 90).replace(/\n/g, ' '), (r.suggestions ?? []).map((s) => s.question).join(' / '));
}
console.log('틀림', bad, '/', CASES.length);
