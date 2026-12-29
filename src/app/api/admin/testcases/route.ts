// 관리 콘솔 「응답 테스트」의 테스트 케이스 일괄 확인.
// GET 목록, PUT 목록 저장(통째로 바꿈), POST 저장된 목록을 한 번에 실행. 실행은 대화 기록과 월간 집계에 남지 않는다.
import { NextRequest } from 'next/server';
import { previewReply } from '@/lib/chat';
import { logAudit } from '@/lib/audit';
import { ok, fail, readJson, requireAdmin, isAdminAuthed, MAX_BODY_BYTES } from '@/lib/http';
import { clip } from '@/lib/limits';
import { listTestCases, saveTestCases, judgeCase, summarize, MAX_TEST_CASES, type TestOutcome } from '@/lib/testCases';

export const dynamic = 'force-dynamic';

const REPLY_VIEW_LEN = 300;

export async function GET(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  return ok({ cases: listTestCases(), max: MAX_TEST_CASES });
}

export async function PUT(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const parsed = await readJson<Record<string, unknown>>(req, MAX_BODY_BYTES * 4);
  if (!parsed.ok) return parsed.res;
  const result = saveTestCases(parsed.data.cases);
  if (!result.ok) return fail('invalid_input', result.error);
  logAudit({ action: 'testcase.save', target: 'testcases', detail: `${result.cases.length}건 저장`, authed: isAdminAuthed(req) });
  return ok({ cases: result.cases, max: MAX_TEST_CASES, saved: result.saved });
}

export async function POST(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const cases = listTestCases();
  if (cases.length === 0) return fail('invalid_input', '저장된 테스트 케이스가 없습니다. 질문을 추가하고 저장한 뒤 실행해 주세요.');
  const results: TestOutcome[] = cases.map((c) => {
    const r = previewReply(c.question, c.tenant || null);
    const j = judgeCase(c, r);
    return {
      id: c.id,
      question: c.question,
      expect: c.expect,
      status: j.status,
      actual: j.actual,
      source: r.source,
      reply: clip(r.reply, REPLY_VIEW_LEN),
    };
  });
  return ok({ results, summary: summarize(results) });
}
