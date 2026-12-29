// B38 — 가게 안내 「위치: 서울 마포구 성미산로 12, 3층」을 올려도 「몇 층이에요?」가 「이해하지 못했습니다」로 가던 것(재현함,
// 처음 온 손님 질문 12개 중 1개 틀림). 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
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
const sid = () => `b38-${Date.now()}-${n++}`;

test('B38: 몇 층인지 물으면 층이 적힌 위치 대목으로 답한다', async () => {
  const chat = await fresh('영업시간: 매일 10시~21시\n위치: 서울 마포구 성미산로 12, 3층\n주차: 건물 지하 2시간 무료');
  const r = chat.replyTo('몇 층이에요?', sid());
  assert.equal(r.source, 'kb', r.reply);
  assert.match(r.reply, /3층/);
});

test('B38: 고칠 때 보지 않은 꼴 — 「# 오시는 길」 제목, 「매장 몇 층에 있어요?」', async () => {
  const chat = await fresh('# 오시는 길\n고원빌딩 2층입니다. 엘리베이터를 이용해 주세요.\n\n# 행사\n12월 2층 전시 할인');
  assert.match(chat.replyTo('매장 몇 층에 있어요?', sid()).reply, /엘리베이터/);
});

test('B38 다시 봄: 주소의 「2F」, 「B1」과 「어느 층이에요?」도 위치 대목으로 답한다', async () => {
  let chat = await fresh('영업시간: 매일 10시~21시\n위치: 서울 마포구 성미산로 12 2F\n주차: 건물 지하 2시간 무료');
  assert.match(chat.replyTo('몇 층이에요?', sid()).reply, /2F/);
  chat = await fresh('영업시간: 매일 10시~21시\n위치: 서울 마포구 성미산로 12 B1');
  assert.match(chat.replyTo('몇 층이에요?', sid()).reply, /B1/);
  chat = await fresh('영업시간: 매일 10시~21시\n위치: 서울 마포구 성미산로 12, 3층');
  assert.match(chat.replyTo('어느 층이에요?', sid()).reply, /3층/);
});

test('B38 다시 봄: 「B2B」, 「8인」은 층이 아니고, 다른 곳의 층을 물으면 그 대목으로 답한다', async () => {
  let chat = await fresh('회의실: 최대 8인, B2B 상담 가능\n영업시간: 9시~18시');
  assert.equal(chat.replyTo('몇 층이에요?', sid()).source, 'fallback');
  chat = await fresh('위치: 서울 마포구 성미산로 12, 3층\n주차장: 지하 1층~지하 2층, 2시간 무료');
  assert.match(chat.replyTo('주차장 몇 층이에요?', sid()).reply, /지하 1층/);
  assert.match(chat.replyTo('몇 층이에요?', sid()).reply, /3층/);
});

test('B38: 층이 적힌 대목이 없거나 자료가 없으면 지어내지 않는다', async () => {
  let chat = await fresh('영업시간: 매일 10시~21시\n주차: 건물 지하 2시간 무료');
  assert.equal(chat.replyTo('몇 층이에요?', sid()).source, 'fallback');
  chat = await fresh(null);
  assert.doesNotMatch(chat.replyTo('몇 층이에요?', sid()).reply, /\d층/);
});
