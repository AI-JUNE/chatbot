// B27 — 「영업시간: 평일 10시~20시」, 「주소: …」, 「주차: …」를 한 줄씩 적은 글이 자료 한 건으로 뭉치고,
// 「몇 시까지 해요?」가 기본 안내(상담 운영시간 평일 09:00~18:00)로, 「주소가 어디예요?」, 「주차 되나요?」가
// 방문 상담 안내로 답하던 것. 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];

const FIELDS = ['영업시간: 평일 10시~20시, 토요일 11시~17시', '주소: 서울시 마포구 월드컵로 12, 2층', '주차: 건물 뒤 3대 무료', '전화: 02-123-4567'].join('\n');
const BRACKET = ['[영업시간]', '평일 10시~20시, 일요일 휴무', '', '[위치]', '서울시 마포구 월드컵로 12, 2층', '', '[주차]', '건물 뒤 3대 무료'].join('\n');

async function fresh(doc) {
  process.env.STORAGE_DRIVER = 'memory';
  // 한 묶음으로 옮겨 적어야 채팅과 자료 저장소가 같은 것을 본다.
  const ALL = ['chat', ...NAMES];
  const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
  const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
  const chat = await importLib('chat', NAMES);
  store.resetKB();
  let res = null;
  if (doc) {
    res = ingest.ingestDocument(doc, { title: '우리 가게 안내', category: '문서', maxChars: 500 });
    store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  }
  return { chat, res };
}

test('B27: 「이름: 값」 줄이 이어지면 줄마다 자료 한 건이 된다', async () => {
  const { res } = await fresh(FIELDS);
  assert.equal(res.candidates.length, 4, JSON.stringify(res.candidates.map((c) => c.question)));
  const byAnswer = res.candidates.map((c) => c.answer);
  assert.ok(byAnswer.some((a) => /10시~20시/.test(a) && !/마포구/.test(a)), '영업시간 줄이 다른 줄과 뭉쳤다');
});

test('B27: 올린 자료의 영업시간·위치·주차가 기본 안내보다 먼저 답한다', async () => {
  for (const doc of [FIELDS, BRACKET]) {
    const { chat } = await fresh(doc);
    for (const [q, want] of [
      ['몇 시까지 해요?', /10시~20시/],
      ['영업시간 알려 주세요', /10시~20시/],
      ['주소가 어디예요?', /마포구/],
      ['어디에 있어요?', /마포구/],
      ['주차 되나요?', /3대/],
    ]) {
      const r = chat.previewReply(q);
      assert.match(r.reply, want, `${doc === FIELDS ? '콜론' : '대괄호'} ${q}: ${r.reply}`);
      assert.equal(/09:00~18:00/.test(r.reply), false, `${q}: 기본 운영시간으로 답했다`);
    }
  }
});

test('B29: 올린 자료에 전화가 있으면 연락처 질문에 그 번호로 답하고, 메일을 물으면 전화로 답하지 않는다', async () => {
  const { chat } = await fresh(FIELDS);
  for (const q of ['연락처가 어떻게 되나요', '대표번호가 뭐예요', '전화번호 알려주세요']) {
    assert.match(chat.previewReply(q).reply, /02-123-4567/, q);
  }
  assert.equal(/02-123-4567/.test(chat.previewReply('이메일 주소 알려주세요').reply), false, '메일을 물었는데 전화로 답했다');
  // 자료가 없으면 기본 안내 그대로
  const { chat: c0 } = await fresh(null);
  assert.match(c0.previewReply('연락처가 어떻게 되나요').reply, /상담사/);
});

test('B27: 콜론이 든 보통 문장은 쪼개지 않고, 자료가 없으면 기본 안내 그대로', async () => {
  const prose = ['안내 말씀: 이번 달부터 예약제로 바뀝니다. 방문 전 꼭 전화 주세요. 예약은 전화와 문자로 받습니다.'].join('\n');
  const { res } = await fresh(prose);
  assert.equal(res.candidates.length, 1);
  const { chat } = await fresh(null);
  assert.match(chat.previewReply('몇 시까지 해요?').reply, /09:00~18:00/, '자료가 없을 때 기본 안내가 바뀌었다');
});
