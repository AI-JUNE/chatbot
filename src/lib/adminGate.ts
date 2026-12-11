/**
 * 관리 API 인증 게이트의 판단 규칙 — next 에 기대지 않는 순수 함수만 둔다(런타임 테스트 대상).
 *
 * 인증을 강제하는 경우는 둘이다.
 * 1. `ADMIN_AUTH_REQUIRED=true` (명시)
 * 2. 운영 서버: `NODE_ENV=production` 이고 운영 데이터 폴더(`CHAT_DATA_DIR`)가 지정된 경우.
 *    고객 자료를 디스크에 영구 보관하는 서버가 토큰 없이 열려 있으면 누구나 자료를 바꾸거나
 *    통째로 내려받을 수 있다. 그래서 이때는 `ADMIN_TOKEN` 이 없으면 관리 API 를 전부 막는다.
 *
 * 데이터 폴더를 지정하지 않은 체험 사이트(공개 시연)는 종전처럼 토큰이 없으면 열려 있다.
 * 토큰 비교는 `webhookAuth.safeEqual`(HMAC 후 timingSafeEqual · 시간 일정)로 한다.
 */
import { safeEqual } from '@/lib/webhookAuth';

type Env = Record<string, string | undefined>;

/** 운영 서버 조건(운영 모드 + 데이터 폴더 지정)인가. */
export function isPersistentProduction(env: Env = process.env): boolean {
  return env.NODE_ENV === 'production' && Boolean((env.CHAT_DATA_DIR || '').trim());
}

/** 관리 API 에 토큰을 반드시 요구하는가. */
export function adminAuthRequired(env: Env = process.env): boolean {
  return env.ADMIN_AUTH_REQUIRED === 'true' || isPersistentProduction(env);
}

export type AdminAccess =
  /** 토큰 미설정 + 강제 아님 → 개방(체험·개발) */
  | 'open'
  /** 토큰 일치 */
  | 'authed'
  /** 토큰 미설정인데 강제 → 전면 차단 */
  | 'unconfigured'
  /** 토큰이 없거나 틀림 */
  | 'bad_token';

/** 제시된 토큰으로 관리 API 접근을 판정한다. */
export function adminAccess(presented: string | null | undefined, env: Env = process.env): AdminAccess {
  const token = env.ADMIN_TOKEN;
  if (!token) return adminAuthRequired(env) ? 'unconfigured' : 'open';
  return safeEqual(presented ?? '', token) ? 'authed' : 'bad_token';
}
