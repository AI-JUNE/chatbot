'use client';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';

interface Suggestion { id: string; question: string }
// 근거 인용 — 서버가 KB 원문에서 그대로 뽑은 문장(생성 요약 아님).
interface Citation { kbId: string; source: string; category: string; snippet: string }
// 접수 대기 상태 — 접수순 표시용(예상 대기시간을 계산하지 않는다).
interface QueueInfo { position: number; waiting: number }
// 상담원 전환 카드 상태 — 버튼 → 연락처 입력(form) → 접수 중(sending) → 접수 완료(done)/실패(error).
interface HandoffState {
  /** 어느 답변에서 시작했는지 — 카드를 그 답변 아래에 붙인다. */
  key: number;
  stage: 'form' | 'sending' | 'done' | 'error';
  contact: string;
  error: string;
  /**
   * 「연락처 없이 접수」로 보낸 것인가 (DS 33-3).
   * 실패한 뒤의 「다시 시도」는 **방금 실패한 그 접수**를 다시 보내는 자리다 — 이 값을 들고 있지
   * 않으면 연락처를 남기지 않기로 한 사람에게 연락처를 요구하며 거절한다.
   */
  skipped?: boolean;
  /**
   * 이미 접수된 건에 **연락처만 더하러** 들어온 자리인가 (DS 34-3).
   * 「연락처 없이 접수」를 누른 사람에게는 마음을 바꿀 길이 없었다 — 접수 완료 카드에는 버튼이
   * 하나도 없고, 그 카드가 떠 있는 동안에는 「상담원 연결하기」도 안내 문구로 바뀌어 있다.
   * 이 값이 참이면 같은 카드가 「연락처 남기기」로 동작하고, 끝내면 접수 완료 카드로 돌아간다.
   */
  addingContact?: boolean;
  /**
   * `contactOnFile` 은 **서버가 말해 주는** 「이 접수에 회신할 곳이 있는가」다 (DS 34-2).
   * 위젯이 방금 보낸 값으로 판단하면, 앞서 다른 길로(서버가 묻고 고객이 입력) 연락처를 남긴
   * 사람이 뒤에 「연락처 없이 접수」를 눌렀을 때 「연락처를 남기지 않으셔서」라고 **거짓**을 말한다.
   */
  ticket?: {
    id: string;
    statusLabel: string;
    created: boolean;
    contactOnFile: boolean;
    /**
     * 처리 상태 코드(`open`·`in_progress`·`resolved`·`canceled`) — 되물어 **확인한 뒤**에만 찬다
     * (DS 50-1). 라벨만으로 가르지 않는 까닭: 라벨은 사람에게 보여 주는 말이고, 「끝난 접수인가」는
     * 화면이 약속을 할지 말지 정하는 판정이다(글자가 바뀌면 판정이 흔들려서는 안 된다).
     */
    status?: string;
    /**
     * 저장소에서 되살린 값이라 **지금도 사실인지 확인하지 못했다** (DS 50-1).
     * 참인 동안 화면은 처리 상태를 말하지 않는다 — 접수할 때 참이었던 「접수」가 그 사이
     * 「완료」로 바뀌어 있을 수 있고, 그때는 연락처도 파기되어 약속할 회신이 없다.
     */
    stale?: boolean;
    /** 되물었지만 서버가 답하지 못했다 — 모른다고 말할 자리(지어내지 않는다). */
    unchecked?: boolean;
  };
  queue?: QueueInfo;
}

/**
 * 답변 평가(👍/👎)의 상태 — **누른 값과 보냈는지 여부를 따로** 들고 있다 (DS 33-1).
 * 종전에는 한 칸에 `'up' | 'down' | 'error'` 를 섞어 넣어, 전송이 실패하면 **무엇을 눌렀는지가
 * 지워졌다**. 그 자리의 「다시 시도」는 되살릴 값이 없어 `'up'` 을 고정으로 보냈고, 👎 를 누른
 * 사람의 재시도가 👍 로 기록됐다 — 운영 콘솔의 도움됨 비율과 「보완이 필요한 자료」(DS 32-1)가
 * 고객이 말한 것과 반대로 움직인다.
 */
interface RateState { verdict: 'up' | 'down'; failed?: boolean }

// 멀티턴 접수(예약·장애 신고) 진행 단계 — 서버가 알려주는 화면 상태값.
interface FormProgress { id: string; title: string; step: number; total: number; label: string; canSkip: boolean }
// 테넌트 CTA — 서버가 내려준 신청 버튼(라벨·URL). 링크는 http(s)만 서버에서 통과시킨다.
interface CTA { label: string; url: string; hint: string }
interface Msg {
  /** 렌더 키·피드백 대상 식별용(화면 안에서만 쓰는 일련번호). */
  key: number;
  role: 'bot' | 'user';
  text: string;
  /** 표시 시각(ms). 서버·클라이언트 시간대 차이로 인한 hydration 불일치를 피해 마운트 후에만 렌더한다. */
  at: number;
  /**
   * 전송이 실패해 만들어진 안내 말풍선. 값은 **다시 보낼 사용자 문장**이다.
   * 정상 답변과 같은 모양으로 그리면 사용자는 챗봇이 그렇게 "답했다"고 읽는다(QUALITY_BAR §3).
   */
  failed?: string;
  /**
   * 그 전송이 쓴 **한 번 쓰는 열쇠** (DS 72-1) — 「다시 보내기」는 이 값을 그대로 다시 보낸다.
   * 그래야 서버가 「처음 보내는 말」과 「닿았는지 모르는 말」을 가를 수 있다. 종전에는 같은 말이
   * 새 요청으로 들어가, 앞 요청이 이미 닿아 있으면 **두 번 처리됐다**(폼은 두 칸 나아갔다).
   */
  failedId?: string;
  escalate?: boolean;
  /** 상담원이 쓴 답장. `agentId` 는 서버의 열쇠라 같은 답장을 두 번 그리지 않는다. */
  agentId?: string;
  suggestions?: Suggestion[];
  ticketId?: string;
  citation?: Citation;
  queue?: QueueInfo;
  form?: FormProgress;
  cta?: CTA;
  /** 카카오톡 채널 상담 버튼 — 서버가 주소를 설정한 고객사에서, 답을 못 찾았거나 상담원 연결을 안내할 때만 온다. */
  kakao?: { label: string; url: string };
}

// 테넌트 공개 설정(서버 @/lib/tenants publicTenant()와 같은 모양).
export interface WidgetTenant {
  id: string;
  name: string;
  brandColor: string;
  badge: string;
  headerTitle: string;
  headerNote: string;
  greeting: string;
  aiNotice: string;
  cta: CTA;
  /** 대화 시작 전 보여줄 빠른 답장(등록된 FAQ 질문 문구). 서버가 실제 지식에서 채운다. */
  starters?: string[];
}

function isCTA(v: unknown): v is CTA {
  if (!v || typeof v !== 'object') return false;
  const c = v as Partial<CTA>;
  return typeof c.label === 'string' && typeof c.url === 'string' && /^https?:\/\//.test(c.url);
}

/** 테넌트 색을 위젯 CSS 변수로 바꾼다(6자리 hex만 허용, 아니면 기본 팔레트 유지). */
function brandVars(color?: string): CSSProperties {
  if (!color || !/^#[0-9a-fA-F]{6}$/.test(color)) return {};
  return { ['--brand' as string]: color, ['--brand-600' as string]: color, ['--brand-50' as string]: `${color}14` } as CSSProperties;
}

function isForm(v: unknown): v is FormProgress {
  if (!v || typeof v !== 'object') return false;
  const f = v as Partial<FormProgress>;
  return typeof f.title === 'string' && typeof f.label === 'string'
    && typeof f.step === 'number' && typeof f.total === 'number' && f.total > 0;
}

function isQueue(v: unknown): v is QueueInfo {
  if (!v || typeof v !== 'object') return false;
  const q = v as Partial<QueueInfo>;
  return typeof q.position === 'number' && typeof q.waiting === 'number';
}

function isCitation(v: unknown): v is Citation {
  if (!v || typeof v !== 'object') return false;
  const c = v as Partial<Citation>;
  return typeof c.source === 'string' && typeof c.snippet === 'string' && !!c.source && !!c.snippet;
}

// 표준 오류 응답(lib/http fail()) 소비 — code 기반 사용자 친화 문구.
interface ApiErrorLike { ok?: boolean; code?: string; message?: string; error?: string }
const ERROR_TEXT: Record<string, string> = {
  rate_limited: '메시지를 너무 빠르게 보내고 있습니다.',
  payload_too_large: '메시지가 너무 깁니다. 줄여서 다시 보내 주세요.',
  invalid_input: '메시지를 처리하지 못했습니다. 내용을 바꿔 다시 보내 주세요.',
  invalid_json: '요청을 처리하지 못했습니다. 잠시 후 다시 시도하세요.',
  internal: '일시적인 오류가 발생했습니다. 잠시 후 다시 시도하세요.',
};
function errorText(d: ApiErrorLike, res?: Response): string {
  const code = typeof d?.code === 'string' ? d.code : '';
  if (code === 'rate_limited') {
    const ra = Number(res?.headers.get('retry-after'));
    const wait = Number.isFinite(ra) && ra > 0 ? `약 ${Math.ceil(ra)}초 후` : '잠시 후';
    return `${ERROR_TEXT.rate_limited} ${wait} 다시 시도해 주세요.`;
  }
  return ERROR_TEXT[code] || d?.message || d?.error || '오류가 발생했습니다. 잠시 후 다시 시도하세요.';
}

/**
 * ── 답이 끝내 오지 않을 때 ──
 * 브라우저 `fetch` 에는 **시간 제한이 없다.** 지하철·엘리베이터처럼 요청을 보낸 직후 신호가 끊기거나
 * 중간 장비가 연결만 붙잡고 있으면 그 약속(Promise)은 몇 분이 지나도 지켜지지도, 깨지지도 않는다.
 * 그 사이 위젯은 `busy` 가 참인 채로
 *  - 타이핑 점 3개를 계속 돌리고(스크린리더에는 「답변을 작성하고 있습니다」가 계속 읽힌다),
 *  - `sendText` 앞단의 `if (!text || busy) return` 때문에 **다시 보내기도, 새 질문도 조용히 무시**한다.
 * 즉 DS 5-5 가 만든 실패 안내·재전송 경로가 **한 번도 실행되지 않는다** — 멈춘 것인데 돌고 있는 것처럼
 * 보이고, 사용자는 끝나지 않는 기다림에서 나올 방법이 없다(QUALITY_BAR §1·§3).
 *
 * 그래서 요청마다 기한을 둔다. 기한이 지나면 우리가 끊고(`AbortController`) 평소의 실패 경로로 보낸다.
 */
/** 대화 응답 기한. 서버의 LLM 상한(`CHAT_LLM_TIMEOUT_MS` 8초 × 재시도 1회 = 약 16초)보다 길게 둔다 — 짧으면 올 답을 끊는다. */
export const CHAT_TIMEOUT_MS = 25_000;
/** 접수·평가처럼 서버가 즉시 처리하는 요청의 기한. */
export const POST_TIMEOUT_MS = 15_000;

/**
 * 기한 안에 끝내는 JSON POST.
 *
 * 본문(`r.json()`)까지 **같은 기한** 안에서 읽는다 — 헤더만 오고 본문이 멈추는 응답이 있으므로
 * 응답이 왔다고 타이머를 먼저 지우면 기다림이 다시 무한이 된다.
 * 본문이 JSON 이 아니면(중간 장비가 돌려주는 HTML 오류 페이지 등) `data` 는 null 이고,
 * 부르는 쪽의 실패 안내로 이어진다 — 파싱 실패로 안내까지 잃지 않게 한다.
 */
// `data` 는 서버 응답을 그대로 받는 자리다 — 종전 `await r.json()` 과 같은 타입(검사는 부르는 쪽이 한다).
export async function postJson(url: string, body: unknown, ms: number): Promise<{ r: Response; data: any }> {
  const ctl = typeof AbortController === 'undefined' ? null : new AbortController();
  const timer = ctl ? setTimeout(() => ctl.abort(), ms) : undefined;
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      ...(ctl ? { signal: ctl.signal } : {}),
    });
    const data = await r.json().catch(() => null);
    return { r, data };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * 기한 안에 끝내는 JSON GET — 되살린 접수의 처리 상태를 되묻는 자리 (DS 50-1).
 *
 * `postJson` 과 **같은 규칙**이다: 본문까지 같은 기한 안에서 읽고(헤더만 오고 본문이 멈추는
 * 응답이 있다), JSON 이 아니면 `data` 는 null 이다. 이 요청의 실패는 사용자에게 알리는 오류가
 * 아니라 「모른다」로 떨어진다 — 부르는 쪽이 그렇게 다룬다.
 */
export async function getJson(url: string, ms: number): Promise<{ r: Response; data: any }> {
  const ctl = typeof AbortController === 'undefined' ? null : new AbortController();
  const timer = ctl ? setTimeout(() => ctl.abort(), ms) : undefined;
  try {
    const r = await fetch(url, { method: 'GET', ...(ctl ? { signal: ctl.signal } : {}) });
    const data = await r.json().catch(() => null);
    return { r, data };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** 기한이 지나 **우리가** 끊은 요청인가 — 사용자에게는 「연결이 느리다」와 다른 말을 해야 한다. */
function isTimeout(e: unknown): boolean {
  return (e as { name?: string } | null)?.name === 'AbortError';
}

// embedded=true: embed.js가 iframe으로 띄우는 모드. 처음엔 버블만 보이고,
// 열림/닫힘 상태를 부모 페이지에 postMessage로 알려 iframe 크기를 맞춘다.
export const EMBED_SIZE = { open: { w: 400, h: 660 }, closed: { w: 104, h: 104 } };

// 이 폭 이하에서는 전체화면 시트로 전환한다(모바일 375px 기준).
const MOBILE_MAX = 480;

/**
 * 한 번에 보낼 수 있는 글자 수 — 단일 출처는 `@/lib/limits` 의 `MAX_MESSAGE_LEN` 이다(DS 38-1).
 * 보내고 나서 413 으로 거절하면 사용자는 이유도 모르고 쓴 글도 잃는다 → 보내기 전에 알린다.
 *
 * 여기만 값을 **적어 둔다** — 이 파일은 `@/lib` 을 하나도 import 하지 않아야 위젯 렌더 테스트가
 * 파일 하나만 떼어 컴파일할 수 있다(`tests/widget.test.mjs`). 두 값이 어긋나면 정적 테스트가 막는다.
 */
export const MAX_INPUT_LEN = 2000;
/** 남은 글자 수를 보여주기 시작하는 지점(평소에는 숨겨 입력창을 어지럽히지 않는다). */
const COUNT_FROM = MAX_INPUT_LEN - 200;

/**
 * 보이지 않는 글자를 터는 자 — 원본은 `src/lib/text.ts`(`cleanText`) (DS 63-1).
 *
 * 이 파일은 `@/lib` 을 하나도 import 하지 않는다(위 `MAX_INPUT_LEN` 과 같은 까닭 — 렌더
 * 테스트가 파일 하나만 떼어 컴파일한다). 그래서 사본을 두고 **테스트가 두 자의 결과를 글자까지
 * 대조한다**.
 *
 * 왜 `trim()` 이 아닌가: 제로폭 공백(U+200B)·소프트 하이픈·방향 제어는 `trim()` 에 지워지지
 * 않는다. 모바일 키보드·번역기를 거친 말에 그것만 담겨 오면 종전에는 **빈 말풍선**이 올라가고
 * 요청까지 나갔다 — 고객은 자기가 보낸 적 없는 말풍선 아래에서 「무슨 말씀인지 모르겠어요」를
 * 읽었다. 서버도 같은 자로 털므로(`lib/http.optStr`), 보내기 전에 같은 판정을 한다.
 */
export function cleanText(v: string): string {
  return (v || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u{a0}\u{1680}\u{2000}-\u{200a}\u{202f}\u{205f}\u{3000}]/gu, ' ')
    .replace(/[\u{0}-\u{8}\u{b}\u{c}\u{e}-\u{1f}\u{7f}-\u{9f}\u{ad}\u{61c}\u{180e}\u{200b}\u{200e}\u{200f}\u{202a}-\u{202e}\u{2060}-\u{2064}\u{2066}-\u{2069}\u{feff}\u{fff9}-\u{fffb}]/gu, '')
    .trim();
}

/**
 * 지금 누른 키가 **한글을 조합하는 중**인가 (DS 41-1).
 *
 * 한국어 입력기(IME)에서 `Enter`·`Escape` 는 글자를 만드는 키다 — Enter 는 조합 중인 음절을
 * 확정하고 Escape 는 그 음절을 취소한다. 이때도 keydown 은 그대로 올라오므로, 키 **이름만** 보고
 * 화면을 조작하면 고객이 「환불」을 치는 중에 상담창이 접히고 운영자가 검색어를 치는 중에
 * 다른 탭으로 뛴다. 글자를 만드는 키에는 화면이 반응하지 않아야 한다.
 *
 * 두 모양을 모두 받는다 — React 합성 이벤트는 `nativeEvent.isComposing`, `window` 리스너가 받는
 * 네이티브 `KeyboardEvent` 는 `isComposing` 이다(한쪽만 보면 나머지 자리에서 조용히 무효가 된다).
 *
 * 콘솔(`src/app/admin/page.tsx`)에 **같은 사본**이 있다 — 위젯과 콘솔은 서로를 불러오지 않으므로
 * (`MAX_INPUT_LEN`·`lockPageScroll` 과 같은 기존 규약) 테스트가 두 쪽을 글자까지 대조한다.
 */
export function composingKey(e: { isComposing?: boolean; nativeEvent?: { isComposing?: boolean } }): boolean {
  return Boolean(e.nativeEvent ? e.nativeEvent.isComposing : e.isComposing);
}

// 보조 동작 칩(빠른 답장·접수 진행 이전/건너뛰기/취소·평가) 공통 모양.
const chipStyle: CSSProperties = {
  fontSize: 12, fontWeight: 600, color: 'var(--brand-600)', background: '#fff',
  border: '1px solid var(--line)', borderRadius: 999, padding: '6px 11px', cursor: 'pointer',
  minHeight: 30,
};

/**
 * 모션 최소화 설정을 존중하는 스크롤 동작(DS 8-3).
 * CSS 의 `@media (prefers-reduced-motion: reduce){html{scroll-behavior:auto}}` 는
 * **JS 가 `behavior:'smooth'` 를 직접 넘기면 무시된다** — 설정은 켜 두었는데 화면만 미끄러진다.
 * 전정 장애가 있는 사용자에게는 이 미끄러짐 자체가 증상을 일으킨다.
 */
function scrollBehavior(): ScrollBehavior {
  try {
    if (typeof window !== 'undefined' && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 'auto';
  } catch { /* matchMedia 미지원 — 기본값으로 둔다 */ }
  return 'smooth';
}

/**
 * 뒤 화면 스크롤을 잠근다 — 되돌리는 함수를 돌려준다(DS 26-1).
 *
 * 전체화면(모바일)으로 열린 상담창은 화면을 덮지만 뒤 페이지의 스크롤까지 막지는 않는다 —
 * 대화 목록 밖(헤더·입력줄)에 손을 대고 밀면 뒤 페이지가 움직여, 닫았을 때 읽던 자리가 아니다.
 * 잠글 때의 위치와 **원래 인라인 스타일**을 기억해 두었다가 풀 때 그대로 되돌린다(호스트 페이지가
 * 자기 스타일로 overflow 를 쓰고 있을 수 있다 — `public/embed.js` 의 `lockHost` 와 같은 규칙).
 * 관리 콘솔의 서랍·대화상자도 **같은 사본**을 쓴다(테스트가 두 사본을 글자까지 맞춰 고정한다) —
 * 같은 일을 두 화면이 다르게 하면 한쪽만 고쳐지는 날이 온다.
 */
function lockPageScroll(win: Window, doc: Document): () => void {
  const body = doc.body;
  const y = win.scrollY || 0;
  const prevOverflow = body.style.overflow;
  const prevPad = body.style.paddingRight;
  const raw = win.innerWidth - doc.documentElement.clientWidth;
  const gap = Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  body.style.overflow = 'hidden';
  if (gap > 0) body.style.paddingRight = `${gap}px`;
  return () => {
    body.style.overflow = prevOverflow;
    body.style.paddingRight = prevPad;
    win.scrollTo(0, y);
  };
}

/** 세로로 넘치는가 — 넘치는 상자에만 초점을 준다(DS 26-2). */
function overflowsY(el: { scrollHeight: number; clientHeight: number }) {
  return el.scrollHeight - el.clientHeight > 1;
}

/**
 * 대화 목록은 세로로 넘치는 상자인데, 지난 말풍선에는 초점 받을 것이 하나도 없다 — DS 26-2.
 * 키보드만 쓰는 고객은 초점이 입력칸에 있고, 화살표 키는 **목록이 아니라** 그 바깥을 굴린다 —
 * 즉 대화를 거슬러 올라가 방금 받은 안내를 다시 읽을 수가 없다(WCAG 2.1.1).
 * 넘치는 동안에만 목록 자체가 초점을 받게 한다 — 넘치지 않는데 Tab 이 멈추면 그 자체가 방해다.
 * 말풍선이 늘어나면 다시 재야 하므로 `signal` 이 바뀔 때마다 측정한다.
 */
function useScrollableY<T extends HTMLElement>(signal: unknown): [RefObject<T>, boolean] {
  const ref = useRef<T | null>(null);
  const [scrollable, setScrollable] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setScrollable(overflowsY(el));
    measure();
    let ro: ResizeObserver | null = null;
    try {
      if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(measure);
        ro.observe(el);
      }
    } catch {
      ro = null; // 관찰을 못 걸어도 창 크기 변화·내용 변화로는 따라간다
    }
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [signal]);
  return [ref as RefObject<T>, scrollable];
}

