// 표준 HTTP 응답 · 입력 검증 · 관리자 인증 게이트 — 공통 런치 P0-7.
// 목적: 라우트마다 흩어진 { ok:false, error } 형태와 인증 로직을 한곳으로 모은다.
//
// 표준 오류 본문:
//   { ok:false, code:'invalid_input', error:'<한국어 메시지>', message:'<한국어 메시지>', ...extra }
//   - code    : 기계 판독용 안정 식별자(신규)
//   - error   : 기존 소비자(관리 콘솔 등)가 그대로 표시하던 필드 → 한국어 메시지 유지
//   - message : error와 동일(신규 소비자용 명시적 필드)
import { NextRequest, NextResponse } from 'next/server';
import { safeEqual } from '@/lib/webhookAuth';
import { adminAccess, adminAuthRequired } from '@/lib/adminGate';
import { resolvePrincipal, canWrite, type Principal } from '@/lib/rbac';
import { requiredMessage, tooLongMessage, notTextMessage } from '@/lib/refusal';
import { cleanText } from '@/lib/text';
import { clamp, parseNumber } from '@/lib/num';

export type ErrorCode =
  | 'invalid_json'
  | 'invalid_input'
  | 'unauthorized'
  | 'not_found'
  | 'payload_too_large'
  | 'rate_limited'
  | 'forbidden'
  | 'conflict'
  | 'internal';

const STATUS: Record<ErrorCode, number> = {
  invalid_json: 400,
  invalid_input: 400,
  unauthorized: 401,
  not_found: 404,
  payload_too_large: 413,
  rate_limited: 429,
  forbidden: 403,
  conflict: 409,
  internal: 500,
};

// 화면에 그대로 뜨는 문장이다(DS 29-3) — 코드 어휘 대신 다음에 할 일을 적는다.
const DEFAULT_MESSAGE: Record<ErrorCode, string> = {
  invalid_json: '보낸 내용을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.',
  invalid_input: '입력한 값이 올바르지 않습니다. 다시 확인해 주세요.',
  unauthorized: '인증이 필요합니다.',
  not_found: '대상을 찾을 수 없습니다.',
  payload_too_large: '보낸 내용이 너무 큽니다. 길이를 줄여 다시 시도해 주세요.',
  rate_limited: '요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요.',
  forbidden: '이 작업을 수행할 권한이 없습니다.',
  conflict: '요청을 처리할 수 없는 상태입니다.',
  internal: '일시적인 오류가 발생했습니다.',
};

export interface ErrorBody {
  ok: false;
  code: ErrorCode;
  error: string;
  message: string;
  [k: string]: unknown;
}

/** 표준 오류 본문 생성(응답 객체 없이 본문만 필요할 때). */
export function errorBody(code: ErrorCode, message?: string, extra?: Record<string, unknown>): ErrorBody {
  const msg = message || DEFAULT_MESSAGE[code];
  return { ok: false, code, error: msg, message: msg, ...(extra || {}) };
}

/** 표준 오류 응답. status는 code별 기본값을 사용하되 init.status로 덮어쓸 수 있다. */
export function fail(
  code: ErrorCode,
  message?: string,
  extra?: Record<string, unknown>,
  init?: { status?: number; headers?: Record<string, string> },
): NextResponse {
  return NextResponse.json(errorBody(code, message, extra), {
    status: init?.status ?? STATUS[code],
    headers: init?.headers,
  });
}

/** 성공 응답(항상 ok:true 포함). */
export function ok<T extends Record<string, unknown>>(data: T, status = 200): NextResponse {
  return NextResponse.json({ ok: true, ...data }, { status });
}

/**
 * 응답에 요청 ID를 붙인다(구조화 로그와 고객 문의를 대조하기 위한 상관관계 키).
 * 값은 서버가 만든 무작위 ID이며 개인정보를 담지 않는다.
 */
export function withRequestId(res: NextResponse, requestId: string): NextResponse {
  try {
    res.headers.set('x-request-id', requestId);
  } catch {
    // 헤더가 불변인 응답이라도 본문 전달을 막지 않는다
  }
  return res;
}

// ---- 본문 파싱 ----

export const MAX_BODY_BYTES = 32 * 1024; // 일반 API 기본 상한(32KB)
export const MAX_IMPORT_BYTES = 1024 * 1024; // 백업 복원 등 대용량 업로드(1MB)

