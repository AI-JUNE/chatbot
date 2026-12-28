// 답변 설정 조회와 저장.
import { NextRequest } from 'next/server';
import { getSettings, saveSettings } from '@/lib/botSettings';
import { logAudit } from '@/lib/audit';
import { ok, fail, readJson, requireAdmin, isAdminAuthed } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  return ok({ settings: getSettings() });
}

export async function PUT(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const parsed = await readJson<Record<string, unknown>>(req);
  if (!parsed.ok) return parsed.res;
  const r = saveSettings(parsed.data);
  if (!r.ok) return fail('invalid_input', r.error);
  logAudit({ action: 'settings.save', target: 'settings', detail: `최대 길이 ${r.value.maxLength || '없음'}`, authed: isAdminAuthed(req) });
  return ok({ settings: r.value, saved: r.saved });
}
