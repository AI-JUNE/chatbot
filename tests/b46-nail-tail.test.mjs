// B46(12-29 19시 반 작업자가 더함, 처음 온 손님 길 살펴보기) — 네일숍 안내 16문장을 결과 보기 전에 정답과 함께 적어 재니
// 「발 네일 얼마예요?」에 「젤네일」의 뒷부분 「네일」로 젤네일 값(45,000원)을 답했다(B43 제목 뒷부분 규칙).
// 뒷부분 바로 앞에 손님이 붙인 말이 그 대목에 없으면 다른 것을 묻는 말이라 치지 않는다. 기대값은 결과 보기 전에 적었다(사람 검수 전).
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
const sid = () => `b46-${Date.now()}-${n++}`;
const NAIL = [
  '영업시간: 매일 11시~21시, 매주 화요일 휴무',
  '젤네일: 기본 45,000원, 아트 추가 1만 원부터',
  '젤제거: 타샵 제거 15,000원, 당샵 시술 후 제거 무료',
  '페디큐어: 55,000원',
  '주차: 건물 뒤 공영주차장 이용(30분 1,000원)',
].join('\n');

test('B46: 「발 네일」은 젤네일 값이 아니라 페디큐어(다른 말 묶음), 「젤 네일」, 「아트 네일」은 젤네일', async () => {
  const chat = await fresh(NAIL);
  let r = chat.replyTo('발 네일 얼마예요?', sid());
  assert.match(r.reply, /55,000/, r.reply);
  assert.doesNotMatch(r.reply, /45,000/);
  assert.match(chat.replyTo('젤 네일 가격 알려주세요', sid()).reply, /45,000/);
  assert.match(chat.replyTo('아트 네일 얼마예요?', sid()).reply, /45,000/);
  assert.match(chat.replyTo('혹시 네일 얼마예요?', sid()).reply, /45,000/);
});

test('B46: 안내에 없는 말이 뒷부분 앞에 붙으면 그 대목 값으로 답하지 않는다(지어내지 않음)', async () => {
  const chat = await fresh(NAIL.replace('페디큐어: 55,000원\n', ''));
  assert.doesNotMatch(chat.replyTo('발 네일 얼마예요?', sid()).reply, /45,000/);
  const beer = await fresh('생맥주: 500cc 5,000원\n안주: 감자튀김 8,000원');
  assert.match(beer.replyTo('맥주 얼마예요?', sid()).reply, /5,000/);
  assert.doesNotMatch(beer.replyTo('수입 맥주 얼마예요?', sid()).reply, /500cc/);
  const dental = await fresh('치아미백: 1회 15만 원\n임플란트: 1개 120만 원부터');
  assert.match(dental.replyTo('미백 비용이 얼마인가요?', sid()).reply, /15만/);
});

test('B46 다시 봄(12-29 20시 반): 말머리(그럼, 그러면, 저기요)가 붙어도 제목 뒷부분으로 찾고, 안내에 없는 말(잇몸)은 그대로 넘긴다', async () => {
  const dental = await fresh('치아미백: 1회 15만 원\n임플란트: 1개 120만 원부터');
  for (const q of ['그럼 미백 비용이 얼마인가요?', '그러면 미백 얼마예요?', '저기요 미백 가격 알려주세요']) {
    assert.match(dental.replyTo(q, sid()).reply, /15만/, q);
  }
  assert.doesNotMatch(dental.replyTo('잇몸 미백 얼마예요?', sid()).reply, /15만/);
});
