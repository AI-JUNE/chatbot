// B34 — 가게 안내(영업시간)를 올려도 「오늘 영업해요?」, 「지금 문 열었어요?」, 「주말에도 영업하나요?」, 「내일 오픈해요?」,
// 「오늘 하나요?」가 「질문을 정확히 이해하지 못했습니다」로 가던 것(재현함, 7개 중 5개). B29 남은 것.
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
const sid = () => `b34-${Date.now()}-${n++}`;
const SHOP = '영업시간: 평일 10시~20시, 토요일 10시~17시\n휴무: 매주 일요일\n주소: 서울 강남구 테헤란로 1\n주차: 건물 뒤 2대';

test('B34: 문을 여는지 물으면 올린 영업시간 대목으로 답한다', async () => {
  const chat = await fresh(SHOP);
  for (const q of ['오늘 영업해요?', '지금 문 열었어요?', '주말에도 영업하나요?', '내일 오픈해요?', '오늘 하나요?', '토요일도 하세요?', '일요일에 문 여나요?']) {
    const r = chat.replyTo(q, sid());
    assert.equal(r.source, 'kb', `${q}: ${r.reply}`);
    assert.match(r.reply, /10시|일요일/, q);
  }
});

test('B34: 제목 꼴 안내문에서도 같다(고칠 때 보지 않은 문장)', async () => {
  const chat = await fresh('# 운영 시간\n매일 11:00~21:00 (브레이크 15~17시)\n\n# 위치\n부산 해운대구 1층\n\n# 메뉴\n돼지국밥 9,000원');
  for (const q of ['오늘 문 열어요?', '지금 영업 중인가요?', '평일에 해요?', '오픈했나요ㅠ']) {
    const r = chat.replyTo(q, sid());
    assert.match(r.reply, /11:00~21:00/, `${q}: ${r.reply}`);
  }
});

test('B34: 영업시간 대목이 없거나 자료가 없으면 지어내지 않고, 다른 뜻의 「영업」은 그대로', async () => {
  let chat = await fresh(null);
  assert.equal(chat.replyTo('오늘 영업해요?', sid()).source, 'fallback');
  chat = await fresh('# 메뉴\n돼지국밥 9,000원\n\n# 위치\n부산 해운대구 1층');
  const r = chat.replyTo('오늘 영업해요?', sid());
  assert.doesNotMatch(r.reply, /9,000원|해운대/, r.reply);
  chat = await fresh(SHOP);
  assert.match(String(chat.replyTo('영업 담당자 연결해 주세요', sid()).intent), /agent/);
  assert.match(chat.replyTo('주차 되나요?', sid()).reply, /건물 뒤 2대/);
  assert.match(chat.replyTo('주소가 어디예요?', sid()).reply, /테헤란로/);
});
