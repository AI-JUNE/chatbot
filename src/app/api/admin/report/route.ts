// 월간 운영 보고서 조회와 CSV 내려받기. 집계와 표 만들기는 `@/lib/opsReport` 가 한다.
import { NextRequest, NextResponse } from 'next/server';
import { buildMonthlyReport, isMonth, reportToCsv } from '@/lib/opsReport';
import { listAllTurns, turnRetention } from '@/lib/convlog';
import { logAudit } from '@/lib/audit';
import { ok, fail, requireAdmin, isAdminAuthed } from '@/lib/http';
import { kstMonth } from '@/lib/kst';
import { isValidTenantId, tenantLabel } from '@/lib/tenants';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const wantsCsv = req.nextUrl.searchParams.get('format') === 'csv';
  const denied = requireAdmin(req, { allowQueryToken: wantsCsv });
  if (denied) return denied;

  const month = (req.nextUrl.searchParams.get('month') || kstMonth()).trim();
  if (!isMonth(month)) return fail('invalid_input', '보고서 월은 2026-12 형식으로 골라 주세요.');
  if (month > kstMonth()) return fail('invalid_input', '아직 오지 않은 달입니다. 이번 달이나 지난 달을 골라 주세요.');
  const raw = (req.nextUrl.searchParams.get('tenant') ?? 'all').trim();
  if (raw !== 'all' && raw !== '' && !isValidTenantId(raw)) return fail('invalid_input', '고객사를 목록에서 골라 주세요.');

  const report = buildMonthlyReport({ month, tenant: raw, turns: listAllTurns(), retention: turnRetention() });

  if (wantsCsv) {
    const name = raw === 'all' ? '전체' : tenantLabel(raw || null);
    logAudit({
      action: 'report.export',
      target: month,
      detail: `범위 ${name} / 문의 ${report.turns}건`,
      authed: isAdminAuthed(req, true),
    });
    return new NextResponse('﻿' + reportToCsv(report, name) + '\r\n', {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="chatbot-report-${month}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  }
  return ok({ report });
}
