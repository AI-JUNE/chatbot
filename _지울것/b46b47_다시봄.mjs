// B46·B47 다시 봄(12-29 20시 반). 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
async function fresh(doc) {
  process.env.STORAGE_DRIVER = 'memory';
  const ALL = ['chat', ...NAMES];
  const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
  const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
  const chat = await importLib('chat', NAMES);
  store.resetKB();
  if (doc) {
    const res = ingest.ingestDocument(doc, { title: '가게 안내', category: '문서', maxChars: 500 });
    store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  }
  return chat;
}
let n = 0;
const sid = () => `rv-${Date.now()}-${n++}`;
const DENT = '치아미백: 1회 15만 원\n임플란트: 1개 120만 원부터';
const NAIL = ['영업시간: 매일 11시~21시, 매주 화요일 휴무', '젤네일: 기본 45,000원, 아트 추가 1만 원부터', '젤제거: 타샵 제거 15,000원, 당샵 시술 후 제거 무료', '페디큐어: 55,000원', '주차: 건물 뒤 공영주차장 이용(30분 1,000원)'].join('\n');
const PAY = `${NAIL}\n결제: 카드, 현금, 지역화폐 가능(할부는 5만 원 이상)`;
// [문서, 질문, 있어야 할 것(정규식 또는 null), 없어야 할 것]
const CASES = [
  [DENT, '그럼 미백 비용이 얼마인가요?', /15만/, null],
  [DENT, '그러면 미백 얼마예요?', /15만/, null],
  [DENT, '저기요 미백 가격 알려주세요', /15만/, null],
  [DENT, '아 미백 비용은요?', /15만/, null],
  [DENT, '잇몸 미백 얼마예요?', null, /15만/],
  [NAIL, '결제 어떻게 해요?', null, /계약서|견적/],
  [NAIL, '결제 방법 알려주세요', null, /계약서|견적/],
  [NAIL, '포인트 카드 있어요?', null, /계약서|견적/],
  [NAIL, '현금영수증 돼요?', null, /계약서|견적/],
  ['', '결제 방법 알려주세요', /계약서|견적/, null],
  [PAY, '결제 어떻게 해요?', /지역화폐/, null],
  [PAY, '결제 방법 알려주세요', /지역화폐/, null],
];
let bad = 0;
for (const [doc, q, want, not] of CASES) {
  const chat = await fresh(doc);
  const r = chat.replyTo(q, sid());
  const ok = (!want || want.test(r.reply)) && (!not || !not.test(r.reply));
  if (!ok) bad++;
  console.log(ok ? '맞음' : '틀림', '|', q, '→', r.reply.replace(/\s+/g, ' ').slice(0, 110));
}
console.log(`틀림 ${bad} / ${CASES.length}`);