/**
 * 진행 중인 칩 — 모양만 잠긴 것처럼 보이게 하고 초점은 그대로 둔다(DS 8-2).
 * `disabled` 를 붙이면 키보드로 누른 그 순간 초점이 위젯 밖으로 떨어져,
 * 답이 도착해도 사용자는 화면 맨 위부터 Tab 을 다시 눌러야 한다.
 */
function chip(busy: boolean, extra: CSSProperties = {}): CSSProperties {
  return { ...chipStyle, ...(busy ? { opacity: 0.5, cursor: 'progress' } : {}), ...extra };
}

// 헤더 우측 아이콘 버튼(최소화·닫기) 공통 모양.
const headerBtn: CSSProperties = {
  width: 28, height: 28, borderRadius: 8, color: '#fff', background: 'rgba(255,255,255,.16)',
  display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, lineHeight: 1,
  flexShrink: 0,
};

/** 초점을 가둘 수 있는 요소들(포커스 트랩용). */
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * 연락처 판정 — 원본은 `src/lib/pii.ts`(`takeContact`·`PHONE_PLANS`) (DS 70-2).
 *
 * 이 파일은 `@/lib` 을 하나도 import 하지 않으므로(위 `cleanText` 와 같은 까닭) 사본을 두고
 * **테스트가 두 자의 판정을 같은 값으로 대조한다**(DS 42-1 의 방식 그대로).
 *
 * 종전 사본은 서버와 **다른 답**을 냈다: `/^[0-9][0-9\s()+-]{7,}$/` + 아홉 자리였으므로
 *  - `123456789` — 0 으로 시작하지 않는 아홉 자리가 **통과했다**. 서버는 그것을 연락처로 알지
 *    못하는데 접수 창구(`/api/escalation`)는 길이만 보고 그대로 저장했고, 되읽는 문구는
 *    가리는 쪽에서 **계좌번호**로 읽어 「남겨 주신 연락처(***-****-****)로…」가 됐다.
 *  - `0507-1234-5678`(안심번호)·`0303-…` 은 **막혔다**(열두 자리).
 *  - `010-123-4567` 처럼 자리 하나가 빠진 번호는 양쪽을 다 통과했다 — 상담원은 결번으로
 *    전화를 걸고, 고객은 오지 않는 연락을 기다린다.
 *
 * 전각으로 적은 번호를 아스키로 모으는 것도 서버와 같다(`pii.foldWidth` · DS 70-1).
 * 문장은 자리마다 다르다(여기는 칸 아래 인라인, 서버는 말풍선·거절) — **판정이 같다.**
 */
const PHONE_SEP_W = '[-\\s.\\u2010\\u2011\\u2013\\u2212]';
const PHONE_RE_W = new RegExp(
  `^(?:(?:050\\d|0303)${PHONE_SEP_W}?\\d{3,4}${PHONE_SEP_W}?\\d{4}|0\\d{1,2}${PHONE_SEP_W}?\\d{3,4}${PHONE_SEP_W}?\\d{4})$`,
);
const EMAIL_RE_W = /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/;
const PHONE_PLANS_W: [RegExp, number[]][] = [
  [/^010/, [11]],
  [/^01[16789]/, [10, 11]],
  [/^02/, [9, 10]],
  [/^0(?:3[1-3]|4[1-4]|5[1-5]|6[1-4])/, [10, 11]],
  [/^070/, [11]],
  [/^(?:050\d|0303)/, [11, 12]],
  [/^080/, [9, 10, 11]],
];

/**
 * 전각 영숫자·기호를 아스키로 — 글자 수는 바뀌지 않는다(`pii.foldWidth` 사본).
 * 표기는 코드포인트로만 적는다(글자를 그대로 적으면 이 줄이 전각 글자를 품는다).
 */
