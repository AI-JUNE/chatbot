// B36·B37 다시 봄(12-29): 「정원 있어요?」(뜰)가 「단체 20명」으로, 「1인당 15,000원」만 있는 안내문에서 「몇 명까지 돼요?」가
// 메뉴 값으로 답하던 것(재현함). 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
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
const sid = () => `b36rv-${Date.now()}-${n++}`;
const GROUP = '영업시간: 11시~22시\n단체: 20명까지 예약 가능';

test('B36 다시 봄: 「정원 있어요?」는 뜰을 묻는 말이라 사람 수 대목으로 답하지 않는다', async () => {
  const chat = await fresh(GROUP);
  assert.doesNotMatch(chat.replyTo('정원 있어요?', sid()).reply, /20명/);
  assert.doesNotMatch(chat.replyTo('정원도 있나요?', sid()).reply, /20명/);
  // 사람 수를 묻는 꼴은 그대로
  assert.match(chat.replyTo('정원이 몇 명이에요?', sid()).reply, /20명/);
  assert.match(chat.replyTo('인원 제한 있어요?', sid()).reply, /20명/);
});

test('B36 다시 봄: 「1인당 15,000원」, 「55인치」는 사람 수가 아니다', async () => {
  let chat = await fresh('메뉴: 1인당 15,000원\n영업시간: 11시~22시');
  const r = chat.replyTo('몇 명까지 돼요?', sid());
  assert.doesNotMatch(r.reply, /15,000/);
  assert.equal(r.source, 'fallback');
  chat = await fresh('TV: 55인치 대형 화면\n단체: 20명까지 예약 가능');
  assert.doesNotMatch(chat.replyTo('화면 몇 인치예요?', sid()).reply, /20명/);
});

test('B37 다시 봄: 조사가 붙은 한 글자 말(「룸은」)도 맞고, 안내문에 없는 낱말(「주말」)이 끼면 답하지 않는다', async () => {
  const chat = await fresh('좌석: 4인석 6개, 룸 2개\n주차: 지하 1시간 무료');
  assert.match(chat.replyTo('룸은 있나요?', sid()).reply, /룸 2개/);
  assert.notEqual(chat.replyTo('주말에도 룸 돼요?', sid()).source, 'kb');
});
