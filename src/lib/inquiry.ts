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

export type InquiryResult = { status: 'ok' } | { status: 'invalid'; reason: string } | { status: 'fail' };

const MAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const cut = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

/** 보내기 전 확인. 문제가 있으면 사람이 읽을 까닭을 돌려준다. */
export function validateInquiry(input: InquiryInput): string | null {
  if (!cut(input.name, 60)) return '이름을 입력해 주세요.';
  if (!cut(input.tel, 40) && !cut(input.mail, 120)) return '연락처나 이메일 중 하나는 입력해 주세요.';
  const mail = cut(input.mail, 120);
  if (mail && !MAIL_RE.test(mail)) return '이메일 형식을 확인해 주세요.';
  if (!input.consent) return '개인정보 수집·이용에 동의해 주세요.';
  return null;
}

export function buildLeadBody(input: InquiryInput) {
  return {
    service: 'chatbot',
    consent: input.consent === true,
    website: cut(input.website, 200),
    name: cut(input.name, 60),
    shop: cut(input.shop, 100),
    tel: cut(input.tel, 40),
    mail: cut(input.mail, 120),
    plan: cut(input.plan, 60),
    msg: cut(input.msg, 2000),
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
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ctrl.abort();
      reject(new Error('timeout'));
    }, timeoutMs);
  });
  try {
    const work = (async () => {
      const res = await fetchImpl(LEAD_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildLeadBody(input)),
        signal: ctrl.signal,
      });
      if (!res.ok) return { status: 'fail' } as InquiryResult;
      const data = (await res.json()) as { ok?: unknown } | null;
      return (data && data.ok === true ? { status: 'ok' } : { status: 'fail' }) as InquiryResult;
    })();
    work.catch(() => undefined);
    return await Promise.race([work, limit]);
  } catch {
    return { status: 'fail' };
  } finally {
    clearTimeout(timer);
  }
}
