// B3 답변 정확도: 올린 문서 한 장(필라테스 안내)에 대해 질문 115개를 잰다.
// 질문과 정답은 작업자가 답변 결과를 보기 전에 적었다(사람 검수 전). 채점 규칙은 tests/b3-grade.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DOC, SET1, SET2 } from './b3-questions.mjs';
import { loadDoc, measure, lib } from './b3-grade.mjs';

test('B3 묶음 1(85개): 고친 뒤 점수가 내려가지 않는다', async () => {
  await loadDoc(DOC);
  const { by } = await measure(SET1);
  // 고치기 전 31/40, 12/25, 13/20 → 고친 뒤 35/40, 21/25, 14/20.
  assert.ok(by.in.ok >= 35, `in ${by.in.ok}/40`);
  assert.ok(by.out.ok >= 21, `out ${by.out.ok}/25`);
  assert.ok(by.near.ok >= 14, `near ${by.near.ok}/20`);
});

test('B3 묶음 2(30개, 고칠 때 보지 않은 질문): 29개 이상', async () => {
  await loadDoc(DOC);
  const { by } = await measure(SET2);
  assert.ok(by.in.ok >= 14, `in ${by.in.ok}/15`);
  assert.equal(by.out.ok, 10, '자료에 없는 질문은 모두 모른다고 하거나 넘긴다');
  assert.equal(by.near.ok, 5);
});

test('B3 고침: 내장 운영시간보다 올린 문서가 먼저, 제목 낱말(주차)로 찾음, 주소는 위치의 다른 말', async () => {
  await loadDoc(DOC);
  const chat = await lib('chat');
  const hours = chat.previewReply('평일 몇 시까지 해요?');
  assert.match(hours.reply, /밤 10시/);
  assert.doesNotMatch(hours.reply, /09:00/, '고원 기본 운영시간이 나가면 안 된다');
  assert.match(chat.previewReply('주차 되나요?').reply, /2시간/);
  assert.match(chat.previewReply('주소 알려주세요').reply, /성미산로/);
});

test('B3 고침: 흔한 낱말 하나만 겹쳐 두 자료가 동점이면 확답하지 않고 후보를 보인다', async () => {
  await loadDoc(DOC);
  const chat = await lib('chat');
  const r = chat.previewReply('남자도 수업 들을 수 있어요?');
  assert.notEqual(r.source, 'kb');
  assert.equal(r.escalate, true);
  const kn = await lib('knowledge');
  const a = { id: 'a', question: 'A', answer: 'A', category: 'x', keywords: ['수업', '예약'] };
  const b = { id: 'b', question: 'B', answer: 'B', category: 'x', keywords: ['수업', '체험'] };
  assert.equal(kn.matchKnowledge('수업 있어요', 2, [a, b]), null, '동점 한 낱말');
  assert.equal(kn.matchKnowledge('수업 예약', 2, [a, b]).entry.id, 'a', '두 낱말이면 답한다');
  assert.equal(kn.matchKnowledge('수업 있어요', 2, [a]).entry.id, 'a', '자료가 하나면 종전대로');
});

test('B3 고침: 문서 키워드에 제목 낱말이 먼저 들어간다', async () => {
  const ingest = await lib('ingest');
  const body = '서울 마포구 성미산로 12, 3층입니다. 건물 지하 주차장을 2시간 무료로 쓸 수 있습니다. 건물 서울 마포구 무료';
  assert.ok(ingest.extractKeywords(`위치와 주차 ${body}`, 8, '위치와 주차').includes('주차'));
  // 제목을 주지 않으면 종전과 같다(다른 호출자 영향 없음).
  assert.deepEqual(ingest.extractKeywords(body, 8), ingest.extractKeywords(body, 8, ''));
});
