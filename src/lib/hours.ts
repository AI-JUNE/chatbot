// 운영시간 설정과 시간 외 안내 (채널톡 벤치마킹 3절 2순위).
//
// 원칙
// - **설정이 없으면 아무것도 바뀌지 않는다.** 환경변수 `BUSINESS_HOURS`(공통) 또는
//   `BUSINESS_HOURS_<고객사>`(고객사별)가 유효할 때만 시간 외 안내가 붙는다.
// - 시간 외에도 상담원 연결 요청은 **접수한다.** 막지 않고 「다음 운영시간에 연락」만 알린다.
// - 기준은 한국 시간(KST)이다. 서버 시간대에 기대지 않는다(`@/lib/kst`).
// - 값 형식(JSON): {"days":[1,2,3,4,5],"start":"09:00","end":"18:00","holidays":["2026-12-25"]}
//   days 는 0(일)~6(토). 공휴일은 날짜 'YYYY-MM-DD' 목록(운영자가 직접 적는다 — 지어내지 않는다).
import { kstDate, kstHm, kstYmd, normalizeYmd, ymdToString } from '@/lib/kst';

export type HoursEnv = Record<string, string | undefined>;

export interface BusinessHours {
  /** 운영하는 요일 0(일)~6(토). */
  days: number[];
  /** 시작 시각 'HH:MM'(포함). */
  start: string;
  /** 끝 시각 'HH:MM'(미포함). */
  end: string;
  /** 쉬는 날 'YYYY-MM-DD'. */
  holidays: string[];
}

const HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
/** 다음 운영일을 찾아볼 최대 일수 — 설정이 전부 휴일이어도 끝나게 한다. */
const LOOKAHEAD_DAYS = 60;

function toMinutes(hm: string): number {
  const m = HM_RE.exec(hm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
}

/** 값을 읽어 검증한다. 형식이 어긋나면 null(= 운영시간 설정 없음). */
export function parseBusinessHours(raw: unknown): BusinessHours | null {
  let v: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return null;
    try {
      v = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.days)) return null;
  const days = Array.from(new Set(o.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))).sort();
  if (!days.length) return null;
  const start = typeof o.start === 'string' ? o.start : '';
  const end = typeof o.end === 'string' ? o.end : '';
  if (toMinutes(start) < 0 || toMinutes(end) < 0 || toMinutes(start) >= toMinutes(end)) return null;
  const holidays = Array.isArray(o.holidays)
    ? Array.from(new Set(o.holidays.filter((h): h is string => typeof h === 'string' && DATE_RE.test(h)))).sort()
    : [];
  return { days, start, end, holidays };
}

function tenantEnvKey(tenant: string): string {
  return tenant.toUpperCase().replace(/[^A-Z0-9]/g, '_');
}

/** 고객사별 설정(`BUSINESS_HOURS_EUM`)이 있으면 그것을, 없으면 공통(`BUSINESS_HOURS`)을 쓴다. */
export function resolveBusinessHours(tenant: string | null | undefined, env: HoursEnv = process.env): BusinessHours | null {
  const own = tenant ? parseBusinessHours(env[`BUSINESS_HOURS_${tenantEnvKey(tenant)}`]) : null;
  return own ?? parseBusinessHours(env.BUSINESS_HOURS);
}

function dayOfWeek(ymd: { y: number; m: number; d: number }): number {
  return new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d)).getUTCDay();
}

/** 지금(한국 시간)이 운영시간 안인가. */
export function isOpenNow(hours: BusinessHours, at: Date = new Date()): boolean {
  const today = kstYmd(at);
  if (hours.holidays.includes(kstDate(at))) return false;
  if (!hours.days.includes(dayOfWeek(today))) return false;
  const { h, mi } = kstHm(at);
  const now = h * 60 + mi;
  return now >= toMinutes(hours.start) && now < toMinutes(hours.end);
}

export interface NextOpen {
  /** 'YYYY-MM-DD'(한국 시간). */
  date: string;
  /** 'HH:MM'. */
  time: string;
  /** 요일 한 글자(월~일). */
  weekday: string;
}

/** 다음 운영 시작 시각. 60일 안에 없으면 null. 운영시간 안이면 null(= 지금 운영 중). */
export function nextOpening(hours: BusinessHours, at: Date = new Date()): NextOpen | null {
  if (isOpenNow(hours, at)) return null;
  const today = kstYmd(at);
  const { h, mi } = kstHm(at);
  const nowMin = h * 60 + mi;
  for (let i = 0; i <= LOOKAHEAD_DAYS; i += 1) {
    const day = normalizeYmd(today.y, today.m, today.d + i);
    const key = ymdToString(day);
    const dow = dayOfWeek(day);
    if (hours.holidays.includes(key) || !hours.days.includes(dow)) continue;
    // 오늘은 시작 시각이 아직 오지 않았을 때만 오늘이 다음 운영이다.
    if (i === 0 && nowMin >= toMinutes(hours.start)) continue;
    return { date: key, time: hours.start, weekday: DAY_NAMES[dow] };
  }
  return null;
}

/**
 * 시간 외 접수 안내 한 문장(앞에 공백 포함, 접수 안내 뒤에 이어 붙인다).
 * 운영 중이거나 설정이 없으면 빈 문자열.
 */
export function afterHoursLine(tenant: string | null | undefined, at: Date = new Date(), env: HoursEnv = process.env): string {
  const hours = resolveBusinessHours(tenant, env);
  if (!hours) return '';
  const next = nextOpening(hours, at);
  if (!next) return '';
  return ` 지금은 운영시간이 아닙니다. 접수는 저장되며 다음 운영시간(${next.date} ${next.weekday}요일 ${next.time})부터 순서대로 연락합니다.`;
}

/** 운영시간 안내 — API 응답용. 설정이 없으면 null. */
export function hoursStatus(
  tenant: string | null | undefined,
  at: Date = new Date(),
  env: HoursEnv = process.env,
): { open: boolean; nextOpen?: NextOpen } | null {
  const hours = resolveBusinessHours(tenant, env);
  if (!hours) return null;
  const next = nextOpening(hours, at);
  return next ? { open: false, nextOpen: next } : { open: true };
}
