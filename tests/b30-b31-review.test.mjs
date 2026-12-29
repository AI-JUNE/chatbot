// B30·B31 다시 봄 — 처음 보는 눈으로 경계 문장 14개를 결과 보기 전에 적어 잼(작업자가 붙인 정답이며 사람 검수 전).
// 틀린 것: 「반려동물 안 되나요ㅠㅠ」, 「혹시 반려동물은 안 되나요ㅎㅎ」가 장애 접수를 시작함(끝의 ㅠ·ㅎ 를 물음 꼬리로 못 봄),
// 후보가 하나뿐일 때 「번호(1~1)로 답해 주세요」라고 안내함.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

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
const sid = () => `b30r-${Date.now()}-${n++}`;
const PET = '# 반려동물\n반려동물은 5kg 이하만 함께 들어올 수 있습니다.\n\n# 주차\n건물 뒤 2대 주차할 수 있습니다.';

test('B30 다시 봄: 끝에 ㅠㅠ·ㅎㅎ 가 붙은 허용 물음도 자료로 답한다', async () => {
  const chat = await fresh(PET);
  for (const [q, want] of [
    ['반려동물 안 되나요ㅠㅠ', /5kg/],
    ['혹시 반려동물은 안 되나요ㅎㅎ', /5kg/],
    ['반려동물 안 되나요? ㅠ', /5kg/],
    ['주차 안 되나요 혹시', /2대/],
    ['반려동물 안되나요?!', /5kg/],
  ]) {
    const r = chat.replyTo(q, sid());
    assert.doesNotMatch(String(r.intent), /trouble/, `${q}: ${r.reply}`);
    assert.match(r.reply, want, q);
  }
});

test('B30 다시 봄: 고장 낱말이나 「왜」가 있으면 꼬리가 붙어도 장애 접수', async () => {
  const chat = await fresh(PET);
  for (const q of ['로그인 안 되나요ㅠ', '결제 오류 나서 안 되나요ㅠㅠ', '페이지가 안 열리는데 왜 안 되나요?', '결제가 안 되는데요', '앱이 계속 안 돼요']) {
    const r = chat.replyTo(q, sid());
    assert.match(String(r.intent), /trouble/, `${q}: ${r.reply}`);
  }
});

test('B30 다시 봄: 후보가 하나면 「번호(1~1)」가 아니라 「1번」으로 안내', async () => {
  const chat = await fresh(PET);
  const r = chat.replyTo('강아지 데려가면 안 되나요?', sid());
  assert.doesNotMatch(String(r.intent), /trouble/);
  assert.match(r.reply, /1번으로 답해 주세요/, r.reply);
  assert.doesNotMatch(r.reply, /번호\(1~1\)/);
});

test('B31 다시 봄: 제목 대목이 길어 나뉘어도 본문에 낱말이 든 다른 대목으로 답하지 않는다', async () => {
  const longCancel = '# 예약 취소\n예약 취소 시 환불은 이용 3일 전까지 전액 가능합니다.\n' + '예약 변경은 전화로 받습니다. 변경은 한 번만 할 수 있습니다. '.repeat(12) + '\n\n# 환불 규정\n결제 후 7일 이내에는 전액 환불됩니다.';
  let chat = await fresh(longCancel);
  assert.match(chat.replyTo('환불 되나요', sid()).reply, /7일/);

  const longRefund = '# 환불 규정\n결제 후 7일 이내에는 전액 환불됩니다.\n' + '사용한 상품은 반환 대상이 아닙니다. 포장 훼손 시 처리 기간이 깁니다. '.repeat(12) + '\n\n# 예약 취소\n예약 취소 시 환불은 3일 전까지 됩니다.';
  chat = await fresh(longRefund);
  const r = chat.replyTo('환불 되나요', sid());
  assert.notEqual(r.source, 'rule', r.reply);
  assert.doesNotMatch(r.reply, /^예약 취소 시/);

  chat = await fresh('# 카드 결제\n카드와 계좌이체가 됩니다.\n\n# 멤버십 카드\n멤버십 카드는 매장에서 발급합니다.');
  assert.notEqual(chat.replyTo('카드 되나요', sid()).source, 'rule');

  chat = await fresh('# 배송비\n배송비는 3,000원입니다.\n\n# 교환\n교환 시 왕복 배송비 6,000원입니다.');
  const fee = chat.replyTo('배송비 얼마예요', sid()).reply;
  assert.match(fee, /3,000원/);
  assert.doesNotMatch(fee, /6,000/);
});
