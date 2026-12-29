// B37 — 손님 말이 검색어보다 짧으면 못 찾던 것(재현함): 가게 안내 「좌석: 4인석 6개, 룸 2개」, 「반려동물: 테라스석만 동반 가능」에
// 「테라스 있어요?」(검색어 「테라스석」), 「룸 있어요?」(한 글자라 검색어에 없음)가 「이해하지 못했습니다」로 갔다.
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
  if (doc) {
    const res = ingest.ingestDocument(doc, { title: '가게 안내', category: '문서', maxChars: 500 });
    store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  }
  return chat;
}

let n = 0;
const sid = () => `b37-${Date.now()}-${n++}`;
const SHOP = '영업시간: 매일 11시~22시\n좌석: 4인석 6개, 룸 2개\n반려동물: 테라스석만 동반 가능\n주차: 건물 지하 1시간 무료\n메뉴: 파스타 15,000원, 피자 18,000원';

test('B37: 검색어보다 짧은 말(테라스 → 테라스석), 한 글자 말(룸)도 그 대목으로 답한다', async () => {
  const chat = await fresh(SHOP);
  const cases = [
    ['테라스 있어요?', /테라스석/],
    ['룸 있어요?', /룸 2개/],
    ['테라스 자리 있나요?', /테라스석/],
    ['룸 몇 개예요?', /룸 2개/],
    ['파스타 있어요?', /15,000원/],
    ['피자 얼마예요?', /18,000원/],
    ['주차 되나요?', /지하 1시간/],
  ];
  for (const [q, re] of cases) {
    const r = chat.replyTo(q, sid());
    assert.equal(r.source, 'kb', `${q}: ${r.reply}`);
    assert.match(r.reply, re, q);
  }
});

test('B37: 고칠 때 보지 않은 꼴 — 「키즈 있어요?」 → 키즈존, 「수유 되나요?」 → 수유실', async () => {
  const chat = await fresh('# 시설\n키즈존과 수유실이 있습니다.\n\n# 주차\n건물 앞 2대');
  assert.match(chat.replyTo('키즈 있어요?', sid()).reply, /키즈존/);
  assert.match(chat.replyTo('수유 되나요?', sid()).reply, /수유실/);
  assert.doesNotMatch(chat.replyTo('놀이방 있어요?', sid()).reply, /키즈존/);
});

test('B37: 없는 것은 지어내지 않고, 한 글자는 낱말 전체가 같을 때만, 맞는 대목이 여럿이면 고르지 않는다', async () => {
  let chat = await fresh(SHOP);
  for (const q of ['스테이크 있어요?', '와인 있어요?', '키즈룸 있어요?', '석 있어요?']) {
    const r = chat.replyTo(q, sid());
    assert.notEqual(r.source, 'kb', `${q}: ${r.reply}`);
  }
  // 「테라스」가 두 대목 본문에 있고 제목에는 없다 → 어느 쪽인지 고르지 않는다.
  chat = await fresh('좌석: 테라스석 4개\n반려동물: 테라스석만 동반 가능');
  assert.notEqual(chat.replyTo('테라스 있어요?', sid()).source, 'kb');
  // 자료가 없으면 그대로.
  chat = await fresh(null);
  assert.doesNotMatch(chat.replyTo('룸 있어요?', sid()).reply, /룸 2개/);

  const kn = await importLib('knowledge', ['normalize', 'limits', 'prose']);
  const doc = { id: 'doc_a', question: '좌석에 대해 알려주세요', answer: '좌석: 룸 2개', category: '문서', keywords: ['좌석'] };
  assert.equal(kn.matchDocShortWord('룸 있어요?', [doc]).entry.id, 'doc_a');
  assert.equal(kn.matchDocShortWord('룸 있어요?', [{ ...doc, id: 'kb_a' }]), null, '올린 문서만 본다');
  assert.equal(kn.matchDocShortWord('있어요?', [doc]), null, '핵심 낱말이 없으면 답하지 않는다');
  assert.equal(kn.matchDocShortWord('', [doc]), null);
});
