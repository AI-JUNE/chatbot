// B30·B31 다시 봄 — 기대값은 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);
let n = 0;
const sid = () => `probe-${n++}`;
function load(doc) {
  store.resetKB();
  if (!doc) return;
  const res = ingest.ingestDocument(doc, { title: '가게 안내', category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  return res.candidates.map((c) => c.question);
}

let ok = 0, bad = 0;
function check(name, cond, r) {
  if (cond) ok++; else bad++;
  console.log(`${cond ? 'O' : 'X'} ${name} | intent=${r.intent} src=${r.source} | ${String(r.reply).replace(/\n/g, ' / ').slice(0, 140)}`);
}

// ---- B30: 허용 물음(장애 아님) ----
const PET = '# 반려동물\n반려동물은 5kg 이하만 함께 들어올 수 있습니다.\n\n# 주차\n건물 뒤 2대 주차할 수 있습니다.';
load(PET);
for (const [q, want] of [
  ['반려동물 안 되나요ㅠㅠ', /5kg/],
  ['혹시 반려동물은 안 되나요ㅎㅎ', /5kg/],
  ['주차 안 되나요 혹시', /2대/],
  ['강아지 데려가면 안 되나요?', /5kg/],
  ['반려동물 안되나요?!', /5kg/],
]) {
  const r = chat.replyTo(q, sid());
  check(`B30 허용: ${q}`, !/trouble/.test(String(r.intent)) && want.test(r.reply), r);
}
// ---- B30: 고장 신고(장애 접수 그대로) ----
for (const q of ['결제가 안 되는데요', '페이지가 안 열리는데 왜 안 되나요?', '앱이 계속 안 돼요', '로그인 안 되나요ㅠ', '결제 오류 나서 안 되나요']) {
  const r = chat.replyTo(q, sid());
  check(`B30 장애: ${q}`, /trouble/.test(String(r.intent)), r);
}

// ---- B31 ----
const longCancel = '# 예약 취소\n' + '예약 취소 시 환불은 이용 3일 전까지 전액 가능합니다.\n' + '예약 변경은 전화로 받습니다. 변경은 한 번만 할 수 있습니다. '.repeat(12) + '\n\n# 환불 규정\n결제 후 7일 이내에는 전액 환불됩니다.';
console.log('P1 질문들:', load(longCancel));
{
  const r = chat.replyTo('환불 되나요', sid());
  check('B31 P1 긴 「예약 취소」 + 짧은 「환불 규정」 → 7일', /7일/.test(r.reply), r);
}
const longRefund = '# 환불 규정\n결제 후 7일 이내에는 전액 환불됩니다.\n' + '사용한 상품은 반환 대상이 아닙니다. 포장 훼손 시 처리 기간이 깁니다. '.repeat(12) + '\n\n# 예약 취소\n예약 취소 시 환불은 3일 전까지 됩니다.';
console.log('P2 질문들:', load(longRefund));
{
  const r = chat.replyTo('환불 되나요', sid());
  check('B31 P2 긴 「환불 규정」 → 규정 대목이나 후보, 기본 안내 아님', r.source !== 'rule' && !/^예약 취소 시/.test(r.reply), r);
}
load('# 카드 결제\n카드와 계좌이체가 됩니다.\n\n# 멤버십 카드\n멤버십 카드는 매장에서 발급합니다.');
{
  const r = chat.replyTo('카드 되나요', sid());
  check('B31 P3 제목 둘에 「카드」 → 후보(찍지 않음)', r.source !== 'rule', r);
}
load('# 배송비\n배송비는 3,000원입니다.\n\n# 교환\n교환 시 왕복 배송비 6,000원입니다.');
{
  const r = chat.replyTo('배송비 얼마예요', sid());
  check('B31 P4 「배송비 얼마예요」 → 3,000원', /3,000원/.test(r.reply) && !/6,000/.test(r.reply), r);
}
console.log(`맞음 ${ok} / 틀림 ${bad}`);
