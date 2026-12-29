/**
 * 예약 조회·변경·취소 시연 흐름 (B5) — **샘플 데이터**로만 돈다. 실제 예약 시스템과 연결하지 않는다.
 *
 * 지키는 것
 *  - 본인 확인(예약번호 + 전화번호 뒷자리 4자리) 전에는 예약이 있는지조차 말하지 않는다.
 *  - 바꾸거나 취소하기 전에 내용을 다시 보여 주고 「네」를 받는다.
 *  - 같은 요청이 두 번 와도(연타, 재전송) 업무 시스템에는 한 번만 적용된다(요청 열쇠).
 *  - 업무 시스템이 실패하면 「바뀐 것 없음」, 시간 초과면 「처리 여부 모름」을 사실대로 말하고
 *    다시 시도하지 않은 채 상담 접수로 넘긴다.
 *  - 모든 안내에 `[샘플 데이터]` 를 붙인다.
 *
 * 켜는 스위치는 `CHAT_BOOKING_DEMO=true` 다(기본 꺼짐 — 실제 손님 대화에 견본 예약이 섞이지 않게).
 */

export const SAMPLE_LABEL = '[샘플 데이터]';
export const MAX_VERIFY_TRIES = 3;

export function bookingDemoEnabled(): boolean {
  return process.env.CHAT_BOOKING_DEMO === 'true';
}

export interface Booking {
  no: string;
  phoneLast4: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  item: string;
  status: 'booked' | 'cancelled';
}

export type BookingOp = { kind: 'cancel'; no: string } | { kind: 'change'; no: string; date: string; time: string };
export type ApplyResult = { ok: true; booking: Booking } | { ok: false; reason: 'fail' | 'timeout' };

export interface BookingBackend {
  get(no: string): Booking | null;
  /** `key` 가 같은 요청은 한 번만 적용하고 처음 결과를 그대로 돌려준다. */
  apply(op: BookingOp, key: string): ApplyResult;
}

const SEED: Booking[] = [
  { no: 'R-1001', phoneLast4: '1234', date: '2027-01-15', time: '14:00', item: '체험 수업', status: 'booked' },
  { no: 'R-1002', phoneLast4: '5678', date: '2027-01-20', time: '10:00', item: '개인 레슨', status: 'booked' },
  { no: 'R-1003', phoneLast4: '9012', date: '2027-01-08', time: '19:00', item: '그룹 수업', status: 'cancelled' },
];

/** 견본 업무 시스템(메모리). 시험은 실패·시간 초과를 흉내 내는 다른 구현을 넣는다. */
export function createSampleBackend(seed: Booking[] = SEED): BookingBackend & { appliedCount(): number } {
  const rows = new Map(seed.map((b) => [b.no, { ...b }]));
  const done = new Map<string, ApplyResult>();
  let applied = 0;
  return {
    get: (no) => {
      const b = rows.get(no);
      return b ? { ...b } : null;
    },
    apply(op, key) {
      const prev = done.get(key);
      if (prev) return prev;
      const b = rows.get(op.no);
      if (!b || b.status !== 'booked') return { ok: false, reason: 'fail' };
      if (op.kind === 'cancel') b.status = 'cancelled';
      else {
        b.date = op.date;
        b.time = op.time;
      }
      applied += 1;
      const res: ApplyResult = { ok: true, booking: { ...b } };
      done.set(key, res);
      return res;
    },
    appliedCount: () => applied,
  };
}

let backend: BookingBackend = createSampleBackend();
/** 시험용: 업무 시스템을 바꿔 끼운다(인자 없으면 새 견본). */
export function setBookingBackend(b?: BookingBackend): void {
  backend = b ?? createSampleBackend();
  flows.clear();
}

type Step = 'no' | 'verify' | 'menu' | 'newDate' | 'confirm';
interface Flow {
  step: Step;
  no?: string;
  tries: number;
  pending?: BookingOp;
}
const flows = new Map<string, Flow>();

export interface BookingTurn {
  reply: string;
  intent: string;
  /** 상담 접수가 필요하다(호출한 쪽이 접수를 만들고 번호를 붙인다). */
  handoff?: 'verify_failed' | 'apply_failed' | 'apply_timeout';
}

const START_RE = /(예약|주문)/;
const START_ACT_RE = /(조회|확인|변경|바꾸|바꿔|취소|미루|당기|옮기)/;
const QUIT_RE = /^(그만|종료|나가기|그만할게요|그만할래요)\s*[.!]?$/;
const YES_RE = /^(네|예|응|넵|진행|진행해 ?주세요|좋아요|맞아요)\s*[.!]?$/;
const NO_RE = /^(아니요|아니오|아니|아뇨|안 ?할래요|하지 ?마세요)\s*[.!]?$/;

