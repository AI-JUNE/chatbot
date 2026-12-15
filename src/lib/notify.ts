// 상담원 연결 접수 시 담당자 메일 알림 (채널톡 벤치마킹 3절 1순위).
//
// 원칙
// - **기본은 꺼짐.** `NOTIFY_EMAIL_ENABLED=true` 이고 받는 주소가 있을 때만 보낸다 [승인 필요: 실발송].
// - 접수는 알림과 무관하게 이미 저장된다. 발송이 실패해도 접수에는 영향이 없다(예외를 밖으로 내지 않는다).
// - 본문에는 **연락처 원문을 넣지 않는다.** 연락처를 남겼는지만 적고, 번호는 관리 화면에서 본다.
//   접수 본문과 이관 요약은 이미 가려진 글이지만 한 번 더 가리는 관문을 지난다.
// - 실제 발송 수단은 `NOTIFY_MAIL_ENDPOINT`(https 주소)에 JSON 으로 보낸다. 수단이 정해지기 전에는
//   주소가 비어 있어 호출하지 않는다.
import { HANDOFF_REASON_LABELS, type HandoffReason } from '@/lib/handoff';
import { maskPii } from '@/lib/pii';
import { tenantLabel } from '@/lib/tenants';

export type NotifyEnv = Record<string, string | undefined>;

/** 알림 본문에 필요한 접수 칸만 — 접수 전체를 넘기지 않는다. */
export interface NotifyTicket {
  id: string;
  tenant?: string;
  reasonCode: HandoffReason;
  message: string;
  summary?: string;
  contact?: string;
  createdAt: string;
}

export interface NotifyMail {
  to: string[];
  subject: string;
  text: string;
}

export type NotifyTransport = (mail: NotifyMail) => Promise<void>;

export type NotifyResult =
  | { sent: true; to: number }
  | { sent: false; reason: 'disabled' | 'no_recipient' | 'no_endpoint' | 'failed' };

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const MAX_RECIPIENTS = 5;

/** 알림 스위치 — 기본 꺼짐. */
export function notifyEnabled(env: NotifyEnv = process.env): boolean {
  return env.NOTIFY_EMAIL_ENABLED === 'true';
}

/** 환경변수 이름에 쓰는 테넌트 표기(`eum` → `EUM`). 허용 문자 밖은 `_` 로 바꾼다. */
function tenantEnvKey(tenant: string): string {
  return tenant.toUpperCase().replace(/[^A-Z0-9]/g, '_');
}

/**
 * 받는 주소 — 고객사별 값(`NOTIFY_EMAIL_TO_EUM`)이 있으면 그것을, 없으면 공통 값(`NOTIFY_EMAIL_TO`)을 쓴다.
 * 쉼표로 여러 개를 적을 수 있고, 형식이 맞지 않는 주소는 버린다. 최대 5개.
 */
export function resolveRecipients(tenant: string | null | undefined, env: NotifyEnv = process.env): string[] {
  const perTenant = tenant ? env[`NOTIFY_EMAIL_TO_${tenantEnvKey(tenant)}`] : undefined;
  const raw = (perTenant && perTenant.trim() ? perTenant : env.NOTIFY_EMAIL_TO) ?? '';
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const v = part.trim();
    if (v && EMAIL_RE.test(v) && !out.includes(v)) out.push(v);
    if (out.length >= MAX_RECIPIENTS) break;
  }
  return out;
}

/** 관리 화면 주소 — 배포 주소(`NEXT_PUBLIC_SITE_URL`)가 http(s) 일 때만 쓰고, 아니면 기본 주소. */
export function adminUrl(env: NotifyEnv = process.env): string {
  const fallback = 'https://chatbot-gowon.vercel.app';
  const raw = (env.NEXT_PUBLIC_SITE_URL || '').trim();
  try {
    const u = new URL(raw || fallback);
    if (u.protocol === 'https:' || u.protocol === 'http:') return `${u.origin}/admin`;
  } catch {
    /* 기본 주소로 */
  }
  return `${fallback}/admin`;
}

/** 메일 한 통 — 제목에 접수번호와 고객사, 본문에 사유·요약·관리 화면 링크. */
export function buildNotifyMail(ticket: NotifyTicket, env: NotifyEnv = process.env): Omit<NotifyMail, 'to'> {
  const label = tenantLabel(ticket.tenant ?? null);
  const reason = HANDOFF_REASON_LABELS[ticket.reasonCode] ?? HANDOFF_REASON_LABELS.policy;
  const lines: string[] = [];
  lines.push(`상담원 연결 요청이 접수되었습니다.`);
  lines.push('');
  lines.push(`접수번호: ${ticket.id}`);
  lines.push(`고객사: ${label}`);
  lines.push(`이관 사유: ${reason}`);
  lines.push(`접수 시각: ${ticket.createdAt}`);
  lines.push(`연락처: ${ticket.contact ? '남김 (번호는 관리 화면에서 확인)' : '남기지 않음'}`);
  lines.push('');
  lines.push('고객이 마지막으로 한 말');
  lines.push(ticket.message.trim() ? ticket.message.trim() : '(없음)');
  if (ticket.summary && ticket.summary.trim()) {
    lines.push('');
    lines.push('이관 요약');
    lines.push(ticket.summary.trim());
  }
  lines.push('');
  lines.push(`관리 화면: ${adminUrl(env)}`);
  // 한 번 더 가린다 — 본문에 어떤 경로로든 번호가 섞여 들어가도 메일 밖으로는 나가지 않는다.
  const text = maskPii(lines.join('\n')).text;
  return { subject: `[상담원 연결] ${ticket.id} ${label} ${reason}`, text };
}

/** 기본 발송 수단 — `NOTIFY_MAIL_ENDPOINT`(https)에 JSON 으로 보낸다. */
export function endpointTransport(env: NotifyEnv = process.env): NotifyTransport | null {
  const endpoint = (env.NOTIFY_MAIL_ENDPOINT || '').trim();
  if (!endpoint) return null;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  const key = (env.NOTIFY_MAIL_KEY || '').trim();
  return async (mail) => {
    const res = await fetch(url.toString(), {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify(mail),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`notify endpoint ${res.status}`);
  };
}

/**
 * 접수 알림을 보낸다. 꺼져 있거나 받는 주소·발송 수단이 없으면 아무것도 호출하지 않는다.
 * 발송이 실패해도 예외를 내지 않고 결과로만 알린다 — 접수는 이미 저장된 뒤다.
 */
export async function notifyTicketCreated(
  ticket: NotifyTicket,
  opts: { env?: NotifyEnv; transport?: NotifyTransport | null } = {},
): Promise<NotifyResult> {
  const env = opts.env ?? process.env;
  if (!notifyEnabled(env)) return { sent: false, reason: 'disabled' };
  const to = resolveRecipients(ticket.tenant, env);
  if (to.length === 0) return { sent: false, reason: 'no_recipient' };
  const transport = opts.transport === undefined ? endpointTransport(env) : opts.transport;
  if (!transport) return { sent: false, reason: 'no_endpoint' };
  try {
    await transport({ to, ...buildNotifyMail(ticket, env) });
    return { sent: true, to: to.length };
  } catch {
    return { sent: false, reason: 'failed' };
  }
}
