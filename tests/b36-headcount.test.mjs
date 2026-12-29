// B36 — 가게 안내에 「단체: 20명까지 예약 가능」, 「정원 6명」을 올려도 「몇 명까지 돼요?」, 「인원 제한 있어요?」,
// 「10명 가도 돼요?」, 「한 반에 몇 명이에요?」가 「질문을 정확히 이해하지 못했습니다」로 가던 것(재현함, 11개 중 6개 틀림).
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
const sid = () => `b36-${Date.now()}-${n++}`;
const SHOP = '영업시간: 매일 11시~22시\n단체: 20명까지 예약 가능\n좌석: 4인석 6개, 룸 2개(최대 8명)\n주차: 건물 지하 1시간 무료\n메뉴: 파스타 15,000원';

test('B36: 사람 수를 물으면 올린 단체·인원 대목으로 답한다', async () => {
  let chat = await fresh(SHOP);
  for (const q of ['몇 명까지 돼요?', '인원 제한 있어요?', '10명 가도 돼요?']) {
    const r = chat.replyTo(q, sid());
    assert.equal(r.source, 'kb', `${q}: ${r.reply}`);
    assert.match(r.reply, /20명/, q);
  }
  chat = await fresh('# 수업 안내\n그룹 수업은 정원 6명입니다.\n\n# 가격\n10회 25만 원');
  assert.match(chat.replyTo('한 반에 몇 명이에요?', sid()).reply, /6명/);
});

test('B36: 고칠 때 보지 않은 꼴 — 「15인 이상」, 「수용 인원: 최대 30명」', async () => {
  let chat = await fresh('# 단체 예약\n15인 이상은 전화로 문의해 주세요.\n\n# 주차\n건물 앞 2대');
  assert.match(chat.replyTo('인원 몇 명까지 받아요?', sid()).reply, /15인/);
  chat = await fresh('수용 인원: 최대 30명\n영업시간: 10시~22시');
  assert.match(chat.replyTo('몇 명 들어가요?', sid()).reply, /30명/);
});

test('B36: 사람 수가 적힌 대목이 없거나 자료가 없으면 지어내지 않고, 「몇 분」, 「몇 인분」은 사람 수가 아니다', async () => {
  let chat = await fresh('영업시간: 매일 11시~22시\n주차: 건물 지하 1시간 무료');
  assert.equal(chat.replyTo('몇 명까지 돼요?', sid()).source, 'fallback');
  chat = await fresh(null);
  assert.doesNotMatch(chat.replyTo('몇 명까지 돼요?', sid()).reply, /20명/);
  chat = await fresh(SHOP);
  assert.doesNotMatch(chat.replyTo('몇 분 걸려요?', sid()).reply, /20명/);
  assert.doesNotMatch(chat.replyTo('몇 인분이에요?', sid()).reply, /20명/);
  assert.match(chat.replyTo('주차 되나요?', sid()).reply, /지하 1시간/);
});
