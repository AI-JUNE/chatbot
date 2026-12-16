/**
 * 월간 운영 보고서 (채널톡 벤치마킹 5순위).
 *
 * 대화 기록(`convlog`)은 최근 500건만 들고 있고 개인정보 승인 전에는 디스크에 쓰지 않는다.
 * 그 기록으로 한 달을 세면 수가 조용히 줄어든다. 그래서 **건수만** 날짜별로 따로 적는다 —
 * 이 저장분에는 질문 문장, 세션, 연락처가 없다(`opsstats`, pii: false).
 *
 * 실제 기록만 쓴다: 집계를 시작하기 전의 날은 0건이 아니라 「기록 없음」이고, 그 사실을 보고서가 말한다.
 * 질문 문장은 보관 중인 대화 기록에서만 꺼낸다(이미 가려진 글).
 */
import { csvCell, csvRow } from '@/lib/csv';
import { isRealYmd, kstDate, kstDateTime, kstMonth } from '@/lib/kst';
import { loadJson, scheduleSave } from '@/lib/storage';
import { HANDOFF_REASONS, HANDOFF_REASON_LABELS, type HandoffReason } from '@/lib/handoff';
import { compact } from '@/lib/normalize';
import type { RetentionInfo } from '@/lib/retention';
import { SOURCE_CODES, sourceLabel } from '@/lib/intents';

export const OPS_NS = 'opsstats';
/** 들고 있는 날 수(약 2년). */
const MAX_DAYS = 800;

interface Cell {
  sources: Record<string, number>;
  tickets: Record<string, number>;
}
/** 날짜(KST) → 고객사 열쇠('' = 기본 구성) → 건수 */
type Days = Record<string, Record<string, Cell>>;

let days: Days = {};
let since = '';

function exportOps() {
  return { version: 1, since, days };
}

function cellFor(tenant: string | null, at: Date): Cell {
  const date = kstDate(at);
  if (!since || date < since) since = date;
  if (!days[date]) {
    days[date] = {};
    const keys = Object.keys(days).sort();
    for (const old of keys.slice(0, Math.max(0, keys.length - MAX_DAYS))) delete days[old];
  }
  const day = days[date] || (days[date] = {});
  const key = tenant || '';
  return (day[key] ||= { sources: {}, tickets: {} });
}

/** 챗봇이 받은 말 한 건. `logTurn` 이 부른다. */
export function recordTurn(tenant: string | null, source: string, at: Date = new Date()): void {
  if (source === 'empty') return;
  const code = SOURCE_CODES.has(source) ? source : 'unknown';
  const c = cellFor(tenant, at);
  c.sources[code] = (c.sources[code] || 0) + 1;
  scheduleSave(OPS_NS, exportOps);
}

/** 새로 만들어진 상담원 연결 접수 한 건(열린 접수의 재요청은 세지 않는다). `createTicket` 이 부른다. */
export function recordTicket(tenant: string | null, reason: HandoffReason, at: Date = new Date()): void {
  const c = cellFor(tenant, at);
  c.tickets[reason] = (c.tickets[reason] || 0) + 1;
  scheduleSave(OPS_NS, exportOps);
}

function cleanCounts(input: unknown, allowed: (k: string) => boolean): Record<string, number> {
  const out: Record<string, number> = {};
  if (!input || typeof input !== 'object') return out;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (allowed(k) && typeof v === 'number' && Number.isSafeInteger(v) && v > 0) out[k] = v;
  }
  return out;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
