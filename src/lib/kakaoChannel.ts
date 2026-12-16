// 카카오톡 채널 상담 버튼 (채널톡 벤치마킹 3절 3순위).
//
// 원칙
// - **주소가 없으면 버튼도 없다.** 환경변수 `KAKAO_CHANNEL_URL`(공통) 또는 `KAKAO_CHANNEL_URL_<고객사>`가
//   유효할 때만 만든다. 채널을 열거나 연동을 켜는 일은 아니다 — 고객이 누르면 카카오 채널 대화창이 새 탭으로 열릴 뿐이다.
// - 주소는 https 이고 호스트가 `kakao.com` 이거나 그 하위(`pf.kakao.com`, `open.kakao.com`)일 때만 받는다.
//   다른 주소가 설정돼 있어도 버튼을 만들지 않는다(잘못 적은 주소로 고객을 보내지 않는다).
// - 버튼은 **답을 찾지 못했을 때**와 **상담원 연결 안내**에만 붙는다(`shouldOfferKakao`).
export type KakaoEnv = Record<string, string | undefined>;

export interface KakaoChannelButton {
  label: string;
  url: string;
}

export const KAKAO_BUTTON_LABEL = '카카오톡으로 상담하기';

function tenantEnvKey(tenant: string): string {
  return tenant.toUpperCase().replace(/[^A-Z0-9]/g, '_');
}

/** 카카오 채널 주소로 받을 수 있는 값인가. 받으면 정규화한 주소, 아니면 null. */
export function safeKakaoChannelUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const u = new URL(value.trim());
    if (u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    if (host !== 'kakao.com' && !host.endsWith('.kakao.com')) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** 고객사별 주소가 있으면 그것을, 없으면 공통 주소를 쓴다. 둘 다 없거나 무효면 null. */
export function resolveKakaoChannel(tenant: string | null | undefined, env: KakaoEnv = process.env): KakaoChannelButton | null {
  const own = tenant ? safeKakaoChannelUrl(env[`KAKAO_CHANNEL_URL_${tenantEnvKey(tenant)}`]) : null;
  const url = own ?? safeKakaoChannelUrl(env.KAKAO_CHANNEL_URL);
  return url ? { label: KAKAO_BUTTON_LABEL, url } : null;
}

/** 이 답변에 카카오톡 버튼을 붙일 자리인가 — 답을 못 찾았거나, 상담원 연결을 안내하거나, 접수가 일어난 턴. */
export function shouldOfferKakao(reply: { source: string; escalate?: boolean; ticketId?: string }): boolean {
  if (reply.source === 'empty') return false;
  return reply.source === 'fallback' || Boolean(reply.escalate) || Boolean(reply.ticketId);
}
