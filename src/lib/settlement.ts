// 파트너 정산 리포트 — "이 달에 누구에게 얼마를, 왜 주는가"의 근거를 만든다.
//
// 신뢰 원칙(이 파일에서 절대 어기지 않는 것)
// - **없는 숫자를 만들지 않는다.** 월 이용료는 사람이 계약서를 보고 입력한 값만 쓰고,
//   수수료율은 파트너 설정 또는 환경변수(PARTNER_DEFAULT_FEE_RATE_BP)에서만 온다.
//   둘 중 하나라도 없으면 그 행은 `incomplete`로 표시하고 **합계에서 뺀다**(0으로 치지 않는다).
// - 합계가 일부만 반영됐으면 `partial: true` 와 사유를 함께 돌려준다.
//   화면·CSV는 이 값을 그대로 보여 준다 — "그럴듯한 총액"이 실제 총액인 척하지 않게.
// - 이 리포트는 **청구서가 아니다**. 실제 청구·지급은 계약서 확정 후 [승인 필요].
import {
  getPartner,
  isValidDate,
  queryAccounts,
  effectiveFeeRateBp,
  defaultFeeRateBp,
  missingPartnerName,
  type Account,
  type AccountQuery,
} from '@/lib/partners';
import { csvCell, csvRow } from '@/lib/csv';
import { kstMonth } from '@/lib/kst';
import { compareText } from '@/lib/order';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidMonth(v: string): boolean {
  return MONTH_RE.test(v);
}