export type Parsed<T> = { ok: true; data: T } | { ok: false; res: NextResponse };
export type ParsedRaw<T> = { ok: true; data: T; raw: string } | { ok: false; res: NextResponse };

/**
 * JSON 본문 파싱 + **원문 문자열 동시 반환**.
 * 웹훅 HMAC 서명은 파싱 전 원문에 대해 계산되므로, 본문을 두 번 읽지 않고 한 번에 얻어야 한다
 * (Request 본문은 한 번만 읽을 수 있다).
 */
export async function readJsonWithRaw<T extends Record<string, unknown>>(
  req: NextRequest,
  maxBytes: number = MAX_BODY_BYTES,
): Promise<ParsedRaw<T>> {
  const declared = Number(req.headers.get('content-length') || 0);
  // 상한 바이트 수는 화면에 적지 않는다 — 운영자가 줄일 수 있는 단위(글자)가 아니다(DS 29-3).
  const tooBig = () => fail('payload_too_large');
  if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, res: tooBig() };

  let raw: string;
  try {
    raw = await req.text();
  } catch {
    return { ok: false, res: fail('invalid_json') };
  }
  if (raw.length > maxBytes) return { ok: false, res: tooBig() };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw || 'null');
  } catch {
    return { ok: false, res: fail('invalid_json') };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, res: fail('invalid_input') };
  }
  return { ok: true, data: parsed as T, raw };
}

/** JSON 본문을 크기 제한과 함께 안전하게 파싱한다. 객체가 아니면 invalid_input. */
export async function readJson<T extends Record<string, unknown>>(
  req: NextRequest,
  maxBytes: number = MAX_BODY_BYTES,
): Promise<Parsed<T>> {
  const r = await readJsonWithRaw<T>(req, maxBytes);
  return r.ok ? { ok: true, data: r.data } : r;
}

// ---- 입력 검증 헬퍼 ----

export type Field<T> = { ok: true; value: T } | { ok: false; res: NextResponse };

/**
 * 선택 문자열: undefined/null이면 fallback. 문자열이 아니면 400. 길이 초과 시 400.
 * `field` 는 코드 키이고, 거절 문장은 그 키의 **사람 말 이름**으로 쓴다(DS 29-3) —
 * 이름이 없는 키(`sessionId`·`citation` 등 사용자가 적은 적 없는 자리)는 이름을 말하지 않는다.
 *
 * 앞뒤를 터는 자는 `trim()` 이 아니라 `lib/text.cleanText` 다 (DS 63-1) — `trim()` 은 제로폭
 * 공백·소프트 하이픈·방향 제어를 **글자로 세므로**, 아무것도 보이지 않는 값이 필수 검사를
 * 통과하고 길이 상한을 먹었다. 이 함수를 지나는 입력 칸이 이 제품의 거의 모든 쓰기 경로다.
 */
export function optStr(v: unknown, field: string, max: number, fallback = ''): Field<string> {
  if (v === undefined || v === null) return { ok: true, value: fallback };
  if (typeof v !== 'string') return { ok: false, res: fail('invalid_input', notTextMessage(field)) };
  const s = cleanText(v);
  if (s.length > max) return { ok: false, res: fail('invalid_input', tooLongMessage(field, max)) };
  return { ok: true, value: s };
}

/** 필수 문자열: 비어 있으면 400. */
export function reqStr(v: unknown, field: string, max: number): Field<string> {
  const r = optStr(v, field, max);
  if (!r.ok) return r;
  if (!r.value) return { ok: false, res: fail('invalid_input', requiredMessage(field)) };
  return r;
}

/** 쿼리스트링 필수 값. */
export function reqQuery(req: NextRequest, name: string, max = 120): Field<string> {
  return reqStr(req.nextUrl.searchParams.get(name) ?? undefined, name, max);
}

/**
 * 정수 쿼리(범위 클램프). 값이 없거나 숫자가 아니면 def.
 *
 * 수를 읽는 자는 `lib/num.parseNumber` 하나다 (DS 65-1). 종전에는 `Number()` 라
 * `?limit=`(빈 값)이 **0** 으로 읽혀 기본값이 아니라 **최솟값**으로 떨어졌고, `?limit=0x20`
 * 같은 다른 표기법이 그대로 수가 됐다. 범위 밖을 당기는 것은 그대로 둔다 — 여기는 목록을
 * 몇 줄 집어 올지의 자리이고, 그 수는 화면이 「찾은 건수」와 따로 말한다(DS 31-3).
 */
