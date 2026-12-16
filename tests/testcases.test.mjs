// 테스트 케이스 일괄 확인 (채널톡 벤치마킹 4순위): 통과, 실패, 근거 없음을 가르고 연락처가 든 질문은 저장하지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importLib } from './_compile.mjs';

const lib = () => importLib('testCases', ['storage', 'logger', 'monitoring', 'pii', 'limits', 'tenants', 'normalize']);

test('테스트 케이스 판정: 자료로 답했는지와 기대 자료가 맞는지로 가른다', async () => {
  const m = await lib();
  assert.deepEqual(m.judgeCase({ expect: '' }, { source: 'kb', kbId: 'kb_1' }), { status: 'pass', actual: 'kb_1' });
  assert.deepEqual(m.judgeCase({ expect: 'kb_1' }, { source: 'kb', kbId: 'kb_1' }), { status: 'pass', actual: 'kb_1' });
  assert.equal(m.judgeCase({ expect: 'kb_1' }, { source: 'kb', kbId: 'kb_2' }).status, 'fail');
  assert.equal(m.judgeCase({ expect: 'price' }, { source: 'rule', intent: 'price' }).status, 'pass');
  assert.equal(m.judgeCase({ expect: 'kb_1' }, { source: 'rule', intent: 'greeting' }).status, 'fail');
  // 못 찾았으면 기대 자료가 있든 없든 근거 없음이다.
  assert.equal(m.judgeCase({ expect: 'kb_1' }, { source: 'fallback' }).status, 'no_basis');
  assert.equal(m.judgeCase({ expect: '' }, { source: 'fallback' }).status, 'no_basis');
});

test('테스트 케이스 저장: 목록 전체를 바꾸고 번호는 저장 순서로 새로 매긴다', async () => {
  process.env.STORAGE_DRIVER = 'memory';
  const m = await lib();
  m.resetTestCases();
  const r = m.saveTestCases([{ question: '  요금이   얼마인가요? ', expect: 'kb_1' }, { question: '운영시간', tenant: 'eum' }]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.cases.map((c) => [c.id, c.question, c.expect, c.tenant]), [
    ['tc_001', '요금이 얼마인가요?', 'kb_1', ''],
    ['tc_002', '운영시간', '', 'eum'],
  ]);
  assert.equal(m.listTestCases().length, 2);
});

test('테스트 케이스 저장: 어긋난 줄이 있으면 아무것도 바꾸지 않는다', async () => {
  const m = await lib();
  m.resetTestCases();
  m.saveTestCases([{ question: '처음 질문' }]);
  assert.equal(m.saveTestCases([{ question: '' }]).ok, false);
  assert.equal(m.saveTestCases([{ question: '같은 질문' }, { question: '같은 질문' }]).ok, false);
  assert.equal(m.saveTestCases([{ question: '질문', tenant: 'BAD TENANT!' }]).ok, false);
  assert.equal(m.saveTestCases('목록 아님').ok, false);
  assert.equal(m.saveTestCases(Array.from({ length: m.MAX_TEST_CASES + 1 }, (_, i) => ({ question: `질문 ${i}` }))).ok, false);
  assert.deepEqual(m.listTestCases().map((c) => c.question), ['처음 질문']);
});

test('테스트 케이스 저장: 전화번호나 이메일이 든 질문은 받지 않는다', async () => {
  const m = await lib();
  m.resetTestCases();
  const phone = m.saveTestCases([{ question: '010-1234-5678 로 연락 주세요' }]);
  assert.equal(phone.ok, false);
  assert.match(phone.error, /전화번호나 이메일/);
  assert.equal(m.saveTestCases([{ question: 'a.b@example.com 문의' }]).ok, false);
});

test('테스트 케이스: 실행은 기록 없이 자료와 규칙만 쓰고, 화면과 연결돼 있다', () => {
  const chat = readFileSync(new URL('../src/lib/chat.ts', import.meta.url), 'utf8');
  const fn = chat.slice(chat.indexOf('export function previewReply'), chat.indexOf('export async function replyToAsync'));
  assert.match(fn, /computeReply\(/);
  assert.doesNotMatch(fn, /appendTurn|logTurn|finalize|augmentWithLLM/);
  const route = readFileSync(new URL('../src/app/api/admin/testcases/route.ts', import.meta.url), 'utf8');
  assert.match(route, /requireAdmin\(req\)/g);
  assert.equal((route.match(/requireAdmin\(req\)/g) || []).length, 3, '세 메서드 모두 관리자 확인');
  assert.doesNotMatch(route, /^export (?!async function (GET|PUT|POST)|const dynamic)/m);
  const page = readFileSync(new URL('../src/app/admin/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /<TestCasesPanel call=\{testcasesCall\}/);
  const panel = readFileSync(new URL('../src/components/admin/TestCasesPanel.tsx', import.meta.url), 'utf8');
  for (const label of ['통과', '실패', '근거 없음', '모두 실행', '질문 추가']) assert.ok(panel.includes(label), label);
  assert.doesNotMatch(panel, /data\/admin-store|401/);
});
