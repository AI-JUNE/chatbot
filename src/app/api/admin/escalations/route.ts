// 관리 콘솔 에스컬레이션 API — 목록·상태 변경 + 운영 통계(자동처리율).
// 인증: lib/http requireAdmin. 시크릿은 Vercel 환경변수로만.
import { NextRequest } from 'next/server';
import { addTicketMessage, threadRetentionDays, queryTickets, updateTicket, getTicket, escalationStats, ticketRev, ESCALATION_STATUSES, STATUS_LABELS, TICKET_PAGE_DEFAULT, TICKET_PAGE_MAX, EscalationStatus } from '@/lib/escalation';
import { convStats, queryTurns, sessionTurnCounts, unansweredQuestions, TURN_PAGE_DEFAULT, TURN_PAGE_MAX } from '@/lib/convlog';
import { feedbackSummary } from '@/lib/feedback';
import { intentLabel, intentLabelMap } from '@/lib/intents';
import { piiKindLabels } from '@/lib/pii';
import { tenantLabel } from '@/lib/tenants';
import { kbLabelMap, resolveTenant } from '@/lib/tenantKB';
import { matchKnowledge } from '@/lib/knowledge';
import { listKB } from '@/lib/adminStore';
import { listCustomRules } from '@/lib/adminStore';
import { logAudit } from '@/lib/audit';
import { ok, fail, readJson, reqStr, optStr, intQuery, requireAdmin, isAdminAuthed } from '@/lib/http';
import { BAD_STATUS_MESSAGE } from '@/lib/refusal';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  // 답 후보 — 그 고객이 마지막으로 물은 말을 자료에서 찾는다(글자 대조만, 유료 호출 없음).
  const suggestFor = req.nextUrl.searchParams.get('suggest');
  if (suggestFor) {
    const t = getTicket(suggestFor);
    if (!t) return fail('not_found', '해당 접수번호가 없습니다.');
    const kb = t.tenant ? (resolveTenant(t.tenant)?.kb ?? []) : listKB();
    const said = [t.message, ...(t.thread ?? []).filter((m) => m.from === 'customer').map((m) => m.text)];
    // 가장 최근 말부터 — 「상담사 연결해 주세요」처럼 자료에 없는 말은 건너뛴다.
    for (const q of said.reverse()) {
      const hit = q ? matchKnowledge(q, 2, kb) : null;
      if (hit) return ok({ suggestion: { question: q, answer: hit.entry.answer, source: hit.entry.source || hit.entry.question } });
    }
    return ok({ suggestion: null });
  }
  const withLogs = req.nextUrl.searchParams.get('logs') === 'true';
  // 주제(인텐트)는 엔진 식별자다 — 화면이 사전을 따로 들고 있으면 어휘가 늘 때마다 어긋나
  // 운영자에게 `kb:환불`·`cr_m1x2`·`form:reservation:datetime` 같은 코드가 그대로 보인다.
  // 이름은 어휘를 아는 서버에서 붙여 보낸다(`@/lib/intents`).
  const labels = intentLabelMap(listCustomRules());
  // 주제 묶음도 **그 이름으로** 센다 (DS 73-1) — 집계에 이름을 넘기지 않으면 운영자가 만든
  // 규칙들이 한 묶음(「기타」)으로 뭉쳐, 대표 코드에 붙은 한 규칙의 이름이 다른 규칙의 수까지
  // 달고 선다. 이름을 아는 자리가 여기이므로 여기서 넘긴다(`turnsToCsv` 와 같은 규약).
  const conversation = convStats(labels);
  // 접수는 고객이 만드는 데이터라 상한이 없다 — **전부 싣지 않는다**(DS 43-3).
  // 콘솔은 이 응답을 30초마다 다시 받는다. 「전체 몇 건인가」는 `ticketPage.total` 과
  // `stats.escalation`(상태별 전체 수)이 말하므로, 화면은 보여 준 수를 전체라고 말하지 않는다.
  const page = queryTickets(intQuery(req, 'tickets', TICKET_PAGE_DEFAULT, 1, TICKET_PAGE_MAX));
  return ok({
    threadRetentionDays: threadRetentionDays(),
    // 고객사 이름도 같은 규칙으로 서버가 붙인다(`@/lib/tenants` → `tenantLabel` 필드) — 콘솔이
    // 사전을 따로 들고 있으면 테넌트가 늘 때마다 어긋나 운영자 화면에 `eum` 같은 코드가 뜬다(DS 36-2).
    // 「무엇을 가렸는가」의 이름도 서버가 붙인다(`@/lib/pii` → `piiLabels` · DS 39-2) —
    // 콘솔이 사전을 들고 있으면 종류가 늘 때 `rrn` 같은 코드가 운영자 화면에 그대로 뜬다.
    tickets: page.tickets.map((t) => ({
      ...t,
      tenantLabel: tenantLabel(t.tenant ?? null),
      piiLabels: piiKindLabels(t.piiKinds),
      // 「내가 본 그때의 모습」 — 상태를 바꿀 때 그대로 돌려보낸다 (DS 46-2). 목록은 30초마다
      // 갱신되지만 그 사이에도 다른 운영자의 손은 움직인다.
      rev: ticketRev(t),
    })),
    /** 「전체 몇 건 중 몇 건을 보냈는가」 — 화면이 그 사실을 적는다 (DS 43-3). */
    ticketPage: { total: page.total, shown: page.tickets.length, limit: page.limit, truncated: page.truncated },
    stats: {
      escalation: escalationStats(),
      // 대시보드 「주제별 분포」 막대도 같은 이름을 쓴다(집계값 `intent` 는 그대로 둔다 — 기계가 보는 쪽이다).
      conversation: {
        ...conversation,
        topIntents: conversation.topIntents.map((t) => ({ ...t, label: intentLabel(t.intent, labels) })),
        byTenant: conversation.byTenant.map((t) => ({ ...t, label: tenantLabel(t.tenant) })),
      },
      // 고객이 누른 평가(👍/👎). 종전에는 받아 두고도 이 집계를 부르는 곳이 없어
      // 운영자가 볼 화면이 하나도 없었다(DS 32-1).
      // 「보완이 필요한 자료」의 이름은 **지금 KB 의 이름**을 붙여 보낸다(DS 43-2) — 평가는 자료
      // id 로 묶여 있고, 라벨은 운영자가 고치면 바뀐다. 지워진 자료는 `missing` 으로 드러난다.
      feedback: feedbackSummary(kbLabelMap()),
    },
    ...(withLogs
      ? (() => {
          // 대화 기록도 **전부 싣지 않는다** — 접수 목록과 같은 모양으로 「전체 몇 건 중 몇 건」을
          // 함께 말한다 (DS 71-3). 종전에는 창 크기(30)만 있고 전체 수가 없어서, 콘솔의
          // 「대화 상세」가 **받아 온 만큼**을 「주고받은 메시지 n쌍」이라고 적었다.
          const page = queryTurns(intQuery(req, 'turns', TURN_PAGE_DEFAULT, 1, TURN_PAGE_MAX));
          return {
            recentTurns: page.turns.map((t) => ({
              ...t,
              intentLabel: intentLabel(t.intent, labels),
              tenantLabel: tenantLabel(t.tenant ?? null),
              // 가린 종류의 이름 — 운영자가 `***-****-****` 를 보고 「고객이 그렇게 쓴 것인지
              // 우리가 가린 것인지」 알 수 있어야 한다 (DS 39-1).
              piiLabels: piiKindLabels(t.piiKinds),
            })),
            /** 「전체 몇 건 중 몇 건을 보냈는가」 (DS 71-3 — 접수의 `ticketPage` 와 같은 모양). */
            turnPage: { total: page.total, shown: page.turns.length, limit: page.limit, truncated: page.truncated },
            /**
             * 실어 보낸 창에 보이는 대화마다 **보관 중인 턴이 몇인가** (DS 71-3).
             * 「대화 상세」가 자기가 받은 수를 대화 전체라고 말하지 않게 하는 값이다.
             */
            sessionTurns: sessionTurnCounts(page.turns.map((t) => t.sessionId)),
            // 「기본 안내 n건」이라는 수를 **무엇을 더 써야 하는지**로 바꾸는 목록(DS 32-2).
            // 고객사별로 갈라 센다(DS 36-1) — 고칠 자료가 있는 곳이 고객사마다 다르다.
            unanswered: (() => {
              const u = unansweredQuestions(8);
              return { ...u, items: u.items.map((i) => ({ ...i, tenantLabel: tenantLabel(i.tenant) })) };
            })(),
          };
        })()
      : {}),
  });
}