export function intQuery(req: NextRequest, name: string, def: number, min: number, max: number): number {
  const r = parseNumber(req.nextUrl.searchParams.get(name));
  return clamp(r.ok ? Math.trunc(r.value) : def, min, max);
}

// ---- 관리자 인증 게이트 ----

/**
 * ADMIN_AUTH_REQUIRED=true 이면 ADMIN_TOKEN이 반드시 설정되어야 하고 모든 관리 API에 토큰을 요구한다.
 * 운영 서버(NODE_ENV=production + CHAT_DATA_DIR 지정)도 같은 규칙을 따른다(`lib/adminGate`).
 * 그 밖의 경우(체험 사이트·개발)는 종전 동작(토큰 미설정 시 개방)을 그대로 유지한다.
 *
 * 값은 요청 때마다 읽는다 — 모듈을 읽는 순간(빌드 시점일 수 있다)의 환경으로 굳히지 않는다.
 */
export function isAdminAuthRequired(): boolean {
  return adminAuthRequired(process.env);
}

function presentedToken(req: NextRequest, allowQueryToken: boolean): string | null {
  return req.headers.get('x-admin-token') || (allowQueryToken ? req.nextUrl.searchParams.get('token') : null);
}

/** 토큰이 설정되어 있고 실제로 일치했는지(감사 로그 authed 표기용). */
export function isAdminAuthed(req: NextRequest, allowQueryToken = false): boolean {
  const token = process.env.ADMIN_TOKEN;
  if (!token) return false;
  return safeEqual(presentedToken(req, allowQueryToken) ?? '', token);
}

/**
 * 관리 API 접근 검사. 통과하면 null, 차단되면 표준 401 응답을 반환한다.
 * - ADMIN_TOKEN 미설정 + 게이트 OFF → 개방(개발 편의)
 * - ADMIN_TOKEN 미설정 + 게이트 ON  → 전면 차단(설정 누락을 사고로 만들지 않기 위해)
 */
export function requireAdmin(req: NextRequest, opts?: { allowQueryToken?: boolean }): NextResponse | null {
  const allowQueryToken = opts?.allowQueryToken === true;
  // 토큰 비교는 상수 시간으로 한다(문자 단위 비교는 타이밍으로 값이 새어 나갈 수 있다).
  const access = adminAccess(presentedToken(req, allowQueryToken), process.env);
  if (access === 'open' || access === 'authed') return null;
  if (access === 'unconfigured') {
    // 어느 환경변수가 비었는지는 화면이 아니라 RUNBOOK·서버 로그가 말한다(DS 29-3).
    return fail('unauthorized', '관리자 인증 설정이 끝나지 않았습니다. 서버 설정을 확인해 주세요.');
  }
  return fail('unauthorized', '관리 토큰이 필요합니다. 다시 로그인해 주세요.');
}


// ---- 역할 기반 접근(관리자 / 파트너 담당자) ----

export type PrincipalResult = { ok: true; principal: Principal } | { ok: false; res: NextResponse };

/**
 * 요청 주체를 판정한다. `requireAdmin`이 "관리자냐 아니냐"만 보는 데 비해,
 * 이 함수는 파트너 담당자(`partner_admin`)까지 구분해 **조회 범위**를 좁힐 수 있게 한다.
 * 파트너 포털이 꺼져 있으면(기본값) 파트너 토큰은 조회조차 하지 않으므로 기존 동작과 같다.
 */
export function requirePrincipal(req: NextRequest, opts?: { allowQueryToken?: boolean }): PrincipalResult {
  const presented = presentedToken(req, opts?.allowQueryToken === true);
  const principal = resolvePrincipal(presented, { adminAuthRequired: isAdminAuthRequired() });
  if (!principal) {
    return { ok: false, res: fail('unauthorized', '관리 토큰이 필요합니다. 다시 로그인해 주세요.') };
  }
  return { ok: true, principal };
}

/** 쓰기 권한 확인. 파트너 담당자는 읽기 전용이므로 403으로 막는다. */
export function requireWrite(principal: Principal): NextResponse | null {
  if (canWrite(principal)) return null;
  return fail('forbidden', '파트너 담당자 계정은 조회만 가능합니다. 변경은 고원 관리자에게 요청해 주세요.');
}
