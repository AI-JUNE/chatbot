// B40 — 가게 안내의 「동반 가능」, 「아기 의자」, 「브레이크타임」을 손님이 다른 말로 물으면 못 찾던 것(재현함, B39 의 16문장 중 3개).
// 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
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
  const res = ingest.ingestDocument(doc, { title: '가게 안내', category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  return chat;
}

let n = 0;
const sid = () => `b40-${Date.now()}-${n++}`;
const SHOP = [
  '영업시간: 평일 11시~22시 (브레이크타임 15시~17시)',
  '반려동물: 테라스석만 동반 가능',
  '키즈: 아기 의자 2개 있음',
  '로그인: 회원 아이디는 휴대폰 번호입니다',
].join('\n');

test('B40: 「강아지 데려가도 돼요?」는 반려동물 대목으로 답한다', async () => {
  const chat = await fresh(SHOP);
  const r = chat.replyTo('강아지 데려가도 돼요?', sid());
  assert.equal(r.source, 'kb', r.reply);
  assert.match(r.reply, /테라스석/);
});

test('B40: 「애기랑 가도 돼요?」, 「점심시간에 쉬어요?」는 맞는 대목이 답이나 첫 후보로 나온다', async () => {
  const chat = await fresh(SHOP);
  for (const [q, want] of [['애기랑 가도 돼요?', /키즈|아기/], ['점심시간에 쉬어요?', /영업시간|브레이크/]]) {
    const r = chat.replyTo(q, sid());
    const shown = r.source === 'kb' ? r.reply : (r.suggestions ?? [])[0]?.question ?? '';
    assert.match(shown, want, `${q} => ${r.source} ${r.reply}`);
  }
});

test('B40: 「아이디」는 아기 대목으로 가지 않고, 없는 「고양이 호텔」은 지어내지 않는다', async () => {
  const chat = await fresh(SHOP);
  assert.doesNotMatch(chat.replyTo('아이디가 뭐예요?', sid()).reply, /아기 의자/);
  const r = chat.replyTo('고양이 호텔 있어요?', sid());
  assert.notEqual(r.source, 'kb');
});
