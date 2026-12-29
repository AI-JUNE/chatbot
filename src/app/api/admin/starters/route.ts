// 관리 콘솔 「추천 질문」 편집. GET 저장된 목록과 제안, PUT 한 고객사의 목록을 통째로 저장.
// 제안은 그 고객사 대화 기록에서 자료나 규칙으로 답한 질문 중 자주 온 것이다(연락처가 든 문장은 뺀다).
import { NextRequest } from 'next/server';
import { frequentAnswered } from '@/lib/convlog';
import { logAudit } from '@/lib/audit';
import { ok, fail, readJson, requireAdmin, isAdminAuthed } from '@/lib/http';
import { getStarters, saveStarters, isUsableStarter, MAX_STARTERS, STARTER_LEN } from '@/lib/starters';
import { isValidTenantId, tenantLabel } from '@/lib/tenants';

export const dynamic = 'force-dynamic';

const SUGGEST_COUNT = 8;

/** 질의의 고객사. 비우거나 `default` 면 기본 구성(null), 모르는 값이면 undefined. */
function scopeOf(raw: string | null): string | null | undefined {
  const v = (raw ?? '').trim();
  if (!v || v === 'default') return null;
  return isValidTenantId(v) ? v : undefined;
}

export async function GET(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const tenant = scopeOf(req.nextUrl.searchParams.get('tenant'));
  if (tenant === undefined) return fail('invalid_input', '고객사를 목록에서 골라 주세요.');
  const starters = getStarters(tenant);
  const suggestions = frequentAnswered(tenant, SUGGEST_COUNT + MAX_STARTERS, isUsableStarter)
    .filter((s) => !starters.includes(s.question))
    .slice(0, SUGGEST_COUNT);
  return ok({ tenant: tenant ?? '', starters, suggestions, max: MAX_STARTERS, maxLen: STARTER_LEN });
}

export async function PUT(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const parsed = await readJson<Record<string, unknown>>(req);
  if (!parsed.ok) return parsed.res;
  const raw = typeof parsed.data.tenant === 'string' ? parsed.data.tenant : '';
  const tenant = scopeOf(raw);
  if (tenant === undefined) return fail('invalid_input', '고객사를 목록에서 골라 주세요.');
  const result = saveStarters(tenant ?? '', parsed.data.starters);
  if (!result.ok) return fail('invalid_input', result.error);
  logAudit({
    action: 'starters.save',
    target: tenant ?? 'default',
    detail: `${tenantLabel(tenant)} ${result.starters.length}건 저장`,
    authed: isAdminAuthed(req),
  });
  return ok({ tenant: tenant ?? '', starters: result.starters, max: MAX_STARTERS, maxLen: STARTER_LEN, saved: result.saved });
}
