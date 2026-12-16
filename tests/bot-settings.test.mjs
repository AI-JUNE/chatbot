// 답변 설정(채널톡 벤치마킹 8순위): 기본은 꺼짐, 문장 경계에서만 줄이고, 접수 턴은 건드리지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const lib = () => importLib('botSettings', ['storage', 'logger', 'monitoring', 'pii', 'normalize', 'prose']);
const r = (o) => ({ reply: '답입니다.', intent: 'trouble', source: 'rule', ...o });

test('답변 설정: 저장한 적이 없으면 아무것도 바꾸지 않는다', async () => {
  process.env.STORAGE_DRIVER = 'memory';
  const m = await lib();
  m.resetSettings();
  for (const x of [r({}), r({ source: 'fallback' }), r({ source: 'kb' })]) assert.equal(m.applyAnswerStyle('환불', x), x);
});

test('답변 설정: 최대 길이는 문장 경계에서만 줄인다', async () => {
  const m = await lib();
  assert.equal(m.shortenAtSentence('첫 문장입니다. 둘째 문장입니다. 셋째 문장입니다.', 20), '첫 문장입니다. 둘째 문장입니다.');
  assert.equal(m.shortenAtSentence('끊을 곳이 없는 아주 긴 한 문장이라서 그대로 둔다', 10), '끊을 곳이 없는 아주 긴 한 문장이라서 그대로 둔다');
  assert.equal(m.shortenAtSentence('요금은 월 1.5만 원입니다', 9), '요금은 월 1.5만 원입니다');
  assert.equal(m.parseSettings({ maxLength: '10' }).ok, false);
  assert.equal(m.parseSettings({ maxLength: '400' }).value.maxLength, 400);
});

test('답변 설정: 되묻기는 낱말 하나 + 답 못 찾음일 때만, 공감은 해당 문의에만', async () => {
  const m = await lib();
  const s = { maxLength: 0, clarify: '어떤 점이 궁금하신가요?', empathy: '불편을 드려 죄송합니다.' };
  assert.equal(m.applyAnswerStyle('배지', r({ source: 'fallback', intent: 'fallback' }), s).reply, s.clarify);
  assert.equal(m.applyAnswerStyle('배지 색을 바꾸려면', r({ source: 'fallback', intent: 'fallback' }), s).reply, '답입니다.');
  assert.equal(m.applyAnswerStyle('배지', r({ source: 'fallback', suggestions: [{}] }), s).reply, '답입니다.');
  assert.equal(m.applyAnswerStyle('오류가 나요', r({}), s).reply, '불편을 드려 죄송합니다.\n답입니다.');
  assert.equal(m.applyAnswerStyle('요금', r({ intent: 'pricing' }), s).reply, '답입니다.');
  assert.equal(m.applyAnswerStyle('오류가 나요', r({ ticketId: 'ESC-0001' }), s).reply, '답입니다.');
  assert.equal(m.applyAnswerStyle('오류가 나요', r({ source: 'context' }), s).reply, '답입니다.');
});
