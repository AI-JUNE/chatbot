/**
 * 도입 문의 전송 — 홈페이지 접수 서버(`POST https://www.gowon.co.kr/api/lead`)로 JSON 을 보낸다.
 *
 * 접수됐다고 말해도 되는 경우는 **응답이 200대이고 본문이 `ok: true`** 일 때뿐이다.
 * 그 밖(오류 응답, 8초 초과, 끊김, 본문 이상)은 모두 `fail` 로 돌려 화면이 메일 주소와 대표 전화를 보이게 한다.
 */
export const LEAD_ENDPOINT = 'https://www.gowon.co.kr/api/lead';
export const LEAD_TIMEOUT_MS = 8000;
export const PRIVACY_URL = 'https://www.gowon.co.kr/privacy/';

export type InquiryInput = {
  name: string;
  shop: string;
  tel: string;
  mail: string;
  plan: string;
  msg: string;
  consent: boolean;
  /** 숨은 빈 칸(사람은 비워 둔다). */
  website: string;
  page: string;
};

/** 서버가 알려 준 거절 까닭(그 밖의 값은 `server` 로 묶는다). */
export type LeadFailReason = 'tel' | 'mail' | 'rate' | 'server';

/**
 * - `ok`: 접수 서버가 `ok: true` 로 답함(이때만 「접수되었습니다」).
 * - `invalid`: 보내기 전 확인에서 걸림(서버로 보내지 않음).
 * - `fail`: 서버가 거절하거나 보내지 못함(접수 안 됨).
 * - `unknown`: 제한 시간을 넘김. 서버에는 닿았을 수 있으니 「접수되지 않았다」고 단정하지 않는다.
 */
export type InquiryResult =
  | { status: 'ok' }
  | { status: 'invalid'; reason: string }
  | { status: 'fail'; reason: LeadFailReason }
  | { status: 'unknown' };

/** 서버 거절 까닭마다 손님에게 보일 안내. */
export const FAIL_MESSAGES: Record<LeadFailReason, string> = {
  tel: '연락처 형식을 서버가 받지 않았습니다. 번호를 확인해 다시 보내 주세요.',
  mail: '이메일 형식을 서버가 받지 않았습니다. 주소를 확인해 다시 보내 주세요.',
  rate: '짧은 시간에 문의가 많아 잠시 받지 않고 있습니다. 몇 분 뒤 다시 보내 주세요.',
  server: '접수하지 못했습니다.',
};

const MAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const cut = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

/**
 * 접수 서버(`0. 홈피/worker/home.js` 의 MAX, parseLead)와 같은 상한 (B10).
 * 서버는 넘는 글을 말없이 자르고, 0으로 시작하는 9~11자리가 아닌 번호는 버린 채 「접수됨」으로 답한다.
 * 그래서 화면이 같은 기준으로 **보내기 전에** 알린다 — 문의 글은 자르지 않고 줄여 달라고 한다.
 */
export const LEAD_MAX = { name: 30, shop: 60, mail: 100, plan: 40, msg: 1000 } as const;