export function isInBookingFlow(sessionId: string): boolean {
  return flows.has(sessionId);
}
export function endBookingFlow(sessionId: string): void {
  flows.delete(sessionId);
}
export function wantsBookingFlow(text: string): boolean {
  return START_RE.test(text) && START_ACT_RE.test(text);
}

function describe(b: Booking): string {
  const status = b.status === 'booked' ? '예약됨' : '취소됨';
  return `예약번호 ${b.no}, ${b.item}, ${fmtDate(b.date)} ${b.time}, 상태 ${status}`;
}
function fmtDate(d: string): string {
  const [y, m, day] = d.split('-').map(Number);
  return `${y}년 ${m}월 ${day}일`;
}
const MENU = '바꾸려면 "변경", 예약을 취소하려면 "예약 취소", 끝내려면 "그만"을 입력해 주세요.';

/** 「1월 20일 15시」·「2027-01-20 15:00」을 읽는다. 달력에 없는 날·시각은 null. */
export function parseNewSlot(text: string, baseYear: number): { date: string; time: string } | null {
  let y = baseYear;
  let m: number;
  let d: number;
  const iso = text.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  const kor = text.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (kor) [m, d] = [Number(kor[1]), Number(kor[2])];
  else return null;
  const rest = iso ? text.replace(iso[0], '') : text.replace(kor![0], '');
  const t = rest.match(/(\d{1,2})\s*(?::\s*(\d{2})|시(?:\s*(\d{1,2})\s*분|\s*반)?)/);
  if (!t) return null;
  const hh = Number(t[1]);
  const mm = t[2] !== undefined ? Number(t[2]) : t[3] !== undefined ? Number(t[3]) : /반/.test(t[0]) ? 30 : 0;
  if (hh > 23 || mm > 59) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  const p = (n: number) => String(n).padStart(2, '0');
  return { date: `${y}-${p(m)}-${p(d)}`, time: `${p(hh)}:${p(mm)}` };
}

/**
 * 한 턴을 처리한다. 흐름 밖이고 시작하는 말도 아니면 null(일반 대화로 넘긴다).
 */
