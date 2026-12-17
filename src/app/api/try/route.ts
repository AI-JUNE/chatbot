// 첫 화면 체험 — 안내문과 질문을 받아 근거 달린 답을 돌려준다. 저장도 기록도 하지 않는다.
import { NextRequest } from 'next/server';
import { rateGuard } from '@/lib/ratelimit';
import { ok, fail, readJson, reqStr } from '@/lib/http';
import { tryAnswer, TRY_TEXT_MAX, TRY_QUESTION_MAX } from '@/lib/tryAnswer';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const limited = rateGuard('try', req.headers, 30);
  if (limited) return limited;
  const parsed = await readJson<{ text?: unknown; question?: unknown }>(req);
  if (!parsed.ok) return parsed.res;
  const text = reqStr(parsed.data.text, 'text', TRY_TEXT_MAX);
  if (!text.ok) return fail('invalid_input', `안내문을 ${TRY_TEXT_MAX.toLocaleString('ko-KR')}자 안으로 붙여 주세요.`);
  const q = reqStr(parsed.data.question, 'question', TRY_QUESTION_MAX);
  if (!q.ok) return fail('invalid_input', `질문을 ${TRY_QUESTION_MAX}자 안으로 입력해 주세요.`);
  return ok({ result: tryAnswer(text.value, q.value) });
}