/** 국내 번호 꼴로 바꾼 숫자만(+82 10… → 010…). 숫자가 없으면 빈 글자. */
export function normalizeTel(tel: string): string {
  const raw = (tel || '').trim();
  let d = raw.replace(/\D/g, '');
  if (/^\+?\s*\(?82/.test(raw) && d.startsWith('82')) {
    d = d.slice(2);
    if (!d.startsWith('0')) d = `0${d}`;
  }
  return d;
}

/** 접수 서버가 받는 번호인가. 아니면 손님에게 보일 까닭. */
export function telProblem(tel: string): string | null {
  const d = normalizeTel(tel);
  if (/^0\d{8,10}$/.test(d)) return null;
  if (/^050\d{9}$/.test(d)) return '0507 같은 안심번호(12자리)는 접수할 수 없습니다. 휴대폰 번호나 이메일을 적어 주세요.';
  if (/^1[5-9]\d{6}$/.test(d)) return '1588 같은 대표번호는 접수할 수 없습니다. 휴대폰 번호나 이메일을 적어 주세요.';
  return '연락처는 0으로 시작하는 9~11자리 번호로 입력해 주세요(예: 010-1234-5678).';
}

/** 서버 답의 `error`(또는 `reason`) 값을 아는 까닭으로 좁힌다. */
export function failReasonOf(data: unknown): LeadFailReason {
  if (!data || typeof data !== 'object') return 'server';
  const d = data as { error?: unknown; reason?: unknown };
  const v = typeof d.error === 'string' ? d.error : typeof d.reason === 'string' ? d.reason : '';
  return v === 'tel' || v === 'mail' || v === 'rate' ? v : 'server';
}

/** 보내기 전 확인. 문제가 있으면 사람이 읽을 까닭을 돌려준다. */
export function validateInquiry(input: InquiryInput): string | null {
  const name = cut(input.name, 500);
  if (!name) return '이름을 입력해 주세요.';
  if (name.length > LEAD_MAX.name) return `이름은 ${LEAD_MAX.name}자 안으로 입력해 주세요.`;
  if (!cut(input.tel, 40) && !cut(input.mail, 500)) return '연락처나 이메일 중 하나는 입력해 주세요.';
  const tel = cut(input.tel, 40);
  if (tel) {
    if (/[^\d\s()+\-.]/.test(tel)) return '연락처는 숫자로 입력해 주세요(예: 010-1234-5678).';
    const why = telProblem(tel);
    if (why) return why;
  }
  const mail = cut(input.mail, 500);
  if (mail && (mail.length > LEAD_MAX.mail || !MAIL_RE.test(mail))) return '이메일 형식을 확인해 주세요.';
  const msg = typeof input.msg === 'string' ? input.msg.trim() : '';
  if (msg.length > LEAD_MAX.msg) {
    return `문의 내용은 ${LEAD_MAX.msg.toLocaleString('ko-KR')}자 안으로 줄여 주세요(지금 ${msg.length.toLocaleString('ko-KR')}자). 쓴 글은 그대로 남아 있습니다.`;
  }
  if (!input.consent) return '개인정보 수집 및 이용에 동의해 주세요.';
  return null;
}

export function buildLeadBody(input: InquiryInput) {
  return {
    service: 'chatbot',
    consent: input.consent === true,
    website: cut(input.website, 200),
    name: cut(input.name, LEAD_MAX.name),
    shop: cut(input.shop, LEAD_MAX.shop),
    tel: normalizeTel(cut(input.tel, 40)),
    mail: cut(input.mail, LEAD_MAX.mail),
    plan: cut(input.plan, LEAD_MAX.plan),
    msg: cut(input.msg, LEAD_MAX.msg),
    src: 'chat.gowon.co.kr',
    page: cut(input.page, 300),
  };
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

export async function submitInquiry(
  input: InquiryInput,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  timeoutMs: number = LEAD_TIMEOUT_MS,
): Promise<InquiryResult> {
  const reason = validateInquiry(input);
  if (reason) return { status: 'invalid', reason };
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // 응답이 끝내 오지 않아도 제한 시간에 끊는다(취소 신호를 무시하는 구현 대비).
  // 시간 초과는 서버에 이미 닿았을 수 있으므로 `unknown` 이다.
  const limit = new Promise<InquiryResult>((resolve) => {
    timer = setTimeout(() => {
      ctrl.abort();
      resolve({ status: 'unknown' });
    }, timeoutMs);
  });
  try {
    const work = (async (): Promise<InquiryResult> => {
      const res = await fetchImpl(LEAD_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildLeadBody(input)),
        signal: ctrl.signal,
      });
      let data: unknown = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      if (res.ok && data && typeof data === 'object' && (data as { ok?: unknown }).ok === true) return { status: 'ok' };
      return { status: 'fail', reason: failReasonOf(data) };
    })().catch((): InquiryResult => (ctrl.signal.aborted ? { status: 'unknown' } : { status: 'fail', reason: 'server' }));
    return await Promise.race([work, limit]);
  } catch {
    return { status: 'fail', reason: 'server' };
  } finally {
    clearTimeout(timer);
  }
}