const FULLWIDTH_ASCII_W = new RegExp('[\\uff01-\\uff5e]', 'g');
function foldWidth(v: string): string {
  return (v || '').replace(FULLWIDTH_ASCII_W, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

/** 「알아들었는데 닿을 수 없다」의 까닭 — 없으면 null(`pii.checkPhone` 사본). */
function phoneIssue(t: string): { issue: 'prefix' | 'digits'; head: string; plan: number[] } | null {
  const digits = t.replace(/\D/g, '');
  const found = PHONE_PLANS_W.find(([re]) => re.test(digits));
  if (!found) return { issue: 'prefix', head: digits.slice(0, 3), plan: [] };
  const [re, plan] = found;
  if (plan.includes(digits.length)) return null;
  return { issue: 'digits', head: re.exec(digits)?.[0] ?? digits.slice(0, 3), plan };
}

/** 연락처 형식 검사 — 전화번호 또는 이메일. 서버도 같은 자로 다시 검증한다(DS 70-2). */
export function validContact(v: string): boolean {
  const t = foldWidth(cleanText(v));
  if (!t || t.length > 100) return false;
  if (EMAIL_RE_W.test(t)) return true;
  return PHONE_RE_W.test(t) && phoneIssue(t) === null;
}

/**
 * 연락처가 왜 통과하지 못했는지 사람 말로 돌려준다(통과하면 빈 문자열).
 * 버튼을 잠가 두기만 하면 **무엇이 틀렸는지** 알 수 없다 — QUALITY_BAR §1
 * 「잘못된 입력에 어느 항목이 왜 틀렸는지 인라인으로 알려준다」.
 *
 * 「자리 수가 맞지 않는다」와 「없는 앞가지다」를 **다른 말로** 적는다 (DS 70-2) — 한 문장으로
 * 뭉치면 고칠 수가 없다. 자리 하나가 빠진 번호에 「형식이 아닙니다」라고 하면 고객은 같은
 * 번호를 다시 적는다(모양은 맞았고 자리 수가 틀렸다).
 */
export function contactError(v: string): string {
  const t = foldWidth(cleanText(v));
  if (!t) return '연락 받으실 전화번호나 이메일을 입력해 주세요. 남기지 않으시려면 「연락처 없이 접수」를 눌러 주세요.';
  if (validContact(t)) return '';
  if (t.length > 100) return '연락처가 너무 깁니다. 전화번호나 이메일 주소 하나만 남겨 주세요.';
  if (t.includes('@')) return '이메일 주소 형식이 아닙니다. name@example.com 처럼 입력해 주세요.';
  if (PHONE_RE_W.test(t)) {
    const bad = phoneIssue(t);
    if (bad?.issue === 'prefix') {
      // 조사는 앞가지를 읽는 소리에 맞춘다 — 「010으로」·「012로」(`josa` 사본 · DS 61-2).
      return `${josa(bad.head, '으로', '로')} 시작하는 전화번호는 없습니다. 휴대폰(010), 지역번호(02, 031), 인터넷전화(070) 중 하나로 입력해 주세요.`;
    }
    if (bad) return `${bad.head} 번호는 ${bad.plan.join(' 또는 ')}자리입니다. 010-0000-0000 처럼 자리 수를 확인해 주세요.`;
  }
  if (/\d/.test(t)) return '전화번호 자릿수가 맞지 않습니다. 010-0000-0000 처럼 입력해 주세요.';
  return '전화번호(010-0000-0000) 또는 이메일(name@example.com) 형식으로 입력해 주세요.';
}

/**
 * 연락처 칸의 자동 채우기 쓰임새(HTML autofill 토큰). 한 칸이 전화번호와 이메일을 함께 받으므로
 * **적힌 내용**을 보고 고른다 — 글자나 `@` 가 있으면 이메일, 아니면 전화번호다.
 * 빈 칸은 `tel` 로 둔다(안내 문구가 전화번호를 앞에 놓는다). 토큰은 어느 상태에서도 비지 않는다.
 */
export function contactPurpose(v: string): 'tel' | 'email' {
  return /[@a-zA-Z]/.test(v) ? 'email' : 'tel';
}

/**
 * 접수에 실을 「고객이 마지막으로 한 말」 — **화면에 남아 있는 대화**에서 찾는다.
 *
 * 종전에는 전송할 때마다 채우는 ref 하나로 들고 있었다. 그 값은 위젯이 다시 뜨면 비어 있다 —
 * 임베드 위젯은 호스트가 페이지를 옮길 때마다 iframe 이 통째로 다시 로드되므로(그래서 DS 7-1 이
 * 대화를 되살린다) **되살린 대화에서 「상담원 연결하기」를 누르면** 접수의 마지막 말이 빈 문자열로
 * 갔고, 운영자 화면에는 「남긴 메시지 없음」이 떴다. 고객은 분명히 물어봤는데 접수에는 없다.
 * 대화를 되살린 쪽과 접수에 싣는 쪽이 **같은 출처**(msgs)를 보게 해 둘이 다시 갈라지지 않게 한다.
 */
export function lastUserText(list: Msg[]): string {
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (list[i].role === 'user') return list[i].text;
  }
  return '';
}

/**
 * 조사를 받침에 맞춰 붙인다 — 원본은 `src/lib/refusal.ts`(`josa`·`batchimOf`) (DS 61-2).
 * 위젯은 lib 을 불러오지 않으므로(클라이언트 묶음 · `ticketClosed`·`clock` 과 같은 규약)
 * 여기에 옮겨 적고, 테스트가 두 결과를 글자까지 대조한다.
 *
 * 이 자리에 들어오는 값은 **접수번호**(`ESC-0001`)다 — 끝 글자가 숫자라 종전 판정은
 * 전부 「모른다」로 떨어져 「접수번호 ESC-0010로」가 됐다. 숫자는 한글 독음으로 읽는다
 * (0 영 · 1 일 · 2 이 · 3 삼 · 4 사 · 5 오 · 6 육 · 7 칠 · 8 팔 · 9 구), 영문은 자모 이름으로
 * 읽는다(l 엘 · m 엠 · n 엔만 받침이 있다). ㄹ 받침은 「으로」 짝에서만 받침 없는 쪽을 쓴다.
 */
function batchimOf(word: string): 'none' | 'rieul' | 'other' | null {
  const last = String(word ?? '').replace(/[\s」』〉》"'”’»›)\]}]+$/, '').slice(-1);
  if (!last) return null;
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const jong = (code - 0xac00) % 28;
    return jong === 0 ? 'none' : jong === 8 ? 'rieul' : 'other';
  }
  if (last >= '0' && last <= '9') {
    return (['other', 'rieul', 'none', 'other', 'none', 'none', 'other', 'rieul', 'rieul', 'none'] as const)[Number(last)];
  }
  const alpha = last.toLowerCase();
  if (alpha >= 'a' && alpha <= 'z') return alpha === 'l' ? 'rieul' : alpha === 'm' || alpha === 'n' ? 'other' : 'none';
  return null;
}

export function josa(word: string, withBatchim: string, withoutBatchim: string): string {
  const b = batchimOf(word);
  const open = b === null || b === 'none' || (b === 'rieul' && withBatchim.startsWith('으'));
  return `${word}${open ? withoutBatchim : withBatchim}`;
}

/**
 * 말풍선에 적는 시각 — 「오전/오후 h:mm」. 마운트 이후에만 호출한다 (DS 60-2).
 *
 * 종전에는 `toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })` 였다.
 * 그 자리의 「오전/오후」는 **런타임의 CLDR 판본**이 적는다 — 돌려서 본 값(ICU 78):
 * `오전 1:00` 이 아니라 **`AM 1:00`** 이다(ko 의 축약형 dayPeriod 가 영문이다). 즉 한국어
 * 상담창의 말풍선마다 영문이 붙고, 어느 글자가 될지는 손님의 브라우저 판본에 달려 있었다.
 * 이 저장소는 이미 같은 판단을 내려 두었다(`lib/kakao.ts` — 천 단위 쉼표를 손으로 넣는다).
 * **고객에게 보이는 한국어 글자는 우리가 적는다.**
 *
 * 시계는 **손님의 것 그대로** 둔다(콘솔을 한국 시간으로 고정한 DS 60-1 과 다른 판단이다):
 * 이 시각은 「내가 몇 시에 보냈나」이고, 손님은 그것을 자기 벽시계와 맞춰 읽는다. 운영 콘솔의
 * 시각은 집계·파일과 맞춰야 하는 값이라 기준 시계가 하나여야 하지만, 여기서는 손님의 시계가 기준이다.
 *
 * 자정의 12시는 「오전 12:00」, 정오는 「오후 12:00」으로 적는다(12시간 표기의 관례 — `0시`·`24시`로
 * 적지 않는다). 읽을 수 없는 값에는 빈 문자열을 돌려준다(종전 그대로 — 부르는 쪽이 아무것도 그리지 않는다).
 */
export function clock(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const h = d.getHours();
  const period = h < 12 ? '오전' : '오후';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${period} ${h12}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * 입력창 아래 상시 안내 (DS 45-2).
 *
 * 개인정보처리방침 §10 과 이용약관은 「상담 입력창에는 주민등록번호·카드번호 등 민감정보를
 * 입력하지 않도록 **안내합니다**」라고 적어 두었는데, 정작 입력창에는 그 안내가 어디에도
 * 없었다 — 고객이 읽는 유일한 한 줄은 「AI 자동응답 …」뿐이었다. 적어 둔 말이 사실이 되게 한다
 * (§13 「하지 않는 일을 한다고 말하지 않는다」).
 *
 * 서버는 이미 주민등록번호·카드번호를 **저장 전에 가리지만**(`lib/pii`), 그것은 들어온 뒤의
 * 일이다. 안내는 **보내기 전에** 보여야 한다 — 보낸 뒤에 가려 봤자 고객은 자기가 보낸 줄 안다.
 */
const SENSITIVE_INPUT_NOTICE = '주민등록번호, 카드번호 등 민감정보는 입력하지 마세요';

let msgSeq = 0;
function nextKey(): number { msgSeq += 1; return msgSeq; }

/**
 * 새 대화 세션 식별자 — 서버 세션(`lib/session.ts`) 키가 된다 (DS 49-3).
 *
 * **이 값은 이 대화의 유일한 열쇠다.** 서버는 이 글자 하나로 대화 문맥(최근 12턴·수집한
 * 연락처·진행 중인 접수)을 찾고, 접수 API 는 같은 세션의 열린 접수를 **그대로 재사용한다**
 * (`escalation.createTicket`). 접수 상태 조회도 이 값으로 주인을 가린다(DS 49-1).
 * 즉 두 손님이 같은 값을 들면 **뒤에 온 사람이 앞사람의 접수번호·연락처 보유 여부를 본다.**
 *
 * 그런데 종전 식은 `Date.now()` + `Math.random().toString(36).slice(2, 8)` 이었다.
 *  - `Math.random` 은 암호학적 난수가 아니다 — 방침 §2 는 「세션 식별자(**무작위 생성**)」라고 적었다.
 *  - 뒷자리는 **6자가 보장되지도 않는다**: `Math.random()` 이 0.5 같은 값이면
 *    `'0.i'.slice(2, 8)` → `i` 한 글자다. 같은 밀리초에 그 값을 받은 두 손님은 **같은 세션**이 된다.
 *
 * 그래서 브라우저가 주는 암호학적 난수를 쓴다(`crypto`). 없는 환경(아주 오래된 브라우저·
 * 서버 렌더 중 호출)에서는 종전 식으로 떨어지되 **길이를 보장한다** — 떨어진 자리에서도
 * 한 글자가 되지 않게. 앞의 `web_` 은 그대로 둔다(채널을 읽을 수 있는 접두사 · 이관 요약이
 * 앞 6자만 보여 준다).
 */
export function newSessionId(): string {
  try {
    const c = globalThis.crypto;
    if (c && typeof c.randomUUID === 'function') return `web_${c.randomUUID().replace(/-/g, '')}`;
    if (c && typeof c.getRandomValues === 'function') {
      const bytes = c.getRandomValues(new Uint8Array(16));
      return `web_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
    }
  } catch {
    /* 난수원에 손댈 수 없는 환경 — 아래 마지막 그물로 떨어진다 */
  }
  // 마지막 그물: 두 벌의 난수를 **자릿수를 채워** 잇는다(짧은 표기로 줄어들지 않게).
  const chunk = () => Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
  return `web_${Date.now().toString(36)}${chunk()}${chunk()}`;
}

/**
 * 말풍선 하나가 보내는 요청의 **한 번 쓰는 열쇠** (DS 72-1).
 *
 * 난수를 만드는 자는 위의 한 곳뿐이다(DS 49-3) — 열쇠를 만들려고 난수원을 두 벌로 적으면
 * 한쪽만 고쳐지는 자리가 또 생긴다. 접두사만 바꿔 **무엇의 열쇠인지** 읽을 수 있게 둔다
 * (서버가 받는 상한 64자 안이다 · `lib/idem.REQUEST_KEY_LEN`).
 */
export function newMsgId(): string {
  return `m_${newSessionId().slice('web_'.length)}`;
}

/**
 * ── 대화 이어가기 ──
 * 임베드 위젯은 호스트 페이지가 이동할 때마다(목록 → 상세 → 장바구니) iframe 이 통째로 다시 로드된다.
 * 저장해 두지 않으면 **한 번 클릭할 때마다 대화가 처음부터**이고, 멀티턴 접수(예약·장애 신고)를
 * 절반 진행한 사람은 서버 세션이 멀쩡히 살아 있는데도 같은 질문을 처음부터 다시 받는다.
 *
 * `localStorage` 가 아니라 **`sessionStorage`** 를 쓴다 — 탭을 닫으면 사라지므로 공용 PC 에
 * 다음 사람이 읽을 대화가 남지 않는다. 저장 범위도 위젯 출처(iframe) 안이라 호스트 페이지는 읽지 못한다.
 */
const THREAD_KEY = 'gowon-chat-thread';
const THREAD_VER = 1;
/**
 * 이 시간이 지난 대화는 복원하지 않는다 — 서버 세션 TTL(`lib/session.ts` TTL_MS)과 **같은 값**.
 * 서버 문맥이 이미 지워졌는데 화면만 이어 보이면 「아까 말한 그거요」가 통하지 않는다.
 */
export const THREAD_TTL_MS = 30 * 60 * 1000;
/** 복원할 최대 말풍선 수 — 저장 용량과 첫 렌더 비용의 상한. */
const THREAD_MAX_MSGS = 40;
/** 저장 상한(직렬화 길이). 넘으면 저장을 건너뛴다 — 저장소를 가득 채워 호스트 페이지를 망가뜨리지 않는다. */
const THREAD_MAX_BYTES = 100_000;

/**
 * 저장된 대화. `rated` 는 **이미 평가한 말풍선**(말풍선 열쇠 → 누른 값)이다 — DS 33-2.
 * 대화를 되살리면서 이것을 함께 되살리지 않으면, 호스트 페이지를 옮길 때마다 이미 평가한 답변이
 * 「도움이 됐나요?」를 다시 묻고, 한 사람이 같은 답변을 몇 번이고 평가할 수 있다.
 */
/**
 * 되살릴 접수 — **접수가 끝난 카드**만 담는다 (DS 34-1).
 *
 * 접수번호는 화면 상태(React)에만 있었다. 임베드 위젯은 호스트가 페이지를 옮길 때마다 iframe 이
 * 통째로 다시 뜨므로(DS 7-1), 접수하고 한 번 링크를 누른 사람의 화면에서 **접수번호가 사라진다** —
 * 그 자리에는 다시 「상담원 연결하기」가 떠, 접수한 사실조차 없던 일이 된다. 서버가 만드는 접수는
 * 접수번호를 답변 본문에 적어 두어(`lib/chat.ts`) 대화와 함께 살아남는데, 위젯이 만드는 접수만
 * 그렇지 않았다 — 같은 접수번호가 어느 길로 왔는지에 따라 남거나 사라진다.
 *
 * 담지 않는 것: 연락처 원문(개인정보 — 「있는가」만 담는다), 접수 순번(그 순간의 숫자다),
 * 「이번에 만들어졌는가」(`created` — 되살린 시점에는 「방금」이 아니다).
 */
export interface SavedHandoff { key: number; ticket: { id: string; statusLabel: string; contactOnFile: boolean } }

/**
 * 저장 쪽이 보는 접수 카드 — 화면 상태(`HandoffState`)가 그대로 들어맞는 좁은 모양이다 (DS 35-1).
 * **연락처·오류 글은 받지 않는다**: 저장에 쓰이지 않는 값을 끼우면 한 글자 칠 때마다 카드가
 * 새 값이 되어, 말풍선 40개를 다시 직렬화한다(초안을 다른 열쇠로 떼어 둔 것과 같은 까닭 — DS 27-1).
 */
export interface SavableHandoff {
  key: number;
  stage: HandoffState['stage'];
  addingContact?: boolean;
  ticket?: { id: string; statusLabel: string; contactOnFile: boolean };
}

export interface SavedThread {
  v: number;
  id: string;
  at: number;
  msgs: Msg[];
  rated?: Record<number, 'up' | 'down'>;
  handoff?: SavedHandoff;
}

/**
 * 저장소 접근 **자체가 예외를 던질 수 있다** — 서드파티 쿠키를 막은 브라우저의 iframe,
 * 사생활 보호 모드가 그렇다. 임베드 위젯에서는 드문 일이 아니므로 없으면 없는 대로 동작한다.
 */
function threadStore(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.sessionStorage || null;
  } catch {
    return null;
  }
}

function threadKey(tenantId: string): string { return `${THREAD_KEY}:${tenantId}`; }

/**
 * 저장된 접수를 받아들일지 판정한다 (DS 34-1). 남의 저장값·구버전·손으로 고친 값이 들어올 수
 * 있는 자리이므로 **모양이 맞고 붙을 말풍선이 남아 있을 때만** 통과시킨다 — 접수번호는 고객이
 * 그대로 읽고 상담원에게 말하는 값이라, 못 믿을 값을 그려 주는 것이 비워 두는 것보다 나쁘다.
 */
function readSavedHandoff(v: unknown, keys: Set<number>): SavedHandoff | null {
  if (!v || typeof v !== 'object') return null;
  const h = v as Partial<SavedHandoff>;
  if (typeof h.key !== 'number' || !keys.has(h.key)) return null;
  const t = h.ticket;
  if (!t || typeof t !== 'object') return null;
  if (typeof t.id !== 'string' || !t.id.trim()) return null;
  if (typeof t.statusLabel !== 'string') return null;
  if (typeof t.contactOnFile !== 'boolean') return null;
  return { key: h.key, ticket: { id: t.id, statusLabel: t.statusLabel, contactOnFile: t.contactOnFile } };
}

/** 저장된 대화를 읽는다. 없거나·형식이 다르거나·서버 세션이 만료됐으면 `null`(새 대화로 시작). */
export function loadThread(tenantId: string, now: number = Date.now()): SavedThread | null {
  const st = threadStore();
  if (!st) return null;
  try {
    const raw = st.getItem(threadKey(tenantId));
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<SavedThread>;
    if (d?.v !== THREAD_VER || typeof d.id !== 'string' || !d.id || typeof d.at !== 'number') return null;
    if (!Array.isArray(d.msgs) || d.msgs.length === 0) return null;
    // 서버 문맥이 이미 사라진 대화는 이어 보이면 안 된다.
    if (now - d.at > THREAD_TTL_MS) { clearThread(tenantId); return null; }
    const msgs = d.msgs.filter(
      (m): m is Msg => !!m && (m.role === 'bot' || m.role === 'user') && typeof m.text === 'string',
    );
    if (msgs.length === 0) return null;
    // 평가는 **남아 있는 말풍선의 것만** 되살린다 — 사라진 열쇠의 평가는 붙을 자리가 없다.
    const keys = new Set(msgs.map((m) => m.key));
    const rated: Record<number, 'up' | 'down'> = {};
    const savedRated = d.rated;
    if (savedRated && typeof savedRated === 'object') {
      for (const [k, v] of Object.entries(savedRated)) {
        const key = Number(k);
        if ((v === 'up' || v === 'down') && keys.has(key)) rated[key] = v;
      }
    }
    // 접수도 **붙을 자리가 남아 있을 때만** 되살린다 — 평가와 같은 규칙이다(DS 34-1).
    const handoff = readSavedHandoff(d.handoff, keys);
    return { v: THREAD_VER, id: d.id, at: d.at, msgs, rated, ...(handoff ? { handoff } : {}) };
  } catch {
    // 남의 데이터·깨진 JSON — 새 대화로 시작한다(사용자에게 알릴 실패가 아니다).
    return null;
  }
}

/**
 * 대화를 저장한다. 실패(용량 초과·차단)해도 대화 자체는 계속된다.
 * @param rated 이미 평가한 말풍선(DS 33-2). 보내지 못한 평가(`failed`)는 담지 않는다 —
 *   전송 실패 안내를 저장하지 않는 것과 같은 까닭이다(그때의 상황이고, 다시 물어야 한다).
 * @param handoff 진행 중인 접수 카드(DS 34-1). **접수번호가 확정된 뒤**만 담는다 — 확정 전의
 *   보내는 중·실패는 그때의 상황이고(같은 규칙: 전송 실패 안내·보내지 못한 평가), 되살려 놓으면
 *   이미 끝났을지도 모르는 요청을 「접수 중…」으로 그려 둔 채 영원히 기다리게 한다.
 *   확정 뒤에 **연락처만 더하는 동안**(`addingContact` — DS 34-3)은 담는다: 그 단계에서 들고 있는
 *   접수번호는 서버가 이미 발급한 값이고, 적는 중에 호스트 페이지를 옮기면 iframe 이 다시 뜬다
 *   (DS 35-1 — 종전에는 이 사이에 저장된 접수번호가 지워져 DS 34-1 이 닫은 자리가 다시 열렸다).
 */
export function saveThread(
  tenantId: string,
  id: string,
  msgs: Msg[],
  now: number = Date.now(),
  rated: Record<number, RateState> = {},
  handoff?: SavableHandoff | null,
): void {
  const st = threadStore();
  if (!st) return;
  try {
    // 전송 실패 안내는 **그때의 상황**이다 — 다시 열었을 때 남아 있으면 지나간 오류를 현재로 읽는다.
    const keep = msgs.filter((m) => m.failed === undefined).slice(-THREAD_MAX_MSGS);
    // 인사말 하나뿐이면 이어갈 대화가 없다.
    if (keep.length <= 1) { st.removeItem(threadKey(tenantId)); return; }
    const keptRated: Record<number, 'up' | 'down'> = {};
    for (const m of keep) {
      const r = rated[m.key];
      if (r && !r.failed) keptRated[m.key] = r.verdict;
    }
    // 접수번호가 **확정된** 카드만 담는다: 끝난 접수(`done`)와, 그 뒤에 연락처만 더하는 중(DS 35-1).
    // 접수 카드는 어느 말풍선에 붙어 있었는지가 함께 있어야 한다 — 잘려 나간 말풍선의 카드는 담지 않는다.
    const filed = handoff && handoff.ticket && (handoff.stage === 'done' || handoff.addingContact) ? handoff : null;
    const keptHandoff: SavedHandoff | undefined =
      filed && filed.ticket && keep.some((m) => m.key === filed.key)
        ? {
            key: filed.key,
            // 연락처 원문은 담지 않는다 — 화면이 필요로 하는 것은 「회신할 곳이 있는가」뿐이다.
            ticket: { id: filed.ticket.id, statusLabel: filed.ticket.statusLabel, contactOnFile: filed.ticket.contactOnFile },
          }
        : undefined;
    const raw = JSON.stringify({
      v: THREAD_VER, id, at: now, msgs: keep, rated: keptRated, ...(keptHandoff ? { handoff: keptHandoff } : {}),
    } satisfies SavedThread);
    if (raw.length > THREAD_MAX_BYTES) return;
    st.setItem(threadKey(tenantId), raw);
  } catch {
    /* 저장 공간 초과·저장소 차단 — 이어가기만 못 할 뿐 대화는 계속된다 */
  }
}

/** 저장된 대화를 지운다(「닫고 처음으로」·만료). */
export function clearThread(tenantId: string): void {
  const st = threadStore();
  if (!st) return;
  try { st.removeItem(threadKey(tenantId)); } catch { /* noop */ }
  // 이 대화가 끝났으면 **적던 말도** 끝났다 — 남겨 두면 새 대화의 빈 칸에 지난 글이 떠 있다.
  clearDraft(tenantId);
}

/**
 * ── 보내지 않은 입력 (DS 27-1) ──
 * DS 7-1 은 **보낸 말**을 되살리지만, 보내기 전에 입력칸에 적어 둔 말은 어디에도 없었다.
 * 임베드 위젯은 호스트가 페이지를 옮길 때마다 iframe 이 통째로 다시 뜨므로(목록 → 상세 → 장바구니),
 * 긴 문의·주문번호를 치던 중 링크를 한 번 누르면 **적던 말이 통째로 사라진다** — 되살릴 수단도,
 * 사라졌다는 안내도 없다. 가장 공들여 쓴 한 문장이 가장 쉽게 사라지는 자리다.
 *
 * 대화 본문과 **다른 열쇠**에 둔다: 한 글자 칠 때마다 말풍선 40개를 다시 직렬화하지 않아야 한다.
 * 보관처는 대화와 같은 `sessionStorage`(탭을 닫으면 사라진다 — 공용 PC 에 남지 않는다)이고,
 * 이미 보낸 말 전체가 그곳에 있으므로 보내지 않은 한 문장이 새로 드러내는 것은 없다.
 */
const DRAFT_KEY = 'gowon-chat-draft';
const DRAFT_VER = 1;
/**
 * 보관할 초안의 상한. 넘으면 **자르지 않고 보관을 건너뛴다** — 잘라서 되살리면 고객이 적은 글이
 * 말없이 바뀐다(보낼 수 있는 길이의 두 배까지는 담으므로, 한계를 넘겨 치는 중에도 보관된다).
 */
const DRAFT_MAX_CHARS = MAX_INPUT_LEN * 2;

interface SavedDraft { v: number; at: number; text: string }

function draftKey(tenantId: string): string { return `${DRAFT_KEY}:${tenantId}`; }

/** 보내지 않은 입력을 보관한다. 비었거나 너무 길면 지운다(빈 칸·잘린 글을 되살릴 이유가 없다). */
export function saveDraft(tenantId: string, text: string, now: number = Date.now()): void {
  const st = threadStore();
  if (!st) return;
  try {
    if (!cleanText(text) || text.length > DRAFT_MAX_CHARS) { st.removeItem(draftKey(tenantId)); return; }
    st.setItem(draftKey(tenantId), JSON.stringify({ v: DRAFT_VER, at: now, text } satisfies SavedDraft));
  } catch {
    /* 저장소 차단·용량 초과 — 되살리지 못할 뿐 대화는 계속된다 */
  }
}

/**
 * 보관된 입력을 읽는다. 없으면 빈 문자열.
 * 대화 본문과 **같은 기한**을 쓴다 — 서버가 문맥을 잊은 뒤(DS 24-3)에 지난 질문이 칸에 떠 있으면
 * 고객은 그것이 아직 유효한 줄 알고 그대로 보낸다.
 */
export function loadDraft(tenantId: string, now: number = Date.now()): string {
  const st = threadStore();
  if (!st) return '';
  try {
    const raw = st.getItem(draftKey(tenantId));
    if (!raw) return '';
    const d = JSON.parse(raw) as Partial<SavedDraft>;
    if (d?.v !== DRAFT_VER || typeof d.text !== 'string' || typeof d.at !== 'number') return '';
    if (now - d.at > THREAD_TTL_MS) { clearDraft(tenantId); return ''; }
    if (!cleanText(d.text) || d.text.length > DRAFT_MAX_CHARS) return '';
    return d.text;
  } catch {
    // 남의 데이터·깨진 JSON — 빈 칸으로 시작한다(사용자에게 알릴 실패가 아니다).
    return '';
  }
}

/** 보관된 입력을 지운다(보냈을 때·「닫고 처음으로」·만료). */
export function clearDraft(tenantId: string): void {
  const st = threadStore();
  if (!st) return;
  try { st.removeItem(draftKey(tenantId)); } catch { /* noop */ }
}

/** 화면에 남아 있는 대화의 마지막 주고받음 시각. 아직 시각이 붙지 않았으면(서버 렌더) 0. */
export function lastTurnAt(msgs: Msg[]): number {
  for (let i = msgs.length - 1; i >= 0; i -= 1) {
    const at = msgs[i]?.at;
    if (typeof at === 'number' && at > 0) return at;
  }
  return 0;
}

/**
 * 서버가 이 대화의 문맥을 이미 지웠는가 (DS 24-3).
 *
 * 서버는 30분 동안 아무 말이 없던 대화의 문맥(진행 중인 접수 폼·직전 제안·이관 사유)을 지운다
 * (`lib/session.ts` TTL_MS = `THREAD_TTL_MS`). 페이지를 옮기면 복원 관문(`loadThread`)이 그 사실을
 * 보고 새로 시작하지만, **상담창을 열어 둔 채** 자리를 비운 사람은 그 관문을 지나지 않는다.
 * 아직 한 번도 주고받지 않았으면(lastAt === 0) 지울 문맥도 없다.
 */
export function threadExpired(lastAt: number, now: number): boolean {
  return lastAt > 0 && now - lastAt > THREAD_TTL_MS;
}

/**
 * ── 접어 둔 사이에 온 답 (DS 28-1) ──
 *
 * 「최소화」는 대화를 끝내지 않는다(끝내는 것은 「닫고 처음으로」뿐이다) — 위젯은 그대로 살아 있고
 * 보내 둔 요청의 답도 계속 들어온다. 그런데 고객사 페이지에 남는 것은 런처 하나이고, 그 런처는
 * 지금까지 **열림/닫힘만** 말했다: 답을 기다리다 상담창을 접은 고객은 답이 도착한 사실을 알 길이
 * 없다(대화 목록의 `aria-live` 도 접힌 동안에는 DOM 에 없다).
 *
 * 「읽었다」의 기준은 **보였는가**다 — 상담창이 열려 있는 동안 늘어난 말풍선은 그 자리에서 읽은
 * 것으로 보고, 접혀 있는 동안 늘어난 것만 센다. 세는 일을 함수로 떼어 둔 이유: 「정말 접어 둔
 * 사이의 것만 세는가」는 소스를 읽어서는 알 수 없다 — 돌려 봐야 안다.
 *
 * @param total 지금 대화에 있는 말풍선 수
 * @param read  마지막으로 보여 준 지점(그 앞은 다 보였다)
 * @param extra 말풍선이 아닌 자리에서 바뀐 것(접수 카드의 결과 — DS 28-2)
 */
export function unreadCount(total: number, read: number, extra = 0): number {
  return Math.max(0, total - Math.max(0, read)) + Math.max(0, extra);
}

/** 사람이 읽을 개수 표현 — 세 자리를 넘으면 정확한 숫자보다 「많다」가 더 정확하다. */
function countPhrase(n: number): string {
  return n > 99 ? '99개 이상' : `${n}개`;
}

/** 런처 위 숫자 — 세 자리를 넘으면 58px 원을 덮으므로 줄인다(뜻은 접근 이름이 전한다). */
export function unreadBadge(n: number): string {
  return n > 99 ? '99+' : String(n);
}

/**
 * 런처의 접근 이름. 읽지 않은 답이 있으면 **숫자 뱃지가 말하는 것과 같은 것**을 말한다 —
 * 색과 숫자만으로 알리면 화면을 보지 않는 고객에게는 아무 일도 일어나지 않는다.
 */
export function launcherLabel(open: boolean, title: string, unread: number): string {
  if (open) return `${title} 최소화`;
  if (unread <= 0) return `${title} 열기`;
  return `${title} 열기 — 읽지 않은 답변 ${countPhrase(unread)}`;
}

/**
 * 접어 둔 런처가 스크린리더에 전하는 말. 뱃지는 **보는 사람에게만** 보인다 —
 * 접힌 상담창의 대화 목록은 DOM 에서 사라져 있어 그쪽 `aria-live` 는 아무 말도 하지 못한다.
 * 알릴 것이 없으면 빈 문자열(살아 있는 영역에 빈 글을 두어야 다음 변화가 읽힌다).
 */
export function unreadNotice(title: string, unread: number): string {
  if (unread <= 0) return '';
  return `${title} 새 답변 ${countPhrase(unread)}, 상담창에서 확인할 수 있습니다.`;
}

/**
 * 접수 카드의 결과가 접어 둔 사이에 바뀌었는가 (DS 28-2).
 *
 * 접수(상담원 연결)의 결과는 말풍선이 아니라 **카드 안에서** 바뀐다(접수 중 → 접수번호 / 실패).
 * 그래서 말풍선 수로 세는 판정에는 걸리지 않는다 — 접수를 누르고 상담창을 접은 고객은 접수번호가
 * 발급됐는지, 실패해 다시 눌러야 하는지를 런처에서 알 수 없었다. 「그 사이에 바뀌었는가」이므로
 * 접기 전에 이미 보여 준 단계(seen)와 대조한다(접수 완료를 보고 접은 사람에게 다시 알리지 않는다).
 */
export function handoffChanged(stage: string | undefined, seen: string | undefined): boolean {
  return stage !== seen && (stage === 'done' || stage === 'error');
}

/**
 * **끝난 접수인가** (DS 50-1) — 완료·취소된 접수는 더 진행되지 않는다.
 *
 * 되살린 접수 카드는 그때의 값을 그대로 들고 있어, 운영자가 그 사이 완료·취소한 접수에 대고도
 * 「남겨주신 연락처로 상담원이 확인 후 연락드립니다」라고 약속했다. 완료·취소 시 연락처는
 * 그 자리에서 파기되므로(`lib/escalation.updateTicket` — 개인정보처리방침 4조) 그 약속을 지킬
 * 길은 이미 없다. 끝난 접수는 ① 회신을 약속하지 않고 ② 「연락처 남기기」를 권하지 않고
 * (그 길은 **새 접수**를 만든다) ③ 다른 답변의 「상담원 연결하기」를 다시 내준다 — 종전에는
 * 끝난 접수 하나가 「접수번호 …로 상담원 연결이 접수돼 있어요」로 남아 **다시 부를 길을 막았다**.
 *
 * 상태 **코드**로 가른다(라벨이 아니다) — 라벨은 사람에게 보여 주는 말이라 바뀔 수 있다.
 */
export function ticketClosed(status: string | undefined): boolean {
  return status === 'resolved' || status === 'canceled';
}

/** 접수 완료 카드가 들고 있는 값 — 화면 상태(`HandoffState['ticket']`)와 같은 모양이다. */
export interface FiledCard {
  id: string;
  statusLabel: string;
  created: boolean;
  contactOnFile: boolean;
  status?: string;
  stale?: boolean;
  unchecked?: boolean;
}

/** 접수 완료 카드가 할 말 — 아는 것만 적는다 (DS 50-1). */
export interface FiledCardView {
  /** 카드 머리글. */
  heading: string;
  /** 접수번호 뒤에 붙일 처리 상태. **확인하지 못한 동안은 빈 문자열**이다. */
  status: string;
  /** 상태를 되묻는 중·되묻지 못했음을 밝히는 한 줄(알고 있으면 빈 문자열). */
  checking: string;
  /** 다음에 무엇이 일어나는가 — **지킬 수 있는 약속만** 적는다. */
  note: string;
  /** 「연락처 남기기」를 권할 자리인가. */
  canAddContact: boolean;
}

/**
 * 접수 완료 카드의 글자를 한 곳에서 고른다 (DS 50-1).
 *
 * 떼어낸 까닭: 「되살린 카드가 그때의 상태를 지금 사실처럼 말하지 않는가」는 JSX 를 읽어서는
 * 알 수 없다 — 돌려 봐야 안다(`unreadCount`·`handoffChanged` 를 떼어 둔 것과 같은 까닭).
 * 네 가지 자리를 **한 판정**으로 가른다: 끝난 접수 / 아직 확인 못 한 접수 / 되묻지 못한 접수 /
 * 지금 열려 있는 접수. 종전에는 `contactOnFile` 하나로만 갈려, 되살린 카드가 완료·취소된
 * 접수에 대고도 「남겨주신 연락처로 상담원이 확인 후 연락드립니다」라고 약속했다.
 */
export function filedCardView(t: FiledCard, addingContact = false): FiledCardView {
  const closed = ticketClosed(t.status);
  const unknown = t.stale === true;
  // 되묻는 중(짧은 한순간) — 이때만 「연락처 남기기」를 숨긴다. 되묻지 못했으면 다시 내준다:
  // 끝난 접수인지 모르는 채 길을 막으면, 연락처 없이 접수한 사람에게 남는 길이 없다(DS 34-3).
  // 끝난 접수였다면 그 누름은 **새 접수**가 되고, 그때는 서버가 번호가 바뀐 사실을 말한다(DS 50-2).
  const waiting = unknown && t.unchecked !== true;
  return {
    heading: closed
      ? t.status === 'resolved' ? '상담이 끝난 접수입니다' : '취소된 접수입니다'
      : t.created ? '상담사 연결이 접수되었습니다'
      : addingContact ? '연락처를 남겼습니다'
      : '이미 접수된 요청이 있습니다',
    status: unknown ? '' : t.statusLabel,
    checking: !unknown ? '' : t.unchecked ? '지금은 처리 상태를 확인하지 못했습니다.' : '처리 상태를 확인하는 중입니다.',
    note: closed
      ? t.status === 'resolved'
        ? '이 접수는 처리가 끝났습니다. 더 필요한 내용은 다시 문의하세요.'
        : '이 접수는 취소되었습니다. 다시 도움이 필요하면 문의하세요.'
      : unknown
        // 모르는 동안은 **약속을 하지 않는다** — 회신 여부는 서버가 답한 뒤에 적는다.
        ? '추가 문의는 이어서 입력할 수 있습니다.'
        : t.contactOnFile
          // **서버가 아는 것**으로 말한다(DS 34-2). 방금 보낸 값으로 판단하면, 앞서 다른 길로
          // 연락처를 남긴 사람이 뒤에 「연락처 없이 접수」를 눌렀을 때 「연락처를 남기지
          // 않으셔서」라고 거짓을 말한다 — 서버에는 그 번호가 그대로 있다.
          ? '남긴 연락처로 상담사가 확인 후 연락합니다. 추가 문의는 이어서 입력할 수 있습니다.'
          // 「이 대화창으로 안내드립니다」는 **상담원이 이 창에 말을 걸 수 있다**는 뜻인데 이
          // 제품에는 그 길이 없다 (DS 45-1) — 사실을 적고 아래의 「연락처 남기기」로 데려간다.
          : '연락처가 없어 먼저 연락할 방법이 없습니다. 아래에서 연락처를 남기면 순서대로 연락합니다. 추가 문의는 이어서 입력할 수 있습니다.',
    canAddContact: !closed && !t.contactOnFile && !waiting,
  };
}

/**
 * 위젯 아이콘 — 16px 뷰박스 선 아이콘(stroke 1.4).
 * 랜딩(`app/page.tsx`)·관리 콘솔과 같은 규약을 쓴다. 이모지를 쓰지 않는다:
 * 이모지는 기기·OS마다 모양이 달라 브랜드가 화면마다 어긋나고, 색을 따라오지 않는다.
 */
const W_ICONS = {
  chat: 'M2.5 3.5h11v7.2H7.6l-3.3 2.7v-2.7H2.5z',
  close: 'M4.2 4.2 11.8 11.8M11.8 4.2 4.2 11.8',
  minimize: 'M4 8h8',
  send: 'M8 13.2V3.4M8 3.4 4.3 7.1M8 3.4l3.7 3.7',
  clock: 'M8 3.2a4.8 4.8 0 1 0 0 9.6 4.8 4.8 0 0 0 0-9.6M8 5.5v2.8l1.9 1.1',
  check: 'M3.4 8.3l2.9 2.9 6.3-6.6',
  external: 'M5.4 10.6 11 5M6.5 5H11v4.5',
  // 전송 실패 말풍선 — 정상 답변과 한눈에 구분되게 한다.
  alert: 'M8 2.6 1.9 13.2h12.2zM8 6.6v3.2M8 11.6v.4',
  // 다시 보내기 — 원형 화살표.
  retry: 'M13 8a5 5 0 1 1-1.6-3.7M13.2 2.6v2.9h-2.9',
  // 연결 끊김 — 끊어진 신호.
  offline: 'M2 2l12 12M5.6 10.4a3.3 3.3 0 0 1 4.6 0M3.3 7.9a6.6 6.6 0 0 1 2.6-1.6M8 5.2a9.2 9.2 0 0 1 6.5 2.7M8 13.1v.3',
  // 엄지 — 아래 평가는 같은 도형을 180° 돌려 쓴다(모양이 어긋나지 않게).
  thumb: 'M5.5 13.8V7.2l2.9-4.7a1.6 1.6 0 0 1 1.5 1.6v2.2h3a1.2 1.2 0 0 1 1.2 1.5l-.9 4.2a1.3 1.3 0 0 1-1.3 1.1zM5.5 7.4H2.8v6.4h2.7',
} as const;

function WIcon({ name, size = 16, flip = false }: { name: keyof typeof W_ICONS; size?: number; flip?: boolean }) {
  return (
    <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
      <path
        d={W_ICONS[name]}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        {...(flip ? { transform: 'rotate(180 8 8)' } : {})}
      />
    </svg>
  );
}

export default function ChatWidget({
  embedded = false,
  tenant,
  // 처음에 대화창을 펼친 채로 둘지. 호스트 화면(랜딩)은 `false` 를 넘겨 런처만 보이게 한다 —
  // 모바일에서 열린 위젯은 전체화면이라, 자동으로 열면 호스트 화면을 첫 로드부터 덮어 버린다(DS 5-1).
  defaultOpen = !embedded,
  // `tenant` 가 없는 기본(GOWON) 위젯의 빠른 답장 후보(관리 콘솔 지식베이스 상위 질문).
  // tenant 가 있을 때는 절대 쓰지 않는다 — 특정 테넌트가 붙었는데 그 테넌트의 칩이 비어 있다고
  // 해서 일반 지식으로 채우면 다른 브랜드 문구가 섞여 나간다(이음 프리셋 격리, DS 19-1).
  fallbackStarters,
}: { embedded?: boolean; tenant?: WidgetTenant; defaultOpen?: boolean; fallbackStarters?: string[] }) {
  const greeting = tenant?.greeting || '안녕하세요. 인공지능(AI) 상담 챗봇입니다. 문의하실 내용을 입력해 주세요.';
  const [open, setOpen] = useState(defaultOpen);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [mobile, setMobile] = useState(false);
  // 연결이 끊겼는지 — 서버 렌더에서는 알 수 없으므로 false 로 시작한다(콘솔 DS 4-3 과 같은 방식).
  const [offline, setOffline] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([{ key: nextKey(), role: 'bot', text: greeting, at: 0 }]);
  // 답변 평가 상태 — 메시지 key → 누른 값 + 보냈는지 여부(DS 33-1).
  const [rated, setRated] = useState<Record<number, RateState>>({});
  // 상담원 전환 — 한 번에 한 건만 진행한다(중복 접수 방지).
  const [handoff, setHandoff] = useState<HandoffState | null>(null);
  const [sessionId, setSessionId] = useState(newSessionId);
  // 저장된 대화를 되살렸는지 — 되살렸다면 왜 지난 말풍선이 있는지 화면에 밝힌다.
  const [resumed, setResumed] = useState(false);
  /**
   * 대화 세대 — 「닫고 처음으로」로 대화를 지울 때 올라간다.
   * 보낸 뒤 답을 기다리는 동안 대화를 지우면, 그 답은 **지워진 대화의 것**이다. 세대를 대조하지
   * 않으면 새 대화에 끼어들어 사용자가 묻지 않은(방금 지운) 질문의 답이 인사말 아래 붙고,
   * 기다림 표시(타이핑 점 3개)도 물어본 것 없이 돌아간다.
   */
  const genRef = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  // 접수 연락처 칸 — 형식이 틀리면 이 칸으로 초점을 돌려준다(화면 밖일 수 있다).
  const contactRef = useRef<HTMLInputElement>(null);

  // 대화를 저장·복원할 때 쓰는 열쇠 — 테넌트마다 따로 둔다(다른 안내 챗봇의 대화가 섞이지 않게).
  const threadId = tenant?.id || 'default';

  // ── 접어 둔 사이에 온 답 (DS 28-1·28-2·28-3) ──
  // 읽은 지점은 그려지는 값이 아니므로 ref 에 둔다(state 로 두면 말풍선마다 한 번 더 그린다).
  // 처음 그려지는 인사말은 읽은 것으로 본다 — 열어 본 적도 없는 런처에 「1」이 떠 있으면 안 된다.
  const readLenRef = useRef(1);
  const seenStageRef = useRef<HandoffState['stage'] | undefined>(undefined);
  const [unread, setUnread] = useState(0);
  // 다시 열었을 때 「여기부터」를 그릴 자리. 자리 번호가 아니라 **말풍선 열쇠**로 둔다 —
  // 「다시 보내기」가 안내 말풍선을 지우면 번호는 어긋나지만 열쇠는 사라질 뿐이다(DS 28-3).
  const [newFromKey, setNewFromKey] = useState<number | null>(null);
  const newFromRef = useRef<HTMLParagraphElement>(null);
  const jumpRef = useRef(false);
  // 펼치는 순간 「지금 무엇이 안 읽혔는가」를 알아야 하는데, 그 자리(이벤트)에서는 최신 state 를
  // 볼 수 없다 — 이벤트가 보는 값을 ref 로 따로 둔다(genRef 와 같은 방식).
  const openRef = useRef(open);
  const msgsRef = useRef(msgs);

  // 시각 표기는 마운트 이후에만 — 서버 렌더 결과와 어긋나지 않게 한다.
  // 같은 방문에서 이어가던 대화가 있으면 여기서 되살린다(서버 렌더에는 저장소가 없다).
  useEffect(() => {
    setMounted(true);
    // 대화를 먼저 본다 — 기한이 지난 대화는 이 안에서 지워지고(적던 말까지) 그 뒤에 읽으면 빈 칸이다.
    // 순서를 바꾸면 이미 지운 초안이 화면에만 남는다.
    const saved = loadThread(threadId);
    // 보내지 않은 입력도 되살린다 — 보낸 말만 되살리면 가장 공들여 쓴 한 문장이 사라진다(DS 27-1).
    const savedDraft = loadDraft(threadId);
    if (savedDraft) setInput(savedDraft);
    if (saved) {
      setSessionId(saved.id);
      // 화면 안 일련번호는 이 렌더에서 다시 매긴다(저장된 번호와 겹치지 않게).
      // 이미 누른 평가도 **새 번호로 옮겨** 되살린다 — 옮기지 않으면 페이지를 옮길 때마다
      // 같은 답변이 「도움이 됐나요?」를 다시 묻고, 한 사람의 평가가 몇 건으로 쌓인다(DS 33-2).
      const movedRated: Record<number, RateState> = {};
      // 저장된 번호 → 이번 렌더의 번호. 접수 카드도 **같은 자리로** 옮긴다(DS 34-1).
      const moved = new Map<number, number>();
      setMsgs(saved.msgs.map((m) => {
        const key = nextKey();
        moved.set(m.key, key);
        const verdict = saved.rated?.[m.key];
        if (verdict) movedRated[key] = { verdict };
        return { ...m, key };
      }));
      setRated(movedRated);
      // 끝난 접수를 되살린다 — 접수번호가 화면 상태에만 있어, 페이지를 옮기면 접수한 사실이
      // 없던 일이 되고 그 자리에 다시 「상담원 연결하기」가 떴다(DS 34-1).
      // 연락처 원문은 저장하지 않았으므로 빈 칸으로 두고, 회신 여부는 `contactOnFile` 이 말한다.
      // `created` 는 거짓이다 — 되살린 시점에 「방금 접수됐어요」는 지난 일이다.
      const savedHandoff = saved.handoff;
      const handoffKey = savedHandoff ? moved.get(savedHandoff.key) : undefined;
      if (savedHandoff && handoffKey !== undefined) {
        setHandoff({
          key: handoffKey,
          stage: 'done',
          contact: '',
          error: '',
          // `stale` — 되살린 처리 상태는 **접수했을 때의 값**이다 (DS 50-1). 그 사이 운영자가
          // 상담 중·완료·취소로 옮겼을 수 있으므로, 되물어 확인하기 전에는 화면이 상태를
          // 말하지 않는다(아래 효과가 한 번 되묻는다).
          ticket: { ...savedHandoff.ticket, created: false, stale: true },
        });
        // 되살린 카드는 이미 본 결과다 — 접기 전 단계로 적어 두지 않으면 접어 둔 런처에
        // 「접수 결과가 바뀌었다」가 한 번 더 뜬다(DS 28-2).
        seenStageRef.current = 'done';
      }
      setResumed(true);
      // 되살린 말풍선은 **이미 본 것**이다 — 읽은 지점을 함께 옮기지 않으면 페이지를 옮길 때마다
      // 접힌 런처에 지난 대화 전체가 「읽지 않은 답」으로 뜬다(DS 28-1).
      readLenRef.current = saved.msgs.length;
      return;
    }
    setMsgs((m) => m.map((x) => (x.at === 0 ? { ...x, at: Date.now() } : x)));
  }, [threadId]);

  /**
   * 저장에 넘길 접수 카드 — **저장이 보는 값만** 담은 사본이다 (DS 35-1).
   *
   * `handoff` 를 그대로 아래 효과의 의존값에 두면 연락처를 **한 글자 칠 때마다** 말풍선 40개를
   * 다시 직렬화한다(초안을 다른 열쇠로 떼어 둔 것과 같은 까닭 — DS 27-1). 종전에는 `stage`가
   * `'done'` 일 때만 넘겨 그 비용을 피했는데, 그 때문에 **연락처를 더하는 동안**(DS 34-3)
   * 저장분에서 접수가 통째로 빠졌다 — 적는 중에 호스트 페이지를 옮기면 iframe 이 다시 뜨고
   * (그래서 DS 7-1 이 대화를 되살린다) 고객이 상담원에게 읽어 줄 접수번호는 어디에도 없다.
   * 담을지 말지는 `saveThread` 가 정한다 — 여기서는 **흔들리지 않는 사본**을 만드는 일만 한다.
   */
  const cardKey = handoff?.key ?? -1;
  const cardStage = handoff?.stage ?? 'form';
  const cardAdding = handoff?.addingContact === true;
  const cardId = handoff?.ticket?.id ?? '';
  const cardStatus = handoff?.ticket?.statusLabel ?? '';
  const cardOnFile = handoff?.ticket?.contactOnFile === true;
  const filedCard = useMemo<SavableHandoff | null>(
    () =>
      cardId
        ? {
            key: cardKey,
            stage: cardStage,
            ...(cardAdding ? { addingContact: true } : {}),
            ticket: { id: cardId, statusLabel: cardStatus, contactOnFile: cardOnFile },
          }
        : null,
    [cardKey, cardStage, cardAdding, cardId, cardStatus, cardOnFile],
  );

  // 대화가 바뀔 때마다 저장한다. 복원 전(서버 렌더 직후)에는 쓰지 않는다 —
  // 인사말만 있는 상태로 덮어써 이어갈 대화를 지워 버리면 안 된다.
  useEffect(() => {
    if (!mounted) return;
    saveThread(threadId, sessionId, msgs, Date.now(), rated, filedCard);
  }, [mounted, threadId, sessionId, msgs, rated, filedCard]);

  /**
   * ── 되살린 접수의 **지금** 상태 (DS 50-1) ──
   *
   * 되살린 카드가 들고 있는 처리 상태는 **접수했을 때의 값**이다(저장소에 적어 둔 그 순간의
   * 라벨이다). 임베드 위젯은 호스트가 페이지를 옮길 때마다 iframe 이 다시 뜨므로 이 카드는
   * 30분 동안 몇 번이고 되살아나는데, 그 사이 운영자는 상담 중·완료·취소로 옮긴다. 그래서
   * 종전 카드는 이미 완료된 접수를 「접수」라 적고 「남겨주신 연락처로 상담원이 확인 후
   * 연락드립니다」라고 약속했다 — 완료·취소 시 연락처는 그 자리에서 파기되므로 그 약속을 지킬
   * 길은 이미 없고, 고객은 오지 않을 전화를 기다린다(§13 「하지 못하는 일을 할 수 있다고
   * 말하지 않는다」). 46차까지 이 자리를 「다음 회차」로 적어 둔 까닭은 되묻는 창구가
   * **접수번호만으로 열려 있었기** 때문이다 — 그 문은 49차에 세션으로 잠겼다(DS 49-1).
   *
   * 되묻는 것은 **한 번**이다(주기적으로 다시 묻지 않는다): 사내망처럼 여러 사람이 한 IP 를
   * 쓰는 곳에서는 조회 제한(30회/분)이 공유되므로, 페이지를 옮길 때마다 한 번이 상한이다.
   * 답하지 못하면(제한·404·끊김) **모른다고 적는다** — 접수 저장소는 인스턴스 메모리라
   * 404 가 「그 접수가 없다」의 증거가 되지 못한다(다른 인스턴스가 받았을 수 있다).
   */
  const staleTicketId = handoff?.ticket?.stale === true ? handoff.ticket.id : '';
  useEffect(() => {
    if (!staleTicketId || !sessionId) return;
    let alive = true;
    const gen = genRef.current;
    /** 이 카드가 아직 그 접수를 그리고 있을 때만 고친다(그 사이 새 접수를 만들었을 수 있다). */
    const patch = (next: Partial<NonNullable<HandoffState['ticket']>>) => {
      if (!alive || gen !== genRef.current) return;
      setHandoff((h) =>
        h?.ticket && h.ticket.id === staleTicketId && h.ticket.stale
          ? { ...h, ticket: { ...h.ticket, ...next } }
          : h,
      );
    };
    (async () => {
      try {
        const { r, data } = await getJson(
          `/api/escalation?id=${encodeURIComponent(staleTicketId)}&sessionId=${encodeURIComponent(sessionId)}`,
          POST_TIMEOUT_MS,
        );
        if (r.ok && data?.ok && data?.ticket?.id === staleTicketId) {
          patch({
            status: typeof data.ticket.status === 'string' ? data.ticket.status : undefined,
            statusLabel: typeof data.ticket.statusLabel === 'string' ? data.ticket.statusLabel : '',
            // 서버가 말해 주지 않으면 **없다고 본다** — 있다고 보면 지킬 수 없는 약속이 남는다.
            contactOnFile: data.ticket.contactOnFile === true,
            stale: false,
          });
          return;
        }
        patch({ unchecked: true });
      } catch {
        patch({ unchecked: true });
      }
    })();
    return () => { alive = false; };
  }, [staleTicketId, sessionId]);

  // 적던 말도 글자마다 보관한다(DS 27-1). 대화 본문과 열쇠가 달라 말풍선을 다시 쓰지 않는다.
  // 복원 전(서버 렌더 직후)에는 쓰지 않는다 — 빈 칸으로 덮어써 되살릴 글을 지워 버리면 안 된다.
  useEffect(() => {
    if (!mounted) return;
    saveDraft(threadId, input);
  }, [mounted, threadId, input]);

  // 전체화면 전환 판단.
  // - 일반 페이지: 실제 뷰포트 폭으로 판단한다.
  // - 임베드(iframe): iframe 폭은 위젯 크기라 뷰포트가 아니다 → 호스트(embed.js)가 알려준 폭을 쓴다.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (embedded) {
      const onHost = (ev: MessageEvent) => {
        // 이 값 하나가 전체화면 전환을 결정한다 — 화면을 통째로 덮는 상태다.
        // `d.source` 는 보내는 쪽이 스스로 적는 이름이라 누구나 흉내 낼 수 있으므로,
        // **보낸 창이 우리를 띄운 부모인지**를 먼저 본다(위조할 수 없는 검사).
        // 호스트 출처는 고객사마다 달라 위젯이 미리 알 수 없다 — 창 검사가 여기서는 유일한 경계다.
        if (ev.source !== window.parent) return;
        const d = ev.data as { source?: string; type?: string; width?: number } | null;
        if (!d || d.source !== 'gowon-chat-host' || d.type !== 'viewport') return;
        if (typeof d.width === 'number') setMobile(d.width <= MOBILE_MAX);
      };
      window.addEventListener('message', onHost);
      return () => window.removeEventListener('message', onHost);
    }
    const mq = window.matchMedia(`(max-width: ${MOBILE_MAX}px)`);
    const sync = () => setMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [embedded]);

  // 이벤트가 보는 값(위 ref 2개)을 최신으로 맞춘다.
  useEffect(() => { openRef.current = open; msgsRef.current = msgs; }, [open, msgs]);

  // 접혀 있는 동안 늘어난 것을 센다. 열려 있는 동안은 **보이는 즉시** 읽은 것이다.
  const stage = handoff?.stage;
  useEffect(() => {
    if (!open) {
      setUnread(unreadCount(msgs.length, readLenRef.current, handoffChanged(stage, seenStageRef.current) ? 1 : 0));
      return;
    }
    readLenRef.current = msgs.length;
    seenStageRef.current = stage;
    setUnread(0);
  }, [open, msgs, stage]);

  /**
   * 상담창을 펼치는 문 하나 — 런처·호스트 화면의 「상담창 열기」가 모두 여기로 들어온다.
   * 「여기부터 읽지 않은 답변」 경계를 **펼치는 그 렌더에서 함께** 정한다(한 렌더 뒤에 정하면
   * 대화 맨 위가 한 번 비쳤다가 자리를 옮긴다). 이미 열려 있으면 입력칸으로 초점만 옮긴다.
   */
  const openPanel = useCallback(() => {
    if (openRef.current) { setTimeout(() => inputRef.current?.focus(), 0); return; }
    const first = msgsRef.current[readLenRef.current];
    setNewFromKey(first ? first.key : null);
    jumpRef.current = !!first;
    setOpen(true);
  }, []);

  // 새 말풍선으로 따라 내려간다. 모션 최소화 설정에서는 미끄러지지 않고 곧장 옮긴다(DS 8-3) —
  // 대화는 말할 때마다 움직이므로 제품에서 가장 잦은 모션이다.
  // 접어 둔 사이에 답이 온 경우에는 **맨 아래가 아니라** 안 읽은 자리로 간다(DS 28-3):
  // 긴 답변을 끝부터 보여 주면 고객은 답의 시작을 찾아 거슬러 올라가야 한다.
  useEffect(() => {
    if (jumpRef.current) {
      // 구분선은 바로 다음 렌더에 그려진다 — 그려지기 전에는 아무 데도 가지 않고 기다린다.
      if (!newFromRef.current) return;
      jumpRef.current = false;
      newFromRef.current.scrollIntoView({ behavior: 'auto', block: 'start' });
      return;
    }
    endRef.current?.scrollIntoView({ behavior: scrollBehavior() });
  }, [msgs, busy, open, newFromKey]);
  // 대화 목록이 넘치면 목록 자체가 초점을 받아야 한다 — 키보드로 거슬러 올라갈 수 있게(DS 26-2).
  const [logRef, logScrolls] = useScrollableY<HTMLDivElement>(`${msgs.length}:${open}`);

  // 연결 상태 — 끊긴 채로 보내면 요청은 무조건 실패한다. 보내기 전에 알린다.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  // 열리면 입력창으로 초점을 옮긴다(키보드 사용자가 바로 입력할 수 있게).
  // 단, 처음부터 펼쳐진 채로 그려진 경우는 건너뛴다 — 사용자가 열지 않았는데 초점을 빼앗지 않는다
  // (모바일에서는 화면 키보드가 저절로 올라온다).
  // 처음부터 펼쳐진 채면 true 로 시작해 그 한 번만 건너뛴다. 닫았다 다시 열면 정상적으로 초점이 간다.
  const skipAutoFocus = useRef(defaultOpen);
  useEffect(() => {
    if (!open) return;
    if (skipAutoFocus.current) { skipAutoFocus.current = false; return; }
    const t = setTimeout(() => inputRef.current?.focus(), 60);
    return () => clearTimeout(t);
  }, [open]);

  // 호스트 화면의 「상담창 열기」 단추 — `data-gowon-open` 이 붙은 요소를 누르면 위젯이 열린다.
  // 위임 방식이라 호스트(랜딩)는 서버 컴포넌트 그대로 두고 속성만 붙이면 된다. 단추가 `<a href="#demo">`
  // 인 경우 기본 이동은 막지 않는다 — 스크립트가 죽어도 섹션으로는 가야 한다.
  // 이미 열려 있으면 다시 열지 않고 입력창으로 초점만 옮긴다(누른 사람이 기대하는 자리다).
  useEffect(() => {
    if (embedded || typeof document === 'undefined') return;
    const onClick = (ev: MouseEvent) => {
      const el = ev.target instanceof Element ? ev.target.closest('[data-gowon-open]') : null;
      if (!el) return;
      openPanel();
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [embedded, openPanel]);

  // 임베드 모드: 위젯이 그려졌음을 부모(embed.js)에 알린다 → 그때 iframe이 나타난다(첫 로드 깜빡임 제거).
  // 함께 **무엇으로 떴는지**(적용된 고객사 식별자)를 싣는다 — 형식이 맞아도 등록되지 않은
  // 식별자로 설치하면 상담창은 멀쩡히 뜨고 기본 구성으로 답한다. 화면만 보고는 알 수 없는
  // 그 차이를 설치한 사람에게 알리는 쪽은 호스트 문서 뿐이다(embed.js 의 `checkTenant`).
  // 공개 설정값이라 비밀이 아니고, 받는 쪽은 자기가 요청한 그 값과 견주기만 한다.
  useEffect(() => {
    if (!embedded || typeof window === 'undefined' || window.parent === window) return;
    window.parent.postMessage({ source: 'gowon-chat', type: 'ready', tenant: tenant ? tenant.id : null }, '*');
  }, [embedded, tenant]);

  // 임베드 모드: 부모(embed.js)에 iframe 크기 변경 요청.
  useEffect(() => {
    if (!embedded || typeof window === 'undefined' || window.parent === window) return;
    const size = open ? EMBED_SIZE.open : EMBED_SIZE.closed;
    window.parent.postMessage(
      { source: 'gowon-chat', type: 'resize', open, width: size.w, height: size.h, fullscreen: open && mobile },
      '*',
    );
  }, [embedded, open, mobile]);

  // 전체화면(모바일)일 때 뒤 페이지가 따라 움직이지 않게 잠근다 — 대화 목록 끝에서 스크롤을 이어가면
  // 뒤 화면이 밀려, 위젯을 닫았을 때 읽던 자리가 아니다. 닫으면 원래 값·위치를 그대로 되돌린다.
  // 임베드 모드는 호스트 문서가 따로 있어 `embed.js` 가 같은 일을 한다.
  useEffect(() => {
    if (embedded || typeof document === 'undefined') return;
    if (!(open && mobile)) return;
    try {
      return lockPageScroll(window, document);
    } catch {
      return undefined; // 잠그지 못해도 상담창 자체는 열린다
    }
  }, [embedded, open, mobile]);

  const closePanel = useCallback((reset: boolean) => {
    setOpen(false);
    if (reset) {
      // 이 대화는 여기서 끝난다 — 보내 둔 요청의 답이 아래 새 대화에 끼어들지 못하게 세대를 올린다.
      genRef.current += 1;
      setMsgs([{ key: nextKey(), role: 'bot', text: greeting, at: Date.now() }]);
      setRated({});
      setHandoff(null);
      setInput('');
      // 기다리던 답은 버려지므로 기다림 표시도 함께 내린다(묻지 않았는데 점이 뛰면 안 된다).
      setBusy(false);
      // 사용자가 명시적으로 지운 대화다 — 저장분도 지우고, 서버 문맥으로도 이어지지 않게 새 세션으로 간다.
      clearThread(threadId);
      setSessionId(newSessionId());
      setResumed(false);
      // 지운 대화에는 읽지 않은 것도 없다 — 읽은 지점·접수 단계·구분선을 인사말 하나로 되돌린다.
      // (옮기지 않으면 다음에 펼칠 때 사라진 말풍선을 가리키는 경계가 남는다 — DS 28-1·28-3)
      readLenRef.current = 1;
      seenStageRef.current = undefined;
      setNewFromKey(null);
      jumpRef.current = false;
    }
    setTimeout(() => launcherRef.current?.focus(), 0);
  }, [greeting, threadId]);

  // ESC로 닫고, Tab은 위젯 안에서 순환시킨다(뒤 페이지로 초점이 새지 않게).
  function onPanelKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      // 조합 중의 Esc 는 「방금 치던 음절을 지워라」다 — 「상담창을 닫아라」가 아니다(DS 41-1).
      if (composingKey(e)) return;
      e.stopPropagation();
      closePanel(false);
      return;
    }
    if (e.key !== 'Tab') return;
    // 초점을 가두는 것은 **모달일 때만**(전체화면 = `aria-modal`).
    // 데스크톱에서는 위젯을 열어 둔 채 페이지를 계속 읽는 것이 정상 사용인데, 여기서 가두면
    // 키보드 사용자는 위젯 밖으로 나가지 못한다. `aria-modal` 을 붙이지 않은 화면에서 초점만 가두면
    // 스크린리더에 알린 것(배경도 쓸 수 있다)과 실제 동작이 어긋난다.
    if (!(open && mobile)) return;
    const nodes = panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
    if (!nodes || nodes.length === 0) return;
    const list = Array.from(nodes);
    const first = list[0];
    const last = list[list.length - 1];
    if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    } else if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    }
  }

  // ── 상담원 답장 ──
  // 접수번호가 있는 동안 5초마다 새 답장을 확인한다. 상담원이 들어온 뒤의 말은 챗봇이 아니라 상담원에게 간다.
  const liveTicketId = handoff?.ticket?.id ?? [...msgs].reverse().find((m) => m.ticketId)?.ticketId ?? '';
  /** 지금 상담원과 이어져 있는 접수번호. 비어 있으면 챗봇이 답한다. */
  const [liveId, setLiveId] = useState('');
  const liveRef = useRef('');
  const endedRef = useRef('');
  useEffect(() => {
    if (!mounted || !open || !sessionId || !liveTicketId || endedRef.current === liveTicketId) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const gen = genRef.current;
    const tick = async () => {
      let again = true;
      try {
        const { r, data } = await getJson(
          `/api/escalation?id=${encodeURIComponent(liveTicketId)}&sessionId=${encodeURIComponent(sessionId)}&messages=1`,
          POST_TIMEOUT_MS,
        );
        if (!alive || gen !== genRef.current) return;
        if (r.ok && data?.ok && data.ticket) {
          const list: { id: string; from: string; text: string; at: string }[] = Array.isArray(data.messages) ? data.messages : [];
          const replies = list.filter((m) => m.from === 'agent');
          if (replies.length) {
            setMsgs((cur) => {
              const have = new Set(cur.map((m) => m.agentId).filter(Boolean));
              const add = replies.filter((m) => !have.has(m.id));
              if (!add.length) return cur;
              return [...cur, ...add.map((m) => ({ key: nextKey(), role: 'bot' as const, text: m.text, at: Date.parse(m.at) || Date.now(), agentId: m.id }))];
            });
          }
          const closed = ticketClosed(data.ticket.status);
          const joined = !closed && (data.ticket.status === 'in_progress' || replies.length > 0);
          if (closed) {
            endedRef.current = liveTicketId;
            again = false;
            if (liveRef.current === liveTicketId) pushBot({ text: '상담이 끝났습니다. 이어서 말씀하시면 AI가 안내합니다.' });
          }
          liveRef.current = joined ? liveTicketId : '';
          setLiveId(liveRef.current);
        } else if (r.status === 404) {
          again = false;
          liveRef.current = '';
          setLiveId('');
        }
      } catch {
        /* 한 번 놓쳐도 다음 확인에서 받는다 */
      }
      if (alive && again) timer = setTimeout(tick, 5000);
    };
    tick();
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [mounted, open, sessionId, liveTicketId]);
  const agentOn = Boolean(liveId) && liveId === liveTicketId;

  /** 상담 중의 말을 상담원에게 보낸다. 그 사이 상담이 끝났으면 false. */
  async function sendToAgent(text: string, sendKey: string): Promise<boolean> {
    try {
      const { r, data } = await postJson('/api/escalation', { action: 'message', id: liveId, sessionId, text, key: sendKey }, POST_TIMEOUT_MS);
      if (r.status === 409 || r.status === 404) { liveRef.current = ''; setLiveId(''); return false; }
      if (!r.ok || data?.ok === false) pushBot({ text: errorText(data, r), failed: text, failedId: sendKey });
    } catch {
      pushBot({ text: '연결이 원활하지 않아 메시지를 보내지 못했습니다. 잠시 후 다시 보내 주세요.', failed: text, failedId: sendKey });
    }
    return true;
  }

  function pushBot(patch: Omit<Msg, 'key' | 'role' | 'at'>) {
    setMsgs((m) => [...m, { key: nextKey(), role: 'bot', at: Date.now(), ...patch }]);
  }

  /**
   * 메시지 전송(입력창·빠른 답장 칩·「다시 보내기」 공용).
   * @param retryOf 다시 보내기인 경우 지울 안내 말풍선의 key — 사용자 말풍선은 이미 위에 있으므로 다시 그리지 않는다.
   * @param retryId 다시 보내기인 경우 **앞서 쓴 열쇠**(DS 72-1) — 같은 열쇠로 보내면 서버가
   *   이미 만들어 둔 답을 그대로 돌려준다(같은 말이 두 번 처리되지 않는다).
   */
  async function sendText(raw: string, retryOf?: number, retryId?: string) {
    // 서버가 터는 자와 같다 (DS 63-1) — `trim()` 만 보면 보이지 않는 글자뿐인 말이 빈 말풍선으로 올라갔다.
    const text = cleanText(raw);
    if (!text || busy) return;
    if (text.length > MAX_INPUT_LEN) return;
    // 다시 말을 거는 사람에게 「여기부터 읽지 않은 답변」은 이미 지난 경계다(DS 28-3).
    setNewFromKey(null);
    if (retryOf !== undefined) {
      setMsgs((m) => m.filter((x) => x.key !== retryOf));
    } else {
      setInput('');
      setMsgs((m) => [...m, { key: nextKey(), role: 'user', text, at: Date.now() }]);
    }
    // 이 전송의 열쇠 — 다시 보내기면 **앞서 쓴 것을 그대로** 쓴다 (DS 72-1).
    const msgId = retryId || newMsgId();
    // 연결이 끊긴 상태: 요청을 보내 봐야 실패한다 — 원인을 밝히고 바로 다시 보낼 수단을 준다.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      pushBot({ text: '인터넷 연결이 끊겨 메시지를 보내지 못했습니다. 연결이 돌아오면 다시 보내 주세요.', failed: text, failedId: msgId });
      return;
    }
    if (agentOn) {
      setBusy(true);
      const sent = await sendToAgent(text, msgId);
      setBusy(false);
      if (sent) return;
    }
    // ── 한동안 비워 둔 대화 (DS 24-3) ──
    // 화면은 자리를 비우기 전의 사진이다 — 「예약 접수 · 성함을 알려주세요」 카드가 그대로 떠
    // 있는데 서버는 이미 그 폼을 잊었다. 그대로 보내면 「홍길동」이 폼의 답이 아니라 **새 질문**
    // 으로 처리돼 엉뚱한 안내가 돌아오고, 고객은 자기가 뭘 잘못 적었는지 모른 채 같은 말을
    // 되풀이한다. 답이 오기 전에 먼저 사실을 밝히고, 누를 수 없게 된 카드를 거둔다.
    if (threadExpired(lastTurnAt(msgs), Date.now())) {
      setMsgs((m) => m.map((x) => (x.form || x.suggestions ? { ...x, form: undefined, suggestions: undefined } : x)));
      pushBot({ text: '한동안 대화가 없어 앞서 주고받은 내용은 보관하지 않았습니다. 방금 입력하신 내용부터 이어서 안내합니다.' });
    }
    // 이 요청이 속한 대화 세대. 답이 오는 사이에 「닫고 처음으로」를 누르면 달라진다.
    const gen = genRef.current;
    setBusy(true);
    try {
      // 기한 안에 끝낸다 — 답이 끝내 오지 않으면 끊고 아래 실패 안내로 보낸다(기다림이 무한이 되지 않게).
      const { r, data } = await postJson(
        '/api/chat',
        { message: text, sessionId, msgId, ...(tenant ? { tenant: tenant.id } : {}) },
        CHAT_TIMEOUT_MS,
      );
      // 지워진 대화의 답이다 — 화면에 싣지 않는다(아래 실패 안내도 같다).
      if (gen !== genRef.current) return;
      if (!r.ok || data?.ok === false || typeof data?.reply !== 'string') {
        pushBot({ text: errorText(data, r), failed: text, failedId: msgId });
        return;
      }
      pushBot({
        text: data.reply,
        escalate: data.escalate,
        suggestions: Array.isArray(data.suggestions) ? data.suggestions : undefined,
        ticketId: typeof data.ticketId === 'string' ? data.ticketId : undefined,
        citation: isCitation(data.citation) ? data.citation : undefined,
        queue: isQueue(data.queue) ? data.queue : undefined,
        form: isForm(data.form) ? data.form : undefined,
        cta: isCTA(data.cta) ? data.cta : undefined,
        kakao: isCTA(data.kakao) ? { label: data.kakao.label, url: data.kakao.url } : undefined,
      });
    } catch (e) {
      if (gen !== genRef.current) return;
      pushBot({
        text: isTimeout(e)
          // 기다린 사람에게는 「무엇을 기다렸는지」를 말해야 한다 — 연결이 느린 것과 답이 안 온 것은 다르다.
          ? '답변이 오지 않아 기다리기를 멈췄습니다. 다시 보내 보시겠어요?'
          : '연결이 원활하지 않아 메시지를 보내지 못했습니다. 잠시 후 다시 보내 주세요.',
        failed: text,
        // 기한이 지난 요청은 **서버에 닿아 있을 수 있다** — 다시 보낼 때 같은 열쇠를 써서
        // 두 번 처리되지 않게 한다(그 답이 이미 만들어져 있으면 그것을 그대로 받는다 · DS 72-1).
        failedId: msgId,
      });
    } finally {
      // 새 대화가 이미 시작됐다면 그 대화의 기다림 표시를 꺼서는 안 된다
      // (지운 뒤 곧바로 물어본 질문의 점 3개가 사라지고, 중복 전송까지 열린다).
      if (gen === genRef.current) setBusy(false);
    }
  }

  const tooLong = input.length > MAX_INPUT_LEN;
  function send() { if (!tooLong) sendText(input); }

  /**
   * 답변 평가(👍/👎) — 평가값과 근거 라벨만 보낸다(대화 본문은 보내지 않는다).
   * 실패해도 **누른 값은 지우지 않는다**(DS 33-1) — 그 자리의 「다시 시도」가 다시 보낼 값이고,
   * 👎 를 누른 사람에게 줄 다음 길(상담원 연결)도 그 값으로 갈린다.
   */
  async function rate(m: Msg, verdict: 'up' | 'down') {
    setRated((s) => ({ ...s, [m.key]: { verdict } }));
    try {
      const { r } = await postJson(
        '/api/feedback',
        // **어느 자료에 대한 평가인가**를 id 로 함께 보낸다 (DS 43-2) — 라벨(`source`)은 운영자가
        // 대표 질문·문서명을 고치면 바뀌고, 문서 하나에서 만든 항목들은 그 라벨을 공유한다.
        // 라벨도 계속 보낸다: 지워진 자료의 평가가 목록에서 이름 없는 줄이 되지 않게(옛 기록과 같은 자리).
        { sessionId, verdict, citation: m.citation?.source || '', kbId: m.citation?.kbId || '' },
        POST_TIMEOUT_MS,
      );
      if (!r.ok) setRated((s) => ({ ...s, [m.key]: { verdict, failed: true } }));
    } catch {
      setRated((s) => ({ ...s, [m.key]: { verdict, failed: true } }));
    }
  }

  // ── 상담원 전환 ──
  // 버튼을 누르면 바로 접수하지 않고 연락처 입력 카드를 연다(회신 수단이 있어야 상담이 이어진다).
  /**
   * 카드를 열면 **버튼은 사라진다**(`handoff.key === m.key` 가 되면 다른 가지를 그린다) —
   * 누른 손가락은 괜찮지만 키보드는 초점을 잃고 대화창 밖으로 떨어진다(DS 8-1 과 같은 종류).
   * 그래서 여는 쪽이 카드의 첫 칸으로 초점을 옮긴다.
   */
  function openHandoff(key: number) {
    setHandoff({ key, stage: 'form', contact: '', error: '' });
    setTimeout(() => contactRef.current?.focus(), 0);
  }

  /**
   * 이미 접수한 건에 연락처만 더한다 (DS 34-3).
   * 「연락처 없이 접수」를 누른 사람에게는 마음을 바꿀 길이 하나도 없었다 — 접수 완료 카드에는
   * 버튼이 없고, 그 카드가 떠 있는 동안 다른 답변의 「상담원 연결하기」도 안내 문구로 바뀐다.
   * 대화창에 전화번호를 적어도 그것은 연락처가 아니라 **새 질문**으로 처리된다(서버가 연락처를
   * 받는 자리는 서버가 먼저 물었을 때뿐이다 — `lib/chat.ts` 의 `awaitingContact`).
   * 접수번호는 그대로 들고 간다 — 적는 동안에도 어느 접수에 더하는지 보여야 한다.
   */
  function addContact() {
    if (!handoff) return;
    setHandoff({ ...handoff, stage: 'form', contact: '', error: '', skipped: false, addingContact: true });
    setTimeout(() => contactRef.current?.focus(), 0);
  }

  // 접수 요청. 연락처는 비워도 접수되지만(`skipContact`), 그때는 대화창으로만 안내가 돌아간다.
  async function submitHandoff(contact: string, skipContact = false) {
    if (!handoff || handoff.stage === 'sending') return;
    const trimmed = contact.trim();
    // 버튼을 잠그는 대신(초점이 떨어진다) 여기서 막고, 무엇이 틀렸는지 칸 아래에 밝힌다.
    if (!skipContact) {
      const why = contactError(trimmed);
      if (why) {
        setHandoff({ ...handoff, contact, stage: 'form', error: why, skipped: false });
        setTimeout(() => contactRef.current?.focus(), 0);
        return;
      }
    }
    const gen = genRef.current;
    // 연락처를 남기지 않기로 한 선택을 들고 간다 — 실패한 뒤의 「다시 시도」가 그 선택을 잊으면
    // 「연락 받으실 곳을 입력해 주세요」로 거절하며, 이미 누른 버튼을 다시 누르라고 한다(DS 33-3).
    setHandoff({ ...handoff, contact, stage: 'sending', error: '', skipped: skipContact });
    try {
      const { r, data: d } = await postJson(
        '/api/escalation',
        {
          sessionId,
          reason: 'user_request',
          // 되살린 대화에서도 비지 않는다 — 화면에 남아 있는 마지막 고객 말을 그대로 싣는다.
          message: lastUserText(msgs),
          ...(trimmed ? { contact: trimmed } : {}),
        },
        POST_TIMEOUT_MS,
      );
      // 접수하는 사이에 대화를 지웠다면 그 접수 카드는 이미 사라진 말풍선에 붙어 있다.
      if (gen !== genRef.current) return;
      if (r.ok && d?.ok && d?.ticket?.id) {
        setHandoff({
          key: handoff.key,
          stage: 'done',
          contact,
          error: '',
          addingContact: handoff.addingContact,
          ticket: {
            id: String(d.ticket.id),
            statusLabel: typeof d.ticket.statusLabel === 'string' ? d.ticket.statusLabel : '',
            created: d.created !== false,
            // **서버가 말하는 것이 먼저다**(DS 34-2) — 세션당 열린 접수는 재사용되므로, 앞서 다른
            // 길로 남긴 연락처가 서버에 있을 수 있다. 그 사실을 모르면 「연락처를 남기지 않으셔서
            // 이 대화창으로 안내드립니다」라고 거짓을 말한다. 서버가 말해 주지 않는 경우에만
            // 방금 보낸 것으로 판단한다(이전 계약과 같은 동작).
            contactOnFile: d.ticket.contactOnFile === true ? true : Boolean(trimmed),
          },
          queue: isQueue(d.queue) ? d.queue : undefined,
        });
        return;
      }
      // `handoff` 는 보내기 **전**의 값이다 — 선택(`skipped`)을 다시 적지 않으면 실패한 자리에서 사라진다.
      setHandoff({ ...handoff, contact, stage: 'error', error: errorText(d, r), skipped: skipContact });
    } catch (e) {
      if (gen !== genRef.current) return;
      setHandoff({
        ...handoff,
        contact,
        stage: 'error',
        skipped: skipContact,
        // 접수는 「되었는지 몰라서 또 누르는」 자리다 — 기한이 지나 끊었다는 사실을 밝히고 다시 시도하게 한다.
        error: isTimeout(e)
          ? '접수 결과가 오지 않아 기다리기를 멈췄습니다. 다시 시도해 주세요.'
          : '연결이 원활하지 않습니다. 잠시 후 다시 시도하세요.',
      });
    }
  }

  const fullscreen = open && mobile;
  const starters = (tenant ? (tenant.starters ?? []) : (fallbackStarters ?? [])).slice(0, 4);
  const showStarters = starters.length > 0 && msgs.length === 1 && !busy;
  const title = tenant?.headerTitle || 'GOWON Chat';
  const avatarChar = tenant?.badge || 'G';
  const lastKey = msgs[msgs.length - 1]?.key;

  /**
   * 이미 받아 둔 접수번호 (DS 35-2). 카드가 **어느 단계에 있든 접수는 이미 됐다** —
   * 종전에는 `stage === 'done'` 으로 갈라, 연락처를 더하는 동안(DS 34-3) 다른 답변의
   * 「상담원 연결하기」가 되살아났다. 그 버튼은 `openHandoff` 로 카드를 새로 열어 **접수번호를
   * 들고 있던 상태를 지운다** — 화면에서도, 저장소에서도(DS 35-1) 번호가 사라지고 그 자리에
   * 처음 보는 접수 폼이 뜬다. 접수번호는 고객이 그대로 읽고 상담원에게 말하는 유일한 값이다.
   *
   * 다만 **끝난 접수는 들고 있는 접수가 아니다** (DS 50-1). 완료·취소로 확인된 접수가 이 자리에
   * 남아 있으면 다른 답변마다 「접수번호 …로 상담원 연결이 접수돼 있어요」가 뜨고 — 사실이
   * 아니다 — 그 대화에서 상담원을 다시 부를 길이 **하나도 없다**(버튼이 그 문구로 바뀐다).
   * 아직 확인하지 못한 접수(`stale`)는 그대로 들고 있는 것으로 본다: 모르는 동안 중복 접수를
   * 권하지 않는 쪽이 맞다.
   */
  const filedTicket = handoff?.ticket && !ticketClosed(handoff.ticket.status) ? handoff.ticket : null;
  /**
   * 접수번호를 아직 받지 못한 채 보내는 중 — 이때 다른 답변에서 또 누르면 보내 둔 요청의 답이
   * **먼저 누른 말풍선**으로 돌아가(`submitHandoff` 가 들고 있는 열쇠다) 방금 적던 카드를 덮는다.
   */
  const filing = handoff?.stage === 'sending' && !handoff.ticket;

  const wrapStyle: CSSProperties = fullscreen
    ? { position: 'fixed', inset: 0, zIndex: 50, fontFamily: 'var(--font)', ...brandVars(tenant?.brandColor) }
    : { position: 'fixed', right: 22, bottom: 22, zIndex: 50, fontFamily: 'var(--font)', ...brandVars(tenant?.brandColor) };

  const panelStyle: CSSProperties = fullscreen
    ? { width: '100%', height: '100%', background: 'var(--surface)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }
    : {
        width: 380, height: 600, maxWidth: 'calc(100vw - 24px)', maxHeight: 'calc(100vh - 24px)',
        background: 'var(--surface)', border: '1px solid var(--line)',
        borderRadius: 'var(--r-lg)', boxShadow: 'var(--shadow-pop)', display: 'flex',
        flexDirection: 'column', overflow: 'hidden', marginBottom: 12,
      };

  /* `gw-root` 는 **종이에서 걷어낼 손잡이**다 — 임베드된 상담창은 iframe 이라 호스트 쪽
   * 인쇄 규칙(DS 59-1)이 프레임을 통째로 감추는데, 우리 공개 화면(랜딩·약관)의 상담창은
   * 같은 문서에 있어 그 규칙이 닿지 않았다(떠 있는 런처가 본문 위에 도장처럼 찍혔다). */
  return (
    <div className="gw-root" style={wrapStyle}>
      {open && (
        <div
          ref={panelRef}
          className="gw-panel"
          role="dialog"
          aria-modal={fullscreen ? true : undefined}
          aria-label={`${title} 대화창`}
          onKeyDown={onPanelKeyDown}
          style={panelStyle}
        >
          {/* ── 헤더: 아바타 · 이름 · AI 고지 배지 · 최소화/닫기 ── */}
          <header style={{ background: 'var(--brand)', color: '#fff', padding: '13px 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              aria-hidden="true"
              style={{
                width: 36, height: 36, borderRadius: '50%', background: 'rgba(255,255,255,.18)',
                border: '1px solid rgba(255,255,255,.28)', display: 'flex', alignItems: 'center',
                justifyContent: 'center', fontWeight: 800, fontSize: 15, flexShrink: 0,
              }}
            >
              {avatarChar}
            </span>
            <div style={{ lineHeight: 1.25, minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 800, fontSize: 16, letterSpacing: '-.01em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 3 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700, background: 'rgba(255,255,255,.2)', borderRadius: 999, padding: '2px 7px', flexShrink: 0 }}>
                  <span aria-hidden="true" style={{ width: 5, height: 5, borderRadius: '50%', background: '#fff', display: 'inline-block' }} />
                  {agentOn ? '상담원 연결됨' : 'AI가 응대합니다'}
                </span>
                <span style={{ fontSize: 12, opacity: .92, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{agentOn ? '상담 담당이 답합니다' : tenant?.headerNote || '등록 자료 기반 안내'}</span>
              </div>
            </div>
            <button onClick={() => closePanel(false)} aria-label="대화 최소화 (대화 내용 유지)" title="최소화" style={headerBtn}><WIcon name="minimize" /></button>
            <button onClick={() => closePanel(true)} aria-label="대화 닫고 처음으로" title="닫기" style={headerBtn}><WIcon name="close" /></button>
          </header>

          {/* ── 대화 목록 ── */}
          <div
            ref={logRef}
            className="gw-log"
            role="log"
            aria-live="polite"
            aria-relevant="additions text"
            aria-label="대화 내용"
            // 넘치는 동안에는 목록 자체가 초점을 받는다 — 말풍선에는 초점 받을 것이 없어
            // 키보드만 쓰는 고객은 대화를 거슬러 올라갈 수 없었다(DS 26-2).
            {...(logScrolls ? { tabIndex: 0 } : {})}
            // overscrollBehavior: 목록 끝에서 스크롤이 뒤 페이지로 넘어가지 않게 한다.
            style={{ flex: 1, overflowY: 'auto', overscrollBehavior: 'contain', padding: '16px 14px', background: 'var(--bg)', display: 'flex', flexDirection: 'column', gap: 12 }}
          >
            {/* 이어가기 표시 — 지난 말풍선이 왜 남아 있는지 밝힌다(설명 없이 대화가 이어져 있으면 혼란스럽다). */}
            {resumed && (
              <p style={{ textAlign: 'center', fontSize: 10.5, fontWeight: 600, color: 'var(--mut)', margin: 0 }}>
                이전 대화를 이어서 보고 있습니다
              </p>
            )}
            {msgs.map((m) => {
              const mine = m.role === 'user';
              // 이 답변에 누른 평가(없으면 undefined). 되살린 대화에서도 이미 누른 것이 들어 있다(DS 33-2).
              const vote = rated[m.key];
              // 접어 둔 사이에 온 답의 시작 — 다시 열면 이 자리가 화면 위에 온다(DS 28-3).
              // `role="separator"` 는 **내용에서 이름을 만들지 않는다**(ARIA) — 눈으로 보는 글과
              // 같은 말을 이름으로 함께 적어야 스크린리더도 「여기부터」를 듣는다.
              const divider = m.key === newFromKey ? (
                <p ref={newFromRef} className="gw-newline" role="separator" aria-label="여기부터 읽지 않은 답변">여기부터 읽지 않은 답변</p>
              ) : null;
              // 전송 실패 안내는 답변이 아니다 — 아바타 없이 경고 톤 카드로 그리고 곧바로 다시 보낼 수 있게 한다.
              if (m.failed !== undefined) {
                const failedText = m.failed;
                // 앞서 쓴 열쇠를 그대로 들고 다시 보낸다 (DS 72-1).
                const failedId = m.failedId;
                return (
                  <Fragment key={m.key}>
                  {divider}
                  <div
                    className="gw-rise"
                    role="alert"
                    style={{
                      background: 'var(--danger-50)', border: '1px solid var(--danger)', borderRadius: 12,
                      padding: '11px 13px', display: 'flex', gap: 9, alignItems: 'flex-start',
                    }}
                  >
                    <span style={{ color: 'var(--danger)', display: 'flex', marginTop: 1 }}><WIcon name="alert" size={15} /></span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 12.5, lineHeight: 1.55, color: 'var(--ink)' }}>{m.text}</div>
                      <button
                        onClick={() => sendText(failedText, m.key, failedId)}
                        aria-disabled={busy || undefined}
                        // 복구 동작이라 보조 칩(30px)보다 큰 손가락 목표를 준다(375px 기준).
                        style={chip(busy, { marginTop: 8, minHeight: 34, padding: '7px 12px', display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--danger)', borderColor: 'var(--danger)' })}
                      >
                        <WIcon name="retry" size={13} /> 다시 보내기
                      </button>
                    </div>
                  </div>
                  </Fragment>
                );
              }
              return (
                <Fragment key={m.key}>
                {divider}
                <div className="gw-rise" style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexDirection: mine ? 'row-reverse' : 'row' }}>
                  {!mine && (
                    <span
                      aria-hidden="true"
                      style={{
                        width: 26, height: 26, borderRadius: '50%', background: 'var(--brand)', color: '#fff',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11.5,
                        fontWeight: 800, flexShrink: 0, marginBottom: 18,
                      }}
                    >
                      {avatarChar}
                    </span>
                  )}
                  <div style={{ maxWidth: mine ? '82%' : '88%', minWidth: 0 }}>
                    {m.agentId && (
                      <div style={{ fontSize: 12, fontWeight: 600, color: '#C2410C', marginBottom: 4 }}>상담 담당 (상담원)</div>
                    )}
                    <div
                      style={{
                        background: mine ? 'var(--brand)' : m.agentId ? '#FFF3EC' : 'var(--surface)',
                        color: mine ? '#fff' : 'var(--ink)',
                        border: mine ? '1px solid transparent' : m.agentId ? '1.5px solid #FF8A57' : '1px solid var(--line)',
                        boxShadow: mine ? 'none' : 'var(--shadow-card)',
                        borderRadius: 14,
                        borderBottomRightRadius: mine ? 4 : 14,
                        borderBottomLeftRadius: mine ? 14 : 4,
                        padding: '10px 14px',
                        fontSize: 15,
                        lineHeight: 1.65,
                        whiteSpace: 'pre-wrap',
                        // 고객이 긴 URL·주문번호처럼 끊을 수 없는 문자열을 치면(links, tracking id)
                        // body 의 word-break:keep-all(한글 어절 보존)만으로는 줄바꿈이 안 돼
                        // 말풍선이 대화창 밖으로 밀려난다 — 관리 콘솔의 응답 테스트 미리보기
                        // (.ac-pv-user/.ac-pv-bot)는 이미 이 값을 가지고 있었는데 정작 실제
                        // 위젯 말풍선에는 닿지 않았다(라이브 375px 실측: 긴 URL 한 줄에
                        // scrollWidth 1211px vs clientWidth 255px — 대화 영역이 가로로 밀림).
                        wordBreak: 'break-word',
                      }}
                    >
                      {m.text}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--mut)', marginTop: 4, textAlign: mine ? 'right' : 'left' }}>
                      {mounted && m.at ? clock(m.at) : ''}
                    </div>

                    {m.form && (
                      <div
                        role="status"
                        aria-live="polite"
                        aria-label={`${m.form.title} 진행 상황: 총 ${m.form.total}단계 중 ${m.form.step}단계, 현재 입력 항목 ${m.form.label}`}
                        style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, padding: '9px 11px' }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 11.5, fontWeight: 700, color: 'var(--brand-600)' }}>
                          <span>{m.form.title}</span>
                          <span>{m.form.step}/{m.form.total} 단계</span>
                        </div>
                        <div aria-hidden="true" style={{ marginTop: 6, height: 4, borderRadius: 999, background: 'var(--brand-50)', overflow: 'hidden' }}>
                          <div style={{ width: `${Math.round((m.form.step / m.form.total) * 100)}%`, height: '100%', background: 'var(--brand)' }} />
                        </div>
                        {m.key === lastKey && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                            {m.form.step > 1 && (
                              <button onClick={() => sendText('이전')} aria-disabled={busy || undefined} aria-label="이전 항목으로 돌아가기" style={chip(busy)}>이전</button>
                            )}
                            {m.form.canSkip && (
                              <button onClick={() => sendText('건너뛰기')} aria-disabled={busy || undefined} aria-label="이 항목 건너뛰기" style={chip(busy)}>건너뛰기</button>
                            )}
                            <button onClick={() => sendText('취소')} aria-disabled={busy || undefined} aria-label={`${m.form.title} 중단하기`} style={chip(busy)}>취소</button>
                          </div>
                        )}
                      </div>
                    )}

                    {m.queue && (
                      <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--brand-600)', background: 'var(--brand-50)', borderRadius: 10, padding: '7px 11px', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <WIcon name="clock" size={13} />
                        <span>상담 접수 대기 중, 접수 순번 {m.queue.position}번 (대기 {m.queue.waiting}건)</span>
                      </div>
                    )}

                    {m.citation && (
                      <div style={{ marginTop: 6, fontSize: 13, lineHeight: 1.6, color: 'var(--sub)', background: 'var(--brand-50)', borderLeft: '3px solid var(--brand)', borderRadius: 8, padding: '9px 11px' }}>
                        <div style={{ fontWeight: 700, color: 'var(--brand-600)', fontSize: 12 }}>근거: {m.citation.source}</div>
                        <div style={{ marginTop: 3, wordBreak: 'break-word' }}>“{m.citation.snippet}”</div>
                      </div>
                    )}

                    {m.cta && (
                      <a
                        href={m.cta.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        // 위젯은 고객사 사이트 위 iframe 안이라 새 탭이 열려도 창 테두리로는 알 수 없다.
                        // 보는 사람에게는 아래 external 표시가, 듣는 사람에게는 이름 뒤 고지가 알린다(DS 11-3).
                        aria-label={`${m.cta.label} — 새 창에서 열립니다`}
                        style={{ display: 'inline-block', marginTop: 8, fontSize: 12.5, fontWeight: 700, color: '#fff', background: 'var(--brand)', borderRadius: 10, padding: '9px 14px', textDecoration: 'none' }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          {m.cta.label}
                          <WIcon name="external" size={13} />
                        </span>
                      </a>
                    )}

                    {m.kakao && (
                      <a
                        href={m.kakao.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="kakao-channel-button"
                        aria-label={`${m.kakao.label} — 새 창에서 열립니다`}
                        style={{ display: 'inline-block', marginTop: 8, fontSize: 12.5, fontWeight: 700, color: 'var(--ink)', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 10, padding: '9px 14px', textDecoration: 'none' }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          {m.kakao.label}
                          <WIcon name="external" size={13} />
                        </span>
                      </a>
                    )}

                    {m.suggestions && m.suggestions.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                        {m.suggestions.map((s) => (
                          <button key={s.id} onClick={() => sendText(s.question)} aria-disabled={busy || undefined} style={chip(busy)}>{s.question}</button>
                        ))}
                      </div>
                    )}

                    {/* ── 상담원 전환: 버튼 → 연락처 카드 → 접수 완료 ── */}
                    {m.escalate && !m.ticketId && handoff?.key !== m.key && (
                      filedTicket ? (
                        <div style={{ marginTop: 8, fontSize: 11.5, color: 'var(--sub)' }}>
                          접수번호 {josa(filedTicket.id, '으로', '로')} 상담사 연결이 접수되었습니다.
                        </div>
                      ) : filing ? (
                        <div style={{ marginTop: 8, fontSize: 11.5, color: 'var(--sub)' }}>
                          상담사 연결을 접수하는 중입니다.
                        </div>
                      ) : (
                        <button
                          onClick={() => openHandoff(m.key)}
                          style={{ marginTop: 8, fontSize: 12.5, fontWeight: 700, color: '#fff', background: 'var(--brand)', borderRadius: 10, padding: '9px 14px' }}
                        >
                          상담사 연결하기
                        </button>
                      )
                    )}

                    {handoff?.key === m.key && (
                      <div
                        className="gw-rise"
                        role="group"
                        aria-label="상담사 연결 접수"
                        style={{
                          marginTop: 8, background: 'var(--surface)', border: '1px solid var(--line)',
                          borderLeft: '3px solid var(--brand)', borderRadius: 12, padding: '11px 12px',
                          boxShadow: 'var(--shadow-card)',
                        }}
                      >
                        {(handoff.stage === 'form' || handoff.stage === 'sending' || handoff.stage === 'error') && (
                          <>
                            {/* 이미 접수한 건에 연락처만 더하는 자리는 **새 접수가 아니다**(DS 34-3) —
                                접수번호를 함께 보여 주지 않으면 다시 접수되는 줄 알고 그만둔다. */}
                            <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--brand-600)' }}>
                              {handoff.addingContact ? '연락처 남기기' : '상담사 연결'}
                            </div>
                            <p style={{ fontSize: 12, lineHeight: 1.55, color: 'var(--sub)', marginTop: 4 }}>
                              {handoff.addingContact && handoff.ticket
                                ? `접수번호 ${handoff.ticket.id}에 연락 받으실 곳을 추가합니다. 새로 접수되지는 않습니다.`
                                : '연락 받으실 곳을 남겨 주세요. 지금까지 나눈 대화가 상담사에게 함께 전달됩니다.'}
                            </p>
                            <label htmlFor="gw-handoff-contact" style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: 'var(--ink)', margin: '9px 0 5px' }}>
                              연락처 (전화번호 또는 이메일)
                            </label>
                            <input
                              ref={contactRef}
                              id="gw-handoff-contact"
                              value={handoff.contact}
                              onChange={(e) => setHandoff({ ...handoff, contact: e.target.value, error: '' })}
                              onKeyDown={(e) => {
                                // 형식이 틀려도 Enter 를 삼키지 않는다 — 눌러야 이유를 알려줄 수 있다.
                                if (e.key === 'Enter' && !composingKey(e)) submitHandoff(handoff.contact);
                              }}
                              // 보내는 중에는 `disabled` 가 아니라 `readOnly` — 비활성이 되면 초점이 위젯 밖으로 떨어진다.
                              readOnly={handoff.stage === 'sending'}
                              // 고객 **자신의** 전화번호·이메일을 받는 칸이다 — 쓰임새를 프로그램이 알 수 있어야 하고
                              // (WCAG 1.3.5), 자동 채우기를 막을 이유가 없다. `off` 는 둘 다 어겼다.
                              // 키보드는 `email` 하나로 둔다 — 글자·숫자·`@`·`.` 가 모두 있는 유일한 자판이라
                              // 전화번호와 이메일을 **둘 다** 칠 수 있다(`tel` 로 두면 이메일을 칠 수 없다).
                              inputMode="email"
                              autoComplete={contactPurpose(handoff.contact)}
                              // iOS 는 첫 글자를 대문자로 바꾼다 — `name@…` 이 `Name@…` 이 되어 다시 지우게 된다.
                              autoCapitalize="off"
                              autoCorrect="off"
                              spellCheck={false}
                              aria-invalid={handoff.error ? 'true' : undefined}
                              aria-describedby={handoff.error ? 'gw-handoff-err gw-handoff-hint' : 'gw-handoff-hint'}
                              placeholder="010-0000-0000 또는 name@example.com"
                              style={{
                                width: '100%', border: `1px solid ${handoff.error ? 'var(--danger)' : 'var(--line-2)'}`, borderRadius: 10,
                                padding: '9px 11px', fontSize: 13, color: 'var(--ink)', background: 'var(--bg)',
                              }}
                            />
                            <p id="gw-handoff-hint" style={{ fontSize: 10.5, lineHeight: 1.5, color: 'var(--mut)', marginTop: 5 }}>
                              회신 목적으로만 사용하고, 상담이 끝나면 파기합니다.
                            </p>
                            {handoff.error && (
                              <p id="gw-handoff-err" role="alert" style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--danger)', marginTop: 6 }}>{handoff.error}</p>
                            )}
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 9 }}>
                              <button
                                /* 「다시 시도」는 **방금 실패한 그 접수**를 다시 보낸다 — 연락처를 남기지 않기로
                                 * 했다면 그대로 다시 보낸다(DS 33-3). 그 사이에 연락처를 적었다면 그것이 먼저다. */
                                onClick={() => submitHandoff(handoff.contact, Boolean(handoff.skipped) && !handoff.contact.trim())}
                                aria-busy={handoff.stage === 'sending' || undefined}
                                aria-disabled={handoff.stage === 'sending' || undefined}
                                style={{
                                  fontSize: 12.5, fontWeight: 700, color: '#fff', background: 'var(--brand)',
                                  borderRadius: 10, padding: '9px 14px', minHeight: 36,
                                  opacity: handoff.stage === 'sending' ? 0.5 : 1,
                                }}
                              >
                                {handoff.stage === 'sending'
                                  ? (handoff.addingContact ? '보내는 중…' : '접수 중…')
                                  : handoff.stage === 'error' ? '다시 시도'
                                  : handoff.addingContact ? '연락처 남기기' : '접수하기'}
                              </button>
                              {/* 이미 접수된 건에 연락처를 더하러 온 자리에는 「연락처 없이 접수」가 없다 —
                                  그 선택은 이미 했고, 눌러도 같은 접수가 그대로 돌아온다(DS 34-3). */}
                              {!handoff.addingContact && (
                                <button
                                  onClick={() => submitHandoff('', true)}
                                  aria-disabled={handoff.stage === 'sending' || undefined}
                                  style={chip(handoff.stage === 'sending')}
                                >
                                  연락처 없이 접수
                                </button>
                              )}
                              <button
                                /* 연락처를 더하다 그만둘 때는 **접수 완료 카드로 돌아간다** — 카드를
                                   거두면 고객이 들고 있어야 할 접수번호까지 화면에서 사라진다(DS 34-3). */
                                onClick={() => {
                                  if (handoff.stage === 'sending') return;
                                  if (handoff.addingContact && handoff.ticket) {
                                    setHandoff({ key: handoff.key, stage: 'done', contact: '', error: '', ticket: handoff.ticket });
                                    return;
                                  }
                                  setHandoff(null);
                                }}
                                aria-disabled={handoff.stage === 'sending' || undefined}
                                style={chip(handoff.stage === 'sending', { color: 'var(--mut)' })}
                              >
                                취소
                              </button>
                            </div>
                          </>
                        )}

                        {handoff.stage === 'done' && handoff.ticket && (() => {
                          // 「방금 무엇이 일어났는가」·「지금 무엇인가」·「무엇을 약속할 수 있는가」를
                          // 한 판정에서 고른다 (DS 50-1 — `filedCardView`).
                          const view = filedCardView(handoff.ticket, handoff.addingContact === true);
                          return (
                          <div role="status" aria-live="polite">
                            <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--brand-600)', display: 'flex', alignItems: 'center', gap: 5 }}>
                              <WIcon name="check" size={13} />
                              <span>{view.heading}</span>
                            </div>
                            <div style={{ fontSize: 12.5, color: 'var(--ink)', marginTop: 6 }}>
                              접수번호 <strong>{handoff.ticket.id}</strong>
                              {view.status ? `, ${view.status}` : ''}
                            </div>
                            {/* 되살린 카드는 처리 상태를 **아직 모른다** — 모르는 것을 모른다고 적는다. */}
                            {view.checking && (
                              <div style={{ fontSize: 11.5, color: 'var(--mut)', marginTop: 4 }}>{view.checking}</div>
                            )}
                            {handoff.queue && (
                              <div style={{ fontSize: 11.5, color: 'var(--sub)', marginTop: 4 }}>
                                접수 순번 {handoff.queue.position}번 (대기 {handoff.queue.waiting}건)
                              </div>
                            )}
                            <p style={{ fontSize: 11.5, lineHeight: 1.55, color: 'var(--sub)', marginTop: 7 }}>
                              {view.note}
                            </p>
                            {/* 연락처 없이 접수한 사람이 마음을 바꿀 길 — 종전에는 이 카드에 버튼이
                                하나도 없었고, 대화창에 적은 전화번호는 연락처가 아니라 새 질문으로
                                처리됐다(DS 34-3). */}
                            {view.canAddContact && (
                              <button
                                onClick={addContact}
                                aria-label={`접수번호 ${handoff.ticket.id}에 연락처 남기기`}
                                style={{ ...chipStyle, marginTop: 8, padding: '7px 12px', minHeight: 34 }}
                              >
                                연락처 남기기
                              </button>
                            )}
                          </div>
                          );
                        })()}
                      </div>
                    )}

                    {/* 답변 평가 — 근거가 붙은 답변에만 묻는다(인사·오류 안내에는 묻지 않는다). */}
                    {!mine && m.citation && (
                      <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontSize: 11.5, color: 'var(--mut)' }}>
                        {vote === undefined && (
                          <>
                            <span>도움이 됐나요?</span>
                            <button onClick={() => rate(m, 'up')} aria-label="이 답변이 도움이 되었습니다" style={{ ...chipStyle, padding: '4px 9px', minHeight: 26 }}><WIcon name="thumb" size={14} /></button>
                            <button onClick={() => rate(m, 'down')} aria-label="이 답변이 도움이 되지 않았습니다" style={{ ...chipStyle, padding: '4px 9px', minHeight: 26 }}><WIcon name="thumb" size={14} flip /></button>
                          </>
                        )}
                        {/*
                          보내지 못했으면 **누른 값 그대로** 다시 보낸다(DS 33-1).
                          종전의 「다시 시도」는 늘 👍 를 보냈다(실패가 평가값 자리를 덮어써 누른 값이
                          남아 있지 않았다) — 👎 를 누른 사람의 재시도가 👍 로 기록되어, 운영 콘솔의
                          도움됨 비율과 보완 목록(DS 32-1)이 고객이 말한 것과 반대로 움직였다.
                        */}
                        {vote?.failed && (
                          <>
                            <span role="status" style={{ color: 'var(--danger)' }}>평가를 보내지 못했습니다.</span>
                            <button
                              onClick={() => rate(m, vote.verdict)}
                              aria-label={vote.verdict === 'up' ? '도움됨 평가 다시 보내기' : '도움 안 됨 평가 다시 보내기'}
                              // 복구 동작이라 평가 칩(26px)보다 큰 손가락 목표를 준다 — 「다시 보내기」와 같은 규격.
                              style={{ ...chipStyle, padding: '7px 12px', minHeight: 34, color: 'var(--danger)', borderColor: 'var(--danger)' }}
                            >
                              다시 시도
                            </button>
                          </>
                        )}
                        {vote?.verdict === 'up' && !vote.failed && <span role="status">의견 감사합니다.</span>}
                        {vote?.verdict === 'down' && !vote.failed && (
                          <span role="status">알려주셔서 감사합니다. 안내 자료를 보완하겠습니다.</span>
                        )}
                        {/*
                          「도움이 되지 않았다」고 말한 사람은 **아직 답을 받지 못했다**(DS 32-3).
                          종전에는 감사 인사 한 줄로 끝나, 고객은 다음에 할 일을 스스로 찾아야 했다 —
                          상담원 연결 버튼은 엔진이 전환을 제안한 답변(`m.escalate`)에만 붙어 있었고,
                          자료로 답했지만 틀린 답변에는 아무 길이 없었다. 그 자리에서 사람에게 넘긴다.
                          평가가 서버에 닿지 못한 경우에도 이 길은 남긴다 — 그 사람이 답을 못 받은 사실은 같다.
                        */}
                        {vote?.verdict === 'down' && !m.escalate && (
                          filedTicket ? (
                            <span>접수번호 {josa(filedTicket.id, '으로', '로')} 상담사 연결이 접수되었습니다.</span>
                          ) : filing ? (
                            <span>상담사 연결을 접수하는 중입니다.</span>
                          ) : handoff?.key !== m.key ? (
                            <button
                              onClick={() => openHandoff(m.key)}
                              style={{ ...chipStyle, padding: '4px 11px', minHeight: 26 }}
                            >
                              상담사 연결하기
                            </button>
                          ) : null
                        )}
                      </div>
                    )}
                  </div>
                </div>
                </Fragment>
              );
            })}

            {/* 타이핑 인디케이터 — 답변을 만드는 동안 멈춘 것처럼 보이지 않게 한다. */}
            {busy && (
              <div className="gw-rise" style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                <span aria-hidden="true" style={{ width: 26, height: 26, borderRadius: '50%', background: 'var(--brand)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11.5, fontWeight: 800, flexShrink: 0 }}>
                  {avatarChar}
                </span>
                <div
                  role="status"
                  aria-label="답변을 작성하고 있습니다"
                  style={{ background: 'var(--surface)', border: '1px solid var(--line)', boxShadow: 'var(--shadow-card)', borderRadius: 14, borderBottomLeftRadius: 4, padding: '12px 14px', display: 'flex', gap: 4, alignItems: 'center' }}
                >
                  <span className="gw-dot" /><span className="gw-dot" /><span className="gw-dot" />
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* ── 빠른 답장(등록된 FAQ 질문 그대로) ── */}
          {showStarters && (
            <div style={{ padding: '10px 14px 0', background: 'var(--surface)', borderTop: '1px solid var(--line)' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--sub)', marginBottom: 8 }}>추천 질문</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {starters.map((q) => (
                  <button key={q} onClick={() => sendText(q)} aria-disabled={busy || undefined} style={chip(busy)}>{q}</button>
                ))}
              </div>
            </div>
          )}

          {/* ── 연결 끊김 안내 — 보내기 전에 알린다(보내고 실패하면 쓴 글을 잃는다) ── */}
          {offline && (
            <div
              role="status"
              aria-live="polite"
              style={{
                display: 'flex', gap: 7, alignItems: 'center', background: 'var(--warn-50)',
                borderTop: '1px solid var(--line)', color: 'var(--warn)', padding: '9px 14px',
                fontSize: 11.5, fontWeight: 600, lineHeight: 1.45,
              }}
            >
              <WIcon name="offline" size={14} />
              <span style={{ color: 'var(--ink)', fontWeight: 500 }}>인터넷 연결이 끊겼습니다. 연결이 돌아오면 다시 보내 주세요.</span>
            </div>
          )}

          {/* ── 입력 ── */}
          <div style={{ display: 'flex', gap: 8, padding: '12px 14px 8px', background: 'var(--surface)', borderTop: showStarters || offline ? 'none' : '1px solid var(--line)' }}>
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !composingKey(e)) send(); }}
              placeholder="메시지를 입력하세요"
              aria-label="메시지 입력"
              aria-invalid={tooLong || undefined}
              // 민감정보 안내는 **이 칸에 대한 설명**이다 — 화면을 보지 않는 사람에게도 칸에
              // 들어온 순간 읽혀야 한다(눈으로 보는 사람에게는 칸 아래에 늘 떠 있다). DS 45-2
              aria-describedby={input.length > COUNT_FROM ? 'gw-count gw-pii' : 'gw-pii'}
              // 초점 표시(outline)를 지우지 않는다 — globals.css 의 :focus-visible 가 그린다(DS 14-2).
              style={{ flex: 1, minWidth: 0, border: `1px solid ${tooLong ? 'var(--danger)' : 'var(--line-2)'}`, borderRadius: 999, padding: '11px 15px', fontSize: 16, color: 'var(--ink)', background: 'var(--bg)' }}
            />
            <button
              onClick={send}
              aria-busy={busy || undefined}
              aria-disabled={busy || tooLong || !cleanText(input) || undefined}
              aria-label="메시지 전송"
              style={{ width: 42, height: 42, flexShrink: 0, borderRadius: '50%', background: 'var(--brand)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: busy || tooLong || !cleanText(input) ? .5 : 1 }}
            >
              <WIcon name="send" size={18} />
            </button>
          </div>
          {/* 글자 수 — 한계에 가까워질 때만 나타난다. 넘으면 이유를 밝히고 전송을 막는다(서버 413 대신). */}
          {input.length > COUNT_FROM && (
            <div
              id="gw-count"
              role={tooLong ? 'alert' : undefined}
              style={{ padding: '0 16px 2px', background: 'var(--surface)', fontSize: 11, fontWeight: 600, textAlign: 'right', color: tooLong ? 'var(--danger)' : 'var(--mut)' }}
            >
              {tooLong
                ? `한 번에 ${MAX_INPUT_LEN}자까지 보낼 수 있습니다 (현재 ${input.length}자)`
                : `${input.length} / ${MAX_INPUT_LEN}자`}
            </div>
          )}
          <div style={{ padding: '0 14px 10px', background: 'var(--surface)', fontSize: 12, lineHeight: 1.5, color: 'var(--sub)', textAlign: 'center' }}>
            <p style={{ margin: 0 }}>{agentOn ? '상담 담당에게 전달됩니다. 상담이 끝나면 AI가 이어서 안내합니다.' : tenant?.aiNotice || 'AI 자동응답입니다. 정확한 확인이 필요하면 상담사 전환을 요청해 주세요.'}</p>
            {/* 테넌트가 바꿀 수 없는 자리에 둔다 — 고원이 방침으로 한 약속이지 고객사 문구가 아니다. */}
            <p id="gw-pii" style={{ margin: '3px 0 0' }}>{SENSITIVE_INPUT_NOTICE}</p>
          </div>
        </div>
      )}

      {/* 접어 둔 런처는 **보는 사람에게만** 숫자를 보여 준다 — 화면을 보지 않는 고객에게는
          이 영역이 알린다. 비어 있어도 항상 DOM 에 둔다(없던 영역이 생기면 읽히지 않는다). */}
      <span className="gw-srhide" role="status" aria-live="polite">{open ? '' : unreadNotice(title, unread)}</span>

      {/* 전체화면일 때는 헤더의 닫기 버튼이 그 역할을 하므로 런처를 감춘다. */}
      {!fullscreen && (
        <button
          ref={launcherRef}
          onClick={() => { if (open) closePanel(false); else openPanel(); }}
          aria-label={launcherLabel(open, title, unread)}
          aria-expanded={open}
          style={{
            position: 'relative',
            width: 58, height: 58, borderRadius: '50%', background: 'var(--brand)', color: '#fff',
            boxShadow: 'var(--shadow-pop)', marginLeft: 'auto', display: 'flex',
            alignItems: 'center', justifyContent: 'center',
          }}
        >
          <WIcon name={open ? 'close' : 'chat'} size={24} />
          {/* 접어 둔 사이에 온 답의 개수(DS 28-1). 색만으로 말하지 않는다 — 숫자가 곧 뜻이고,
              이름은 위 접근 이름과 `role="status"` 영역이 전한다. */}
          {!open && unread > 0 && (
            <span className="gw-unread" aria-hidden="true">{unreadBadge(unread)}</span>
          )}
        </button>
      )}
    </div>
  );
}