function isDate(v: unknown): v is string {
  const m = typeof v === 'string' ? DATE_RE.exec(v) : null;
  return !!m && isRealYmd(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** 저장분 복원. 형식이 어긋난 날·칸은 건너뛴다. */
export function importOps(input: unknown): boolean {
  if (!input || typeof input !== 'object') return false;
  const snap = input as { since?: unknown; days?: unknown };
  if (!snap.days || typeof snap.days !== 'object') return false;
  const next: Days = {};
  for (const [date, byTenant] of Object.entries(snap.days as Record<string, unknown>)) {
    if (!isDate(date) || !byTenant || typeof byTenant !== 'object') continue;
    for (const [key, raw] of Object.entries(byTenant as Record<string, unknown>)) {
      if (!/^[\w-]{0,32}$/.test(key) || key === '__proto__' || !raw || typeof raw !== 'object') continue;
      const r = raw as { sources?: unknown; tickets?: unknown };
      (next[date] ||= {})[key] = {
        sources: cleanCounts(r.sources, (k) => SOURCE_CODES.has(k)),
        tickets: cleanCounts(r.tickets, (k) => (HANDOFF_REASONS as string[]).includes(k)),
      };
    }
  }
  days = next;
  const first = Object.keys(days).sort()[0] || '';
  since = isDate(snap.since) ? snap.since : first;
  return true;
}

export function resetOps(): void {
  days = {};
  since = '';
}

export interface ReportQuestion {
  question: string;
  count: number;
  lastAt: string;
}

export interface MonthlyReport {
  month: string;
  /** 'all' = 전체, '' = 기본 구성, 그 밖 = 고객사 id */
  tenant: string;
  /** 집계를 시작한 날(KST). 한 건도 센 적이 없으면 ''. */
  since: string;
  turns: number;
  /** 시나리오 규칙, 등록 자료, AI 생성(등록 자료 안)으로 답한 수 */
  answered: number;
  unanswered: number;
  /** 문의가 0건이면 null — 0% 로 단정하지 않는다. */
  answeredRate: number | null;
  bySource: { code: string; label: string; count: number }[];
  tickets: number;
  byReason: { code: string; label: string; count: number }[];
  daily: { date: string; turns: number; tickets: number }[];
  questions: ReportQuestion[];
  /** 자르기 전의 질문 묶음 수 */
  questionGroups: number;
  notes: string[];
}

/** 질문 문장을 꺼낼 대화 기록 한 줄(`convlog.listAllTurns` 의 부분 모양). */
export interface ReportTurn {
  tenant: string | null;
  message: string;
  source: string;
  at: string;
}

export const ANSWERED_SOURCES: readonly string[] = ['rule', 'kb', 'llm'];
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const QUESTION_LIMIT = 30;

export function isMonth(v: string): boolean {
  return MONTH_RE.test(v);
}

export function buildMonthlyReport(opts: {
  month: string;
  tenant: string;
  turns: readonly ReportTurn[];
  retention: RetentionInfo;
  now?: Date;
}): MonthlyReport {
  const { month, tenant } = opts;
  const match = (key: string | null) => tenant === 'all' || (key || '') === tenant;
  const sources: Record<string, number> = {};
  const reasons: Record<string, number> = {};
  const daily: MonthlyReport['daily'] = [];
  for (const date of Object.keys(days).sort()) {
    if (!date.startsWith(`${month}-`)) continue;
    let t = 0;
    let k = 0;
    for (const [key, cell] of Object.entries(days[date])) {
      if (!match(key)) continue;
      for (const [code, n] of Object.entries(cell.sources)) {
        sources[code] = (sources[code] || 0) + n;
        t += n;
      }
      for (const [code, n] of Object.entries(cell.tickets)) {
        reasons[code] = (reasons[code] || 0) + n;
        k += n;
      }
    }
    if (t || k) daily.push({ date, turns: t, tickets: k });
  }
  const turns = daily.reduce((s, d) => s + d.turns, 0);
  const tickets = daily.reduce((s, d) => s + d.tickets, 0);
  const answered = ANSWERED_SOURCES.reduce((s, c) => s + (sources[c] || 0), 0);

  const groups = new Map<string, ReportQuestion>();
  for (const l of opts.turns) {
    if (l.source !== 'fallback' || !match(l.tenant)) continue;
    const message = (l.message || '').trim();
    if (!message || !kstDate(new Date(l.at)).startsWith(`${month}-`)) continue;
    const key = `${l.tenant ?? ''}\u0000${compact(message) || message.toLowerCase()}`;
    const prev = groups.get(key);
    if (!prev) groups.set(key, { question: message, count: 1, lastAt: l.at });
    else {
      prev.count += 1;
      if (l.at >= prev.lastAt) {
        prev.lastAt = l.at;
        prev.question = message;
      }
    }
  }
  const questions = [...groups.values()].sort((a, b) => b.count - a.count || (a.lastAt < b.lastAt ? 1 : -1));

  const now = opts.now ?? new Date();
  const notes: string[] = [];
  if (!since) notes.push('아직 집계된 문의가 없습니다.');
  else if (since.slice(0, 7) > month) notes.push(`건수 집계는 ${since}에 시작했습니다. 이 달은 「0건」이 아니라 「기록 없음」입니다.`);
  else if (since.slice(0, 7) === month && !since.endsWith('-01')) notes.push(`건수 집계는 ${since}에 시작했습니다. 그 전 날짜의 문의는 들어 있지 않습니다.`);
  if (month === kstMonth(now)) notes.push(`진행 중인 달입니다. ${kstDate(now)}까지의 수입니다.`);
  notes.push('문의 수는 고객이 챗봇에 보낸 메시지 수입니다. 자료로 답한 비율은 시나리오 규칙, 등록 자료, AI 생성으로 답한 수를 문의 수로 나눈 값이며 답변의 정확도가 아닙니다.');
  notes.push('답하지 못한 질문의 문장은 보관 중인 대화 기록(개인정보 가림)에서 꺼냅니다. 그래서 위의 건수와 다를 수 있습니다.');
  notes.push(`대화 기록은 최근 ${opts.retention.limit}건까지 보관하며, 지금은 ${opts.retention.kept}건(${kstDateTime(opts.retention.knownFrom).slice(0, 16)} 이후)이 있습니다. 그보다 오래된 질문 문장은 목록에 없습니다.`);
  notes.push('시각과 날짜는 한국 시간 기준입니다.');

  return {
    month,
    tenant,
    since,
    turns,
    answered,
    unanswered: sources.fallback || 0,
    answeredRate: turns ? answered / turns : null,
    bySource: Object.entries(sources)
      .map(([code, count]) => ({ code, label: sourceLabel(code), count }))
      .sort((a, b) => b.count - a.count),
    tickets,
    byReason: Object.entries(reasons)
      .map(([code, count]) => ({ code, label: HANDOFF_REASON_LABELS[code as HandoffReason], count }))
      .sort((a, b) => b.count - a.count),
    daily,
    questions: questions.slice(0, QUESTION_LIMIT),
    questionGroups: questions.length,
    notes,
  };
}

export function percentLabel(rate: number | null): string {
  return rate === null ? '' : `${Math.round(rate * 1000) / 10}%`;
}

/** 추가할 FAQ 제안 — 두 번 이상 온 질문을 먼저 권한다. */
export function faqAdvice(count: number): string {
  return count >= 2 ? 'FAQ 추가 권장' : '내용 확인 후 결정';
}

export function reportToCsv(r: MonthlyReport, tenantName: string): string {
  const rows: string[] = [
    csvRow(['월간 운영 보고서', r.month, tenantName]),
    '',
    csvRow(['요약', '값']),
    csvRow(['문의 수', r.turns]),
    csvRow(['자료로 답한 문의', r.answered]),
    csvRow(['자료로 답한 비율', percentLabel(r.answeredRate)]),
    csvRow(['답하지 못한 문의', r.unanswered]),
    csvRow(['상담원 연결 접수', r.tickets]),
    '',
    csvRow(['답변 근거', '건수']),
    ...r.bySource.map((s) => csvRow([s.label, s.count])),
    '',
    csvRow(['상담원 연결 사유', '건수']),
    ...r.byReason.map((s) => csvRow([s.label, s.count])),
    '',
    csvRow(['날짜', '문의 수', '상담원 연결 접수']),
    ...r.daily.map((d) => csvRow([d.date, d.turns, d.tickets])),
    '',
    csvRow(['답하지 못한 질문', '횟수', '마지막으로 받은 시각', '제안']),
    ...r.questions.map((q) => csvRow([q.question, q.count, kstDateTime(q.lastAt), faqAdvice(q.count)])),
    '',
    ...r.notes.map((n) => csvCell(`# ${n}`)),
  ];
  return rows.join('\r\n');
}

// 기동 시 복원.
(function loadPersisted() {
  const r = loadJson(OPS_NS);
  if (r.ok) importOps(r.data);
})();
