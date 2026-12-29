// B27·B29(연락처 주제) 다시 봄(12-29) — 주제 낱말이 다른 대목의 본문에만 든 경우.
// 「몇 시까지 해요?」가 「휴무 안내」(영업시간 외에는…)로, 「주소가 어디예요?」가 「이메일 주소는…」으로,
// 「어디에 있어요?」가 「공지」(매장 위치 이전…)로 답하던 것. 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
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
const ask = (chat, q) => chat.replyTo(q, `b27r-${Date.now()}-${n++}`).reply;

test('B27 다시 봄: 주제 낱말이 제목에 든 대목이 본문에만 든 대목보다 먼저', async () => {
  for (const [doc, q, want] of [
    ['# 예약 변경\n예약 변경은 전화로만 받습니다.\n\n# 연락처\n대표 02-123-4567', '연락처가 어떻게 되나요?', '02-123-4567'],
    ['# 휴무 안내\n영업시간 외에는 문의를 남겨 주세요. 매주 월요일 휴무.\n\n# 영업시간\n평일 10시~20시', '몇 시까지 해요?', '10시~20시'],
    ['# 이메일\n이메일 주소는 help@shop.kr 입니다.\n\n# 오시는 길\n서울시 마포구 월드컵로 12', '주소가 어디예요?', '마포구'],
    ['# 이메일\n이메일 주소는 help@shop.kr 입니다.\n\n# 오시는 길\n서울시 마포구 월드컵로 12', '어디에 있어요?', '마포구'],
    ['# 공지\n매장 위치 이전 예정은 없습니다.\n\n# 주소\n서울시 마포구 월드컵로 12', '어디에 있어요?', '마포구'],
  ]) {
    const chat = await fresh(doc);
    const r = ask(chat, q);
    assert.ok(r.includes(want), `${q}: ${r}`);
  }
});

test('B27 다시 봄: 메일·전화 구분과 없는 주제는 그대로', async () => {
  const chat = await fresh('영업시간: 평일 10시~20시\n전화: 02-123-4567\n이메일: help@shop.kr');
  assert.match(ask(chat, '메일 주소 알려주세요'), /help@shop\.kr/);
  assert.match(ask(chat, '전화번호 알려주세요'), /02-123-4567/);
  const noMail = await fresh('영업시간: 평일 10시~20시\n전화: 02-123-4567');
  assert.doesNotMatch(ask(noMail, '이메일 있어요?'), /02-123-4567/);
});