export async function PATCH(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  const parsed = await readJson<{ id?: unknown; status?: unknown; note?: unknown; baseRev?: unknown }>(req);
  if (!parsed.ok) return parsed.res;
  const body = parsed.data;

  const id = reqStr(body.id, 'id', 60);
  if (!id.ok) return id.res;

  let status: EscalationStatus | undefined;
  if (body.status !== undefined) {
    const s = optStr(body.status, 'status', 20);
    if (!s.ok) return s.res;
    if (!ESCALATION_STATUSES.includes(s.value as EscalationStatus)) {
      // 허용값 목록은 코드 어휘다 — 늘어놓지 않고 다음에 할 일만 말한다(DS 29-3).
      return fail('invalid_input', BAD_STATUS_MESSAGE);
    }
    status = s.value as EscalationStatus;
  }

  let note: string | undefined;
  if (body.note !== undefined) {
    const n = optStr(body.note, 'note', 1000);
    if (!n.ok) return n.res;
    note = n.value;
  }

  // 파기 여부를 남기려면 바꾸기 **전**의 상태를 알아야 한다(완료·취소 시 연락처가 지워진다).
  const hadContact = Boolean(getTicket(id.value)?.contact);

  const baseRev = typeof body.baseRev === 'string' ? body.baseRev : undefined;
  const result = updateTicket(id.value, { status, note, baseRev });
  if (!result.ok) {
    /**
     * 그 사이 다른 화면에서 바뀐 접수 (DS 46-2) — 「없는 접수」와 다른 사실이므로 다른 코드로
     * 돌려준다. 지금 값을 함께 보내 **그 줄만** 바로 고쳐 그리게 한다(30초를 기다리면 운영자는
     * 그 사이에 같은 버튼을 다시 누른다).
     */
    if (result.conflict === 'changed') {
      return fail('conflict', result.error, {
        conflict: 'changed',
        ...(result.current
          ? { current: { ...result.current, tenantLabel: tenantLabel(result.current.tenant ?? null), piiLabels: piiKindLabels(result.current.piiKinds), rev: ticketRev(result.current) } }
          : {}),
      });
    }
    return fail('not_found', result.error);
  }

  const parts: string[] = [];
  // 감사 로그의 「대상·내용」은 운영자가 그대로 읽는 칸이다 — 상태 코드(`in_progress`)가 아니라 이름으로 남긴다.
  if (status !== undefined) parts.push(`상태→${STATUS_LABELS[status]}`);
  if (note !== undefined) parts.push('메모 변경');
  // 개인정보 파기는 감사 로그에 남는다 — 연락처 원문은 싣지 않는다(§10.3).
  if (hadContact && !result.ticket.contact) parts.push('연락처 파기');
  logAudit({ action: 'escalation.update', target: id.value, detail: parts.join(', '), authed: isAdminAuthed(req) });
  return ok({ ticket: { ...result.ticket, rev: ticketRev(result.ticket) } });
}

/** 상담원 답장. 내용은 변경 이력에 적지 않는다. */
export async function POST(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const parsed = await readJson<{ id?: unknown; text?: unknown; key?: unknown }>(req);
  if (!parsed.ok) return parsed.res;
  const id = reqStr(parsed.data.id, 'id', 60);
  if (!id.ok) return id.res;
  const text = reqStr(parsed.data.text, 'text', 1000);
  if (!text.ok) return text.res;
  const key = optStr(parsed.data.key, 'key', 60);
  if (!key.ok) return key.res;
  const r = addTicketMessage(id.value, 'agent', text.value, key.value);
  if (!r.ok) return fail(r.code === 'gone' ? 'not_found' : r.code === 'closed' ? 'conflict' : 'invalid_input', r.error);
  logAudit({ action: 'escalation.update', target: id.value, detail: '상담원 답장', authed: isAdminAuthed(req) });
  return ok({ message: r.message, ticket: { ...r.ticket, rev: ticketRev(r.ticket) } });
}