export function handleBookingTurn(sessionId: string, raw: string): BookingTurn | null {
  const text = (raw || '').trim();
  let flow = flows.get(sessionId);
  if (!flow) {
    if (!wantsBookingFlow(text)) return null;
    flows.set(sessionId, { step: 'no', tries: 0 });
    return {
      reply: `${SAMPLE_LABEL} 시연용 예약 조회입니다. 실제 예약 시스템과 연결되어 있지 않습니다.\n예약번호를 입력해 주세요(예: R-1001). 그만하려면 "그만"을 입력하세요.`,
      intent: 'booking:start',
    };
  }
  if (QUIT_RE.test(text)) {
    flows.delete(sessionId);
    return { reply: `${SAMPLE_LABEL} 예약 조회를 마쳤습니다.`, intent: 'booking:quit' };
  }

  switch (flow.step) {
    case 'no':
    case 'verify': {
      const no = text.match(/r\s*-?\s*(\d{4})/i);
      if (no) {
        flow = { ...flow, no: `R-${no[1]}`, step: 'verify' };
        flows.set(sessionId, flow);
        const rest = text.replace(no[0], '');
        const last = rest.match(/(\d{4})(?!.*\d)/);
        if (!last) {
          return { reply: `${SAMPLE_LABEL} 본인 확인을 위해 예약할 때 남긴 전화번호 뒷자리 4자리를 입력해 주세요.`, intent: 'booking:ask_phone' };
        }
        return verify(sessionId, flow, last[1]);
      }
      if (flow.step === 'no') {
        return { reply: `${SAMPLE_LABEL} 예약번호 모양이 아닙니다. 예약번호를 입력해 주세요(예: R-1001).`, intent: 'booking:ask_no' };
      }
      const last = text.replace(/\D/g, '');
      if (last.length !== 4) {
        return { reply: `${SAMPLE_LABEL} 전화번호 뒷자리 숫자 4자리를 입력해 주세요.`, intent: 'booking:ask_phone' };
      }
      return verify(sessionId, flow, last);
    }
    case 'menu': {
      const b = backend.get(flow.no!)!;
      const wantCancel = /취소/.test(text);
      const wantChange = /(변경|바꾸|바꿔|미루|당기|옮기)/.test(text);
      if (!wantCancel && !wantChange) return { reply: `${SAMPLE_LABEL} ${MENU}`, intent: 'booking:menu' };
      if (b.status !== 'booked') {
        return { reply: `${SAMPLE_LABEL} 이미 취소된 예약이라 바꾸거나 취소할 수 없습니다. 끝내려면 "그만"을 입력해 주세요.`, intent: 'booking:not_active' };
      }
      if (wantCancel) {
        flows.set(sessionId, { ...flow, step: 'confirm', pending: { kind: 'cancel', no: b.no } });
        return {
          reply: `${SAMPLE_LABEL} 다음 예약을 취소합니다.\n${describe(b)}\n진행할까요? "네" 또는 "아니요"로 답해 주세요.`,
          intent: 'booking:confirm_cancel',
        };
      }
      flows.set(sessionId, { ...flow, step: 'newDate' });
      return { reply: `${SAMPLE_LABEL} 바꿀 날짜와 시각을 입력해 주세요(예: 1월 22일 15시, 2027-01-22 15:00).`, intent: 'booking:ask_date' };
    }
    case 'newDate': {
      const b = backend.get(flow.no!)!;
      const slot = parseNewSlot(text, Number(b.date.slice(0, 4)));
      if (!slot) {
        return { reply: `${SAMPLE_LABEL} 날짜와 시각을 읽지 못했습니다. 예: 1월 22일 15시, 2027-01-22 15:00`, intent: 'booking:ask_date' };
      }
      if (slot.date === b.date && slot.time === b.time) {
        return { reply: `${SAMPLE_LABEL} 지금 예약과 같은 날짜와 시각입니다. 다른 날짜나 시각을 입력해 주세요.`, intent: 'booking:ask_date' };
      }
      flows.set(sessionId, { ...flow, step: 'confirm', pending: { kind: 'change', no: b.no, ...slot } });
      return {
        reply: `${SAMPLE_LABEL} 예약을 다음과 같이 바꿉니다.\n변경 전: ${fmtDate(b.date)} ${b.time}\n변경 후: ${fmtDate(slot.date)} ${slot.time}\n진행할까요? "네" 또는 "아니요"로 답해 주세요.`,
        intent: 'booking:confirm_change',
      };
    }
    case 'confirm': {
      const op = flow.pending!;
      if (NO_RE.test(text)) {
        flows.set(sessionId, { ...flow, step: 'menu', pending: undefined });
        return { reply: `${SAMPLE_LABEL} 진행하지 않았습니다. 예약은 그대로입니다. ${MENU}`, intent: 'booking:declined' };
      }
      if (!YES_RE.test(text)) return { reply: `${SAMPLE_LABEL} "네" 또는 "아니요"로 답해 주세요.`, intent: 'booking:confirm_retry' };
      const key = `${sessionId}|${op.kind}|${op.no}|${op.kind === 'change' ? `${op.date} ${op.time}` : ''}`;
      const res = backend.apply(op, key);
      if (res.ok) {
        flows.set(sessionId, { ...flow, step: 'menu', pending: undefined });
        const what = op.kind === 'cancel' ? '예약을 취소했습니다.' : '예약을 바꿨습니다.';
        return { reply: `${SAMPLE_LABEL} ${what}\n${describe(res.booking)}`, intent: `booking:${op.kind}_done` };
      }
      flows.delete(sessionId);
      if (res.reason === 'timeout') {
        return {
          reply: `${SAMPLE_LABEL} 예약 시스템의 응답이 늦어 처리 여부를 확인하지 못했습니다. 이미 처리되었을 수 있어 다시 시도하지 않고 담당자에게 넘깁니다.`,
          intent: 'booking:timeout',
          handoff: 'apply_timeout',
        };
      }
      return {
        reply: `${SAMPLE_LABEL} 예약 시스템 오류로 처리하지 못했습니다. 예약은 바뀌지 않았습니다. 담당자에게 넘깁니다.`,
        intent: 'booking:failed',
        handoff: 'apply_failed',
      };
    }
  }
  return null;
}

function verify(sessionId: string, flow: Flow, last4: string): BookingTurn {
  const b = flow.no ? backend.get(flow.no) : null;
  if (b && b.phoneLast4 === last4) {
    flows.set(sessionId, { ...flow, step: 'menu', tries: 0 });
    return { reply: `${SAMPLE_LABEL} 본인 확인이 끝났습니다.\n${describe(b)}\n${MENU}`, intent: 'booking:verified' };
  }
  const tries = flow.tries + 1;
  if (tries >= MAX_VERIFY_TRIES) {
    flows.delete(sessionId);
    return {
      reply: `${SAMPLE_LABEL} 본인 확인이 ${MAX_VERIFY_TRIES}번 맞지 않아 더 진행하지 않습니다. 담당자에게 넘깁니다.`,
      intent: 'booking:verify_failed',
      handoff: 'verify_failed',
    };
  }
  flows.set(sessionId, { ...flow, tries });
  // 예약번호가 없는지, 전화번호가 틀렸는지 가르지 않는다(남의 예약번호를 맞혀 보는 길을 막는다).
  return {
    reply: `${SAMPLE_LABEL} 예약번호나 전화번호 뒷자리가 맞지 않습니다. 예약번호와 뒷자리 4자리를 다시 입력해 주세요(남은 횟수 ${MAX_VERIFY_TRIES - tries}번).`,
    intent: 'booking:verify_retry',
  };
}
