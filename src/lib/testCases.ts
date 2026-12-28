/**
 * 테스트 케이스 일괄 확인 (채널톡 벤치마킹 4순위).
 *
 * 배포 전에 「이 질문에는 이 자료로 답해야 한다」는 목록을 저장해 두고 한 번에 돌려 본다.
 * 목록에는 질문 문장과 기대 자료만 있고 고객 정보는 없다(`testcases`, pii: false).
 * 질문에 전화번호나 이메일이 있으면 저장하지 않는다 — 실행 중 상담원 접수가 만들어질 수 있는 입력이다.
 */
import { loadJson, saveNow, savedInfo, scheduleSave, type SavedInfo } from '@/lib/storage';
import { maskPii } from '@/lib/pii';
import { cut, KB_QUESTION_LEN } from '@/lib/limits';
import { isValidTenantId } from '@/lib/tenants';
import { toNfc } from '@/lib/normalize';

export const TESTCASE_NS = 'testcases';
export const MAX_TEST_CASES = 50;
const EXPECT_LEN = 60;

export interface TestCase {
  id: string;
  question: string;
  /** 기대 근거 — 안내 자료 id 또는 규칙 이름. 비우면 「자료나 규칙으로 답하면 통과」. */
  expect: string;
  /** 고객사 기준. 비우면 기본 구성. */
  tenant: string;
}

export type TestStatus = 'pass' | 'fail' | 'no_basis';

export const TEST_STATUS_LABELS: Record<TestStatus, string> = {
  pass: '통과',
  fail: '실패',
  no_basis: '근거 없음',
};

export interface TestOutcome {
  id: string;
  question: string;
  expect: string;
  status: TestStatus;
  /** 챗봇이 실제로 쓴 근거 — 자료 id 나 규칙 이름. 없으면 빈 문자열. */
  actual: string;
  source: string;
  reply: string;
}

let cases: TestCase[] = [];

export function listTestCases(): TestCase[] {
  return cases.map((c) => ({ ...c }));
}

function exportCases() {
  return { version: 1, cases };
}

/** 질문에 고객 연락처 같은 값이 들었는가. */
function hasContact(text: string): boolean {
  return maskPii(text).masked;
}

export type SaveResult = { ok: true; cases: TestCase[]; saved: SavedInfo } | { ok: false; error: string };

/** 목록 전체를 바꿔 저장한다. 한 줄이라도 어긋나면 아무것도 바꾸지 않는다. */
export function saveTestCases(input: unknown): SaveResult {
  if (!Array.isArray(input)) return { ok: false, error: '테스트 케이스 목록 형식이 올바르지 않습니다.' };
  if (input.length > MAX_TEST_CASES) return { ok: false, error: `테스트 케이스는 ${MAX_TEST_CASES}건까지 저장할 수 있습니다.` };
  const next: TestCase[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < input.length; i++) {
    const raw = input[i];
    if (!raw || typeof raw !== 'object') return { ok: false, error: `${i + 1}번째 줄 형식이 올바르지 않습니다.` };
    const r = raw as Record<string, unknown>;
    const question = typeof r.question === 'string' ? toNfc(r.question).replace(/\s+/g, ' ').trim() : '';
    if (!question) return { ok: false, error: `${i + 1}번째 줄의 질문이 비어 있습니다.` };
    if (question.length > KB_QUESTION_LEN) return { ok: false, error: `${i + 1}번째 줄의 질문은 ${KB_QUESTION_LEN}자 이내로 적어 주세요.` };
    if (hasContact(question)) return { ok: false, error: `${i + 1}번째 줄의 질문에 전화번호나 이메일이 있습니다. 연락처 없이 적어 주세요.` };
    const expect = typeof r.expect === 'string' ? cut(r.expect.trim(), EXPECT_LEN) : '';
    const tenantRaw = typeof r.tenant === 'string' ? r.tenant.trim() : '';
    if (tenantRaw && !isValidTenantId(tenantRaw)) return { ok: false, error: `${i + 1}번째 줄의 고객사가 올바르지 않습니다.` };
    const key = `${tenantRaw}\n${question}`;
    if (seen.has(key)) return { ok: false, error: `${i + 1}번째 줄의 질문이 앞의 줄과 같습니다.` };
    seen.add(key);
    next.push({ id: '', question, expect, tenant: tenantRaw });
  }
  // 번호는 저장 순서로 새로 매긴다 — 화면이 보낸 값은 믿지 않는다.
  cases = next.map((c, i) => ({ ...c, id: `tc_${String(i + 1).padStart(3, '0')}` }));
  scheduleSave(TESTCASE_NS, exportCases);
  // B17: 보관을 지금 끝내고 결과를 돌려준다 — 실패하면 화면이 「보관되지 않았습니다」를 보인다.
  return { ok: true, cases: listTestCases(), saved: savedInfo(saveNow(TESTCASE_NS)) };
}

/**
 * 한 건의 판정.
 * - 자료나 규칙 없이 기본 안내로 끝났다 → 근거 없음 (기대 자료가 있어도 같다. 어느 자료가 비었는지가 아니라 못 찾았다는 사실이다)
 * - 기대 자료가 없다 → 통과
 * - 기대 자료와 쓰인 근거가 같다 → 통과, 다르다 → 실패
 */
export function judgeCase(c: Pick<TestCase, 'expect'>, reply: { source: string; kbId?: string; intent?: string }): { status: TestStatus; actual: string } {
  const answered = reply.source === 'kb' || reply.source === 'rule' || reply.source === 'llm' || reply.source === 'context';
  const actual = reply.kbId || (reply.source === 'rule' ? reply.intent || '' : '');
  if (!answered) return { status: 'no_basis', actual: '' };
  if (!c.expect) return { status: 'pass', actual };
  const hit = c.expect === reply.kbId || c.expect === reply.intent;
  return { status: hit ? 'pass' : 'fail', actual };
}

export function summarize(outcomes: readonly TestOutcome[]): { total: number; pass: number; fail: number; noBasis: number } {
  let pass = 0;
  let fail = 0;
  let noBasis = 0;
  for (const o of outcomes) {
    if (o.status === 'pass') pass++;
    else if (o.status === 'fail') fail++;
    else noBasis++;
  }
  return { total: outcomes.length, pass, fail, noBasis };
}

export function resetTestCases(): void {
  cases = [];
}

(function loadPersisted() {
  const r = loadJson(TESTCASE_NS);
  if (!r.ok || !r.data || typeof r.data !== 'object') return;
  const list = (r.data as { cases?: unknown }).cases;
  if (Array.isArray(list)) saveTestCases(list);
})();