/** 'YYYY-MM' → 그 달의 마지막 날짜 'YYYY-MM-DD'. */
export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(last).padStart(2, '0')}`;
}

/**
 * 현재 달('YYYY-MM'). 기준월을 지정하지 않은 조회의 기본값이다.
 * **한국 시간** 기준으로 센다 — UTC 로 세면 한국 자정~오전 9시(정산은 월초 업무다)에
 * 매월 1일이 아직 지난달로 잡혀, 운영자가 고르지도 않은 달의 수수료 합계가 뜬다.
 */
export function currentMonth(at: Date = new Date()): string {
  return kstMonth(at);
}

/** 'YYYY-MM' → 「2026년 10월」. 거절 문장에 적는 사람 말 표기(형식 토큰을 보이지 않는다). */
function monthWords(month: string): string {
  const [y, m] = month.split('-');
  return `${Number(y)}년 ${Number(m)}월`;
}

export type SettlementIssue = 'none' | 'no_fee_rate' | 'no_base_amount' | 'no_fee_rate_and_base';

export const SETTLEMENT_ISSUE_LABELS: Record<SettlementIssue, string> = {
  none: '',
  no_fee_rate: '수수료율 미설정',
  no_base_amount: '월 이용료 미입력',
  no_fee_rate_and_base: '월 이용료, 수수료율 미설정',
};

export interface SettlementRow {
  partnerId: string;
  partnerName: string;
  accountId: string;
  accountName: string;
  contractedAt: string;
  /** 산정 기준 금액(월 이용료, 원). 미입력이면 null. */
  baseAmountKrw: number | null;
  feeRateBp: number | null;
  /** 수수료(원, 원 단위 절사). 근거가 부족하면 null. */
  feeAmountKrw: number | null;
  issue: SettlementIssue;
}

export interface SettlementPartnerTotal {
  partnerId: string;
  partnerName: string;
  accounts: number;
  /** 금액 산출이 가능한(=근거가 갖춰진) 고객사 수 */
  billable: number;
  baseAmountKrw: number;
  feeAmountKrw: number;
  /** 근거가 부족해 합계에서 빠진 고객사 수 */
  incomplete: number;
}

export interface SettlementReport {
  month: string;
  periodStart: string;
  periodEnd: string;
  rows: SettlementRow[];
  partnerTotals: SettlementPartnerTotal[];
  totals: {
    accounts: number;
    billable: number;
    incomplete: number;
    baseAmountKrw: number;
    feeAmountKrw: number;
    /** 근거가 부족한 행이 있어 합계가 일부만 반영됐는가 */
    partial: boolean;
  };
  /** 산출 근거·한계를 사람이 읽는 문장으로. 화면과 CSV에 그대로 싣는다. */
  notes: string[];
  defaultFeeRateBp: number | null;
}

export interface SettlementInput {
  month: string;
  /** 조회 범위 필터. RBAC 스코프가 이미 씌워진 값을 받는다. */
  filter?: AccountQuery;
  /** 테스트·재현용 주입(미지정 시 저장소에서 읽는다). */
  accounts?: Account[];
  /** 「이번 달」 판정 기준 시각(테스트에서 고정). 미지정 시 지금. */
  at?: Date;
}

/**
 * 「이 고객사가 왜 빠졌는가」 — 정산 대상에서 빠진 까닭 (DS 57-2).
 * 한 건은 반드시 **하나의** 까닭에 들어간다(겹치지도, 새지도 않는다).
 */
export type SettlementExclusion = 'direct' | 'churned' | 'prospect' | 'no_contract_date' | 'after_period';

const EXCLUSION_ORDER: SettlementExclusion[] = ['direct', 'churned', 'prospect', 'no_contract_date', 'after_period'];

/**
 * 제외 사유를 사람이 읽는 문장으로. **리포트가 적는다** — 화면이 다시 적으면 같은 사실이
 * 화면마다 다른 말로 뜬다(DS 36-2·47-3 이 세운 「이름은 아는 쪽이 한 벌로 붙인다」와 같은 규칙).
 */
const EXCLUSION_NOTE: Record<SettlementExclusion, (n: number) => string> = {
  direct: (n) => `직접 계약 ${n}건은 파트너 정산 대상이 아니라 제외했습니다.`,
  churned: (n) => `파트너 귀속이지만 지금 해지 상태인 ${n}건은 제외했습니다.`,
  prospect: (n) => `파트너 귀속이지만 아직 계약 상태가 아닌(검토 중) ${n}건은 제외했습니다.`,
  no_contract_date: (n) => `파트너 귀속, 계약 상태이지만 계약일이 적혀 있지 않아 ${n}건을 제외했습니다.`,
  after_period: (n) => `파트너 귀속이지만 계약일이 기간 이후인 ${n}건은 제외했습니다.`,
};

/**
 * 기간 내 정산 대상 판정 — **빠진 까닭까지 함께** 돌려준다 (DS 57-2).
 *
 * 대상 = 파트너 귀속 + 계약 상태(`contracted`) + 계약일이 있고 기간 말일 이전.
 * 해지(`churned`)는 제외한다 — 다만 **해지일을 기록하지 않으므로** 기간 중 해지분은
 * 현재 상태 기준으로 빠진다. 이 한계를 notes에 명시한다(숨기지 않는다).
 *
 * 왜 「참/거짓」이 아니라 까닭인가: 종전에는 대상이 아닌 귀속 고객사를 전부 한 수로 모아
 * 「아직 계약 상태가 아니거나 계약일이 기간 이후인 n건」이라고 적었다. 그 문장은 **해지 고객사에
 * 대해 사실이 아니다** — 해지는 「아직」이 아니고, 바로 윗줄이 해지를 따로 말하고 있어 같은
 * 건이 두 문장에 걸쳐 있는 것처럼도 읽힌다. 게다가 대상이 아닌 **직접 계약 고객사**는 「그 밖에는
 * 멀쩡했을 건」만 세고 있어서, 검토 중인 직접 계약 고객사는 **어느 수에도 들어가지 않았다**:
 * 조회 4건이 대상 0건 + 제외 2건으로 끝나고 남은 2건이 어디로 갔는지 화면에 없었다.
 * 「왜 이 고객사가 빠졌는가」는 정산 분쟁에서 가장 먼저 묻는 것이고, 그 답이 이 함수 하나에 있다.
 */
function exclusionOf(a: Account, periodEnd: string): SettlementExclusion | null {
  if (a.partnerId === null) return 'direct';
  if (a.status === 'churned') return 'churned';
  if (a.status !== 'contracted') return 'prospect';
  if (!a.contractedAt || !isValidDate(a.contractedAt)) return 'no_contract_date';
  if (a.contractedAt > periodEnd) return 'after_period';
  return null;
}

export type SettlementResult = { ok: true; report: SettlementReport } | { ok: false; error: string };

export function buildSettlement(input: SettlementInput): SettlementResult {
  const month = String(input.month ?? '').trim();
  if (!isValidMonth(month)) {
    return { ok: false, error: '기준월은 2026-09 처럼 연-월로 적어주세요.' };
  }
  // 아직 오지 않은 달은 산출하지 않는다. 대상 판정이 「계약일이 기간 말일 이전」이라서,
  // 내년 달을 고르면 계약 중인 고객사가 **전부** 걸려 그 달의 수수료 합계가 확정 수치처럼 떴다
  // (화면·CSV에 「일부 미산출」 경고도 붙지 않는다 — 근거가 다 갖춰진 행들이기 때문이다).
  // 이 파일의 첫 원칙이 「없는 숫자를 만들지 않는다」이고, 일어나지 않은 달의 금액이 그것이다.
  const now = currentMonth(input.at ?? new Date());
  if (month > now) {
    return { ok: false, error: `아직 오지 않은 달은 산출할 수 없습니다. ${monthWords(now)}까지 고를 수 있습니다.` };
  }
  const periodStart = `${month}-01`;
  const periodEnd = monthEnd(month);

  const all = input.accounts ?? queryAccounts(input.filter ?? {});
  const rows: SettlementRow[] = [];
  const totalsByPartner = new Map<string, SettlementPartnerTotal>();

  // 제외 사유별 건수 — 조회한 건은 **하나도 빠짐없이** 어느 한 칸에 들어간다 (DS 57-2).
  const excluded: Record<SettlementExclusion, number> = {
    direct: 0,
    churned: 0,
    prospect: 0,
    no_contract_date: 0,
    after_period: 0,
  };

  for (const a of all) {
    const why = exclusionOf(a, periodEnd);
    if (why) {
      excluded[why] += 1;
      continue;
    }

    // 여기까지 온 건은 파트너 귀속이다(`exclusionOf` 가 `direct` 를 먼저 걸러낸다).
    const partnerId = a.partnerId as string;
    const partner = getPartner(partnerId);
    // 「지금 찾을 수 없는 파트너」의 이름은 한 벌이다(`missingPartnerName` · DS 53-3) —
    // 파트너별 집계·관리 콘솔이 같은 말을 쓴다.
    const partnerName = partner ? partner.name : missingPartnerName(partnerId);
    const feeRateBp = partner ? effectiveFeeRateBp(partner) : null;
    const baseAmountKrw = typeof a.monthlyFeeKrw === 'number' ? a.monthlyFeeKrw : null;

    const missingBase = baseAmountKrw === null;
    const missingRate = feeRateBp === null;
    const issue: SettlementIssue = missingBase && missingRate
      ? 'no_fee_rate_and_base'
      : missingBase
        ? 'no_base_amount'
        : missingRate
          ? 'no_fee_rate'
          : 'none';

    // 원 단위 절사 — 반올림으로 파트너에게 유리하게 부풀리지 않는다.
    const feeAmountKrw = issue === 'none' ? Math.floor((baseAmountKrw as number) * (feeRateBp as number) / 10000) : null;

    rows.push({
      partnerId,
      partnerName,
      accountId: a.id,
      accountName: a.name,
      contractedAt: a.contractedAt as string,
      baseAmountKrw,
      feeRateBp,
      feeAmountKrw,
      issue,
    });

    const t = totalsByPartner.get(partnerId) ?? {
      partnerId,
      partnerName,
      accounts: 0,
      billable: 0,
      baseAmountKrw: 0,
      feeAmountKrw: 0,
      incomplete: 0,
    };
    t.accounts += 1;
    if (issue === 'none') {
      t.billable += 1;
      t.baseAmountKrw += baseAmountKrw as number;
      t.feeAmountKrw += feeAmountKrw as number;
    } else {
      t.incomplete += 1;
    }
    totalsByPartner.set(partnerId, t);
  }

  // 줄 세우는 자는 한 곳이다 (DS 64-2) — 종전에는 파트너 이름만 `ko`, 고객사 코드는 로케일을
  // 적지 않아 **그 서버에 켜진 로케일**로 셌고, 둘 다 자리수(`numeric`)를 보지 않아 화면의
  // 머리칸 정렬과 차례가 갈렸다.
  rows.sort((x, y) =>
    x.partnerName === y.partnerName ? compareText(x.accountId, y.accountId) : compareText(x.partnerName, y.partnerName),
  );
  const partnerTotals = [...totalsByPartner.values()].sort((x, y) => compareText(x.partnerName, y.partnerName));

  const billable = partnerTotals.reduce((s, t) => s + t.billable, 0);
  const incomplete = partnerTotals.reduce((s, t) => s + t.incomplete, 0);

  const notes: string[] = [
    `대상 판정: 계약 상태이고 계약일이 ${periodEnd} 이전인 고객사.`,
    '수수료 = 월 이용료 × 수수료율(bp) ÷ 10000, 원 단위 절사.',
    '해지일을 별도로 기록하지 않으므로, 기간 중 해지된 고객사는 현재 상태 기준으로 제외됩니다.',
  ];
  if (incomplete > 0) {
    notes.push(`${incomplete}개 고객사는 월 이용료 또는 수수료율이 없어 합계에서 제외했습니다(0원으로 계산하지 않았습니다).`);
  }
  // 제외된 건을 **사유별로** 적는다 (DS 57-2). 한 건은 한 사유에만 들어간다.
  for (const key of EXCLUSION_ORDER) {
    if (excluded[key] > 0) notes.push(EXCLUSION_NOTE[key](excluded[key]));
  }
  // 「조회한 것은 모두 어디로 갔는가」 — 수가 맞는지 운영자가 그 자리에서 확인할 수 있게 적는다.
  // 종전에는 대상 수와 제외 수를 더해도 조회 건수가 되지 않는 달이 있었고(어느 수에도 없는 건),
  // 그 사실을 화면 어디에서도 알 수 없었다.
  const excludedTotal = EXCLUSION_ORDER.reduce((s, k) => s + excluded[k], 0);
  notes.push(`이 조건으로 조회한 고객사 ${all.length}곳 = 정산 대상 ${rows.length}곳 + 제외 ${excludedTotal}곳.`);
  notes.push('이 리포트는 산출 근거 자료이며 청구서가 아닙니다. 실제 청구와 지급은 계약서 확정 후 승인이 필요합니다.');

  return {
    ok: true,
    report: {
      month,
      periodStart,
      periodEnd,
      rows,
      partnerTotals,
      totals: {
        accounts: rows.length,
        billable,
        incomplete,
        baseAmountKrw: partnerTotals.reduce((s, t) => s + t.baseAmountKrw, 0),
        feeAmountKrw: partnerTotals.reduce((s, t) => s + t.feeAmountKrw, 0),
        partial: incomplete > 0,
      },
      notes,
      defaultFeeRateBp: defaultFeeRateBp(),
    },
  };
}

/**
 * 정산 CSV. 미확정 값은 **빈 칸**으로 두고 사유 열을 함께 낸다 — 0으로 채우면
 * 받는 쪽에서 "0원 청구"로 읽힌다. 엑셀 호환 BOM은 라우트에서 붙인다.
 */
export function settlementToCsv(report: SettlementReport): string {
  const header = ['기준월', '파트너ID', '파트너명', '고객사ID', '고객사명', '계약일', '월이용료(원)', '수수료율(bp)', '수수료(원)', '비고'];
  const lines = [csvRow(header)];
  for (const r of report.rows) {
    lines.push(
      csvRow([
        report.month,
        r.partnerId,
        r.partnerName,
        r.accountId,
        r.accountName,
        r.contractedAt,
        r.baseAmountKrw,
        r.feeRateBp,
        r.feeAmountKrw,
        SETTLEMENT_ISSUE_LABELS[r.issue],
      ]),
    );
  }
  lines.push('');
  lines.push(csvRow(['합계', '', '', '', `대상 ${report.totals.accounts}건 / 산출 ${report.totals.billable}건`, '', report.totals.baseAmountKrw, '', report.totals.feeAmountKrw, report.totals.partial ? '일부 미산출 — 아래 주석 참고' : '']));
  lines.push('');
  for (const n of report.notes) lines.push(csvCell(`# ${n}`));
  return lines.join('\r\n');
}
