// B42 — 「예약 안 하고 가도 돼요?」가 예약 접수 규칙(`예약.*하고`)에 걸려 예약 양식(성함 묻기)을 시작하던 것(재현함, 미용실 12문장).
// 예약이 필요한지 묻는 말은 올린 안내의 예약 대목으로 답한다. 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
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
const sid = () => `b42-${Date.now()}-${n++}`;
const SALON = '영업시간: 매일 10시~20시\n예약: 네이버 예약 또는 전화 02-333-4444, 예약 없이 오셔도 빈자리가 있으면 됩니다\n주차: 건물 앞 2대 가능';

test('B42: 예약이 필요한지 묻는 말은 접수 양식을 시작하지 않고 예약 대목으로 답한다', async () => {
  const chat = await fresh(SALON);
  for (const q of ['예약 안 하고 가도 돼요?', '예약 없이 가도 되나요?', '예약 꼭 해야 돼요?', '예약 필수예요?']) {
    const r = chat.replyTo(q, sid());
    assert.ok(!String(r.intent).startsWith('form:'), `${q} => ${r.intent}`);
    assert.doesNotMatch(r.reply, /성함/, q);
    assert.match(r.reply, /빈자리|네이버 예약/, q);
  }
});

test('B42: 예약을 하려는 말은 그대로 예약 접수 규칙', async () => {
  const rules = await importLib('rules', ['normalize', 'text']);
  const pick = (t) => rules.RULES.find((r) => (!r.deny || !r.deny.test(t)) && r.test.test(t))?.intent;
  for (const q of ['예약하려고요', '예약 가능한가요', '예약해 주세요', '내일 예약하고 싶어요']) assert.equal(pick(q), 'reservation', q);
  assert.notEqual(pick('예약 안 하고 가도 돼요?'), 'reservation');
});

// 다시 봄(12-29 17시 반): 「하고 + 가야」 꼴은 deny 에 없어 양식을 시작했다(재현함). 기대값은 결과 보기 전에 적었다.
test('B42 다시 봄: 「예약하고 가야 하나요?」 꼴도 필요한지 묻는 말, 「꼭 하고 싶어요」는 접수', async () => {
  const chat = await fresh(SALON);
  for (const q of ['예약 꼭 하고 가야 돼요?', '예약하고 가야 하나요?', '예약하고 와야 돼요?', '미리 예약을 하고 방문해야 하나요?']) {
    const r = chat.replyTo(q, sid());
    assert.ok(!String(r.intent).startsWith('form:'), `${q} => ${r.intent}`);
    assert.match(r.reply, /빈자리|네이버 예약/, q);
  }
  const rules = await importLib('rules', ['normalize', 'text']);
  const pick = (t) => rules.RULES.find((r) => (!r.deny || !r.deny.test(t)) && r.test.test(t))?.intent;
  for (const q of ['예약 꼭 하고 싶어요', '예약하고 갈게요', '토요일 예약하고 싶은데 가능해요?']) assert.equal(pick(q), 'reservation', q);
});
