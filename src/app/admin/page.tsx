'use client';

// 관리 콘솔(MVP): 답변 지식(FAQ) CRUD · 시나리오 편집 · 응답 테스트.
// 저장은 lib/storage 파일 드라이버(운영은 CHAT_DATA_DIR, 빌드 폴더 밖, docs/STORAGE.md). 관리자 인증은 lib/adminGate
// (체험 사이트는 ADMIN_TOKEN 미설정 시 개방, 운영 서버는 토큰 없으면 차단).
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react';
/** 브랜드 마크는 공용 컴포넌트 한 곳에서 온다 — 종전에는 이 파일과 랜딩이 각자 경로 데이터의 사본을 들고 있었다. */
import MonthlyReportPanel from '@/components/admin/MonthlyReportPanel';
import TestCasesPanel from '@/components/admin/TestCasesPanel';
import OpenStepsCard from '@/components/admin/OpenStepsCard';
import StartersPanel from '@/components/admin/StartersPanel';
import KbSourcePicker from '@/components/admin/KbSourcePicker';
import BotSettingsPanel from '@/components/admin/BotSettingsPanel';
import { dirtyPanelNames, type DraftPanel } from '@/components/admin/draftGuard';
import BrandMark from '@/components/BrandMark';
import InboxPanel from '@/components/admin/InboxPanel';

interface KBEntryView {
  id: string;
  category: string;
  question: string;
  keywords: string[];
  answer: string;
  source?: string;
  /**
   * 이 자료를 **불러온 그때의 모습** — 서버가 붙여 보낸다 (DS 46-1).
   * 편집 폼이 이 값을 들고 있다가 저장할 때 돌려보내면, 그 사이 다른 운영자가 고친 것을
   * 말없이 덮어쓰는 대신 서버가 거절한다. 옛 응답에는 없다 — 없으면 종전처럼 그대로 저장한다.
   */
  rev?: string;
}

/** 문서 업로드 미리보기 항목(등록 전 후보). */
interface KBCandidateView extends KBEntryView {
  chunkIndex: number;
}

/**
 * 「그 사이 다른 화면에서 바뀌었다」 (DS 46-1).
 *
 * 이 콘솔은 여러 사람이 같은 토큰으로 들어와 30초마다 갱신되는 목록을 보는 화면이다. 편집 폼은
 * 연 순간의 사진이고 저장은 그 사진을 통째로 덮어쓴다 — 거절하지 않으면 남이 고친 것이 말없이
 * 사라진다. 거절당했을 때 **적던 글은 그대로 두고**(DS 27-2) 다음 길만 보여 주기 위해,
 * 사유와 지금 저장된 값을 함께 들고 있는다.
 */
interface Conflict<T> {
  kind: 'gone' | 'changed';
  message: string;
  /** 지금 저장된 값(지워졌으면 없다) — 「불러오기」가 쓰는 값이다. */
  current?: T;
}

interface ImportForm {
  title: string;
  category: string;
  maxChars: string;
  text: string;
}

const EMPTY_IMPORT: ImportForm = { title: '', category: '문서', maxChars: '500', text: '' };

/** 이 문서를 등록하면 답변 지식에서 무엇이 바뀌는가 — 서버가 재서 보낸다(DS 44-1). */
interface DocOverlapView {
  overwrite: { id: string; question: string; source?: string }[];
  stale: { id: string; question: string; source?: string }[];
  otherTitles: string[];
}

/**
 * 검색어가 없어 **후보에서 빠진 조각** — 서버가 세어 보낸다 (DS 58-3).
 *
 * 종전에는 이 수가 응답에 없어 화면이 「후보 N개」만 적었다. 운영자는 올린 문서가 통째로
 * 들어간 줄 알았고, 미리보기 번호(`#n`)에 난 구멍이 유일한 단서였다. 옛 응답에는 없다.
 */
interface DroppedChunkView {
  index: number;
  heading: string;
  chars: number;
  head: string;
}

/** 지식 묶음에서 등록하지 않는 문서 한 건 (B6 · `lib/knowledgePack.PackRejected` 와 같은 꼴). */
interface PackRejectedView {
  id: string;
  title: string;
  reason: string;
  label: string;
}

/**
 * 미리보기를 만든 **그때의 입력** (DS 44-2).
 *
 * 「등록」은 화면의 후보가 아니라 **지금 칸에 있는 값**을 다시 보낸다. 그래서 미리보기를 만든
 * 뒤 본문을 갈아 넣고 등록을 누르면, 눈에 보이는 후보 목록과 저장되는 자료가 다르다 —
 * 미리보기(오등록 방지)가 있는데도 보지 않은 것이 등록된다. 이 한 줄로 두 값을 견준다.
 */
function impSig(v: ImportForm): string {
  // 보내는 값 그대로 견준다(빈 카테고리는 서버 기본값과 같은 '문서'다) — 달라진 척하지 않는다.
  return JSON.stringify([v.title.trim(), v.category.trim() || '문서', Number(v.maxChars), v.text]);
}

/** 서버와 같은 한계값 — 보내기 전에 이유를 밝히려면 화면도 알고 있어야 한다.
 *  원본은 `src/lib/ingest.ts`(MAX_DOC_CHARS)와 `src/app/api/admin/kb/import/route.ts`(청크 clamp)이며,
 *  콘솔은 lib 을 불러오지 않으므로(클라이언트 번들) 여기에 옮겨 적고 테스트가 두 값을 맞춰 고정한다.
 *  어긋나면 화면은 통과시켰는데 서버가 거절하거나, 서버가 조용히 값을 바꿔 버린다. */
const MAX_DOC_CHARS = 100_000;
const MIN_CHUNK_CHARS = 120;
const MAX_CHUNK_CHARS = 2000;
/**
 * 붙여 넣은 본문의 **사람이 보는 글자 수**. 서버도 같은 기준으로 잰다(라우트에서 `toNfc` 뒤에 잰다).
 *
 * 한글은 완성형(「한」 1자)과 분해형(ㅎ+ㅏ+ㄴ 3자)이 화면에 똑같이 보인다. macOS 파일·PDF 에서
 * 긁어 온 본문은 분해형인 경우가 많아, 그냥 `length` 로 재면 4만 자 문서가 **12만 자**로 읽혀
 * 보내 보기도 전에 「10만 자를 넘습니다」로 막힌다 — 운영자는 눈앞의 문서를 세어 보고 납득할
 * 길이 없다(DS 42-3).
 */
function docLen(v: string): number {
  return (v || '').normalize('NFC').length;
}
/** 기본 규칙 답변 덮어쓰기 길이 상한 — 원본은 `src/lib/limits.ts`(RULE_REPLY_LEN). */
const MAX_RULE_REPLY_LEN = 1000;
/**
 * **운영자가 적어 고객에게 나가는 글의 상한** — 원본은 `src/lib/limits.ts` (DS 74-1·74-3).
 * 콘솔은 lib 을 불러오지 않으므로(`MAX_DOC_CHARS`·`docLen` 과 같은 기존 규약) 여기에 옮겨 적고
 * 테스트가 두 쪽의 수를 맞춰 고정한다. 화면이 모르면 **보낸 뒤에야** 거절당한다(DS 29-1).
 */
const KB_QUESTION_LEN = 200;
const KB_ANSWER_LEN = 2000;
const KB_CATEGORY_LEN = 40;
const KEYWORDS_LEN = 300;
const RULE_LABEL_LEN = 80;
/**
 * 이 칸이 서버에 **얼마로 재어지는가** (DS 74-1).
 * 서버는 `toNfc` 로 모은 뒤 `cleanText` 로 턴 길이를 센다(`optStr`) — 화면이 다른 자로 세면
 * 보이지 않는 글자가 든 글에서 화면과 서버의 답이 갈린다. 테스트가 두 자의 결과를 대조한다.
 */
function fieldLen(v: string): number {
  return cleanText((v || '').normalize('NFC')).length;
}

/**
 * 끝 글자의 받침 — 원본은 `src/lib/refusal.ts`(batchimOf) (DS 61-1).
 * 콘솔은 lib 을 불러오지 않으므로 여기에 옮겨 적고, 테스트가 두 결과를 맞춰 고정한다.
 *
 * 한글 음절만 보지 않는다 — 이 화면이 문장에 끼워 넣는 값에는 운영자가 적은 **영문 키워드**와
 * 접수번호·고객사 id 가 섞여 있다. 숫자는 한글 독음(0 영 · 1 일 · 2 이 · 3 삼 · 4 사 · 5 오 ·
 * 6 육 · 7 칠 · 8 팔 · 9 구), 영문은 자모 이름(l 엘 · m 엠 · n 엔만 받침이 있다) 기준이다.
 * 값 뒤에 붙은 닫는 따옴표·괄호는 소리가 없어 그 앞 글자로 판정한다(「「환불」은」).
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

/**
 * 조사 한 짝에서 **붙일 글자만** 고른다 — 원본은 `src/lib/refusal.ts`(particle) (DS 61-3).
 * 값과 조사 사이에 다른 글자가 끼는 자리(「「${keyword}」은」)는 `josa` 로 적을 수 없다.
 * ㄹ 받침은 「으」로 시작하는 짝에서만 받침 없는 쪽을 쓴다(「서울로」 — 「서울으로」가 아니다).
 */
function particle(word: string, withBatchim: string, withoutBatchim: string): string {
  const b = batchimOf(word);
  if (b === null || b === 'none') return withoutBatchim;
  if (b === 'rieul' && withBatchim.startsWith('으')) return withoutBatchim;
  return withBatchim;
}

/**
 * 조사를 받침에 맞춰 붙인다 — 원본은 `src/lib/refusal.ts`(josa).
 * 종전에는 「감사 로그을(를) 다운로드하지 못했습니다」처럼 괄호가 그대로 보였다(DS 29-3).
 */
function josa(word: string, withBatchim: string, withoutBatchim: string): string {
  return `${word}${particle(word, withBatchim, withoutBatchim)}`;
}

/**
 * **이미 같은 내용이 있어 새로 만들지 않았다** (DS 72-3) — 저장 실패 뒤의 「다시 시도」가
 * 쌍둥이를 만들려 한 자리다(기한이 지나 끊긴 요청은 서버에서 끝까지 처리됐을 수 있다 · DS 23-2).
 *
 * 문구를 한 곳에 둔다: 네 자리(안내 자료·규칙·파트너·고객사)가 같은 사실을 말한다. 「등록했습니다」
 * 라고 적으면 목록에 한 줄이 늘어난 줄 알고, 「수정했습니다」라고 적으면 **고치지 않은 것을
 * 고쳤다고** 말한다(§13 — 없는 일을 사실로 적지 않는다).
 */
function duplicateSavedText(what: string): string {
  return `같은 내용의 ${josa(what, '이', '가')} 이미 있어 새로 만들지 않았습니다.`;
}

/**
 * 앞 글자에 붙어서 한 글자를 이루는 코드포인트 — 원본은 `src/lib/limits.ts`(JOINS_LEFT·REGIONAL) (DS 62-1).
 * 결합 기호 · 이음표(ZWJ) · 변형 선택자 · 피부색 수정자 · 태그 글자 · 분해형 한글의 중성·종성.
 */
const JOINS_LEFT = /^(?:\p{M}|[‍︎️]|[\u{1F3FB}-\u{1F3FF}]|[\u{E0020}-\u{E007F}]|[ᅠ-ᇿ])$/u;
const REGIONAL = /^[\u{1F1E6}-\u{1F1FF}]$/u;

/**
 * `limit` 칸을 넘지 않으면서 **글자 하나를 쪼개지 않는** 마지막 자리 — 원본은
 * `src/lib/limits.ts`(cutEnd) (DS 62-1). 콘솔은 lib 을 불러오지 않으므로 여기에 옮겨 적고,
 * 테스트가 두 결과를 글자까지 맞춰 고정한다.
 *
 * 이 화면이 줄이는 값은 고객이 적은 질문·운영자가 적은 이름이다 — `slice` 는 글자가 아니라
 * UTF-16 칸을 세므로, 상한이 이모지 가운데 떨어지면 목록 끝에 `�` 가 보였다.
 */
function cutEnd(text: string, limit: number): number {
  const v = String(text ?? '');
  if (limit <= 0) return 0;
  if (limit >= v.length) return v.length;
  const cpAt = (i: number) => String.fromCodePoint(v.codePointAt(i) as number);
  let end = 0;
  let i = 0;
  while (i < v.length) {
    let j = i + cpAt(i).length;
    if (REGIONAL.test(v.slice(i, j)) && j < v.length && REGIONAL.test(cpAt(j))) j += 2;
    while (j < v.length) {
      const next = cpAt(j);
      if (JOINS_LEFT.test(next) || v.codePointAt(j - 1) === 0x200d) {
        j += next.length;
        continue;
      }
      break;
    }
    if (j > limit) break;
    end = j;
    i = j;
  }
  return end;
}

/** 화면 한 칸에 맞춰 줄인다 — 원본은 `src/lib/limits.ts`(ellipsize·ELLIPSIS) (DS 62-2). */
function ellipsize(text: string, limit: number): string {
  const v = String(text ?? '');
  if (limit <= 0) return '';
  if (v.length <= limit) return v;
  return `${v.slice(0, cutEnd(v, limit - 1)).trimEnd()}…`;
}

/**
 * 거절한 칸 중 **화면에서 가장 먼저 나오는 칸**의 id (DS 29-1).
 * `order` 는 폼에 그려진 순서다 — 아래쪽 칸으로 데려가면 위에 남은 오류를 지나친다.
 */
function firstErrorId(errs: Record<string, unknown>, order: readonly (readonly [string, string])[]): string | null {
  for (const [key, id] of order) if (errs[key]) return id;
  return null;
}

/**
 * 거절한 칸으로 **데려간다** (DS 29-1).
 * 이유를 칸 아래에 적어 두기만 하면 두 사람이 그것을 못 본다:
 *  ① 스티키 편집 폼은 화면에 들어갈 만큼만 차지하고 넘치는 만큼은 자기 상자 안에서
 *     스크롤하므로(DS 26-3), 「저장」을 누른 사람 눈에 위쪽 칸의 오류가 보이지 않는다.
 *  ② `aria-invalid`·`aria-describedby` 는 **초점이 닿을 때만** 읽힌다 — 초점이 버튼에
 *     남아 있으면 스크린리더는 아무 말도 하지 않는다(거절당한 줄도 모른다).
 * 그래서 거절하는 자리마다 이 문을 지난다. 칸이 없으면 아무 일도 하지 않는다(초점을 잃지 않는다).
 */
function focusErrorField(id: string | null): void {
  if (!id || typeof document === 'undefined') return;
  const el = document.getElementById(id);
  if (!el) return;
  el.focus();
  // 상자 안에 가려진 칸은 끌어온다. `nearest` 라 이미 보이는 칸은 움직이지 않는다(화면이 튀지 않는다).
  if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
}

/** 성공 안내가 스스로 사라지는 시간. 실패는 사라지지 않는다(DS 29-2). */
const NOTICE_MS = 2500;

/** 폼마다 「칸 → 그 칸의 id」를 **화면에 그려진 순서로** 적어 둔다(DS 29-1). */
const IMP_FIELD_ORDER = [['title', 'kb-imp-title'], ['maxChars', 'kb-imp-chunk'], ['text', 'kb-imp-text']] as const;
const KB_FIELD_ORDER = [['question', 'kb-question'], ['keywords', 'kb-keywords'], ['answer', 'kb-answer']] as const;
const CR_FIELD_ORDER = [['label', 'cr-label'], ['keywords', 'cr-keywords'], ['reply', 'cr-reply']] as const;
const ACCOUNT_FIELD_ORDER = [['name', 'a-name'], ['partnerId', 'a-partner'], ['contractedAt', 'a-date'], ['monthlyFeeKrw', 'a-fee']] as const;
const PARTNER_FIELD_ORDER = [['name', 'p-name'], ['feeRatePct', 'p-fee']] as const;

interface RuleView {
  intent: string;
  label: string;
  /** 이 규칙이 답하는 말 — 서버가 사람 말로 적어 보낸다 (DS 80-1). 화면이 조건을 풀지 않는다. */
  examples: string[];
  escalate: boolean;
  defaultReply: string;
  enabled: boolean;
  replyOverride: string | null;
  effectiveReply: string;
  /** 불러온 그때의 모습 — 답변을 고쳐 저장할 때 돌려보낸다 (DS 46-1). */
  rev?: string;
}

/** 먼저 답하는 규칙 — 이 값이 있으면 그 규칙은 **한 번도 쓰이지 않는다**(DS 44-3). */
interface RuleShadowView {
  kind: 'builtin' | 'custom';
  intent: string;
  label: string;
  keyword: string;
}

interface CustomRuleView {
  intent: string;
  label: string;
  keywords: string[];
  reply: string;
  escalate: boolean;
  enabled: boolean;
  createdAt: string;
  /** 옛 응답에는 없다 — 그때는 「모른다」이므로 아무 말도 하지 않는다. */
  shadowedBy?: RuleShadowView | null;
  /** 불러온 그때의 모습 — 편집 폼이 들고 있다가 저장할 때 돌려보낸다 (DS 46-1). */
  rev?: string;
}

interface CustomRuleForm {
  label: string;
  keywords: string;
  reply: string;
  escalate: boolean;
}

const EMPTY_CR_FORM: CustomRuleForm = { label: '', keywords: '', reply: '', escalate: false };

const HANDOFF_REASON_LABELS: Record<string, string> = {
  low_confidence: '인식 신뢰도 부족',
  customer_request: '고객 요청',
  policy: '정책상 상담사 처리',
  error: '시스템 오류',
  max_retry: '재시도 한도 초과',
};

interface TicketView {
  id: string;
  sessionId: string;
  /**
   * 어느 고객사(테넌트)의 위젯에서 온 접수인가 — 이름은 서버가 붙여 보낸다(`tenantLabel`).
   * 옛 응답에는 없으므로 optional 이고, 없으면 화면이 기본 구성이라 말한다(DS 36-2).
   */
  tenant?: string | null;
  tenantLabel?: string;
  reason: string;
  reasonCode?: string;
  summary?: string;
  message: string;
  /**
   * 접수 본문에서 가린 개인정보의 표시명(서버가 `@/lib/pii` 로 붙인다 — DS 39-2).
   * 옛 응답에는 없다 — 없을 때는 「가린 것이 없다」가 아니라 **모른다**이므로 아무 말도 하지 않는다.
   */
  piiLabels?: string[];
  contact?: string;
  /** 연락처를 파기한 시각(완료·취소 처리 시 서버가 지운다). 「처음부터 없음」과 구분해 보여준다. */
  contactPurgedAt?: string;
  status: 'open' | 'in_progress' | 'resolved' | 'canceled';
  note?: string;
  createdAt: string;
  updatedAt: string;
  /**
   * 이 줄을 **받았을 때의 모습** — 상태를 바꿀 때 그대로 돌려보낸다 (DS 46-2).
   * 목록은 30초마다 갱신되지만 그 사이에도 다른 운영자의 손은 움직인다. 옛 응답에는 없다.
   */
  rev?: string;
}

interface OpsStats {
  escalation: {
    total: number;
    open: number;
    inProgress: number;
    resolved: number;
    canceled: number;
    byReason?: Record<string, number>;
  };
  conversation: {
    totalTurns: number;
    sessions: number;
    bySource: Record<string, number>;
    byChannel: Record<string, number>;
    /** 채널별 표 — 옛 응답에는 없다(없으면 표를 그리지 않는다). */
    channelRows?: { channel: string; turns: number; sessions: number; answered: number; escalated: number }[];
    /** `label` 은 서버가 붙인 주제 표시명이다(`@/lib/intents`) — 화면은 코드를 그리지 않는다. */
    topIntents: { intent: string; count: number; label?: string }[];
    /**
     * 이름으로 묶은 **전체 주제 가지 수** — 위 목록은 그중 앞 10가지뿐이다 (DS 73-2).
     * 옛 응답에는 없다 — 그때는 「몇 가지 중 몇 가지」를 말할 수 없으므로 보여 준 수만 적는다.
     */
    topics?: number;
    /**
     * 고객사(테넌트)별 집계(DS 36-1). `label` 은 서버가 붙인 이름이다.
     * 옛 응답 대비 optional — 없으면 고객사 카드를 그리지 않는다(없는 수를 지어내지 않는다).
     */
    byTenant?: { tenant: string | null; turns: number; sessions: number; escalated: number; label?: string }[];
    autoHandled: number;
    autoRate: number;
    escalatedTurns: number;
    /**
     * 최근 7일 일자별 집계(서버 @/lib/convlog convStats()와 같은 모양). 구버전 응답 대비 optional.
     * `coverage` 는 그 수가 그 날 전부인가를 말한다(DS 43-1) — 없으면(옛 응답) **모른다**로 둔다.
     */
    daily?: { date: string; turns: number; escalated: number; coverage?: DayCoverage }[];
    today?: { turns: number; sessions: number; escalated: number; coverage?: DayCoverage };
    /** 「언제부터의 기록인가」 — 수의 모수(DS 43-1). 옛 응답에는 없다. */
    retention?: { limit: number; kept: number; knownFrom: string; dropped: boolean };
    /** 평균 서버 처리 시간(ms). 기록된 턴이 없으면 null. 구버전 응답 대비 optional. */
    avgLatencyMs?: number | null;
    latencySamples?: number;
  };
  /**
   * 고객이 누른 답변 평가(DS 32-1). 구버전 응답 대비 optional —
   * 값이 없으면 카드는 「측정 중」이고, 0% 로 단정하지 않는다.
   */
  feedback?: {
    total: number;
    up: number;
    down: number;
    /**
     * 도움됨 비율(%) — 서버가 **정수로 반올림한** 수다. 평가 0건이면 null.
     * 화면은 이 값을 적지 않는다 (DS 67-2) — `percentLabel(up, total)` 로 직접 적는다.
     */
    helpfulRate: number | null;
    /**
     * 👎가 많은 근거(=보완 대상) 순 상위 목록.
     * `key` 는 서버가 만든 묶음 열쇠(자료 id 기준 · DS 43-2), `citation` 은 **지금 그 자료의 이름**,
     * `missing` 은 지워진 자료다 — 지워진 자료는 데려갈 곳이 없으므로 버튼으로 만들지 않는다.
     * `citationLost` 는 **근거는 있었는데 어느 자료인지 되돌리지 못한** 복원분이다(DS 58-2) —
     * 「근거 없음」과 다른 사실이라 다르게 적는다. 옛 응답에는 `key`·`kbId`·`missing` 이
     * 없다(그때는 라벨이 열쇠였다).
     * `up` 은 **같은 줄에 달린 👍 수**다 (DS 73-3) — 분모가 없으면 이 줄의 수는 「많이 쓰인
     * 자료」와 「고쳐야 할 자료」를 가리지 못한다. 옛 응답에는 없다(그때는 모른다).
     */
    topDown: { key?: string; citation: string; kbId?: string; missing?: boolean; citationLost?: boolean; down: number; up?: number }[];
    /**
     * 👎가 하나라도 달린 **전체 자료 가지 수** — 위 목록은 그중 앞 다섯 줄뿐이다 (DS 73-3).
     * 옛 응답에는 없다.
     */
    downTargets?: number;
  };
}

/**
 * 접수 목록을 한 번에 얼마나 불러오는가 (DS 43-3) — 서버 기본값(`TICKET_PAGE_DEFAULT`)과 같은 수다.
 * 「더 불러오기」는 이만큼씩 늘리고, 서버 상한(`TICKET_PAGE_MAX`)에서 멈춘다.
 * (콘솔은 lib 을 불러오지 않으므로 옮겨 적고 테스트가 두 쪽을 대조한다.)
 */
const TICKET_PAGE_STEP = 200;
const TICKET_PAGE_MAX = 1000;

/** 서버가 말하는 접수 목록의 모수 — `@/lib/escalation` 의 `TicketPage` 와 같은 모양. */
interface TicketPageView { total: number; shown: number; limit: number; truncated: boolean }

/**
 * 대화 기록을 한 번에 얼마나 불러오는가 (DS 71-3) — 서버 기본값(`convlog.TURN_PAGE_DEFAULT`)과
 * 같은 수다. **아직 받지 못했을 때만** 쓴다(받고 나면 서버가 말한 전체 수를 적는다).
 */
const TURN_PAGE_STEP = 30;

/** 서버가 말하는 대화 기록의 모수 — `@/lib/convlog` 의 `TurnPage` 와 같은 모양. */
type TurnPageView = TicketPageView;

/**
 * 그 날의 수를 얼마나 믿을 수 있는가 — 서버 `@/lib/convlog` 의 `DayCoverage` 와 같은 어휘다 (DS 43-1).
 * (콘솔은 lib 을 불러오지 않으므로 옮겨 적고 테스트가 두 쪽을 대조한다 — `NO_CITATION_LABEL` 과 같은 방식.)
 */
type DayCoverage = 'full' | 'partial' | 'none';

/** 자료에 없어 기본 안내로 끝난 질문 묶음(DS 32-2). 서버 `unansweredQuestions()` 와 같은 모양. */
interface UnansweredView {
  /** `tenantLabel` 은 서버가 붙인 고객사 이름 — 묶음도 고객사별로 갈라져 있다(DS 36-1). */
  items: { key: string; question: string; count: number; lastAt: string; tenant?: string | null; tenantLabel?: string }[];
  /** 자르기 전의 전체 묶음 수 — 보여 준 수를 찾은 수라고 말하지 않는다(DS 31-3). */
  groups: number;
  /** 그 질문들이 받은 총 횟수. */
  turns: number;
}

/** 처리 시간을 사람이 읽는 단위로 — 1초 미만은 ms, 그 이상은 소수 1자리 초. */
function latencyLabel(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}초`;
}

/** 값이 아직 없는 지표는 0을 지어내지 않고 「측정 중」으로 표시한다(§13). */
const MEASURING = '측정 중';

/**
 * 근거 없이 답한 답변에 달린 평가를 묶는 이름 — 서버 `@/lib/feedback` 의 같은 문자열과 맞춰야 한다
 * (콘솔은 lib 을 불러오지 않으므로 옮겨 적고 **테스트가 두 쪽을 대조한다** — `MAX_DOC_CHARS` 와 같은 방식).
 * 이 줄은 자료가 아니므로 「답변 지식에서 찾기」로 데려가지 않는다.
 */
const NO_CITATION_LABEL = '근거 없음';

/**
 * 근거는 있었는데 **어느 자료인지 되돌리지 못한** 평가를 묶는 이름 (DS 58-2) —
 * 서버 `@/lib/feedback` 의 `UNKNOWN_KB_LABEL` 과 같은 문자열이고 테스트가 두 쪽을 대조한다.
 * 이 줄도 데려갈 곳이 없다(이름이 없으니 검색이 0건이다).
 */
const UNKNOWN_KB_LABEL = '어느 자료인지 알 수 없음';

/**
 * 대화 식별자는 화면에 전부 보여주지 않는다(개인 추적 방지) — 앞 6자만.
 * 줄이는 자는 화면에 한 곳이다(`ellipsize` · DS 62-2) — 보이는 너비는 종전과 같다.
 */
function shortSession(id: string): string {
  return ellipsize(id, 7);
}

/** 접수번호는 앞 8자만 보여준다(전체는 서랍 제목의 title 로). */
function shortTicket(id: string): string {
  return ellipsize(id, 9);
}

/** 연락처는 기본 마스킹 — 전화는 가운데, 이메일은 아이디 뒷부분을 가린다. 원문은 운영자가 「보기」를 눌렀을 때만. */
function maskContact(raw: string): string {
  const v = raw.trim();
  if (v.includes('@')) {
    const [id, domain] = v.split('@');
    return `${id.slice(0, 2)}${'*'.repeat(Math.max(1, id.length - 2))}@${domain}`;
  }
  const digits = v.replace(/\D/g, '');
  if (digits.length >= 7) return `${digits.slice(0, 3)}-****-${digits.slice(-4)}`;
  return v.length > 2 ? `${v.slice(0, 2)}${'*'.repeat(v.length - 2)}` : '**';
}

/**
 * 「무엇을 가렸는가」 한 줄 (DS 39-1·39-2).
 *
 * 왜 필요한가: 대화 기록·접수 본문은 저장될 때 개인정보가 가려진다. 그 사실을 말하지 않으면
 * 운영자는 `***-****-****` 를 보고 **고객이 그렇게 쓴 것인지 우리가 가린 것인지** 모른다
 * (DS 38-x 의 「잘랐으면 잘랐다고 말한다」와 같은 규칙).
 *
 * 종류 이름은 서버가 붙여 보낸다(`piiLabels` ← `@/lib/pii`) — 화면은 사전을 들고 있지 않다.
 * 빈 배열이면 빈 문자열을 돌려준다(부르는 쪽이 아무것도 그리지 않는다).
 */
function piiNotice(labels: string[] | undefined): string {
  const list = (labels ?? []).filter((v) => typeof v === 'string' && v.trim());
  return list.length ? `개인정보 가림: ${list.join(', ')}` : '';
}

/** 상태 톤 — 「배경 틴트 + 본문색」 짝. 콘솔의 모든 상태 pill·배너가 여기만 참조한다.
 *  DS 5-4 가 globals.css 에 틴트 토큰(--success-50/--warn-50/--danger-50)을 단일 출처로 세웠지만,
 *  콘솔 화면에는 같은 값이 hex 로 18곳 흩어져 있었다 — 토큰을 바꿔도 따라오지 않는 색들이다.
 *  묶어 두면 「AICC Portal 과 같은 색인가」를 한 곳에서 판단할 수 있다. */
const TONE = {
  ok: { background: 'var(--success-50)', color: 'var(--success)' },
  warn: { background: 'var(--warn-50)', color: 'var(--warn)' },
  danger: { background: 'var(--danger-50)', color: 'var(--danger)' },
  brand: { background: 'var(--brand-50)', color: 'var(--brand-600)' },
  mute: { background: 'var(--bg)', color: 'var(--mut)' },
} as const;

/** 처리 상태 pill 색 — 토큰만 쓴다(성공/경고/기본). */
const TICKET_STATUS_TONE: Record<TicketView['status'], { background: string; color: string }> = {
  open: TONE.warn,
  in_progress: TONE.brand,
  resolved: TONE.ok,
  canceled: TONE.mute,
};

/**
 * **화면에 적는 시각** 'YYYY-MM-DD HH:MM'(한국 시간) — 이 화면의 모든 시각 칸 (DS 60-1).
 *
 * 종전에는 `d.toLocaleString('ko-KR', { month, day, hour, minute })` 였다. 세 가지가 어긋났다:
 *  ① **브라우저가 켜 둔 시간대**로 적혔다 — 파일은 `kstDateTime`, 바로 아래 귀속 타임라인은
 *     `kstDateLabel`, 대시보드의 「오늘」은 서버의 `kstDate` 로 세는데 화면의 시각만 그랬다.
 *     돌려서 본 값(TZ=UTC): `2026-10-22T16:00Z` → 화면 「10. 22. PM 04:00」 / 타임라인
 *     「2026-10-23」 / 파일 「2026-10-23 01:00:00」. 같은 한 건이 세 자리에서 다른 날이다
 *     (DS 55-2 가 `at.slice(0,10)` 에서 닫은 갈라짐이 이 함수에 그대로 남아 있었다).
 *  ② **연도가 없었다** — 보관 한도는 500건이고 DS 58-1 이 다룬 복원된 백업은 1월 기록을 데려온다.
 *     「1. 1. AM 12:00」이 올해인지 지난해인지 화면에 없고, 12월 줄과 1월 줄은 순서가 거꾸로 보인다.
 *     연락처 파기 시각(개인정보처리방침 4조)·보관 경계처럼 **근거로 꺼내는 시각**도 같은 모양이었다.
 *  ③ **「오전/오후」를 런타임이 적었다** — ICU 78 의 ko 축약형은 「AM」·「PM」이다(돌려서 확인했다).
 *     한국어 화면 한가운데에 영문이 섞이고, 어느 글자가 될지는 브라우저 판본에 달려 있었다.
 *
 * 원본은 `src/lib/kst.ts`(`kstMinute` = `kstDateTime` 에서 초만 뗀 것)이고, 콘솔은 lib 을
 * 불러오지 않으므로(클라이언트 번들 · `kstMonthNow`·`kstDateLabel` 과 같은 이유) 계산식을 옮겨
 * 적고 **테스트가 두 결과를 글자까지 맞춰 고정한다**. 읽을 수 없는 값에는 빈 문자열을 돌려준다
 * (종전 그대로 — 부르는 쪽이 아무것도 그리지 않는다).
 */
function timeLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const v = new Date(d.getTime() + 9 * 60 * 60 * 1000); // KST = UTC+9, 일광절약시간 없음
  const p = (n: number) => String(n).padStart(2, '0');
  return (
    `${v.getUTCFullYear()}-${p(v.getUTCMonth() + 1)}-${p(v.getUTCDate())}` +
    ` ${p(v.getUTCHours())}:${p(v.getUTCMinutes())}`
  );
}

/**
 * 화면이 제 시각 기준을 말하는 한 줄 — 원본은 `src/lib/kst.ts`(`KST_SCREEN_NOTE`)이고
 * 파일 꼬리의 `KST_CSV_NOTE` 와 같은 자리의 일이다(테스트가 두 글자를 대조한다).
 */
const KST_SCREEN_NOTE = '시각은 한국 시간(KST, UTC+9) 기준입니다.';

/**
 * 사람이 읽는 **수** — 원본은 `src/lib/num.ts`(`comma`)다 (DS 60-3).
 * 콘솔은 lib 을 불러오지 않으므로 계산식을 옮겨 적고 테스트가 두 결과를 맞춰 고정한다.
 * 이 화면은 클라이언트 컴포넌트지만 첫 그림은 **서버가** 그리므로(정적으로 적는 상한 문장 등),
 * `toLocaleString` 을 쓰면 ICU 가 작은 런타임에서 서버와 브라우저가 다른 글자를 내 수화(hydration)가
 * 어긋난다 — 그 자리를 Intl 에 맡기지 않는 까닭이다.
 */
function comma(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  const s = String(n);
  const dot = s.indexOf('.');
  const head = dot < 0 ? s : s.slice(0, dot);
  const tail = dot < 0 ? '' : s.slice(dot);
  const sign = head.startsWith('-') ? '-' : '';
  const digits = sign ? head.slice(1) : head;
  return `${sign}${digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${tail}`;
}

/**
 * **비율을 백분율로 적는 자** — 원본은 `src/lib/num.ts`(`percentLabel`)다 (DS 67-1·67-2).
 * 콘솔은 lib 을 불러오지 않으므로(`comma`·`parseNum`·`cleanText` 와 같은 기존 규약) 사본을
 * 두고, 테스트가 같은 입력 묶음으로 두 자의 답을 글자까지 대조한다.
 *
 * 왜 화면도 이 자를 써야 하는가: 종전에 이 화면은 `Math.round(x * 100)` 로 적었다. 그 식은
 * **양 끝에서 거짓말을 한다** — 1000쌍 중 999쌍을 챗봇이 마무리했으면 「자동완결률 100%」가
 * 되어 상담사으로 넘어간 한 건이 사라지고, 반대로 1쌍만 마무리했으면 「0%」가 되어 그 한 건이
 * 사라진다. 운영자는 「100%」를 비율이 아니라 **「전부」라는 사실**로 읽고 그대로 보고서에
 * 옮겨 적는다(§13 이 금한 「없는 수」다). 그래서 0% 와 100% 는 실제로 0 과 전부일 때만 적는다.
 */
const PERCENT_UNDER = '0.1% 미만';
const PERCENT_OVER = '99.9% 초과';
function percentLabel(part: number, whole: number): string | null {
  if (!Number.isFinite(part) || !Number.isFinite(whole)) return null;
  if (whole <= 0 || part < 0) return null;
  if (part === 0) return '0%';
  if (part >= whole) return '100%';
  const pct = (part / whole) * 100;
  const n = Math.round(pct);
  if (n > 0 && n < 100) return `${n}%`;
  const one = Math.round(pct * 10) / 10;
  if (one <= 0) return PERCENT_UNDER;
  if (one >= 100) return PERCENT_OVER;
  return `${one}%`;
}

/**
 * **비율을 길이로 바꾸는 자** — 막대 하나의 길이다 (DS 67-3).
 *
 * 왜 한 자로 모으는가: 이 콘솔에는 비율로 길이를 정하는 막대가 세 자리 있었고 셋이 서로 달랐다.
 * 「많이 묻는 주제」 막대는 `Math.max(6, …)` 로 **바닥**을 두었는데(1건짜리 주제도 보인다),
 * 추세 차트의 두 막대에는 그 바닥이 없었다 — 7일 최대가 300건인 주 안에서 1건인 날은
 * `Math.round(1 / 300 * 100) = 0` 이라 **막대가 그려지지 않는다**. 대화 수는 막대 위에 글자로
 * 적어 주므로 바닥에 떠 있는 「1」로 읽을 수는 있지만, 색으로만 구분되는 **「상담사 전환 제안」 몫은
 * 적어 주는 수가 없어 통째로 사라진다** — 그 날 상담사에게 넘어간 대화가 그래프에서 0건이 된다.
 * 눈으로 훑는 운영자에게 그래프는 「언제 일이 있었나」를 보는 자리다.
 *
 * 0 은 0 이다(없는 것을 있다고 하지 않는다). 0 이 아닌 값은 **적어도 `min` 만큼** 보인다 —
 * 작은 값이 그만큼 길어 보이는 것은 아는 왜곡이고, 정확한 수는 막대 옆·`aria-label` 에 적는다
 * (「많이 묻는 주제」가 이미 택한 그 거래다). 모수가 없으면 길이도 없다.
 */
function barLen(part: number, whole: number, full: number, min: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || part <= 0 || whole <= 0) return 0;
  return Math.min(full, Math.max(min, Math.round((part / whole) * full)));
}
/** 추세 차트 막대의 바닥 — 높이 100단위(viewBox) 기준 2단위. 1건인 날이 사라지지 않을 만큼. */
const TREND_BAR_MIN = 2;
/** 「많이 묻는 주제」 막대의 바닥 — 칸 너비의 6%(종전부터 이 화면이 쓰던 값이다). */
const TOPIC_BAR_MIN = 6;

/**
 * **한국 날짜** 'YYYY-MM-DD' — 날짜만 적는 칸(귀속 이력 타임라인)이 쓴다 (DS 55-2).
 *
 * 왜 자르면 안 되는가: 기록의 `at` 은 ISO(UTC)다. `at.slice(0, 10)` 은 그 **UTC 날짜**라,
 * 한국 자정~오전 9시에 일어난 일이 **전날**로 적힌다(`2026-10-21T15:30:00Z` → 「2026-10-21」,
 * 실제로는 10월 22일 오전 0시 30분). 같은 변경을 변경 이력 표는 `timeLabel` 로 적으므로,
 * 한 사건이 두 화면에서 **다른 날**에 있었다 — 귀속은 정산 분쟁에서 가장 먼저 꺼내는 근거다.
 *
 * 원본은 `src/lib/kst.ts`(`kstDate`)이고, 콘솔은 lib 을 불러오지 않으므로(클라이언트 번들 ·
 * `kstMonthNow` 와 같은 이유) 계산식을 옮겨 적고 **테스트가 두 결과를 맞춰 고정한다**.
 * 읽을 수 없는 값에는 날짜를 **지어내지 않는다**(`kstDateTime` 과 같은 규칙 · DS 40-1) —
 * 종전에는 그 글자를 열 자만 잘라 그대로 화면에 올렸다.
 */
function kstDateLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '시각 모름';
  const v = new Date(d.getTime() + 9 * 60 * 60 * 1000); // KST = UTC+9, 일광절약시간 없음
  return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, '0')}-${String(v.getUTCDate()).padStart(2, '0')}`;
}

/**
 * 한국 시간 기준 이번 달 'YYYY-MM' — 정산 기준월의 기본값.
 * 원본은 `src/lib/kst.ts`(kstMonth)이며, 콘솔은 lib 을 불러오지 않으므로(클라이언트 번들 ·
 * MAX_DOC_CHARS 와 같은 이유) 계산식을 여기에 옮겨 적고 **테스트가 두 결과를 맞춰 고정한다**.
 * 어긋나면 화면은 「7월」을 보여주면서 서버는 다른 달을 기본값으로 계산한다.
 * 브라우저 시간대(`toISOString` = UTC, 해외에서 접속한 PC)에 기대지 않는 이유이기도 하다.
 */
function kstMonthNow(at: Date = new Date()): string {
  const d = new Date(at.getTime() + 9 * 60 * 60 * 1000); // KST = UTC+9, 일광절약시간 없음
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** 빈 상태 일러스트 — 장식이므로 스크린리더에서는 숨긴다. 색은 토큰만 쓴다. */
function EmptyArt({ kind }: { kind: 'kb' | 'chat' }) {
  return (
    <svg aria-hidden="true" focusable="false" width="120" height="84" viewBox="0 0 120 84" fill="none" style={{ display: 'block', margin: '0 auto 12px' }}>
      <rect x="14" y="14" width="92" height="58" rx="12" fill="var(--brand-50)" />
      {kind === 'kb' ? (
        <>
          <rect x="30" y="30" width="60" height="6" rx="3" fill="var(--brand)" opacity=".55" />
          <rect x="30" y="42" width="44" height="6" rx="3" fill="var(--brand)" opacity=".35" />
          <rect x="30" y="54" width="52" height="6" rx="3" fill="var(--brand)" opacity=".25" />
        </>
      ) : (
        <>
          <rect x="28" y="28" width="40" height="12" rx="6" fill="var(--surface)" stroke="var(--line-2)" />
          <rect x="52" y="46" width="40" height="12" rx="6" fill="var(--brand)" opacity=".55" />
        </>
      )}
    </svg>
  );
}

/**
 * 뒤 화면 스크롤을 잠근다 — 되돌리는 함수를 돌려준다(DS 26-1).
 *
 * 서랍·대화상자는 화면을 덮지만 **뒤 화면의 스크롤까지 막지는 않는다.** 흐린 배경 위에서 휠을
 * 굴리면 뒤의 표가 흘러가고, 서랍 본문의 끝에서 더 굴리면 그 스크롤이 뒤 화면으로 넘어간다.
 * 닫고 나면 눌렀던 행은 화면 밖이고, 돌려준 초점은 보이지 않는 곳에 있다.
 * 고객사 사이트에서는 이미 이렇게 하고 있었다(`public/embed.js` 의 `lockHost` — 전체화면 상담창이
 * 열린 동안 호스트 페이지를 잠근다). 같은 방식을 우리 콘솔에도 쓴다.
 *
 * 잠글 때의 스크롤 위치와 **원래 인라인 스타일**을 기억해 두었다가 풀 때 그대로 되돌린다 —
 * 덮개가 겹쳐 열려도(서랍 위의 확인 대화상자) 나중에 열린 것부터 풀리므로 값이 어긋나지 않는다.
 * 스크롤바가 사라지면 본문이 그만큼 넓어져 표가 다시 배치되므로(화면이 덜컥 움직인다)
 * 사라진 폭만큼 오른쪽을 메워 둔다.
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

/** 덮개가 열려 있는 동안만 잠근다 — 잠금의 수명이 덮개의 수명과 정확히 같다(DS 26-1). */
function useScrollLock() {
  useEffect(() => {
    try {
      return lockPageScroll(window, document);
    } catch {
      return undefined; // 스크롤을 잠그지 못해도 덮개 자체는 열린다
    }
  }, []);
}

/**
 * 지금 누른 키가 **한글을 조합하는 중**인가 (DS 41-2).
 *
 * 한국어 입력기(IME)에서 `Enter`·`Escape` 는 글자를 만드는 키다 — Enter 는 조합 중인 음절을
 * 확정하고 Escape 는 그 음절을 취소한다. 이때도 keydown 은 그대로 올라오므로, 키 **이름만** 보고
 * 화면을 조작하면 운영자가 「환불」을 치는 중에 검색 결과로 뛰고 적던 검색어가 지워진다.
 * 글자를 만드는 키에는 화면이 반응하지 않아야 한다.
 *
 * 두 모양을 모두 받는다 — React 합성 이벤트는 `nativeEvent.isComposing`, `window` 리스너가 받는
 * 네이티브 `KeyboardEvent` 는 `isComposing` 이다(한쪽만 보면 나머지 자리에서 조용히 무효가 된다).
 *
 * 위젯(`src/components/ChatWidget.tsx`)의 **같은 사본**이다 — 콘솔은 lib·위젯을 불러오지 않으므로
 * (`kstMonthNow`·`lockPageScroll` 과 같은 기존 규약) 테스트가 두 쪽을 글자까지 대조한다.
 */
function composingKey(e: { isComposing?: boolean; nativeEvent?: { isComposing?: boolean } }): boolean {
  return Boolean(e.nativeEvent ? e.nativeEvent.isComposing : e.isComposing);
}

/** 세로로 넘치는가 — 넘치는 상자에만 초점을 준다(DS 26-2). */
function overflowsY(el: { scrollHeight: number; clientHeight: number }) {
  return el.scrollHeight - el.clientHeight > 1;
}

/**
 * 세로로 넘치는 상자는 **키보드로도** 스크롤할 수 있어야 한다 — DS 26-2.
 *
 * DS 9-1 이 가로 넘침(`ScrollX`)에 세운 규칙과 같다: 스크롤 영역 안에 초점 받을 것이 없으면
 * 휠·손가락 없이는 끝까지 읽을 수 없다. 서랍 본문은 말풍선·타임라인뿐이라 Tab 이 닿지 않고,
 * 화살표 키는 초점이 있는 곳(머리의 닫기 버튼) 기준으로 **뒤 화면**을 굴린다 —
 * 뒤 화면을 잠그면(DS 26-1) 그나마 있던 그 길까지 사라지므로 둘은 함께 고쳐야 한다.
 *
 * 넘치는지는 실제로 재서 정한다 — 넘치지 않는데 Tab 이 멈추면 그 자체가 방해다.
 * 내용이 늘어나면(말풍선 추가) 다시 재야 하므로 `signal` 이 바뀔 때마다 측정한다.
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
 * 넘치는 동안에만 붙는 초점 속성 — 넘치지 않는 상자는 Tab 순서에 끼지 않는다(DS 26-2).
 * 이미 이름이 있는 상자(`role="log"` 의 대화 목록)에는 초점만 준다 — 역할을 덮으면
 * 「새 말풍선을 읽어 주는 영역」이라는 뜻이 사라진다. 이름이 없는 상자에는 `ScrollX` 와 같은
 * 방식으로 역할·이름을 함께 준다(초점이 갔을 때 무엇을 스크롤하는지 들려야 한다).
 */
function scrollFocusProps(scrollable: boolean, label?: string) {
  if (!scrollable) return {};
  return label ? { tabIndex: 0, role: 'region', 'aria-label': `${label}, 세로로 스크롤할 수 있습니다` } : { tabIndex: 0 };
}

/**
 * 폼에 **아직 저장하지 않은 내용**이 남아 있는가 (DS 27-2).
 *
 * 기준선(마지막으로 **프로그램이** 채운 값 — 수정 시작·저장 완료·취소)과 값만 비교한다. 사용자가
 * 치는 것은 기준선을 옮기지 않으므로, 둘이 다르면 그 차이가 곧 「적던 내용」이다.
 * 앞뒤 공백만의 차이는 적은 것으로 보지 않는다 — 칸을 눌렀다 지운 것 때문에 확인이 뜨면
 * 그 확인은 금세 읽지 않고 누르는 것이 되고, 정작 삭제 확인(DS 5-4)까지 함께 무뎌진다.
 */
function formDirty<T extends object>(cur: T, base: T): boolean {
  // 같은 모양끼리만 견준다(`T` 하나) — 다른 폼의 기준선과 대조하면 늘 「적던 내용이 있다」가 된다.
  const c = cur as Record<string, unknown>;
  const z = base as Record<string, unknown>;
  const keys = Object.keys(c).concat(Object.keys(z).filter((k) => !(k in c)));
  for (const k of keys) {
    const a = c[k];
    const b = z[k];
    // 체크박스처럼 값이 둘뿐인 칸은 공백을 다듬을 것이 없다 — 그대로 견준다.
    if (typeof a === 'boolean' || typeof b === 'boolean') {
      if (a !== b) return true;
      continue;
    }
    if (String(a ?? '').trim() !== String(b ?? '').trim()) return true;
  }
  return false;
}

/** 확인 대화상자에 넘길 내용. `resolve` 는 버튼을 누르면 호출된다. */
type ConfirmReq = {
  title: string;
  body: string;
  /** 지우는 대상 이름 등, 무엇에 대한 동작인지 한 줄로. 없으면 생략한다. */
  target?: string;
  confirmLabel: string;
  resolve: (ok: boolean) => void;
};

/**
 * 확인 대화상자 — 되돌릴 수 없는 동작(삭제·초기화) 앞에 세운다.
 * 브라우저 기본 `confirm()` 을 대신한다: 기본 대화상자는 브랜드를 따르지 않고 주소가 함께 노출돼
 * 「같은 회사 제품」으로 보이지 않으며, 무엇을 지우는지 강조할 수단도 없다(DS 5-4).
 * 기본 초점은 취소에 둔다 — Enter 를 눌러 실수로 지우지 않게.
 */
function ConfirmDialog({ req }: { req: ConfirmReq }) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useScrollLock();
  useEffect(() => { cancelRef.current?.focus(); }, []);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.stopPropagation(); req.resolve(false); return; }
    if (e.key !== 'Tab' || !panelRef.current) return;
    const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>('button')).filter((el) => !el.hasAttribute('disabled'));
    if (items.length === 0) return;
    const firstEl = items[0];
    const lastEl = items[items.length - 1];
    if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
    else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
  };

  return (
    <div className="ac-modal-root">
      <div className="ac-modal-bg" onClick={() => req.resolve(false)} aria-hidden="true" />
      <div
        ref={panelRef}
        className="ac-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ac-confirm-title"
        aria-describedby="ac-confirm-body"
        onKeyDown={onKeyDown}
      >
        <div className="ac-modal-icon" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 16 16" fill="none" focusable="false">
            <path d="M8 5.2v3.4M8 11.1h.01M6.9 2.4 1.9 11a1.3 1.3 0 0 0 1.1 1.9h10a1.3 1.3 0 0 0 1.1-1.9L9.1 2.4a1.3 1.3 0 0 0-2.2 0z" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <h2 id="ac-confirm-title" style={{ fontSize: 15, fontWeight: 800, letterSpacing: '-.01em' }}>{req.title}</h2>
        {req.target && (
          <p style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink)', marginTop: 8, background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: 'var(--r-sm)', padding: '8px 8px', wordBreak: 'break-all' }}>
            {req.target}
          </p>
        )}
        <p id="ac-confirm-body" style={{ fontSize: 13, lineHeight: 1.6, color: 'var(--sub)', marginTop: 8 }}>{req.body}</p>
        <div className="ac-modal-foot">
          <button ref={cancelRef} type="button" style={{ ...S.btnGhost, background: 'var(--bg)', color: 'var(--sub)', minHeight: 40 }} onClick={() => req.resolve(false)}>
            취소
          </button>
          <button type="button" style={{ ...S.btn, background: 'var(--danger)', minHeight: 40 }} onClick={() => req.resolve(true)}>
            {req.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * 최근 대화 상세 서랍 — 같은 대화(세션)의 주제·근거·상담사 전환 여부를 보여준다.
 *
 * **이 화면에 들어 있는 만큼만 보여 준다** (DS 71-3). 콘솔은 전체 기록이 아니라 최근 한 묶음을
 * 받아 두고 그중 이 대화의 것을 고른다 — 종전에는 그렇게 고른 수를 「주고받은 메시지 n쌍」이라
 * 적고 그 토막의 첫 시각을 대화가 시작된 때처럼 적었다. 보관된 수(`kept`)가 더 많으면
 * **그 사실을 적는다**(DS 31-3·43-3 과 같은 규칙 — 보여 준 수를 전체라고 말하지 않는다).
 */
function ConversationDrawer({
  sessionId, turns, kept, ticket, onClose, onOpenTicket, closeRef,
}: {
  sessionId: string;
  turns: TurnView[];
  /** 서버가 보관 중인 이 대화의 턴 수. 모르면 0 — 그때는 받은 만큼이 우리가 아는 전부다. */
  kept: number;
  ticket: TicketView | undefined;
  onClose: () => void;
  onOpenTicket: () => void;
  closeRef: RefObject<HTMLButtonElement | null>;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useScrollLock();
  // 말풍선뿐인 본문이라 넘치는 동안에는 목록 자체가 초점을 받아야 한다(DS 26-2).
  const [bodyRef, bodyScrolls] = useScrollableY<HTMLDivElement>(turns.length);
  const escalated = turns.some((t) => t.escalate);
  // 이 대화에서 가린 개인정보의 종류(중복 없이) — 서버가 붙여 보낸 이름을 모은다 (DS 39-1).
  const piiLabels = Array.from(new Set(turns.flatMap((t) => t.piiLabels ?? [])));
  const channel = turns[0]?.channel ?? '';
  // 한 대화(세션)는 한 고객사의 위젯에서만 들어온다 — 첫 턴이 말하는 대로 적는다(DS 36-1).
  const tenantName = turns[0]?.tenantLabel || UNNAMED_TENANT;
  const first = turns[0]?.at;
  const last = turns[turns.length - 1]?.at;
  /** 보관된 것보다 적게 받았는가 — 그러면 아래 말풍선은 **대화의 뒷토막**이다 (DS 71-3). */
  const partial = kept > turns.length;

  // 초점 순환(Tab/Shift+Tab 이 서랍 밖으로 나가지 않는다). ESC 는 부모가 처리한다.
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !panelRef.current) return;
    // `aria-disabled` 버튼은 초점을 받을 수 있으므로 목록에 남긴다 — 진행 중에도 순환이 끊기지 않는다(DS 8-1).
    const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>('button,[href],input,textarea,select,[tabindex]:not([tabindex="-1"])'))
      .filter((el) => !el.hasAttribute('disabled'));
    if (items.length === 0) return;
    const firstEl = items[0];
    const lastEl = items[items.length - 1];
    if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
    else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
  };

  return (
    <div className="ac-drawer-root">
      <div className="ac-drawer-bg" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        className="ac-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ac-drawer-title"
        onKeyDown={onKeyDown}
      >
        <div className="ac-drawer-head">
          <div style={{ minWidth: 0 }}>
            <h2 id="ac-drawer-title" style={{ fontSize: 15, fontWeight: 800, letterSpacing: '-.01em' }}>대화 상세</h2>
            {/* 토막만 들고 있으면 시각 앞에 「…」를 세운다 — 그 시각은 대화가 시작된 때가 아니다(DS 71-3). */}
            <p style={{ fontSize: 13, color: 'var(--mut)', marginTop: 2 }}>
              대화 {shortSession(sessionId)}, {tenantName}, {CHANNEL_LABELS[channel] || channel || '채널 미상'}
              {first && last ? `, ${partial ? '…' : ''}${timeLabel(first)}${first !== last ? ` ~ ${timeLabel(last)}` : ''}` : ''}
            </p>
          </div>
          <button ref={closeRef} type="button" className="ac-iconbtn" onClick={onClose} aria-label="상세 닫기">
            <svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </button>
        </div>

        <div className="ac-drawer-meta">
          {/* 보여 준 수를 대화 전체라고 말하지 않는다 (DS 71-3). */}
          <span className="ac-pill">{partial ? `최근 ${turns.length}쌍, 보관 ${kept}쌍` : `주고받은 메시지 ${turns.length}쌍`}</span>
          <span className="ac-pill" style={escalated ? TONE.warn : TONE.ok}>
            {escalated ? '상담사 전환 제안됨' : '자동 응대로 완료'}
          </span>
          {ticket && <span className="ac-pill">접수 {TICKET_STATUS_LABELS[ticket.status]}</span>}
          {/* 가린 것이 있으면 그 사실을 말한다 — 말풍선의 `***` 가 고객이 쓴 글자가 아니다(DS 39-1). */}
          {piiLabels.length > 0 && <span className="ac-pill" style={TONE.brand}>{piiNotice(piiLabels)}</span>}
        </div>

        <div ref={bodyRef} className="ac-drawer-body" role="log" aria-label="대화 내용" {...scrollFocusProps(bodyScrolls)}>
          {/* 앞선 대화가 이 화면에 없다는 사실을 **말풍선 위에** 적는다 — 스크롤 맨 위가 대화의
              시작이 아니다(DS 71-3). 보관 한도에 밀린 앞쪽은 서버에도 없다(DS 43-1). */}
          {partial && (
            <p style={{ fontSize: 13, color: 'var(--sub)', background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: 8, padding: '8px 8px', marginBottom: 12 }}>
              이 화면에는 최근 {turns.length}쌍만 들어 있습니다. 이 대화로 보관 중인 기록은 {kept}쌍입니다.
            </p>
          )}
          {turns.map((t) => (
            <div key={t.id} className="ac-turn">
              <div className="ac-bubble ac-bubble-user">
                <span className="ac-bubble-who">고객</span>
                <p>{t.message}</p>
              </div>
              <div className="ac-bubble ac-bubble-bot">
                <span className="ac-bubble-who">챗봇</span>
                <p>{t.reply}</p>
                <div className="ac-bubble-tags">
                  <span className="ac-pill">{t.intentLabel || UNNAMED_TOPIC}</span>
                  <span className="ac-pill">{sourceView(t.source)}</span>
                  {t.escalate && <span className="ac-pill" style={TONE.warn}>상담사 전환 제안</span>}
                  <span style={{ fontSize: 13, color: 'var(--mut)', marginLeft: 'auto' }}>{timeLabel(t.at)}</span>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="ac-drawer-foot">
          {ticket ? (
            <button type="button" style={S.btn} onClick={onOpenTicket}>상담사 전환 요청 보기</button>
          ) : (
            <span style={{ fontSize: 13, color: 'var(--mut)' }}>이 대화에서 접수된 상담사 전환 요청은 없습니다.</span>
          )}
          <button type="button" style={{ ...S.btnGhost, marginLeft: 'auto' }} onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
}

/** 상담사 전환 요청 상세 서랍 — 고객의 마지막 말·사유·이관 요약·연락처(마스킹)·처리 상태 변경. */
function TicketDrawer({
  ticket, hasConversation, busy, onClose, onStatus, onOpenConversation, closeRef,
}: {
  ticket: TicketView;
  hasConversation: boolean;
  busy: boolean;
  onClose: () => void;
  onStatus: (status: TicketView['status']) => void;
  onOpenConversation: () => void;
  closeRef: RefObject<HTMLButtonElement | null>;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [showContact, setShowContact] = useState(false);
  useScrollLock();
  // 이관 요약이 길면 본문이 넘친다 — 「보기」 하나만으로는 그 아래까지 닿지 못한다(DS 26-2).
  const [bodyRef, bodyScrolls] = useScrollableY<HTMLDivElement>(showContact);
  const t = ticket;
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !panelRef.current) return;
    // `aria-disabled` 버튼은 초점을 받을 수 있으므로 목록에 남긴다 — 진행 중에도 순환이 끊기지 않는다(DS 8-1).
    const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>('button,[href],input,textarea,select,[tabindex]:not([tabindex="-1"])'))
      .filter((el) => !el.hasAttribute('disabled'));
    if (items.length === 0) return;
    const firstEl = items[0];
    const lastEl = items[items.length - 1];
    if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
    else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
  };
  const reasonLabel = t.reasonCode ? (HANDOFF_REASON_LABELS[t.reasonCode] ?? t.reasonCode) : t.reason;

  return (
    <div className="ac-drawer-root">
      <div className="ac-drawer-bg" onClick={onClose} aria-hidden="true" />
      <div ref={panelRef} className="ac-drawer" role="dialog" aria-modal="true" aria-labelledby="ac-ticket-title" onKeyDown={onKeyDown}>
        <div className="ac-drawer-head">
          <div style={{ minWidth: 0 }}>
            <h2 id="ac-ticket-title" style={{ fontSize: 15, fontWeight: 800, letterSpacing: '-.01em' }}>
              상담사 전환 요청 <span title={t.id} style={{ fontWeight: 600, color: 'var(--sub)' }}>{shortTicket(t.id)}</span>
            </h2>
            <p style={{ fontSize: 13, color: 'var(--mut)', marginTop: 2 }}>
              접수 {timeLabel(t.createdAt)}, 마지막 변경 {timeLabel(t.updatedAt)}, 대화 {shortSession(t.sessionId)}
            </p>
            {/* 전화를 걸기 전에 가장 먼저 알아야 하는 값 — 어느 회사 손님인가(DS 36-2). */}
            <p style={{ fontSize: 13, color: 'var(--sub)', marginTop: 2, fontWeight: 700 }}>
              고객사: {t.tenantLabel || UNNAMED_TENANT}
            </p>
          </div>
          <button ref={closeRef} type="button" className="ac-iconbtn" onClick={onClose} aria-label="상세 닫기">
            <svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </button>
        </div>

        <div className="ac-drawer-meta">
          <span className="ac-pill" style={TICKET_STATUS_TONE[t.status]}>{TICKET_STATUS_LABELS[t.status]}</span>
          <span className="ac-pill">사유: {reasonLabel}</span>
          {t.contact
            ? <span className="ac-pill">연락처 남김</span>
            : <span className="ac-pill" style={TONE.mute}>{t.contactPurgedAt ? '연락처 파기됨' : '연락처 없음'}</span>}
        </div>

        <div ref={bodyRef} className="ac-drawer-body" {...scrollFocusProps(bodyScrolls, '요청 내용')}>
          <span className="ac-rulekey">고객이 마지막으로 한 말</span>
          {t.message ? (
            <div className="ac-bubble ac-bubble-user" style={{ marginBottom: 16 }}>
              <span className="ac-bubble-who">고객</span>
              <p>{t.message}</p>
              {/* 본문은 저장될 때 가려진다 — 그 사실을 말하지 않으면 `***` 를 고객이 쓴 줄 안다(DS 39-2). */}
              {piiNotice(t.piiLabels) && (
                <p style={{ fontSize: 13, color: 'var(--mut)', marginTop: 6 }}>
                  {piiNotice(t.piiLabels)} 연락처는 아래 칸에서 확인합니다.
                </p>
              )}
            </div>
          ) : (
            <p style={{ fontSize: 13, color: 'var(--mut)', marginBottom: 16 }}>남긴 메시지가 없습니다.</p>
          )}

          <span className="ac-rulekey">연락처</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
            {t.contact ? (
              <>
                <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink)', fontVariantNumeric: 'tabular-nums' }}>
                  {showContact ? t.contact : maskContact(t.contact)}
                </span>
                <button type="button" className="ac-linkbtn" aria-pressed={showContact} onClick={() => setShowContact((v) => !v)}>
                  {showContact ? '가리기' : '보기'}
                </button>
                <span style={{ fontSize: 13, color: 'var(--mut)', flexBasis: '100%' }}>연락 목적으로만 쓰고 다른 곳에 옮겨 적지 마세요.</span>
              </>
            ) : t.contactPurgedAt ? (
              <span style={{ fontSize: 13, color: 'var(--sub)' }}>
                상담이 끝나 <strong style={{ fontWeight: 700 }}>{timeLabel(t.contactPurgedAt)}</strong> 에 파기했습니다(개인정보처리방침 4조). 되살릴 수 없습니다.
              </span>
            ) : (
              <span style={{ fontSize: 13, color: 'var(--mut)' }}>고객이 연락처 없이 접수했습니다. 대화 기록으로 맥락을 확인하세요.</span>
            )}
          </div>

          <span className="ac-rulekey">이관 요약</span>
          {t.summary ? (
            <div className="ac-summary">{t.summary}</div>
          ) : (
            <p style={{ fontSize: 13, color: 'var(--mut)' }}>요약이 만들어지지 않았습니다.</p>
          )}
          {t.note && (
            <>
              <span className="ac-rulekey" style={{ marginTop: 16 }}>메모</span>
              <p style={{ fontSize: 14, color: 'var(--ink)', whiteSpace: 'pre-wrap' }}>{t.note}</p>
            </>
          )}
        </div>

        <div className="ac-drawer-foot" style={{ flexWrap: 'wrap' }}>
          {t.status === 'open' && (
            <button type="button" {...busyBtn(busy, busy, S.btn)} onClick={() => onStatus('in_progress')}>상담 시작</button>
          )}
          {t.status === 'in_progress' && (
            <button type="button" {...busyBtn(busy, busy, S.btn)} onClick={() => onStatus('resolved')}>완료 처리</button>
          )}
          {(t.status === 'open' || t.status === 'in_progress') && (
            <button type="button" className="ac-linkbtn" data-tone="danger" {...busyBtn(busy, busy, {})} onClick={() => onStatus('canceled')}>취소</button>
          )}
          {(t.status === 'resolved' || t.status === 'canceled') && (
            <button type="button" {...busyBtn(busy, busy)} onClick={() => onStatus('open')}>다시 열기</button>
          )}
          {/* 「전체」라고 적지 않는다 — 이 콘솔이 들고 있는 것은 최근 한 묶음뿐이다(DS 71-3). */}
          {hasConversation && (
            <button type="button" className="ac-linkbtn" onClick={onOpenConversation}>이 대화 보기</button>
          )}
          <button type="button" style={{ ...S.btnGhost, marginLeft: 'auto' }} onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
}

/** 고객사 상세 서랍 — 계약 정보와 귀속 이력(누가 언제 어떤 근거로 바꿨는지)을 시간순으로 보여준다. */
function AccountDrawer({
  account, partnerName, canWrite, onClose, onEdit, closeRef,
}: {
  account: AccountView;
  partnerName: (id: string | null) => string;
  canWrite: boolean;
  onClose: () => void;
  onEdit: () => void;
  closeRef: RefObject<HTMLButtonElement | null>;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useScrollLock();
  // 귀속 이력이 쌓이면 타임라인이 길어진다 — 그 안에는 초점 받을 것이 없다(DS 26-2).
  const [bodyRef, bodyScrolls] = useScrollableY<HTMLDivElement>(account.attribution.length);
  const a = account;
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !panelRef.current) return;
    // `aria-disabled` 버튼은 초점을 받을 수 있으므로 목록에 남긴다 — 진행 중에도 순환이 끊기지 않는다(DS 8-1).
    const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>('button,[href],input,textarea,select,[tabindex]:not([tabindex="-1"])'))
      .filter((el) => !el.hasAttribute('disabled'));
    if (items.length === 0) return;
    const firstEl = items[0];
    const lastEl = items[items.length - 1];
    if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
    else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
  };
  /**
   * 읽을 수 없는 시각이 **줄 세우기를 흔들지 않게** 한다 (DS 55-2).
   * 종전 비교식은 그런 값에서 `NaN` 을 돌려줬다 — 비교가 일관되지 않으면 정렬 결과는
   * 엔진이 정하는 대로이고, 멀쩡한 줄들의 앞뒤까지 함께 흔들린다. 읽을 수 없는 줄은
   * 버리지 않고 맨 뒤에 세운다(그 줄도 「누가 무엇을 바꿨는가」의 근거다).
   */
  const instant = (v: string) => {
    const t = new Date(v).getTime();
    return Number.isNaN(t) ? -Infinity : t;
  };
  const history = a.attribution.slice().sort((x, y) => {
    const bx = instant(x.at);
    const by = instant(y.at);
    return bx === by ? 0 : by - bx;
  });

  return (
    <div className="ac-drawer-root">
      <div className="ac-drawer-bg" onClick={onClose} aria-hidden="true" />
      <div ref={panelRef} className="ac-drawer" role="dialog" aria-modal="true" aria-labelledby="ac-account-title" onKeyDown={onKeyDown}>
        <div className="ac-drawer-head">
          <div style={{ minWidth: 0 }}>
            <h2 id="ac-account-title" style={{ fontSize: 15, fontWeight: 800, letterSpacing: '-.01em' }}>{a.name}</h2>
            <p style={{ fontSize: 13, color: 'var(--mut)', marginTop: 2 }}>
              {a.partnerId ? `${partnerName(a.partnerId)} 귀속` : '직접 계약'}, {SOURCE_LABELS[a.source] ?? '미확인'}
            </p>
          </div>
          <button ref={closeRef} type="button" className="ac-iconbtn" onClick={onClose} aria-label="상세 닫기">
            <svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </button>
        </div>

        <div className="ac-drawer-meta">
          <span className="ac-pill" style={ACCOUNT_STATUS_TONE[a.status]}>{ACCOUNT_STATUS_LABELS[a.status]}</span>
          <span className="ac-pill">{a.contractedAt ? `계약일 ${a.contractedAt}` : '계약일 없음'}</span>
          <span className="ac-pill" style={typeof a.monthlyFeeKrw === 'number' ? undefined : TONE.mute}>
            월 {wonLabel(a.monthlyFeeKrw)}
          </span>
        </div>

        <div ref={bodyRef} className="ac-drawer-body" {...scrollFocusProps(bodyScrolls, '계약 정보와 귀속 이력')}>
          <span className="ac-rulekey">계약 정보</span>
          <dl className="ac-dl" style={{ gridTemplateColumns: '84px minmax(0,1fr)', marginBottom: 16 }}>
            <dt>귀속</dt><dd>{partnerName(a.partnerId)}</dd>
            <dt>유입 경로</dt><dd>{SOURCE_LABELS[a.source] ?? '미확인'}</dd>
            <dt>고원 담당</dt><dd>{a.ownerName || <span style={{ color: 'var(--mut)' }}>미지정</span>}</dd>
            <dt>월 이용료</dt><dd>{wonLabel(a.monthlyFeeKrw)}{typeof a.monthlyFeeKrw !== 'number' && <span style={{ color: 'var(--mut)' }}> (정산 합계에서 제외됩니다)</span>}</dd>
            {a.memo && <><dt>메모</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{a.memo}</dd></>}
          </dl>

          <span className="ac-rulekey">귀속 이력 {history.length}건</span>
          {history.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--mut)' }}>아직 기록된 이력이 없습니다. 귀속을 바꾸면 여기에 근거와 함께 남습니다.</p>
          ) : (
            <ol className="ac-timeline">
              {history.map((h, idx) => (
                <li key={idx} className="ac-tl-item">
                  <span className="ac-tl-dot" aria-hidden="true" />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 13, color: 'var(--mut)', fontVariantNumeric: 'tabular-nums' }}>{kstDateLabel(h.at)}</span>
                      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>
                        {partnerName(h.fromPartnerId)} <span aria-hidden="true" style={{ color: 'var(--mut)' }}>→</span><span className="ac-srhide">에서</span> {partnerName(h.toPartnerId)}
                      </span>
                      <span className="ac-pill" style={{ background: 'var(--bg)', color: 'var(--sub)' }}>{SOURCE_LABELS[h.source] ?? '미확인'}</span>
                      {h.authed && <span className="ac-pill" style={TONE.ok}>인증됨</span>}
                    </div>
                    {h.note && <p style={{ fontSize: 13, color: 'var(--sub)', marginTop: 4, whiteSpace: 'pre-wrap' }}>{h.note}</p>}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="ac-drawer-foot">
          {canWrite && <button type="button" style={S.btn} onClick={onEdit}>수정</button>}
          <button type="button" style={{ ...S.btnGhost, marginLeft: 'auto' }} onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
}

function KpiCard({ label, value, note, empty, loading, urgent, children }: { label: string; value: string; note: string; empty?: boolean; loading?: boolean; urgent?: boolean; children?: ReactNode }) {
  return (
    <div className="ac-kpicard" data-urgent={urgent ? 'true' : undefined}>
      <div className="ac-kpilabel">{label}</div>
      {loading ? (
        // 불러오는 동안은 값을 단정하지 않는다 — 「측정 중」은 데이터가 없을 때만 쓴다.
        <div className="ac-kpivalue" aria-hidden="true"><Skeleton w="46%" h={26} style={{ marginTop: 6 }} /></div>
      ) : (
        <div className="ac-kpivalue" data-empty={empty ? 'true' : undefined}>{value}</div>
      )}
      <div className="ac-kpinote">{note}</div>
      {children}
    </div>
  );
}

/** 자리 표시 막대 — 장식이므로 스크린리더에서 숨긴다(문장은 SkeletonRows 가 하나만 읽힌다). */
function Skeleton({ w = '100%', h = 12, style }: { w?: number | string; h?: number; style?: React.CSSProperties }) {
  return <span className="ac-skel" aria-hidden="true" style={{ width: w, height: h, ...style }} />;
}

/** 표·목록이 오기 전의 자리 표시 — 빈 상태 문구를 먼저 보이지 않게 한다(불러오는 중 ≠ 0건). */
function SkeletonRows({ rows = 4, label }: { rows?: number; label: string }) {
  const widths = ['52%', '38%', '46%', '34%', '42%', '30%'];
  return (
    <div className="ac-skelrows" role="status" aria-live="polite" aria-busy="true">
      <span className="ac-srhide">{label}</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="ac-skelrow">
          <Skeleton w={widths[i % widths.length]} h={13} />
          <Skeleton w="16%" h={11} />
          <Skeleton w="12%" h={11} />
        </div>
      ))}
    </div>
  );
}

/**
 * ── 행이 많아진 뒤의 표 (DS 31-1·31-2) ──
 *
 * 콘솔의 표 8장은 모두 「자료 열 몇 건」을 전제로 그려졌다 — 거른 행을 **등록순으로 전부** 그리고,
 * 끝이 없다. 운영 반년이면 안내 자료 수백 건·접수 수천 건이 한 화면에 쌓이고, 그 안에서
 * 「오래 기다린 접수」·「수수료가 큰 고객사」를 찾는 길이 브라우저 찾기(Ctrl+F)밖에 없다.
 *
 * 기준 원본(`callbot-portal/public/admin.html`)은 같은 문제를 이미 겪고 두 가지를 넣어 두었다 —
 * 헤더 클릭 정렬(B91: 「콘솔 표에는 정렬 기능이 전혀 없어 행이 많아지면 원하는 값을 찾기 어려웠음」,
 * `aria-sort`·Enter/Space·숫자/한국어 비교)과 15행 페이저(`총 N건 · p/pages 페이지`).
 * 색·카드·표 머리 규격만 이식하고 **표를 다루는 기능**은 가져오지 않았던 자리다(DS 25-1 과 같은 종류의 누락).
 */
const TABLE_PAGE_ROWS = 15;
type SortDir = 'asc' | 'desc';
interface SortState { col: string; dir: SortDir }
type Cell = string | number | null | undefined;
type SortCols<T> = Record<string, (r: T) => Cell>;

/**
 * **이 콘솔에서 이름으로 줄을 세우는 단 하나의 자** — 원본은 `src/lib/order.ts`(`compareText`)
 * (DS 64-2). 콘솔은 lib 을 불러오지 않으므로(`searchNorm`·`cleanText` 와 같은 기존 규약)
 * 사본을 두고, 테스트가 같은 입력으로 두 자의 결과를 대조해 갈라지면 실패시킨다.
 *
 * 종전에는 표 머리칸만 이 자(`ko` + `numeric`)였고, 바로 위의 분류 거르개는 코드포인트 순
 * (`[...cats].sort()`), 고객사 목록은 `ko` 만(자리수를 보지 않는다)이었다 — 한 화면 안에서
 * **거르개와 표가 서로 다른 차례**로 섰다(코드포인트는 영문 대문자를 한글보다 앞에 둔다).
 */
function compareText(a: string | null | undefined, b: string | null | undefined): number {
  return String(a ?? '').localeCompare(String(b ?? ''), 'ko', { numeric: true });
}

/**
 * 셀 하나의 비교. 숫자는 숫자로, 글자는 `compareText`(한국어 사전 순 + 자리수대로 — 「2건」과
 * 「10건」이 자리수대로 선다). **빈 값은 방향과 무관하게 뒤로 보낸다**: 미입력(「—」)이 위로
 * 몰리면 오름차순 첫 장이 빈 칸으로 가득 차, 정렬한 사람이 보려던 값은 어느 장에도 보이지 않는다.
 */
function compareCell(a: Cell, b: Cell, dir: SortDir): number {
  const empty = (v: Cell) => v === null || v === undefined || v === '';
  if (empty(a) && empty(b)) return 0;
  if (empty(a)) return 1;
  if (empty(b)) return -1;
  const r = typeof a === 'number' && typeof b === 'number' ? a - b : compareText(String(a), String(b));
  return dir === 'asc' ? r : -r;
}

/**
 * 고른 열로 정렬한 **사본**. 고른 열이 없으면 원래 순서를 그대로 돌려준다 —
 * 기본 순서가 뜻을 가진 표가 있다(접수는 최신순, 고객사는 이름순). 같은 값끼리는 원래 순서를
 * 지킨다(`Array.prototype.sort` 는 안정 정렬이다) — 정렬을 걸 때마다 같은 값들이 섞이면
 * 「방금 본 행이 어디로 갔는가」를 매번 다시 찾게 된다.
 */
function sortRows<T>(rows: T[], sort: SortState | undefined, cols: SortCols<T>): T[] {
  const pick = sort ? cols[sort.col] : undefined;
  if (!sort || !pick) return rows;
  return rows.slice().sort((x, y) => compareCell(pick(x), pick(y), sort.dir));
}

/** 「몇 건 중 몇 번째 줄을 보고 있는가」 — 페이저가 말하는 것은 이 숫자뿐이다. */
interface PageInfo { page: number; pages: number; total: number; from: number; to: number }

/**
 * 한 장 잘라낸다. 들어온 `page` 가 범위를 넘으면(거르고 나니 장 수가 줄었다) 마지막 장으로 끌어온다 —
 * 빈 장을 보여 주면 「조건에 맞는 것이 없다」와 구분할 수 없다.
 */
function pageSlice<T>(rows: T[], page: number, size = TABLE_PAGE_ROWS): PageInfo & { rows: T[] } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const cur = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const from = (cur - 1) * size;
  const slice = rows.slice(from, from + size);
  return { rows: slice, page: cur, pages, total: rows.length, from: rows.length ? from + 1 : 0, to: from + slice.length };
}

/**
 * 정렬되는 머리칸. 글자는 그대로 두고(`th` 의 접근 이름이 「질문 기준으로 정렬」로 길어지면
 * 셀마다 그 문장이 따라 읽힌다) 방향은 `aria-sort` 로 알린다 — 화면에는 ↕/↑/↓ 글리프가 붙는다
 * (색이 아니라 **글자**라서 고대비·흑백 인쇄에서도 남는다).
 */
function SortTh({ label, col, sort, onSort, className, width, align }: {
  label: string;
  col: string;
  sort: SortState | undefined;
  onSort: (col: string) => void;
  className?: string;
  width?: number;
  /** 금액 열처럼 값이 오른쪽에 붙는 열 — 머리칸도 같은 쪽에 선다. */
  align?: 'right';
}) {
  const active = sort?.col === col;
  return (
    <th
      scope="col"
      className={`ac-th-sort${className ? ` ${className}` : ''}`}
      style={width ? { width } : undefined}
      aria-sort={active ? (sort?.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <button
        type="button"
        className={`ac-sortbtn${align === 'right' ? ' ac-sortbtn-right' : ''}`}
        title={`${label} 기준으로 정렬`}
        onClick={() => onSort(col)}
      >
        {label}
      </button>
    </th>
  );
}

/**
 * 표 아래 페이저. 장이 하나면 아무것도 그리지 않는다 — 없는 조작을 보이면 그 자체가 방해다.
 *
 * `disabled` 를 쓰지 않는다(DS 8-1): 키보드로 「다음」을 눌러 마지막 장에 닿는 순간 그 버튼이
 * 비활성이 되면 초점이 본문 밖으로 떨어져 화면 맨 위부터 Tab 을 다시 눌러야 한다.
 * 끝에서는 `aria-disabled` 로 알리고 눌러도 아무 일이 없게 한다.
 */
function Pager({ info, label, unit = '건', onPage }: { info: PageInfo; label: string; unit?: string; onPage: (p: number) => void }) {
  if (info.pages <= 1) return null;
  const first = info.page <= 1;
  const last = info.page >= info.pages;
  // 버튼 규격은 콘솔 공통(S.btnGhost)에서 가져오고 크기만 줄인다 — 표 아래 줄이 툴바처럼 두꺼워지지 않게.
  const btn = { ...S.btnGhost, fontSize: 13, padding: '6px 8px', minHeight: 32 } as const;
  return (
    <nav className="ac-pager" aria-label={`${label} 페이지 이동`}>
      <span className="ac-pager-cnt" role="status" aria-live="polite">
        {/* 한 문장 안에서 자가 갈리지 않게 한다 (DS 60-3) — 종전에는 총계만 천 단위로 끊어
          * 「총 1,234건 중 1001–1050번째」였다. 쪽수(`page/pages`)는 세 자리를 넘지 않는 작은 수라
          * 끊어도 달라지지 않지만 같은 자를 쓴다. */}
        총 {comma(info.total)}{unit} 중 {comma(info.from)}–{comma(info.to)}번째, {comma(info.page)}/{comma(info.pages)} 페이지
      </span>
      <button
        type="button"
        {...busyBtn(false, first, btn)}
        aria-label={`${label} 이전 페이지`}
        onClick={() => { if (!first) onPage(info.page - 1); }}
      >
        ‹ 이전
      </button>
      <button
        type="button"
        {...busyBtn(false, last, btn)}
        aria-label={`${label} 다음 페이지`}
        onClick={() => { if (!last) onPage(info.page + 1); }}
      >
        다음 ›
      </button>
    </nav>
  );
}

/**
 * 가로로 넘칠 수 있는 영역(표·코드 블록)의 공통 껍데기 — DS 9-1.
 *
 * 좁은 화면에서 표는 칸을 줄일 수 없는 지점이 있다(버튼·배지·날짜는 줄바꿈하면 더 나빠진다).
 * 넘치는 것 자체는 막을 수 없으므로 **넘치는 곳을 화면 밖이 아니라 이 상자 안에서** 넘치게 한다.
 * 넘치는 순간 이 상자는 스크롤 영역이 되고, 스크롤 영역은 키보드로 닿을 수 있어야 한다
 * (안에 초점 받을 것이 없는 칸 — 숫자·날짜 — 만 가려져 있으면 Tab 으로는 영영 볼 수 없다).
 *
 * 초점을 받을지는 실제로 넘치는지를 재서 정한다 — 넘치지 않는데 Tab 이 멈추면 그 자체가 방해다.
 * 서버 렌더·측정 전에는 **닿을 수 있는 쪽**을 기본값으로 둔다(JS 가 죽어도 스크롤은 남는다).
 */
function ScrollX({ label, children, style }: { label: string; children: ReactNode; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [scrollable, setScrollable] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setScrollable(el.scrollWidth - el.clientWidth > 1);
    measure();
    let ro: ResizeObserver | null = null;
    try {
      if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(measure);
        ro.observe(el);
        if (el.firstElementChild) ro.observe(el.firstElementChild);
      }
    } catch {
      ro = null; // 관찰을 못 걸어도 창 크기 변화로는 따라간다
    }
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  return (
    <div
      ref={ref}
      className="ac-scrollx"
      style={style}
      {...(scrollable ? { role: 'region', tabIndex: 0, 'aria-label': `${label}, 가로로 스크롤할 수 있습니다` } : {})}
    >
      {children}
    </div>
  );
}

type LoadPhase = 'loading' | 'done' | 'error';

/** 목록 자리: 불러오는 중이면 스켈레톤, 실패면 이유 + 「다시 시도」. done 이면 아무것도 그리지 않는다. */
function LoadState({ phase, busy, fail, onRetry, rows = 4 }: { phase: LoadPhase; busy: string; fail: string; onRetry: () => void; rows?: number }) {
  if (phase === 'error') {
    return (
      <div className="ac-empty" role="alert">
        <p style={{ fontSize: 14, fontWeight: 700 }}>{fail}</p>
        <p style={{ fontSize: 13, color: 'var(--mut)', marginTop: 4 }}>네트워크 상태를 확인한 뒤 다시 시도해 주세요. 계속 반복되면 로그인 상태를 확인해 주세요.</p>
        <button type="button" style={{ ...S.btnGhost, marginTop: 12 }} onClick={onRetry}>다시 시도</button>
      </div>
    );
  }
  return <SkeletonRows rows={rows} label={busy} />;
}

/**
 * 「언제 것인가」 + 「새로고침」 (DS 24-1).
 * 화면이 스스로 다시 확인하게 된 이상, 눈앞의 숫자가 **언제 받은 값인지** 밝히지 않으면
 * 운영자는 그것이 방금 것인지 한 시간 전 것인지 구분할 수 없다. 자동 확인이 돈다는 사실도
 * 함께 적는다 — 적지 않으면 「새로고침을 눌러야 하나」를 매번 다시 생각하게 된다.
 * 30초마다 바뀌는 글이라 읽어 주는 영역(live region)으로 만들지 않는다(쉬지 않고 떠드는 화면이 된다).
 */
function SyncStatus({ at, onRefresh }: { at: number; onRefresh: () => void }) {
  return (
    <>
      <span style={{ ...S.tag, whiteSpace: 'nowrap' }}>
        {/* 시·분만 적는 자리라 `timeLabel` 의 날짜까지 쓰지 않지만, **시계는 같은 것**을 쓴다
          * (DS 60-1) — 종전에는 이 한 줄만 브라우저 시간대였고, 바로 옆 표의 시각은 한국 시간이라
          * 「09:11 기준」 아래에 「2026-10-23 18:11」 이 적히는 화면이 됐다. 「AM/PM」도 같은 까닭으로
          * 런타임에 맡기지 않는다(ICU 판본에 따라 영문이 섞인다). */}
        {at > 0 ? `${timeLabel(new Date(at).toISOString()).slice(11)} 기준` : '확인 전'}
        {`, ${Math.round(OPS_POLL_MS / 1000)}초마다 자동 확인`}
      </span>
      <button type="button" style={S.btnGhost} onClick={onRefresh}>새로고침</button>
    </>
  );
}

/**
 * 「그 사이 다른 화면에서 바뀌었습니다」를 **편집 폼 안에서** 말한다 (DS 46-1).
 *
 * 사라지는 토스트에 맡기지 않는다 — 적던 글은 그대로 두고, 그 자리에 머무르며 다음 길을 준다.
 * 길은 둘뿐이다: **지금 저장된 내용을 불러오거나**(내가 적던 글을 버린다 — 확인을 거친다),
 * **내가 적은 것으로 덮어쓰거나**(무엇을 덮는지 보고 고른다). 지워진 대상에는 길이 하나다.
 * 색만으로 말하지 않는다 — 제목 글자와 버튼 이름이 그 자체로 사실을 적는다(고대비·흑백 인쇄).
 */
function ConflictNote({ notice, nowLabel, onReload, onOverwrite, onRecreate }: {
  notice: { kind: 'gone' | 'changed'; message: string };
  /** 지금 저장된 내용 한 줄(없으면 생략) — 무엇을 덮게 되는지 보고 고르게 한다. */
  nowLabel?: string;
  onReload: () => void;
  onOverwrite: () => void;
  onRecreate: () => void;
}) {
  const gone = notice.kind === 'gone';
  return (
    <div role="alert" className="ac-conflict" style={{ marginTop: 8, padding: '8px 12px', border: '1px solid var(--danger)', borderRadius: 8, background: 'var(--bg)' }}>
      <p style={{ fontSize: 13, fontWeight: 800, color: 'var(--danger)' }}>
        {gone ? '그 사이 다른 화면에서 지워졌습니다' : '그 사이 다른 화면에서 바뀌었습니다'}
      </p>
      <p className="ac-rulehint" style={{ marginTop: 4 }}>
        {notice.message} 적으신 내용은 이 칸에 그대로 있습니다.
      </p>
      {!gone && nowLabel && (
        <p className="ac-rulehint" style={{ marginTop: 4 }}>지금 저장된 내용: {nowLabel}</p>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
        {gone ? (
          <button type="button" className="ac-linkbtn" onClick={onRecreate}>이 내용으로 새로 등록하기</button>
        ) : (
          <>
            <button type="button" className="ac-linkbtn" onClick={onReload}>지금 저장된 내용 불러오기</button>
            <button type="button" className="ac-linkbtn" onClick={onOverwrite}>내가 적은 내용으로 덮어쓰기</button>
          </>
        )}
      </div>
    </div>
  );
}

interface DayView { date: string; turns: number; escalated: number; coverage?: DayCoverage }

/**
 * 하루 한 칸을 **어떻게 읽어 줄 것인가** (DS 43-1).
 *
 * 종전에는 모든 칸이 「10월 11일 0건」이었다. 그런데 이 저장소는 최근 500건만 들고 있고
 * 재기동하면 비므로, 어제 칸이 비어 있는 흔한 이유는 **대화가 없었던 것이 아니라 기록이 밀려난 것**이다.
 * 스크린리더 사용자에게는 이 문장이 그래프의 전부이고, 눈으로 보는 사람에게도 빈 칸은 0으로 읽힌다 —
 * 그 수로 운영자는 「요즘 문의가 줄었다」를 읽는다(§13 · QUALITY_BAR §3).
 *
 * 그래서 `coverage` 가 `none` 인 날은 수를 말하지 않고 **기록이 없다**고 말한다.
 * 옛 응답(coverage 없음)에는 종전처럼 건수만 말한다 — 모르는 것을 단정하지 않는다.
 */
function dayRead(d: DayView): string {
  const day = `${d.date.slice(5).replace('-', '월 ')}일`;
  if (d.coverage === 'none') return `${day} 기록 없음`;
  if (d.coverage === 'partial') return `${day} ${d.turns}건(보관된 범위만)`;
  return `${day} ${d.turns}건`;
}

/** 최근 7일 대화량 막대 차트 — 실제 로그에서만 그린다. 기록이 없으면 차트를 만들지 않는다. */
function TrendChart({ daily }: { daily: DayView[] }) {
  const max = daily.reduce((m, d) => Math.max(m, d.turns), 0);
  const label = daily.map(dayRead).join(', ');
  const gaps = daily.filter((d) => d.coverage === 'none').length;
  const W = 560;
  const H = 132;
  const pad = { l: 4, r: 4, t: 10, b: 22 };
  const slot = (W - pad.l - pad.r) / daily.length;
  const barW = Math.min(38, slot * 0.52);
  return (
    <figure style={{ margin: 0 }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        height={H}
        role="img"
        aria-label={`최근 7일 일자별 대화 건수, ${label}`}
        style={{ display: 'block', overflow: 'visible' }}
      >
        {[0, 0.5, 1].map((r) => (
          <line key={r} x1={pad.l} x2={W - pad.r} y1={pad.t + (H - pad.t - pad.b) * r} y2={pad.t + (H - pad.t - pad.b) * r} stroke="var(--line)" strokeWidth="1" />
        ))}
        {daily.map((d, i) => {
          const full = H - pad.t - pad.b;
          // 비율을 길이로 바꾸는 자는 한 곳이다 (DS 67-3) — 종전에는 이 두 줄에 바닥이 없어
          // 7일 최대가 300건인 주의 1건짜리 날이 **막대 없이** 그려졌고, 수를 적어 주지 않는
          // 「상담사 전환 제안」 몫은 통째로 사라졌다. 넘겨 받은 몫은 전체 막대를 넘지 않는다.
          const h = barLen(d.turns, max, full, TREND_BAR_MIN);
          const x = pad.l + slot * i + (slot - barW) / 2;
          const y = pad.t + full - h;
          const eh = Math.min(h, barLen(d.escalated, max, full, TREND_BAR_MIN));
          // 기록이 없는 날은 **빈 칸(=0)으로 두지 않는다** — 바닥에 점선을 긋고 「—」로 적는다.
          // 색이 아니라 글자·선이라 고대비·흑백 인쇄에서도 남는다(SortTh 의 글리프와 같은 규칙).
          const gap = d.coverage === 'none';
          return (
            <g key={d.date}>
              {gap ? (
                <line
                  x1={x}
                  x2={x + barW}
                  y1={pad.t + full}
                  y2={pad.t + full}
                  stroke="var(--line-2)"
                  strokeWidth="2"
                  strokeDasharray="3 3"
                />
              ) : (
                <>
                  {h > 0 && <rect x={x} y={y} width={barW} height={h} rx="5" fill="var(--brand)" />}
                  {eh > 0 && <rect x={x} y={pad.t + full - eh} width={barW} height={eh} rx="5" fill="var(--warn)" />}
                </>
              )}
              <text x={x + barW / 2} y={H - 6} textAnchor="middle" fontSize="10.5" fill="var(--mut)">
                {d.date.slice(8)}
              </text>
              {gap ? (
                <text x={x + barW / 2} y={pad.t + full - 6} textAnchor="middle" fontSize="10.5" fill="var(--mut)">
                  —
                </text>
              ) : d.turns > 0 ? (
                <text x={x + barW / 2} y={y - 4} textAnchor="middle" fontSize="10.5" fontWeight="700" fill="var(--sub)">
                  {d.turns}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <figcaption style={{ fontSize: 13, color: 'var(--mut)', marginTop: 6 }}>
        <span style={{ display: 'flex', gap: 12 }}>
          <span><span aria-hidden="true" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: 'var(--brand)', marginRight: 4 }} />대화</span>
          <span><span aria-hidden="true" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: 'var(--warn)', marginRight: 4 }} />상담사 전환 제안</span>
          <span style={{ marginLeft: 'auto' }}>일자는 한국 시간 기준</span>
        </span>
        {/* 「—」가 무엇인지 적지 않으면 받는 사람은 그것도 0으로 읽는다 (DS 43-1). */}
        {gaps > 0 && (
          <span style={{ display: 'block', marginTop: 4 }}>
            「—」 표시된 {gaps}일은 보관 한도에 밀려 <strong>기록이 남지 않은 날</strong>입니다. 대화가 0건이었다는 뜻이 아닙니다.
          </span>
        )}
      </figcaption>
    </figure>
  );
}

interface TurnView {
  id: string;
  sessionId: string;
  channel: string;
  message: string;
  reply: string;
  /** 이 턴에서 가린 개인정보의 표시명(서버가 `@/lib/pii` 로 붙인다 — DS 39-1). */
  piiLabels?: string[];
  intent: string;
  /** 주제 표시명(서버가 `@/lib/intents` 로 붙인다). 화면은 코드가 아니라 이 값을 쓴다. */
  intentLabel?: string;
  /** 고객사 표시명(서버가 `@/lib/tenants` 로 붙인다 — DS 36-1). */
  tenantLabel?: string;
  source: string;
  escalate: boolean;
  at: string;
}

/** 응답 근거 표시 — 화면에서는 내부 코드 대신 사람이 읽는 말로 보여준다.
 *  원본은 `src/lib/intents.ts`(SOURCE_LABELS·CHANNEL_LABELS)이며 다운로드 파일도 그 값을 쓴다.
 *  콘솔은 lib 을 불러오지 않으므로(클라이언트 번들) 여기에 옮겨 적고 테스트가 두 사전을 맞춰 고정한다. */
const SOURCE_VIEW_LABELS: Record<string, string> = {
  rule: '답변 규칙',
  kb: '등록 자료',
  llm: 'AI 생성',
  context: '이어지는 대화',
  fallback: '기본 안내',
  empty: '내용 없음',
  error: '연결 오류',
  unknown: '알 수 없음',
};

/**
 * 응답 근거 한 칸 — **어떤 값에도 코드를 그대로 그리지 않는다** (DS 54-2).
 *
 * 종전에는 이 사전을 네 자리에서 각각 `SOURCE_VIEW_LABELS[x] || x` 로 읽었다. 그래서 사전에
 * 없는 코드가 최근 대화 표·상세 서랍·응답 테스트 서랍·대시보드 「근거별」 묶음에 **글자째** 떴다
 * (저장분을 되돌린 뒤의 대화 기록이 그런 코드를 들고 올 수 있었다 — 서버 쪽은 이제 어휘를
 * 지키지만, 코드를 그리지 않는 책임은 그리는 자리에도 있다). 주제 이름이 `intentLabel` 한
 * 곳에서 나오는 것과 같은 규칙이다.
 */
function sourceView(source: string): string {
  return SOURCE_VIEW_LABELS[(source || '').trim()] || SOURCE_VIEW_LABELS.unknown;
}

const CHANNEL_LABELS: Record<string, string> = {
  web: '홈페이지',
  kakao: '카카오톡',
  call: '전화',
};

/**
 * 대화 주제 표시명은 **서버가 붙여 보낸다**(`src/lib/intents.ts` → `intentLabel` 필드).
 *
 * 종전에는 이 파일이 사전 9개를 따로 들고 있다가 없으면 인텐트 코드를 그대로 그렸다. 사전에는
 * 엔진이 내지 않는 키(`price`·`handoff`·`unknown`·`faq`)가 있었고, 가장 흔한 경로 — 등록 자료로
 * 답한 대화(`kb:환불`)·분류 전(`fallback`)·운영자가 만든 규칙(`cr_…`)·접수 폼 진행
 * (`form:reservation:datetime`) — 에는 이름이 없어 운영자 화면에 영문 코드가 그대로 떴다.
 * 이름을 붙이는 쪽은 어휘를 아는 서버 한 곳이고, 화면은 받은 이름만 그린다.
 */
const UNNAMED_TOPIC = '기타';

/**
 * 고객사 이름도 **서버가 붙여 보낸다**(`src/lib/tenants.ts` → `tenantLabel` 필드 · DS 36-1).
 * 옛 응답에는 그 필드가 없다 — 그때는 「기본」이라고 단정하지 않는다(그 대화가 어느 고객사에서
 * 왔는지 알 수 없는 것과 기본 구성으로 답한 것은 다른 사실이다).
 */
const UNNAMED_TENANT = '고객사 미상';

/**
 * 테넌트 없이 뜬 위젯(= 고원 자체 안내 자료로 답하는 기본 구성)의 표시명.
 * 서버 `src/lib/tenants.ts` 의 `DEFAULT_TENANT_LABEL` 과 **같은 문자열이어야 한다** — 콘솔은 lib 을
 * 불러오지 않으므로 옮겨 적고 테스트가 두 쪽을 대조한다(`NO_CITATION_LABEL` 과 같은 방식).
 * 「응답 테스트」의 기준 선택처럼 서버가 이름을 붙여 줄 수 없는 자리에서만 쓴다.
 */
const DEFAULT_TENANT_VIEW_LABEL = '고원 (기본)';

const TICKET_STATUS_LABELS: Record<TicketView['status'], string> = {
  open: '접수',
  in_progress: '상담 중',
  resolved: '완료',
  canceled: '취소',
};

interface AuditView {
  id: string;
  at: string;
  action: string;
  /** 작업 표시명(서버가 `@/lib/audit` 로 붙인다). */
  actionLabel?: string;
  target: string;
  detail: string;
  authed: boolean;
}

/**
 * 작업 이름도 **서버가 붙여 보낸다**(`src/lib/audit.ts` 의 작업 표시명 → `actionLabel` 필드).
 * 종전에는 이 파일의 사전 9개로 이름을 붙이고 없으면 코드를 그려, 「사업」 그룹에서 새로 생긴
 * 4종(파트너·고객사 편집, 정산 다운로드)이 `partner.upsert` 처럼 영문 코드로 표·필터에 남았다.
 */
const UNNAMED_AUDIT_ACTION = '관리 작업';

/**
 * 「언제부터 몇 건까지 들고 있는가」 — 대화 집계(`stats.conversation.retention`)와 **같은 모양**이다
 * (서버 `@/lib/retention` 의 `RetentionInfo`). 옛 응답에는 없으므로 받는 쪽이 null 을 견딘다.
 */
interface RetentionView {
  limit: number;
  kept: number;
  knownFrom: string;
  dropped: boolean;
  /**
   * 경계보다 **앞선 기록도 섞여 있다**(올린 백업이 들고 온 것) — 그 사이는 「빠진 것이
   * 없다」가 아니다 (DS 58-1). 평소에는 이 칸이 없다.
   */
  mergedFrom?: string;
}

interface StorageNsView {
  ns: string;
  /** 사람이 읽는 이름 — **서버가 보낸다** (DS 47-3). 옛 응답에는 없으므로 optional. */
  label?: string;
  /** 보관한 적이 있는가 — **사유는 이 값이 아니라 `health` 가 말한다** (DS 47-2). */
  persisted: boolean;
  health: 'ok' | 'empty' | 'disabled' | 'awaiting_approval' | 'readonly' | 'error';
  lastSavedAt: string | null;
  lastError: string | null;
}

/** 테넌트(고객사 프리셋) 지식 — /api/admin/tenants 응답. 읽기 전용이며 비밀값이 없다. */
interface TenantFAQView {
  id: string;
  citation: string;
  category: string;
  question: string;
  answer: string;
  keywords: string[];
}

/** 선택 상자에 쓰는 고객사 1건 — `/api/admin/tenants` 목록 응답(`tenantStatus()`)과 같은 모양. */
interface TenantOptionView {
  id: string;
  name: string;
  /** 미리보기 헤더에 쓰는 공개 설정값. 옛 응답에는 없으므로 optional. */
  brandColor?: string;
  badge?: string;
}

interface TenantDetailView {
  status: { id: string; name: string; entries: number; skipped: number; ctaUrl: string; ctaFromEnv: boolean };
  config: { headerTitle: string; greeting: string; aiNotice: string; brandColor: string; cta: { label: string; url: string; hint: string } };
  faq: TenantFAQView[];
  warnings: string[];
}

interface StorageView {
  driver: 'memory' | 'file';
  piiApproved: boolean;
  namespaces: StorageNsView[];
}

/**
 * 오류 리포트가 **접수되는지** (DS 76-3) — /api/health 의 `flags` 에서 온다.
 * 옛 응답·토큰 미인증에는 `reports` 가 없다(그때는 수집처가 켜졌는지만 말한다).
 */
interface MonitoringView {
  enabled: boolean;
  reports: { sent: number; failed: number; lastFailure: ReportFailureCode | null } | null;
}

type ReportFailureCode = 'build' | 'network' | 'timeout' | 'rejected';

/**
 * 리포트가 접수되지 못한 사유를 **운영자의 말로** 적는다 (DS 76-3).
 * 응답 코드·내부 용어는 화면에 적지 않는다 — 운영자가 할 일만 적는다(저장소 쪽
 * `STORAGE_HEALTH` 와 같은 모양이다: 닫힌 목록은 화면이 문장을 들고 있다).
 */
const REPORT_FAILURE: Record<ReportFailureCode, string> = {
  rejected: '수집처가 리포트를 받지 않았습니다. 배포 설정의 수집처 주소, 키를 확인해 주세요.',
  network: '수집처에 연결하지 못했습니다. 잠시 후 다시 확인해 주세요.',
  timeout: '수집처가 제때 응답하지 않았습니다. 잠시 후 다시 확인해 주세요.',
  build: '리포트를 만들지 못했습니다. 개발팀에 알려 주세요.',
};

/**
 * 저장 영역의 이름을 **알 수 없을 때**만 쓰는 말 (DS 47-3).
 *
 * 종전에는 이 파일이 이름 사전을 따로 들고 있었다(`admin`·`audit`·`tickets`·`convlog` 넷).
 * 서버는 이미 같은 이름을 들고 있었는데(`NAMESPACES[].label`) 응답에 싣지 않아 **두 벌**이
 * 되었고, 그 뒤 늘어난 두 칸(파트너·계약 귀속 / 답변 평가)이 사전에 없어 카드 제목에
 * `partners`·`feedback` 이라는 **영문 코드가 그대로** 그려졌다 — 운영자 화면의 내부 문구다
 * (DS 2-5·2-12 가 걷어낸 그 자리다). 이제 이름은 서버가 보내고, 이 말은 옛 응답을 받았을 때의
 * 마지막 그물이다(코드를 그리지 않는다).
 */
const UNNAMED_STORAGE_NS = '저장 영역';

const STORAGE_HEALTH: Record<StorageNsView['health'], { label: string; hint: string }> = {
  ok: { label: '저장됨', hint: '디스크에 반영되었습니다.' },
  empty: { label: '저장분 없음', hint: '아직 저장된 내용이 없습니다. 편집하면 자동 저장됩니다.' },
  disabled: { label: '저장 꺼짐', hint: '배포 설정에서 저장이 꺼져 있어 재시작하면 사라집니다.' },
  awaiting_approval: { label: '승인 대기', hint: '개인정보가 포함되어 있어, 저장 승인이 나기 전까지는 서버에 보관하지 않습니다.' },
  readonly: { label: '읽기전용 환경', hint: '이 환경에서는 변경 내용을 서버에 보관할 수 없습니다. 「백업 다운로드」로 파일을 받아 두세요.' },
  // 「아래」처럼 자리를 가리키는 말을 쓰지 않는다 — 이 문장은 카드 안과 저장 토스트
  // **두 자리에서** 쓰이고(DS 47-1), 토스트에는 가리킬 아래가 없다. 오류 원문은 카드가 따로 적는다.
  error: { label: '저장 실패', hint: '저장 중 오류가 생겼습니다. 데이터는 메모리에 남아 있습니다.' },
};

/**
 * 쓰기 응답이 함께 보내는 **보관 결과** (DS 47-1) — 서버가 디스크를 보고 적어 보낸 값이다.
 * 옛 응답에는 없으므로 전부 optional이고, 없으면 종전처럼 아무 말도 하지 않는다.
 */
interface SavedView {
  persisted?: boolean;
  reason?: StorageNsView['health'];
}

/**
 * 「저장되었습니다」에 **덧붙여야 하는 사실**이 있으면 그 문장 (DS 47-1).
 *
 * 왜 필요한가: 저장은 두 단계다 — 서버 메모리에 반영되는 것과 디스크에 보관되는 것. 종전에는
 * 응답이 첫 단계만 보고 성공이라 답했고(디스크 쓰기는 응답 **뒤** 300ms 디바운스였다), 그
 * 쓰기가 실패하면(읽기전용 FS·용량) 그 사실은 저장소 상태 탭에만 남았다. 운영자는 「수정되었습니다」를
 * 보고 다음 일을 하고, 배포가 한 번 재시작되면 **적어 넣은 안내 자료가 사라져 있다**.
 *
 * 사유 문장은 저장소 상태 패널과 **한 벌**(`STORAGE_HEALTH`)이다 — 같은 사실을 두 군데서 다르게
 * 적지 않는다.
 */
function savedWarning(saved: SavedView | undefined | null): string | null {
  if (!saved || saved.persisted !== false) return null;
  const hint = saved.reason ? STORAGE_HEALTH[saved.reason]?.hint ?? '' : '';
  // 앞은 **일어난 일**, 뒤는 **왜**다 — 뒤 문장은 저장소 상태 카드가 쓰는 그 문장이다.
  return `다만 이 변경은 서버에 보관되지 않았습니다.${hint ? ` ${hint}` : ''}`;
}

interface KBForm {
  id: string;
  category: string;
  question: string;
  keywords: string;
  answer: string;
}

const EMPTY_FORM: KBForm = { id: '', category: '', question: '', keywords: '', answer: '' };

// ---- 파트너(채널)·고객사 귀속 ----
interface PartnerView {
  id: string;
  name: string;
  status: 'active' | 'paused';
  managerName?: string;
  feeRateBp: number | null;
  memo?: string;
  /** 「내가 고치기 시작할 때 본 모습」 (DS 46-1 · DS 56-3) — 서버가 목록에 실어 보낸다. */
  rev?: string;
}
interface AttributionView {
  at: string;
  fromPartnerId: string | null;
  toPartnerId: string | null;
  source: string;
  note: string;
  authed: boolean;
}
interface AccountView {
  id: string;
  name: string;
  partnerId: string | null;
  source: string;
  status: 'prospect' | 'contracted' | 'churned';
  contractedAt?: string;
  ownerName?: string;
  monthlyFeeKrw?: number;
  memo?: string;
  attribution: AttributionView[];
  /** 「내가 고치기 시작할 때 본 모습」 (DS 46-1 · DS 56-3). */
  rev?: string;
}

// ---- 정산 리포트 ----
interface SettlementRowView {
  partnerId: string;
  partnerName: string;
  accountId: string;
  accountName: string;
  contractedAt: string;
  baseAmountKrw: number | null;
  feeRateBp: number | null;
  feeAmountKrw: number | null;
  issue: 'none' | 'no_fee_rate' | 'no_base_amount' | 'no_fee_rate_and_base';
}
interface SettlementPartnerTotalView {
  partnerId: string; partnerName: string; accounts: number; billable: number;
  baseAmountKrw: number; feeAmountKrw: number; incomplete: number;
}
interface SettlementReportView {
  month: string;
  periodStart: string;
  periodEnd: string;
  rows: SettlementRowView[];
  partnerTotals: SettlementPartnerTotalView[];
  totals: { accounts: number; billable: number; incomplete: number; baseAmountKrw: number; feeAmountKrw: number; partial: boolean };
  notes: string[];
}
const ISSUE_LABELS: Record<SettlementRowView['issue'], string> = {
  none: '',
  no_fee_rate: '수수료율 미설정',
  no_base_amount: '월 이용료 미입력',
  no_fee_rate_and_base: '월 이용료, 수수료율 미설정',
};
/** 금액 표시 — 값이 없으면 임의로 0을 쓰지 않고 "미입력"이라고 밝힌다. */
function wonLabel(v: number | null | undefined): string {
  return typeof v === 'number' ? `${comma(v)}원` : '미입력';
}

/**
 * 「산출 기준·한계」 — 리포트가 적어 보낸 문장을 **그대로** 보여 준다 (DS 57-3).
 *
 * 화면이 다시 세거나 다시 적지 않는다: 제외 사유와 건수는 서버가 세고 문장까지 붙인다
 * (DS 57-2 · 「이름은 아는 쪽이 한 벌로 붙인다」와 같은 규칙).
 *
 * 왜 한 곳에 모았는가: 종전에는 이 자리가 **고객사별 산출 근거 표 안에만** 있었다. 그래서
 * 대상이 0건인 달에는 화면이 「정산 대상 고객사가 없습니다」 한 줄로 끝났고, 「왜 한 건도
 * 없는가」(해지 2곳·검토 중 1곳·계약일이 기간 이후 1곳…)는 어디에서도 볼 수 없었다 —
 * 하필 그 달은 CSV 단추도 눌리지 않는다(내보낼 행이 없다). 파트너가 「우리 고객사는 왜
 * 빠졌습니까」라고 물어 오는 달이 바로 그 달이다.
 */
function SettleNotes({ notes, open = false }: { notes: string[]; open?: boolean }) {
  if (notes.length === 0) return null;
  return (
    <details open={open} style={{ padding: '12px 16px', textAlign: 'left' }}>
      <summary style={{ fontSize: 13, color: 'var(--mut)', cursor: 'pointer' }}>산출 기준 {notes.length}건</summary>
      <ul style={{ margin: '6px 0 0 16px', padding: 0, fontSize: 13, color: 'var(--sub)' }}>
        {notes.map((n, i) => <li key={i} style={{ marginBottom: 4 }}>{n}</li>)}
      </ul>
    </details>
  );
}
interface RollupView {
  partnerId: string | null;
  partnerName: string;
  feeRateBp: number | null;
  total: number;
  contracted: number;
  prospect: number;
  churned: number;
}
const SOURCE_LABELS: Record<string, string> = {
  direct: '직접 영업',
  partner: '파트너 유치',
  referral: '고객 소개',
  inbound: '인바운드 문의',
  unknown: '미확인',
};
const ACCOUNT_STATUS_LABELS: Record<AccountView['status'], string> = {
  prospect: '검토 중',
  contracted: '계약',
  churned: '해지',
};
interface PartnerForm { id: string; name: string; managerName: string; feeRatePct: string; status: 'active' | 'paused'; memo: string }
const EMPTY_PARTNER_FORM: PartnerForm = { id: '', name: '', managerName: '', feeRatePct: '', status: 'active', memo: '' };
interface AccountForm {
  id: string; name: string; partnerId: string; source: string;
  status: AccountView['status']; contractedAt: string; ownerName: string; monthlyFeeKrw: string; attributionNote: string;
}
const EMPTY_ACCOUNT_FORM: AccountForm = {
  id: '', name: '', partnerId: '', source: 'unknown', status: 'prospect', contractedAt: '', ownerName: '', monthlyFeeKrw: '', attributionNote: '',
};

/**
 * 귀속이 가리키는 파트너를 **지금 찾을 수 없을 때** 적는 이름 (DS 55-1).
 *
 * 원본은 `src/lib/partners.ts`(`missingPartnerName`)이고, 콘솔은 lib 을 불러오지 않으므로
 * (클라이언트 번들 · `kstMonthNow`·`MAX_DOC_CHARS` 와 같은 이유) 문장을 여기에 옮겨 적고
 * **테스트가 두 결과를 맞춰 고정한다**.
 *
 * 왜 「이름 없는 파트너」가 아닌가: 그것은 **없는 사실**이다. 파트너는 이름 없이 등록될 수
 * 없고(`upsertPartner` 가 이름을 요구한다), 실제로 일어난 일은 그 식별자를 가진 파트너를
 * 지금 찾을 수 없다는 것이다. 그리고 같은 화면의 파트너별 집계·정산 리포트는 서버가 붙인
 * 「(삭제된 파트너 PTR-0001)」을 그대로 그리고 있었다 — 같은 고객사의 귀속이 탭마다 다른
 * 이름으로 뜨면, 정산 분쟁에서 어느 쪽을 근거로 들어야 하는지 알 수 없다(DS 53-3).
 */
function missingPartnerName(id: string): string {
  return `(삭제된 파트너 ${id})`;
}

/** 베이시스포인트 → 사람이 읽는 수수료율. 미설정이면 임의 수치를 만들지 않는다. */
function feeLabel(bp: number | null): string {
  return bp === null || bp === undefined ? '미설정' : `${(bp / 100).toFixed(2).replace(/\.?0+$/, '')}%`;
}
/**
 * 화면은 %로 받고 저장은 bp(1% = 100bp)로 한다 — API 계약은 그대로다.
 * 수를 읽는 자는 `parseNum` 하나다 (DS 65-2) — 종전의 `Number(pct)` 는 공백 한 칸을 **0%**
 * 로 읽었다(「요율을 0% 로 정했다」와 「아직 안 적었다」는 정산에서 전혀 다른 사실이다).
 * 읽을 수 없는 값은 NaN 으로 두어 전송 본문에서 null(미설정)이 된다.
 */
function pctToBp(pct: string): number {
  const r = parseNum(pct, { min: 0, max: MAX_FEE_RATE_PCT });
  return r.ok ? Math.round(r.value * 100) : Number.NaN;
}
function bpToPct(bp: number): string {
  return (bp / 100).toFixed(2).replace(/\.?0+$/, '');
}

/** 계약 상태 pill 색 — 토큰만 쓴다. */
const ACCOUNT_STATUS_TONE: Record<AccountView['status'], { background: string; color: string }> = {
  prospect: TONE.warn,
  contracted: TONE.ok,
  churned: TONE.mute,
};
const PARTNER_STATUS_TONE: Record<PartnerView['status'], { background: string; color: string }> = {
  active: TONE.ok,
  paused: TONE.mute,
};

// ── 콘솔 내비게이션 ──
// 탭 목록은 사이드바(넓은 화면)와 상단 가로 스크롤 바(좁은 화면)에 같은 순서로 쓰인다.
type TabKey = 'dash' | 'kb' | 'rules' | 'esc' | 'partner' | 'settle' | 'tenant' | 'test' | 'install' | 'audit' | 'report';

const TAB_GROUPS: { group: string; tabs: readonly (readonly [TabKey, string])[] }[] = [
  { group: '운영', tabs: [['dash', '운영 현황'], ['report', '월간 보고서'], ['esc', '상담사 전환 요청'], ['tenant', '고객사 자료']] },
  { group: '콘텐츠', tabs: [['kb', '답변 지식'], ['rules', '답변 규칙'], ['test', '응답 테스트']] },
  { group: '사업', tabs: [['partner', '파트너 관리'], ['settle', '수수료 정산']] },
  { group: '설정', tabs: [['install', '상담창 설치'], ['audit', '작업 기록']] },
];

/** 주소(해시)에 쓰는 탭 이름. 메뉴에 없는 값이 오면 대시보드로 되돌린다. */
const TAB_KEYS: readonly TabKey[] = TAB_GROUPS.flatMap((g) => g.tabs.map(([k]) => k));
const isTabKey = (v: string): v is TabKey => (TAB_KEYS as readonly string[]).includes(v);
/** 주소 뒤 `#kb` → 'kb', `#settle?m=2026-08&p=ptr_1` → 탭 + 그 탭이 읽는 조건.
 *  해시는 서버로 가지 않으므로 이 값들은 브라우저 안에서만 산다(서버 렌더는 항상 기본값).
 *  page.tsx 는 Next 가 export 를 검사하므로 내보내지 않는다(라우트 파일 규칙과 같은 이유). */
function viewFromHash(hash: string): { tab: TabKey; params: URLSearchParams } {
  const raw = (hash || '').replace(/^#/, '');
  const q = raw.indexOf('?');
  let name = q === -1 ? raw : raw.slice(0, q);
  try {
    name = decodeURIComponent(name);
  } catch {
    /* 반쯤 잘린 %-표기는 원문 그대로 두고 아래에서 걸러진다 */
  }
  return { tab: isTabKey(name) ? name : 'dash', params: new URLSearchParams(q === -1 ? '' : raw.slice(q + 1)) };
}
function tabFromHash(hash: string): TabKey {
  return viewFromHash(hash).tab;
}

/** 정산 기준월 — 주소에서 받은 값은 믿지 않는다(`?m=2026-13` 이면 지금 달로 되돌린다). */
const MONTH_RE = /^\d{4}-(?:0[1-9]|1[0-2])$/;

/** 정산 조회 조건(기준월·파트너) — 「지금 화면이 원하는 것」과 「응답이 답한 것」을 대조하는 단위. */
interface SettleCond { month: string; partnerId: string }
function sameSettleCond(a: SettleCond, b: SettleCond): boolean {
  return a.month === b.month && a.partnerId === b.partnerId;
}

/**
 * **마지막으로 고른 조건까지 따라가는 조회.**
 *
 * 조회가 도는 동안 조건이 바뀌면 이미 돌고 있던 응답은 화면에 싣지 않고(`stillWanted()` 가
 * 거짓), 새 조건으로 한 번 더 조회한다. 종전에는 중복 실행 방지(`useRunOnce`)가 두 번째
 * 호출을 **조용히 버렸다** — 기준월만 새 달로 바뀌고 표·합계·KPI 는 앞선 달 그대로 남아,
 * 화면이 「7월」이라 말하면서 8월 수수료 합계를 보여줬다(운영자가 그대로 옮겨 적는 금액이다).
 * 아무 표시도 없으니 실패한 줄도 몰랐다(QUALITY_BAR §1·§3).
 *
 * `step` 이 `false` 를 돌려주면(세션 만료 등) 더 따라가지 않고 멈춘다.
 */
async function followLatest<T>(
  want: { current: T },
  same: (a: T, b: T) => boolean,
  step: (cond: T, stillWanted: () => boolean) => Promise<boolean>,
): Promise<void> {
  for (;;) {
    const cond = want.current;
    const go = await step(cond, () => same(want.current, cond));
    if (!go) return;
    if (same(want.current, cond)) return;
  }
}

/** 사이드바 라벨의 단일 출처 — 헤더 제목(h1)·본문 이름(aria-label)·브라우저 제목이 같은 값을 본다. */
const TAB_LABEL = Object.fromEntries(TAB_GROUPS.flatMap((g) => g.tabs)) as Record<TabKey, string>;

/** 브라우저 제목. 탭마다 다르게 둔다 — 주소(`#kb`)는 탭을 가리키는데 제목이 하나면
 *  북마크·방문 기록·탭 목록에 열 줄이 전부 같은 글자로 쌓인다(WCAG 2.4.2 Page Titled). */
function docTitle(tab: TabKey): string {
  return `${TAB_LABEL[tab] ?? '운영 현황'} | 관리 콘솔 | GOWON Chat`;
}

/** 상단 헤더에 쓰는 탭 설명 — 이 화면에서 무엇을 하는지 한 줄로 알린다. */
const TAB_DESC: Record<TabKey, string> = {
  dash: '전환 대기 요청, 답하지 못한 질문, 최근 대화.',
  kb: '챗봇이 답할 때 쓰는 안내 자료의 등록과 수정.',
  rules: '정해 둔 말이 들어오면 정해 둔 답을 보내는 규칙.',
  esc: '상담사 전환 요청의 접수 상태와 처리 이력.',
  partner: '파트너와 고객사, 유치 경로 관리.',
  settle: '월별 파트너 수수료 집계와 다운로드.',
  tenant: '고객사 상담창이 답할 때 쓰는 안내 자료(보기 전용).',
  test: '고객에게 나갈 답변과 근거를 사전에 확인.',
  install: '고객사 홈페이지에 상담창을 설치하는 방법.',
  audit: '변경자와 변경 내용의 기록.',
  report: '월별 문의 수, 답변 비율, 상담사 전환, 답하지 못한 질문. 인쇄와 CSV.',
};

/** 내비게이션 아이콘 — 16px 뷰박스의 선 아이콘(현재 글자색을 따른다). */
const TAB_ICON: Record<TabKey, string> = {
  dash: 'M2.5 2.5h4v4h-4zM9.5 2.5h4v4h-4zM2.5 9.5h4v4h-4zM9.5 9.5h4v4h-4z',
  kb: 'M2.5 3.5h4a2 2 0 0 1 1.5.7 2 2 0 0 1 1.5-.7h4v8h-4a2 2 0 0 0-1.5.7 2 2 0 0 0-1.5-.7h-4zM8 4.2v8',
  rules: 'M2.5 4.5h4l3 4h4M13.5 8.5l-2-2M13.5 8.5l-2 2M6.5 4.5v7h3',
  esc: 'M8 7.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM3.5 13.5c0-2.3 2-3.5 4.5-3.5s4.5 1.2 4.5 3.5',
  partner: 'M6 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM11.3 7.4a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2M2 13.4c0-2.1 1.8-3.2 4-3.2s4 1.1 4 3.2M11 10.3c1.7.1 2.9 1.1 2.9 2.9',
  settle: 'M2.5 13.5h11M4.5 11V6.5M8 11V3.5M11.5 11V8.5',
  tenant: 'M3.5 13.5V3.5h6v10M9.5 7h3v6.5M5.5 6h2M5.5 8.5h2M5.5 11h2',
  test: 'M2.5 3.5h11v7H8l-3.5 2.5V10.5h-2z',
  install: 'M6 5.5 3.5 8 6 10.5M10 5.5 12.5 8 10 10.5',
  audit: 'M3.5 3.5h9M3.5 7h9M3.5 10.5h5.5M11.5 12.5l1.5-1.5',
  report: 'M4 2.5h6l2.5 2.5v8.5H4zM10 2.5V5h2.5M6 8h4.5M6 10.5h4.5',
};

/** 새 창으로 열리는 링크 — 보는 사람에게는 이 표시가, 듣는 사람에게는 이름 뒤 고지가 그 사실을 알린다.
 *  두 안내가 갈라지지 않게 한 곳에서만 만든다(DS 11-3). */
function ExternalLink({ href, label, className, style, children }: {
  href: string; label: string; className?: string; style?: CSSProperties; children?: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      // 접근 이름은 보이는 글자로 시작한다(음성 입력이 이름으로 누를 수 있어야 한다).
      aria-label={`${label}, 새 창에서 열립니다`}
      {...(className ? { className } : {})}
      {...(style ? { style } : {})}
    >
      {children ?? label}
      <svg aria-hidden="true" focusable="false" width="12" height="12" viewBox="0 0 16 16" fill="none"
        style={{ display: 'inline-block', verticalAlign: '-1px', marginLeft: 4, flexShrink: 0 }}>
        <path d="M6.5 3.5H3.2v9.3h9.3V9.5M9.6 2.8h3.6v3.6M13.2 2.8L7.6 8.4"
          stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </a>
  );
}

function NavIcon({ tab }: { tab: TabKey }) {
  return (
    <svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
      <path d={TAB_ICON[tab]} stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// ---- 전역 검색(헤더) — 대화·안내 자료·규칙·상담사 전환 요청·고객사를 한 칸에서 찾아 그 화면으로 보낸다 ----
type SearchKind = '화면' | '답변 지식' | '답변 규칙' | '상담사 전환 요청' | '최근 대화' | '고객사' | '파트너';
const SEARCH_KIND_ORDER: SearchKind[] = ['화면', '상담사 전환 요청', '최근 대화', '답변 지식', '답변 규칙', '고객사', '파트너'];
/**
 * 종류별 최대 표시 수 — 목록이 화면을 덮지 않게 한다. 전체 상한은 두지 않는다(종전에는 12건이었다):
 * 종류가 일곱이라 목록은 이미 「7종 × (3건 + 모두 보기 1줄)」로 묶여 있고, 전체를 또 자르면
 * **뒤쪽 종류가 통째로 사라지면서** 그 사실을 말할 자리가 없다(DS 31-3).
 */
const SEARCH_PER_KIND = 3;

interface SearchHit {
  key: string;
  kind: SearchKind;
  title: string;
  detail: string;
  /** 「… n건 모두 보기」 줄 — 결과가 아니라 **그 종류의 전체로 가는 길**이다(건수에서 뺀다). */
  more?: boolean;
  /** 선택 시 실행. `from` 은 검색 입력칸 — 서랍을 열면 닫힐 때 초점이 여기로 돌아온다. */
  run: (from: HTMLElement | null) => void;
}

/** 집어 온 목록 + **종류별로 실제 찾은 건수**(보여 준 수와 다를 수 있다). */
interface SearchResult {
  hits: SearchHit[];
  found: Partial<Record<SearchKind, number>>;
}

/**
 * 보이지 않는 글자를 터는 자 — 원본은 `src/lib/text.ts`(`cleanText`·`stripForMatch`) (DS 63-1·63-2).
 * 콘솔은 lib 을 불러오지 않으므로(`MAX_DOC_CHARS`·`docLen`·`batchimOf` 와 같은 기존 규약)
 * 사본을 두고, 테스트가 같은 입력으로 두 자의 결과를 글자까지 대조한다.
 *
 * 왜 화면도 이 자를 써야 하는가: 서버는 이 자로 턴 뒤에 「문서명을 입력해 주세요」를 돌려준다.
 * 화면이 `trim()` 으로만 보면 **아무것도 보이지 않는 값을 통과시켜 보내 놓고** 서버의 거절을
 * 토스트로 받는다 — 어느 칸이 왜 틀렸는지 그 칸 아래에서 밝히기로 한 규약(DS 29-1)이 깨진다.
 */
const CONSOLE_INVISIBLE = /[\u{0}-\u{8}\u{b}\u{c}\u{e}-\u{1f}\u{7f}-\u{9f}\u{ad}\u{61c}\u{180e}\u{200b}\u{200e}\u{200f}\u{202a}-\u{202e}\u{2060}-\u{2064}\u{2066}-\u{2069}\u{feff}\u{fff9}-\u{fffb}]/gu;
function cleanText(v: string): string {
  return (v || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u{a0}\u{1680}\u{2000}-\u{200a}\u{202f}\u{205f}\u{3000}]/gu, ' ')
    .replace(CONSOLE_INVISIBLE, '')
    .trim();
}
/** 보이는 글자가 하나도 없는가 — 필수 칸 검사는 전부 이 자를 지난다. */
function blank(v: string): boolean {
  return cleanText(v) === '';
}

/**
 * **수를 읽는 자** — 원본은 `src/lib/num.ts`(`parseNumber`) (DS 65-1·65-2).
 * 콘솔은 lib 을 불러오지 않으므로(`cleanText`·`searchNorm`·`comma` 와 같은 기존 규약) 사본을
 * 두고, 테스트가 같은 입력 묶음으로 두 자의 답을 대조한다.
 *
 * 왜 화면도 이 자를 써야 하는가: 종전에 이 화면은 `Number()` 로 쟀다. 그런데 `Number(' ')`·
 * `Number('\n')` 은 **0** 이라, 월 이용료 칸에 공백 한 칸이 든 경우 화면은 「빈 칸이니 검사할
 * 것 없다」며 그대로 보냈고 서버는 그것을 **0원 계약**으로 저장했다 — 그 줄은 정산 리포트에
 * 「산출 완료 · 수수료 0원」으로 서고, 「월 이용료 미입력」으로 빠지지 않는다.
 * 또 화면은 상한(10억 원)을 모르고 있어 자릿수가 튄 값을 통과시켰고, 서버의 거절은 그 칸
 * 아래가 아니라 폼 맨 위 한 줄로 떨어졌다(DS 29-1 이 세운 길에서 벗어난 자리다).
 */
const CONSOLE_DECIMAL = /^[+-]?\d+(?:\.\d+)?$/;
type NumIssue = 'blank' | 'not_number' | 'too_small' | 'too_large';
type NumResult =
  | { ok: true; value: number; issue: null }
  | { ok: false; value: null; issue: NumIssue };
function parseNum(v: unknown, rules: { min?: number; max?: number; integer?: boolean } = {}): NumResult {
  const no = (issue: NumIssue): NumResult => ({ ok: false, value: null, issue });
  let n: number;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return no('not_number');
    n = v;
  } else if (typeof v === 'string') {
    const s = cleanText(v).replace(/[,\s]/g, '');
    if (s === '') return no('blank');
    if (!CONSOLE_DECIMAL.test(s)) return no('not_number');
    n = Number(s);
    if (!Number.isFinite(n)) return no('not_number');
  } else if (v === undefined || v === null) {
    return no('blank');
  } else {
    return no('not_number');
  }
  if (rules.integer) n = Math.round(n);
  if (rules.min !== undefined && n < rules.min) return no('too_small');
  if (rules.max !== undefined && n > rules.max) return no('too_large');
  return { ok: true, value: n, issue: null };
}

/** 월 이용료 상한(원) — 원본은 `src/lib/partners.ts`(MAX_MONTHLY_FEE). 화면도 알고 있어야 보내기 전에 말할 수 있다. */
const MAX_MONTHLY_FEE = 1_000_000_000;
/** 수수료율 상한(%) — 저장은 bp(1% = 100bp)이고 서버 한계는 10000bp 다. */
const MAX_FEE_RATE_PCT = 100;

/**
 * **이 콘솔에서 「같은 말인가」를 묻는 단 하나의 자.**
 *
 * 보이지 않는 글자 제거 → 호환 문자 정규화(NFKC) → 소문자 → 늘여 쓴 글자 축약 → 공백·문장부호
 * 제거. 서버의 `@/lib/normalize` 의 `compact` 와 **같은 결과**를 내야 한다 — 콘솔은 클라이언트
 * 번들이라 lib 을 불러오지 않으므로 사본을 두고, 테스트가 같은 입력으로 두 자의 결과를 대조해
 * 갈라지면 실패시킨다.
 *
 * 종전에는 헤더 전역 검색만 이 자(그중에서도 띄어쓰기까지만)를 쓰고, 각 탭의 검색칸은
 * `toLowerCase()` 만 했다 — 같은 말을 쳐도 헤더에서는 나오고 탭에서는 0건이었다(DS 42-1).
 * 보이지 않는 글자를 지우는 줄은 DS 63-2 가 더했다(붙여 넣은 자료가 검색에 걸리지 않던 자리).
 * NFC 를 NFKC 로 올리고(`㈜고원`=`(주)고원`·전각 `Ａ／Ｓ`) 축약에서 숫자를 뺀 것은 DS 64-1·64-3 —
 * 까닭과 한글 호환 자모를 건너뛰는 이유는 `lib/normalize` 의 `toMatchForm` 주석에 있다.
 */
const CONSOLE_NOT_JAMO = /[^\u{3130}-\u{318f}]+/gu;
function searchNorm(v: string): string {
  return (v || '')
    .replace(CONSOLE_INVISIBLE, '')
    .replace(/[\u{200c}\u{200d}\u{fe00}-\u{fe0f}]/gu, '')
    .replace(CONSOLE_NOT_JAMO, (run) => run.normalize('NFKC'))
    .toLowerCase()
    .replace(/([^0-9])\1{2,}/gu, '$1$1')
    .replace(/[\s.,!?~·・…"'"'()[\]{}<>:;/\\|@#$%^&*+=。、〈〉《》「」『』【】〔〕ㆍ‐‑‒–—―−※_-]/gu, '');
}
/** `q` 는 **이미 `searchNorm` 을 지난 값**이다(한 번만 재서 목록 전체에 쓴다). */
function searchMatch(q: string, ...hay: (string | undefined)[]): boolean {
  return hay.some((h) => !!h && searchNorm(h).includes(q));
}
/**
 * 목록에 보일 요약 — 줄을 한 줄로 펴고 길면 줄인다. 줄이는 자는 `ellipsize` 한 곳이다 (DS 62-2).
 * 종전에는 이 함수와 충돌 대화상자의 「지금 값」이 각각 다른 식으로 잘라 너비가 한 칸 달랐다.
 */
function clip(v: string, n = 64): string {
  return ellipsize(v.replace(/\s+/g, ' ').trim(), n);
}

function GlobalSearch({ search, onFirstOpen, onHelpKey }: { search: (term: string, raw: string) => SearchResult; onFirstOpen?: () => void; onHelpKey?: (close: boolean) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const openedOnce = useRef(false);

  // Ctrl/⌘+K 또는 입력 중이 아닐 때 "/" 로 검색칸에 초점
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 덮개(서랍·확인 대화상자)가 열려 있는 동안에는 단축키가 듣지 않는다 (DS 41-3).
      // 들으면 초점이 `aria-modal` 밖의 헤더 검색칸으로 끌려 나간다 — 덮개의 Esc·Tab 가둠은
      // 모두 **제 패널의 `onKeyDown`** 에 걸려 있어, 초점이 나간 뒤에는 **Esc 로 닫는 길이
      // 막힌다**(확인 대화상자는 그때까지 약속이 풀리지 않아 그 작업이 멈춘 채 남는다).
      if (composingKey(e) || document.querySelector('[aria-modal="true"]')) return;
      const isK = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k';
      const target = e.target as HTMLElement | null;
      const editing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      const isSlash = e.key === '/' && !editing && !e.ctrlKey && !e.metaKey && !e.altKey;
      // 단축키 안내(DS 6단계): Shift+/ 가 「?」 키다. Esc 는 안내만 닫고 다른 일은 하지 않는다.
      if (e.code === 'Slash' && e.shiftKey && !editing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        onHelpKey?.(false);
        return;
      }
      if (e.key === 'Escape') onHelpKey?.(true);
      if (isK || isSlash) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const term = searchNorm(q);
  const result = open && term ? search(term, q) : { hits: [], found: {} };
  const hits = result.hits;
  /** 보여 준 수가 아니라 **찾은 수** — 종류별 상한에 걸려 잘린 것까지 센다(DS 31-3). */
  const foundTotal = Object.values(result.found).reduce((s, n) => s + (n ?? 0), 0);
  const shownTotal = hits.filter((h) => !h.more).length;
  const listId = 'ac-gsearch-list';
  const optId = (i: number) => `ac-gsearch-opt-${i}`;
  const activeIdx = Math.min(active, Math.max(hits.length - 1, 0));

  const pick = (h: SearchHit) => {
    setOpen(false);
    setQ('');
    setActive(0);
    h.run(inputRef.current);
  };
  const onFocus = () => {
    setOpen(true);
    if (!openedOnce.current) {
      openedOnce.current = true;
      onFirstOpen?.();
    }
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    // 조합 중인 키는 **글자를 만드는 키**다 — 「환불」을 치다 Enter 로 음절을 확정하면 첫 결과로
    // 뛰어 탭이 바뀌고 적던 검색어가 지워졌다. Esc 도 음절 취소이지 검색어 지우기가 아니다(DS 41-2).
    if (composingKey(e)) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      if (hits.length) setActive((i) => (i + 1) % hits.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (hits.length) setActive((i) => (i - 1 + hits.length) % hits.length);
    } else if (e.key === 'Enter') {
      if (hits[activeIdx]) {
        e.preventDefault();
        pick(hits[activeIdx]);
      }
    } else if (e.key === 'Escape') {
      if (q) {
        e.preventDefault();
        e.stopPropagation();
        setQ('');
      }
      setOpen(false);
    }
  };

  // 종류별로 묶되, 순서는 운영에서 급한 것(요청·대화) 우선
  const grouped = SEARCH_KIND_ORDER.map((k) => ({ kind: k, items: hits.map((h, i) => ({ h, i })).filter(({ h }) => h.kind === k) })).filter((g) => g.items.length);

  return (
    <div className="ac-gsearch" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}>
      <label htmlFor="ac-gsearch" className="ac-srhide">전체 검색: 대화, 안내 자료, 규칙, 상담사 전환 요청, 고객사</label>
      <svg className="ac-gsearch-icon" aria-hidden="true" focusable="false" width="15" height="15" viewBox="0 0 16 16" fill="none">
        <path d="M7 12.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM11 11l3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      <input
        ref={inputRef}
        id="ac-gsearch"
        className="ac-gsearch-input"
        type="search"
        role="combobox"
        autoComplete="off"
        placeholder="대화, 자료, 규칙, 요청, 고객사 검색"
        value={q}
        aria-expanded={open && !!term}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && hits[activeIdx] ? optId(activeIdx) : undefined}
        aria-describedby="ac-gsearch-hint"
        onFocus={onFocus}
        onChange={(e) => { setQ(e.target.value); setActive(0); setOpen(true); }}
        onKeyDown={onKeyDown}
      />
      <kbd className="ac-gsearch-kbd" aria-hidden="true">Ctrl K</kbd>
      <span id="ac-gsearch-hint" className="ac-srhide">Ctrl+K 로 바로 열 수 있습니다. 위아래 화살표로 고르고 Enter 로 이동합니다.</span>
      <span role="status" aria-live="polite" className="ac-srhide">
        {open && term
          ? foundTotal > shownTotal
            ? `검색 결과 ${foundTotal}건, 종류별 상위 ${SEARCH_PER_KIND}건을 보여 줍니다. 나머지는 「모두 보기」로 엽니다.`
            : `검색 결과 ${foundTotal}건`
          : ''}
      </span>
      {open && term && (
        <div className="ac-gsearch-pop">
          <ul id={listId} role="listbox" aria-label="검색 결과" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {hits.length === 0 && (
              <li role="presentation" className="ac-gsearch-empty">
                「{clip(q, 30)}」에 맞는 항목이 없습니다. 다른 말로 찾아보세요.
              </li>
            )}
            {grouped.map((g) => {
              // 머리줄은 「무엇을 찾았는가」까지 적는다 — 세 줄만 보이는 종류에 84건이 있다는 사실은
              // 목록 어디에도 없었다(DS 31-3). 그룹 이름(aria-label)에도 같은 수를 담는다.
              const total = result.found[g.kind] ?? 0;
              const shown = g.items.filter(({ h }) => !h.more).length;
              const count = total > shown ? `${total}건 중 ${shown}건` : `${total}건`;
              return (
              <li key={g.kind} role="presentation">
                <div className="ac-gsearch-group" aria-hidden="true">{g.kind} <span className="ac-gsearch-gcnt">{count}</span></div>
                <ul role="group" aria-label={`${g.kind} ${count}`} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {g.items.map(({ h, i }) => (
                    <li
                      key={h.key}
                      id={optId(i)}
                      role="option"
                      aria-selected={i === activeIdx}
                      className="ac-gsearch-opt"
                      data-more={h.more ? 'true' : undefined}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => pick(h)}
                    >
                      <span className="ac-gsearch-title">{h.title}</span>
                      {h.detail && <span className="ac-gsearch-detail">{h.detail}</span>}
                    </li>
                  ))}
                </ul>
              </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

/** 관리 토큰 보관함 — **탭 단위**(sessionStorage)다.
 * `localStorage` 는 브라우저를 닫아도 남는다: 공용 PC·회의실 PC 에서 다음 사람이 /admin 을 열면
 * 이미 로그인된 콘솔이 뜨고, 거기서 대화 기록·연락처·백업까지 다운로드할 수 있다.
 * 위젯 대화(DS 7-1)가 같은 이유로 sessionStorage 를 쓴다 — 자격 증명이 대화보다 오래 남을 이유는 없다.
 * 저장소를 못 쓰는 환경(사생활 보호 모드 등)에서도 콘솔은 그대로 동작한다(그 탭에서만 다시 로그인). */
const TOKEN_KEY = 'cb_admin_token';

function tokenStore(): Storage | null {
  try {
    return window.sessionStorage || null;
  } catch {
    return null; // 저장소 접근 차단 — 로그인 화면으로 간다
  }
}

/** 저장된 토큰을 읽는다. 이전 판이 localStorage 에 남긴 값은 한 번 옮기고 **지운다**. */
function readSavedToken(): string {
  const ss = tokenStore();
  try {
    const cur = ss?.getItem(TOKEN_KEY) || '';
    if (cur) return cur;
  } catch {
    /* 읽기 실패는 로그인 전과 같게 다룬다 */
  }
  try {
    const legacy = window.localStorage.getItem(TOKEN_KEY) || '';
    window.localStorage.removeItem(TOKEN_KEY);
    if (legacy) {
      try { ss?.setItem(TOKEN_KEY, legacy); } catch { /* 옮기지 못해도 이번 탭에서는 쓴다 */ }
    }
    return legacy;
  } catch {
    return '';
  }
}

/** 토큰을 저장하거나(값 있음) 지운다(빈 값 = 로그아웃). 옛 저장처도 함께 지운다. */
function writeSavedToken(v: string) {
  const ss = tokenStore();
  try {
    if (v) ss?.setItem(TOKEN_KEY, v);
    else ss?.removeItem(TOKEN_KEY);
  } catch {
    /* 저장하지 못해도 이번 탭에서는 tokenRef 로 동작한다 */
  }
  try { window.localStorage.removeItem(TOKEN_KEY); } catch { /* noop */ }
}

/** 「큰 글씨」 보기 설정(DS 25-1) — 토큰과 달리 **브라우저 단위**(localStorage)다.
 * 토큰은 자격 증명이라 탭을 닫으면 지워야 하지만(위 주석), 글자 크기는 **그 사람의 눈**에 달린 것이라
 * 매일 아침 다시 켜게 만들 이유가 없다. 비밀값이 아니므로 다음 사람이 봐도 새는 것이 없다.
 * 값은 '1'/없음 둘뿐이고, 읽을 때 다른 값은 꺼짐으로 다룬다. */
const VIEW_SCALE_KEY = 'cb_admin_big';

function readBigText(): boolean {
  try {
    return window.localStorage.getItem(VIEW_SCALE_KEY) === '1';
  } catch {
    return false; // 저장소 접근 차단 — 기본(보통 크기)으로 시작한다
  }
}

function writeBigText(on: boolean) {
  try {
    if (on) window.localStorage.setItem(VIEW_SCALE_KEY, '1');
    else window.localStorage.removeItem(VIEW_SCALE_KEY);
  } catch {
    /* 저장하지 못해도 이번 방문에서는 그대로 쓴다 */
  }
}

const S = {
  page: { maxWidth: 960, margin: '0 auto', padding: '32px 20px 80px' } as const,
  h2: { fontSize: 15, fontWeight: 800, letterSpacing: '-.01em' } as const,
  card: { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--r)', padding: 20, marginBottom: 16 } as const,
  input: { width: '100%', border: '1px solid var(--line-2)', borderRadius: 'var(--r-sm)', padding: '8px 8px', fontSize: 14, marginBottom: 8 } as const,
  btn: { background: 'var(--brand)', color: '#fff', borderRadius: 'var(--r-sm)', padding: '8px 12px', fontSize: 14 } as const,
  btnGhost: { background: 'var(--brand-50)', color: 'var(--brand-600)', borderRadius: 'var(--r-sm)', padding: '8px 12px', fontSize: 14 } as const,
  tag: { fontSize: 13, color: 'var(--mut)' } as const,
  /** 운영 현황의 구획 — 상자 대신 윗줄로 나눈다. */
  sec: { borderTop: '1px solid var(--line-2)', padding: '20px 0 12px', marginBottom: 8, minWidth: 0 } as const,
};

/**
 * 진행 중인 버튼의 공통 속성(다운로드·복원).
 *
 * `disabled` 를 쓰지 않는다: 키보드로 누른 버튼이 그 순간 비활성이 되면 **초점이 본문 밖으로 떨어져**
 * 사용자가 화면 맨 위부터 Tab 을 다시 눌러야 한다. 초점은 그대로 두고 `aria-disabled` 로 알린 뒤,
 * 실제 중복 실행은 각 처리 함수가 앞단에서 막는다.
 */
function busyBtn(busy: boolean, locked: boolean, base: React.CSSProperties = S.btnGhost) {
  return {
    style: { ...base, ...(locked ? { opacity: 0.55, cursor: busy ? 'progress' : 'not-allowed' } : {}) },
    'aria-busy': busy || undefined,
    'aria-disabled': locked || undefined,
  } as const;
}

/**
 * 중복 실행 차단 — `disabled` 를 쓰지 않는 대신(DS 5-8·8-1) 실행만 앞단에서 막는다.
 * 진행 중 state(`...Busy`)가 아니라 ref 를 쓴다: 같은 틱에 두 번 눌리면 state 는 아직 바뀌지 않았다.
 */
function useRunOnce() {
  const running = useRef<Record<string, boolean>>({});
  const claim = useCallback((key: string) => {
    if (running.current[key]) return false;
    running.current[key] = true;
    return true;
  }, []);
  const release = useCallback((key: string) => { running.current[key] = false; }, []);
  return { claim, release };
}

/**
 * ── 답이 끝내 오지 않을 때 ──
 * 브라우저 `fetch` 에는 **시간 제한이 없다.** 요청을 보낸 뒤 신호가 끊기거나 중간 장비가 연결만
 * 붙잡고 있으면, 그 약속(Promise)은 몇 분이 지나도 지켜지지도 깨지지도 않는다. 콘솔에서는 그 사이
 *  - 불러오기(DS 4-2)의 `phase` 가 `loading` 에 머물러 **스켈레톤이 영구히 반짝이고**, `error` 로
 *    가지 않으므로 「다시 시도」 버튼이 끝내 뜨지 않는다,
 *  - 저장·삭제는 `...Busy` 가 참인 채로 남아 `aria-busy` 가 계속 「저장하는 중」이라 읽히고,
 *  - 중복 실행 잠금(`claim`)이 `release` 를 못 만나 **그 탭에서는 같은 기능을 다시 누를 수조차 없다**
 *    (파트너·정산·저장소·테넌트·인증) — 새로고침 말고는 나오는 길이 없다.
 * 즉 DS 4-2·5-10 이 만든 실패 안내 경로가 **한 번도 실행되지 않는다**(QUALITY_BAR §1·§3).
 *
 * 그래서 콘솔의 모든 요청은 기한을 가진 이 한 곳을 거친다 — 기한이 지나면 끊고 평소의 실패 경로로 보낸다.
 * 위젯도 같은 대비를 가진다(`ChatWidget.tsx` 의 `postJson`). 상수는 테스트가 두 값을 맞춰 고정한다.
 */
const REQUEST_TIMEOUT_MS = 15_000;
/** 「응답 테스트」는 서버가 LLM 을 부를 수 있다(상한 8초 × 재시도 1회 = 약 16초) — 그보다 길게 둔다. */
const CHAT_TEST_TIMEOUT_MS = 25_000;

/**
 * 「응답 테스트」 대화의 세션 식별자 — 위젯과 **같은 난수원**을 쓴다 (DS 51-2·49-3).
 *
 * 종전에는 이 화면이 세션을 보내지 않았고, 서버는 세션 없는 요청을 모두 `'anon'` 한 칸에
 * 몰아넣었다 — 두 운영자의 시험 대화가 겹치고, 밖에서 세션 없이 들어온 요청과도 섞였다.
 * 접두사로 시험 대화임을 읽을 수 있게 둔다(이관 요약은 앞 6자만 보여 준다).
 */
function newConsoleSessionId(): string {
  try {
    const c = globalThis.crypto;
    if (c && typeof c.randomUUID === 'function') return `console_${c.randomUUID().replace(/-/g, '')}`;
    if (c && typeof c.getRandomValues === 'function') {
      const bytes = c.getRandomValues(new Uint8Array(16));
      return `console_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
    }
  } catch {
    /* 난수원에 손댈 수 없는 환경 — 아래 마지막 그물로 떨어진다 */
  }
  // 마지막 그물도 **자릿수를 채운다**(짧은 표기로 한 글자가 되지 않게 · DS 49-3).
  const chunk = () => Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
  return `console_${chunk()}${chunk()}${chunk()}`;
}

function afetch(input: string, init: RequestInit = {}, ms: number = REQUEST_TIMEOUT_MS): Promise<Response> {
  if (typeof AbortController === 'undefined') return fetch(input, init);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  // 본문(`res.json()`·`res.blob()`)을 읽는 동안에도 기한이 살아 있어야 한다 — 헤더만 오고 본문이
  // 멈추는 응답이 있다. 그래서 응답이 왔다고 타이머를 지우지 않는다: 이미 다 읽은 요청에 대한
  // `abort()` 는 아무 일도 하지 않고, 아직 읽지 않은 본문은 그때 끊기는 것이 맞다.
  return fetch(input, { ...init, signal: ctl.signal }).catch((e) => {
    clearTimeout(timer);
    throw e;
  });
}

/**
 * ── 아무도 보고 있지 않은 사이에 들어온 일 (DS 24-1) ──
 * 관리 콘솔의 화면은 **연 순간의 사진**이었다. 불러오기는 마운트 때 한 번뿐이고 되풀이가 없다.
 * 그런데 이 화면에서 가장 중요한 데이터(상담사 전환 요청)는 운영자가 아니라 **고객이** 만든다 —
 * 고객은 「상담사가 확인 후 순서대로 연락드립니다」라는 약속과 접수 순번을 받고 기다리는데,
 * 운영자 쪽 화면은 누군가 「새로고침」을 누르기 전까지 그 접수가 들어온 사실조차 모른다.
 * 콘솔을 띄워 놓고 기다리는 것이 이 탭의 쓰임새라는 점에서, 그 기다림은 영원히 헛돈다.
 *
 * 그래서 **보이는 동안에만** 스스로 다시 확인한다. 숨은 탭·끊긴 연결에서는 쉬고, 다시 보이면
 * 곧바로 한 번 확인한다(돌아온 운영자가 30초를 더 기다리지 않게). 운영자가 쓰는 중이면 건너뛴다.
 */
const OPS_POLL_MS = 30_000;

/**
 * 지금 배경 확인을 돌려도 되는가 (DS 24-1).
 * - 숨은 탭: 아무도 보지 않는 화면을 위해 관리 API를 두드릴 이유가 없다(브라우저도 타이머를 늦춘다).
 * - 끊긴 연결: 실패만 쌓인다. 돌아오면 `online` 이 깨운다.
 * - 운영자가 쓰는 중: 그쪽이 끝나면 스스로 다시 읽는다. 겹쳐 읽어 봐야 순서만 흔든다.
 * 순수 함수로 떼어 둔 이유: 「정말 숨은 탭에서 쉬는가」는 소스를 읽어서는 알 수 없다 — 돌려 봐야 안다.
 */
function shouldPoll(visibility: string, online: boolean, busy: boolean): boolean {
  return visibility !== 'hidden' && online !== false && !busy;
}

/**
 * 늘어난 대기 건수를 알리는 말 (DS 24-1). 알릴 것이 없으면 빈 문자열.
 * 첫 확인(prev === null)은 「새로 들어온 것」이 아니다 — 콘솔을 열자마자 알림이 뜨면 안 된다.
 * 줄어든 경우(운영자가 처리했다)도 알리지 않는다.
 */
function newRequestNotice(prev: number | null, next: number): string {
  if (prev === null || next <= prev) return '';
  return `새 상담사 전환 요청 ${next - prev}건. 「상담사 전환 요청」에서 확인해 주세요.`;
}

/** 사이드바 배지 글자 — 세 자리를 넘으면 메뉴 이름을 밀어내므로 줄인다(뜻은 .ac-srhide 가 전한다). */
function waitingBadge(n: number): string {
  return n > 99 ? '99+' : String(n);
}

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

/** 쉼표·줄바꿈으로 나눈 표현 목록(빈 항목·중복 제거). */
function splitKeywords(raw: string): string[] {
  const out: string[] = [];
  for (const k of raw.split(/[,\n]/)) {
    const v = k.trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

/**
 * 조건 시험(화면용 근사치): 표현이 문장에 포함되는지 본다. 동의어·오타 보정은 서버만 하므로
 * 실제 판정은 응답 테스트에서 확인한다 — 다만 **「같은 글자인가」까지 서버와 달라서는 안 된다**.
 * 그래서 여기도 `searchNorm` 한 자를 쓴다(DS 42-1).
 */
function probeKeywords(sentence: string, keywords: string[]): string[] {
  const hay = searchNorm(sentence);
  if (!hay) return [];
  return keywords.filter((k) => {
    const key = searchNorm(k);
    return !!key && hay.includes(key);
  });
}

/**
 * 「예를 들어」 칸에 쓸 표현 (DS 80-1).
 *
 * 종전에는 이 자리에서 **정규식을 직접 풀었다** — 첫 괄호 안의 대안만 떼어 보여 줬는데, 중첩 괄호가
 * 든 패턴에서는 안쪽 그룹이 잡혔다(`(안 ?(돼|되)|오류|…)` → 「돼, 되」). 19개 기본 규칙 가운데
 * 8개가 그랬다: 장애·오류 신고는 「돼, 되」, 운영시간은 「열, 여, 닫」, 개인정보·보안은 「안전,
 * 보관, 삭제」, 설치·연동은 「붙, 넣, 다는」. 이제 조건을 사람 말로 적는 일은 룰 자신이 하고
 * (`lib/rules` `examples`) 화면은 그 값을 그대로 줄 세운다.
 */
const RULE_EXAMPLE_CAP = 6;
function ruleExamples(r: RuleView): string[] {
  return (r.examples ?? []).slice(0, RULE_EXAMPLE_CAP);
}

/**
 * 설치 스니펫에 실을 선택값.
 *
 * 운영자가 고른 그대로 한 줄을 만들어 준다 — 종전에는 기본 한 줄만 주고 `data-tenant="eum"` 같은
 * 속성은 **아래 표를 보고 손으로 붙이게** 했다. 그렇게 적은 식별자가 틀리면 상담창은 멀쩡히 뜨고
 * 고객사 안내 자료가 아닌 기본 구성으로 답한다(그 사실을 화면에서는 알 수 없다 · DS 59-2).
 */
interface InstallOpts {
  /** 빈 문자열이면 기본 구성(답변 지식)으로 답한다. */
  tenant: string;
  position: 'right' | 'left';
  offset: number;
}

/** 여백 상한 — `public/embed.js` 의 `OFFSET_MAX` 와 같은 값이어야 한다(넘기면 화면 밖으로 간다). */
const INSTALL_OFFSET_MAX = 200;
/** 고객사 식별자 형식 — `public/embed.js`·`src/lib/tenants.ts` 와 같은 규칙. */
const INSTALL_TENANT_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/** 0~200 사이의 정수로 자른다 — 우리가 만들어 주는 한 줄은 embed.js 가 반드시 받는 값이어야 한다.
 *  수를 읽는 자는 `parseNum` 하나다 (DS 65-2). */
function installOffset(raw: string): number {
  const r = parseNum(raw, { integer: true });
  if (!r.ok || r.value <= 0) return 0;
  return Math.min(r.value, INSTALL_OFFSET_MAX);
}

/** 고객사에 안내할 설치 스니펫. 배포 주소는 지금 보고 있는 주소를 그대로 쓴다. */
function installSnippet(origin: string, opts?: InstallOpts): string {
  const base = origin || 'https://<배포도메인>';
  const parts = [`<script src="${base}/embed.js"`];
  if (opts && INSTALL_TENANT_RE.test(opts.tenant)) parts.push(`data-tenant="${opts.tenant}"`);
  if (opts && opts.position === 'left') parts.push('data-position="left"');
  if (opts && opts.offset > 0) parts.push(`data-offset="${Math.min(opts.offset, INSTALL_OFFSET_MAX)}"`);
  parts.push('async></script>');
  return parts.join(' ');
}

/** 설치 스니펫에 붙일 수 있는 선택 속성(공개 계약 — embed.js 와 같이 유지한다). */
const INSTALL_OPTIONS: [string, string][] = [
  ['data-position="left"', '상담창을 화면 왼쪽 아래에 붙입니다(기본값: 오른쪽).'],
  ['data-offset="24"', `화면 가장자리와의 여백(px, 0~${INSTALL_OFFSET_MAX}).`],
  ['data-z="2147483000"', '다른 요소에 가려질 때 쌓임 순서를 올립니다(정수만).'],
  ['data-tenant="my-shop"', '고객사 전용 문구, 색, 안내 자료를 적용합니다.'],
];

export default function AdminPage() {
  // 보고 있는 화면이 주소에 남지 않았다 — 새로고침하면 어느 탭에 있었든 대시보드로 돌아갔고,
  // 뒤로가기는 이전 탭이 아니라 콘솔 자체를 벗어났다. 화면 링크를 남에게 보낼 수도 없었다.
  // 주소 뒤에 `#settle` 처럼 남겨 세 가지를 한꺼번에 푼다(QUALITY_BAR §1 「새로고침·뒤로가기」).
  // 해시는 서버로 가지 않으므로 서버 렌더는 항상 'dash' 로 시작하고, 마운트 후 주소에 맞춘다.
  const [tab, setTabState] = useState<TabKey>('dash');
  const tabRef = useRef<TabKey>('dash');
  const setTab = useCallback((next: TabKey) => {
    tabRef.current = next;
    setTabState(next);
  }, []);
  // 탭을 바꾸면 화면 전체가 바뀌는데 초점은 사이드바 버튼에 남아 있었다 — 키보드 사용자는
  // 새 화면에 닿으려고 다시 Tab 을 눌러야 했고, 스크린리더는 바뀐 사실조차 알리지 않았다.
  // 본문으로 초점을 옮기면 aria-label(현재 화면 이름)이 읽힌다. 첫 렌더에서는 옮기지 않는다.
  const mainRef = useRef<HTMLElement | null>(null);
  const tabMounted = useRef(false);
  const skipTabFocus = useRef(false);
  useEffect(() => {
    if (!tabMounted.current) { tabMounted.current = true; return; }
    // 깊은 링크(`/admin#settle`)로 막 들어온 경우까지 초점을 가로채지 않는다 — 사용자가 탭을
    // 바꿔서 화면이 바뀐 것이 아니기 때문이다. 뒤로/앞으로는 사용자의 이동이므로 옮긴다.
    if (skipTabFocus.current) { skipTabFocus.current = false; return; }
    mainRef.current?.focus();
  }, [tab]);
  /**
   * 화면을 떠나도 되는가 (B17) — 답변 설정·추천 질문·테스트 질문은 메뉴를 옮기면 내려가 쓰던 글이 사라진다.
   * 묻는 자(`confirmDiscard`)가 아래에 있어 여기서는 자리만 두고, 그 아래에서 채운다.
   */
  const leaveGuard = useRef<() => boolean | Promise<boolean>>(() => true);
  // 주소 → 화면. 첫 렌더(깊은 링크)와 뒤로/앞으로(hashchange) 둘 다 여기로 들어온다.
  useEffect(() => {
    const sync = async (initial: boolean) => {
      const next = tabFromHash(window.location.hash);
      if (next === tabRef.current) return;
      if (initial) skipTabFocus.current = true;
      else if (!(await leaveGuard.current())) {
        // 뒤로 가기를 물리면 주소를 지금 화면으로 되돌린다.
        try { window.history.pushState(null, '', `#${tabRef.current}`); } catch { /* 주소를 못 바꿔도 화면은 그대로 */ }
        return;
      }
      setTab(next);
    };
    sync(true);
    const onHash = () => sync(false);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [setTab]);
  /** 화면 → 주소. 탭 전환은 모두 이 문을 지난다(pushState 는 hashchange 를 일으키지 않는다). */
  const goTab = useCallback((next: TabKey) => {
    const apply = () => {
      setTab(next);
      try {
        if (tabFromHash(window.location.hash) !== next) window.history.pushState(null, '', `#${next}`);
      } catch {
        /* 주소를 바꾸지 못하는 환경에서도 화면 전환 자체는 막지 않는다 */
      }
    };
    // 내려가는 화면에 쓰던 글이 있을 때만 묻는다(B17) — 다른 폼은 콘솔이 들고 있어 탭을 옮겨도 남는다.
    // 쓰던 글이 없으면 지금처럼 바로 바꾼다(뒤따르는 코드의 순서가 그대로다).
    const ok = next === tabRef.current ? true : leaveGuard.current();
    if (ok === true) apply();
    else if (ok !== false) void ok.then((yes) => { if (yes) apply(); });
  }, [setTab]);
  // 화면 → 브라우저 제목. 탭이 주소에 남는 만큼(DS 6-3) 제목도 같이 따라가야 북마크·방문 기록·
  // 탭 목록에서 열 화면이 구분된다. 스크린리더는 창을 옮길 때마다 이 제목을 읽는다.
  useEffect(() => {
    try { document.title = docTitle(tab); } catch { /* 제목을 못 바꿔도 화면은 그대로 쓴다 */ }
  }, [tab]);
  // 설치 코드에 넣을 배포 주소 — 브라우저가 보고 있는 주소를 그대로 쓴다(하드코딩 금지).
  const [origin, setOrigin] = useState('');
  const [copied, setCopied] = useState('');
  useEffect(() => {
    try { setOrigin(window.location.origin); } catch { setOrigin(''); }
  }, []);
  // 고객사에 보낼 한 줄을 **고른 대로** 만든다(DS 59-3) — 손으로 붙이던 속성들이다.
  const [installTenant, setInstallTenant] = useState('');
  const [installSide, setInstallSide] = useState<'right' | 'left'>('right');
  const [installGap, setInstallGap] = useState('0');
  const installOpts: InstallOpts = {
    tenant: installTenant,
    position: installSide,
    offset: installOffset(installGap),
  };
  /**
   * 알림(토스트) — 성공과 실패를 **같은 자리에서 다르게** 말한다(DS 29-2).
   * `seq` 는 같은 문장이 연달아 올 때 다시 읽히게 하려고 둔다(aria-live 는 글자가
   * 그대로면 두 번째를 읽지 않는다 — 두 번 실패한 사람에게 한 번만 말하는 셈이었다).
   */
  const [notice, setNotice] = useState<{ msg: string; kind: 'ok' | 'fail'; seq: number } | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const noticeSeq = useRef(0);

  // ---- 관리 토큰(ADMIN_TOKEN 설정 시 x-admin-token 필수) ----
  // 보관처는 탭 단위 저장소다 — 위 `tokenStore()` 주석 참고(DS 14-3).
  const [adminToken, setAdminToken] = useState('');
  const tokenRef = useRef('');
  useEffect(() => {
    const saved = readSavedToken();
    if (saved) {
      setAdminToken(saved);
      tokenRef.current = saved;
    }
  }, []);
  const applyToken = (v: string) => {
    setAdminToken(v);
    tokenRef.current = v;
    writeSavedToken(v);
  };
  const authHeaders = (json = false): Record<string, string> => ({
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(tokenRef.current ? { 'x-admin-token': tokenRef.current } : {}),
  });

  // ---- 인증 상태(잠금 화면·토큰 검증 피드백) ----
  interface AuthInfo {
    authRequired: boolean;
    tokenConfigured: boolean;
    allowed: boolean;
    authed: boolean;
  }
  const [authInfo, setAuthInfo] = useState<AuthInfo | null>(null);
  // 버튼을 비활성으로 만드는 대신(초점이 본문 밖으로 떨어진다) 실행만 막는다 — DS 8-1.
  const { claim, release } = useRunOnce();
  const [authBusy, setAuthBusy] = useState(false);
  const [authMsg, setAuthMsg] = useState('');
  const [loginOpen, setLoginOpen] = useState(false);
  const [showToken, setShowToken] = useState(false);

  /** 데이터 API가 401을 돌려주면 잠금 화면으로 전환한다. true = 401 처리됨. */
  const on401 = (res: Response): boolean => {
    if (res.status !== 401) return false;
    setAuthInfo((p) => (p ? { ...p, allowed: false, authed: false } : { authRequired: true, tokenConfigured: true, allowed: false, authed: false }));
    setAuthMsg('인증이 만료되었거나 토큰이 올바르지 않습니다.');
    return true;
  };

  // ---- 초기 데이터 로드 상태 (DS 4-2) — 오기 전엔 빈 상태를 보이지 않고, 실패는 숨기지 않는다 ----
  type DataKey = 'kb' | 'rules' | 'esc' | 'audit';
  const [phase, setPhase] = useState<Record<DataKey, LoadPhase>>({ kb: 'loading', rules: 'loading', esc: 'loading', audit: 'loading' });
  const markPhase = (k: DataKey, v: LoadPhase) => setPhase((p) => (p[k] === v ? p : { ...p, [k]: v }));

  // ---- 「큰 글씨」 보기 설정 (DS 25-1) ----
  // 배율은 CSS 한 곳(globals.css 의 body[data-view-scale="big"])에만 있다 — 여기서는 켜짐/꺼짐만 말한다.
  // 서버 렌더에는 넣지 않는다(저장된 설정을 서버는 모른다 — 넣으면 하이드레이션이 어긋난다).
  const [bigText, setBigText] = useState(false);
  // 단축키 안내(DS 6단계): "?" 키 또는 상단 「단축키」 단추로 열고 Esc 로 닫는다.
  const [keysOpen, setKeysOpen] = useState(false);
  useEffect(() => { setBigText(readBigText()); }, []);
  useEffect(() => {
    const body = typeof document === 'undefined' ? null : document.body;
    if (!body) return;
    if (bigText) body.dataset.viewScale = 'big';
    else delete body.dataset.viewScale;
    // 콘솔을 떠나면(랜딩·약관으로 이동) 표시를 거둔다 — 랜딩은 이 설정의 대상이 아니다.
    return () => { delete body.dataset.viewScale; };
  }, [bigText]);
  const toggleBigText = () => {
    const next = !bigText;
    setBigText(next);
    writeBigText(next);
    // 저장·삭제와 같은 자리에서 알린다 — 눌린 버튼만으로는 무엇이 바뀐 줄 모르는 사람이 있다.
    flash(next ? '큰 글씨를 켰습니다. 다음에 열 때도 그대로입니다.' : '큰 글씨를 껐습니다.');
  };

  // ---- 네트워크 연결 상태 (DS 4-3) — 끊기면 헤더 아래 배너로 알리고, 복구되면 조용히 사라진다 ----
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const sync = () => setOffline(typeof navigator !== 'undefined' && navigator.onLine === false);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  /**
   * ── 표의 정렬·페이지 (DS 31-1·31-2) ──
   * 표마다 따로 기억한다(같은 화면에 표가 둘인 탭이 있다 — 고객사/파트너, 합계/근거).
   * 페이지는 **무엇을 거른 결과의 몇 장인가**이므로 그때의 조건(`sig`)과 함께 들고 있다가
   * 조건이 바뀌면 1장으로 돌아간다 — 3장을 보던 중 검색어를 고치면 그 조건에는 1장뿐이라
   * 빈 표가 뜨고, 운영자는 「검색 결과가 없다」고 읽는다.
   */
  const [tableSort, setTableSort] = useState<Record<string, SortState>>({});
  const [tablePage, setTablePage] = useState<Record<string, { page: number; sig: string }>>({});
  const toggleSort = useCallback((id: string) => (col: string) => {
    setTableSort((m) => {
      const cur = m[id];
      return { ...m, [id]: { col, dir: cur && cur.col === col && cur.dir === 'asc' ? 'desc' : 'asc' } };
    });
    // 순서가 바뀌면 지금 보던 장의 내용도 전부 바뀐다 — 첫 장에서 다시 본다.
    setTablePage((m) => (m[id] ? { ...m, [id]: { ...m[id], page: 1 } } : m));
  }, []);
  /** 거른 행에 정렬·페이지를 입혀 「그릴 한 장」을 만든다. `sig` 는 지금의 필터 조건이다. */
  const tableView = <T,>(id: string, rows: T[], cols: SortCols<T>, sig: string, size = TABLE_PAGE_ROWS) => {
    const sorted = sortRows(rows, tableSort[id], cols);
    const saved = tablePage[id];
    const view = pageSlice(sorted, saved && saved.sig === sig ? saved.page : 1, size);
    return { ...view, onPage: (p: number) => setTablePage((m) => ({ ...m, [id]: { page: p, sig } })) };
  };
  /** 페이지를 나누지 않는 표(행 수가 계약 수로 묶여 있는 표) — 정렬만 입힌다. */
  const sortedRows = <T,>(id: string, rows: T[], cols: SortCols<T>) => sortRows(rows, tableSort[id], cols);

  /**
   * ── 적던 내용의 기준선 (DS 27-2) ──
   * 편집 폼 5곳의 「마지막으로 저장된 모습」이다. 프로그램이 폼을 채울 때(수정 시작·저장 완료·
   * 취소·삭제 뒤 거두기)만 함께 옮긴다 — 아래 `load*Form` 한 문을 지나게 해 두었다.
   * 기준선과 화면이 다르면 그 차이가 곧 「아직 저장하지 않은 내용」이다(`formDirty`).
   * 상태가 아니라 ref 인 이유: 기준선이 바뀌는 순간은 언제나 폼 값도 함께 바뀌므로 다시 그릴 일이
   * 따로 없고, 상태로 두면 같은 렌더에 두 번 그리게 된다.
   */
  const formBase = useRef({
    kb: EMPTY_FORM as KBForm,
    imp: EMPTY_IMPORT as ImportForm,
    rule: EMPTY_CR_FORM as CustomRuleForm,
    account: EMPTY_ACCOUNT_FORM as AccountForm,
    partner: EMPTY_PARTNER_FORM as PartnerForm,
  });

  // ---- KB ----
  const [entries, setEntries] = useState<KBEntryView[]>([]);
  const [form, setForm] = useState<KBForm>(EMPTY_FORM);
  /** 안내 자료 폼을 프로그램이 채운다 — 기준선도 함께 옮긴다(사용자 입력은 `setForm` 그대로). */
  const loadKbForm = useCallback((next: KBForm) => { formBase.current.kb = next; setForm(next); }, []);
  const [editingId, setEditingId] = useState<string | null>(null);
  /**
   * 편집을 **시작할 때 본** 모습 (DS 46-1) — 저장할 때 그대로 돌려보낸다.
   * 이 값이 없으면(옛 응답·새 자료) 종전처럼 그대로 저장한다 — 모르는 것을 단정하지 않는다.
   */
  const [editingRev, setEditingRev] = useState<string | null>(null);
  const [kbConflict, setKbConflict] = useState<Conflict<KBEntryView> | null>(null);
  const [kbQuery, setKbQuery] = useState('');
  const [kbCat, setKbCat] = useState('');
  const [kbErr, setKbErr] = useState<{ question?: string; keywords?: string; answer?: string }>({});
  const [kbBusy, setKbBusy] = useState(false);
  const kbFormRef = useRef<HTMLDivElement | null>(null);

  const loadKB = useCallback(async () => {
    markPhase('kb', 'loading');
    try {
      const res = await afetch('/api/admin/kb', { headers: authHeaders() });
      if (on401(res)) return;
      const data = await res.json();
      if (data.ok) setEntries(data.entries);
      markPhase('kb', data.ok ? 'done' : 'error');
    } catch {
      markPhase('kb', 'error');
    }
  }, []);

  // ---- 문서 업로드(청킹 → KB 후보) ----
  const [imp, setImp] = useState<ImportForm>(EMPTY_IMPORT);
  /** 문서 붙여넣기 폼을 프로그램이 채운다(등록 완료 뒤 비우기) — 기준선도 함께 옮긴다. */
  const loadImpForm = useCallback((next: ImportForm) => { formBase.current.imp = next; setImp(next); }, []);
  const [candidates, setCandidates] = useState<KBCandidateView[] | null>(null);
  /** 미리보기를 만든 그때의 입력 — 지금 칸과 다르면 그 후보는 **지난 화면**이다(DS 44-2). */
  const [impSeen, setImpSeen] = useState('');
  /** 등록하면 무엇이 덮어써지고 무엇이 남는가 — 등록 뒤에도 남겨 둔다(토스트는 사라진다 · DS 44-1). */
  const [impOverlap, setImpOverlap] = useState<DocOverlapView | null>(null);
  /**
   * 검색어가 없어 **빠진 조각** — 등록 뒤에도 화면에 남긴다 (DS 58-3 · DS 44-1 과 같은 규칙).
   * 사라지는 토스트에 맡기면 아무도 보지 못한다(지난 등록분 안내가 같은 이유로 여기 남는다).
   */
  const [impDropped, setImpDropped] = useState<DroppedChunkView[]>([]);
  /** 지식 묶음에서 **등록하지 않는 문서**와 까닭 (B6) — 빠진 조각과 같은 규칙으로 등록 뒤에도 남긴다. */
  const [impRejected, setImpRejected] = useState<PackRejectedView[]>([]);
  const [staleBusy, setStaleBusy] = useState(false);
  // 어느 버튼이 도는지 구분해야 「미리보기 하는 중…」·「등록하는 중…」을 제자리에 쓸 수 있다.
  const [impBusy, setImpBusy] = useState<'' | 'preview' | 'commit'>('');
  const [impErr, setImpErr] = useState<{ title?: string; text?: string; maxChars?: string }>({});
  const clearImpErr = (k: keyof typeof impErr) => setImpErr((p) => (p[k] ? { ...p, [k]: undefined } : p));

  const runImport = async (commit: boolean) => {
    if (impBusy) return; // 버튼을 비활성화하지 않으므로(초점 유지) 중복 실행은 여기서 막는다
    // 보지 않은 것을 등록하지 않는다 (DS 44-2) — 미리보기 뒤에 칸이 바뀌었으면 거절하고 데려간다.
    if (commit && (!candidates || impSig(imp) !== impSeen)) {
      notify('문서명, 본문, 항목 길이가 미리보기와 다릅니다. 「미리보기」를 다시 눌러 확인한 뒤 등록해 주세요.', 'fail');
      focusErrorField('kb-imp-preview');
      return;
    }
    // 어느 항목이 왜 틀렸는지 그 칸 아래에서 밝힌다 — 토스트 한 줄은 어느 칸인지 알려주지 못했다.
    const errs: typeof impErr = {};
    if (blank(imp.title)) errs.title = '문서명을 입력해 주세요. 답변에 출처로 표시됩니다.';
    if (blank(imp.text)) errs.text = '문서 본문을 붙여넣어 주세요.';
    else if (docLen(imp.text) > MAX_DOC_CHARS) errs.text = `본문이 ${comma(MAX_DOC_CHARS)}자를 넘습니다. 장을 나눠 올려주세요.`;
    // 수를 읽는 자는 `parseNum` 하나다 (DS 65-2) — 서버도 같은 자로 읽고, 범위를 벗어난 값을
    // 조용히 당기지 않고 거절한다(화면이 보여 준 미리보기와 등록되는 것이 달라지지 않게).
    const chunkIn = parseNum(imp.maxChars, { min: MIN_CHUNK_CHARS, max: MAX_CHUNK_CHARS, integer: true });
    const chunk = chunkIn.ok ? chunkIn.value : Number.NaN;
    if (!chunkIn.ok) {
      errs.maxChars = `${MIN_CHUNK_CHARS}~${MAX_CHUNK_CHARS} 사이 숫자로 적어주세요.`;
    }
    setImpErr(errs);
    if (Object.keys(errs).length > 0) {
      // 화면 밖에 있는 칸이 틀렸을 수 있으므로 첫 오류 칸으로 초점을 옮긴다(DS 29-1).
      focusErrorField(firstErrorId(errs, IMP_FIELD_ORDER));
      return;
    }
    setImpBusy(commit ? 'commit' : 'preview');
    try {
      const res = await afetch('/api/admin/kb/import', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          title: imp.title.trim(),
          category: imp.category.trim() || '문서',
          maxChars: chunk,
          text: imp.text,
          commit,
        }),
      });
      if (on401(res)) return;
      const data = await res.json();
      if (!data.ok) {
        failed('문서를 처리하지 못했습니다', data.message || data.error);
        return;
      }
      const overlap = (data.overlap as DocOverlapView | undefined) ?? null;
      // 옛 응답에는 이 칸이 없다 — 없으면 「빠진 것이 없다」가 아니라 **모른다**이므로 비워 둔다.
      const dropped = (data.dropped as DroppedChunkView[] | undefined) ?? [];
      const rejected = (data.rejected as PackRejectedView[] | undefined) ?? [];
      setImpRejected(rejected);
      const outDocs = rejected.length ? ` 지식 묶음에서 ${rejected.length}건은 등록하지 않습니다(까닭은 아래).` : '';
      if (commit) {
        setCandidates(null);
        setImpSeen('');
        // 남는 조각은 폼을 비운 뒤에도 화면에 남긴다 — 사라지는 토스트에 맡기면 아무도 못 본다.
        setImpOverlap(overlap && overlap.stale.length > 0 ? overlap : null);
        // 빠진 조각도 같은 이유로 남긴다 (DS 58-3) — 등록한 뒤가 오히려 고칠 때다.
        setImpDropped(dropped);
        loadImpForm(EMPTY_IMPORT);
        await loadKB();
        const done = `문서 등록 완료: 신규 ${data.created}, 갱신 ${data.updated}${data.errors?.length ? `, 실패 ${data.errors.length}` : ''}`;
        // 보관되지 않았다는 사실은 「남는 조각」 안내와 **함께** 적는다 — 둘 중 하나만 말하면
        // 운영자는 나머지를 영영 못 본다(토스트는 한 번에 하나다 · DS 29-2).
        const warn = savedWarning(data.saved as SavedView | undefined);
        // 빠진 조각도 한 문장 안에서 말한다 — 토스트가 하나이므로 셋을 나눠 띄울 수 없다.
        // 지식 묶음에서 뺀 문서도 같은 문장에 잇는다 (B6).
        const left = (dropped.length ? ` 검색어가 없어 ${dropped.length}조각이 등록되지 않았습니다. 아래에서 확인해 주세요.` : '') + outDocs;
        if ((overlap && overlap.stale.length > 0) || dropped.length || rejected.length) {
          const stale = overlap && overlap.stale.length > 0 ? ` 지난 등록분 ${overlap.stale.length}건이 남았습니다. 아래에서 확인해 주세요.` : '';
          notify(`${done}${stale}${left}${warn ? ` ${warn}` : ''}`, 'fail');
        } else {
          flashSaved(done, data.saved as SavedView | undefined);
        }
      } else {
        setCandidates(data.candidates as KBCandidateView[]);
        setImpSeen(impSig(imp));
        setImpOverlap(overlap);
        setImpDropped(dropped);
        // 「후보 N개」만 말하면 올린 문서가 통째로 들어간 줄 안다 (DS 58-3) — 나눈 조각 수를
        // 함께 적고, 빠진 것이 있으면 그 수를 말한다(목록은 아래에 남는다).
        flash(
          dropped.length
            ? `미리보기 ${data.count}개, ${data.chunks ?? data.count}조각 중 ${dropped.length}조각은 검색어가 없어 등록되지 않습니다. 아래에서 확인한 뒤 「등록」을 누르세요.`
            : `미리보기 ${data.count}개.${outDocs} 확인한 뒤 「등록」을 누르세요.`,
        );
      }
    } catch {
      // catch 가 없어 오프라인·서버 끊김에서 예외가 조용히 사라졌다 — 사용자는 등록된 줄 알고 떠났다.
      notify(commit ? '네트워크 오류로 등록하지 못했습니다. 기존 자료는 그대로입니다.' : '네트워크 오류로 미리보기를 만들지 못했습니다.', 'fail');
    } finally {
      setImpBusy('');
    }
  };

  /** 화면의 후보가 **지금 칸의 내용이 아니다** (DS 44-2). 등록은 지금 칸을 보내므로 그대로 둘 수 없다. */
  const impChanged = !!candidates && impSig(imp) !== impSeen;

  // ---- Rules ----
  const [rules, setRules] = useState<RuleView[]>([]);
  const [customRules, setCustomRules] = useState<CustomRuleView[]>([]);
  const [crForm, setCrForm] = useState<CustomRuleForm>(EMPTY_CR_FORM);
  /** 규칙 빌더를 프로그램이 채운다 — 기준선도 함께 옮긴다(DS 27-2). */
  const loadRuleForm = useCallback((next: CustomRuleForm) => { formBase.current.rule = next; setCrForm(next); }, []);
  const [crEditing, setCrEditing] = useState<string | null>(null);
  /** 규칙 편집을 시작할 때 본 모습 (DS 46-1) — 자료 쪽(`editingRev`)과 같은 규칙이다. */
  const [crEditingRev, setCrEditingRev] = useState<string | null>(null);
  const [crConflict, setCrConflict] = useState<Conflict<CustomRuleView> | null>(null);
  const [crErr, setCrErr] = useState<{ label?: string; keywords?: string; reply?: string }>({});
  const [crBusy, setCrBusy] = useState(false);
  const [ruleProbe, setRuleProbe] = useState('');
  const [ruleQuery, setRuleQuery] = useState('');
  const ruleFormRef = useRef<HTMLDivElement | null>(null);
  const loadRules = useCallback(async () => {
    markPhase('rules', 'loading');
    try {
      const res = await afetch('/api/admin/rules', { headers: authHeaders() });
      if (on401(res)) return;
      const data = await res.json();
      if (data.ok) {
        setRules(data.rules);
        setCustomRules(data.customRules || []);
      }
      markPhase('rules', data.ok ? 'done' : 'error');
    } catch {
      markPhase('rules', 'error');
    }
  }, []);

  // ---- Escalations ----
  const [tickets, setTickets] = useState<TicketView[]>([]);
  const [stats, setStats] = useState<OpsStats | null>(null);
  const [recentTurns, setRecentTurns] = useState<TurnView[]>([]);
  /**
   * 대화마다 **보관 중인 턴 수** — 서버가 붙여 보낸다 (DS 71-3).
   * 이 화면이 받아 온 것은 전체 기록 중 최근 한 묶음뿐이라, 「대화 상세」가 자기가 받은 수를
   * 대화 전체라고 말하지 않으려면 이 값이 필요하다. 옛 응답에는 없다(그때는 말하지 않았다).
   */
  const [sessionTurns, setSessionTurns] = useState<Record<string, number>>({});
  /** 「최근 대화」가 전체 몇 건 중 몇 건인가 — 서버가 말한 값 (DS 71-3). 옛 응답에는 없다. */
  const [turnPage, setTurnPage] = useState<TurnPageView | null>(null);
  /** 자료에 없어 답하지 못한 질문(DS 32-2). 아직 받지 못했으면 null — 0건과 구분한다. */
  const [unanswered, setUnanswered] = useState<UnansweredView | null>(null);

  // ---- 최근 대화 상세 서랍(대시보드) ----
  const [drawerSession, setDrawerSession] = useState<string | null>(null);
  const drawerReturnRef = useRef<HTMLElement | null>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  const openDrawer = (sessionId: string, from: HTMLElement | null) => {
    drawerReturnRef.current = from;
    setDrawerSession(sessionId);
  };
  const closeDrawer = useCallback(() => {
    setDrawerSession(null);
    const el = drawerReturnRef.current;
    drawerReturnRef.current = null;
    window.setTimeout(() => el?.focus(), 0);
  }, []);
  useEffect(() => {
    if (!drawerSession) return;
    const t = window.setTimeout(() => drawerCloseRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDrawer();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [drawerSession, closeDrawer]);
  // ---- 상담사 전환 요청 큐(필터·검색·상세 서랍) ----
  const [escFilter, setEscFilter] = useState<'all' | TicketView['status']>('all');
  const [escQuery, setEscQuery] = useState('');
  /**
   * 한 번에 불러오는 접수 수 (DS 43-3). 종전에는 서버가 **전부** 실어 보냈고 이 화면은 그것을
   * 30초마다 다시 받았다 — 접수는 고객이 만드는 데이터라 상한이 없다.
   * 값을 ref 로도 들고 있는 이유: 되풀이 확인 타이머가 `loadEsc` 를 의존성으로 걸고 있어
   * 상태를 그대로 넣으면 더 불러올 때마다 타이머가 다시 걸려 간격이 어긋난다(`escPauseRef` 와 같은 까닭).
   */
  const [ticketLimit, setTicketLimit] = useState(TICKET_PAGE_STEP);
  const ticketLimitRef = useRef(TICKET_PAGE_STEP);
  ticketLimitRef.current = ticketLimit;
  /** 서버가 말한 「전체 몇 건 중 몇 건을 보냈는가」. 옛 응답에는 없다(그때는 전부였다). */
  const [ticketPage, setTicketPage] = useState<TicketPageView | null>(null);
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [ticketBusy, setTicketBusy] = useState(false);
  const ticketReturnRef = useRef<HTMLElement | null>(null);
  const ticketCloseRef = useRef<HTMLButtonElement>(null);
  /** 운영 현황 첫 화면에 먼저 세우는 전환 대기 요청. 오래 기다린 것이 앞이다. */
  const waiting = tickets.filter((t) => t.status === 'open').sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const openTicket = (id: string, from: HTMLElement | null) => {
    ticketReturnRef.current = from;
    setTicketId(id);
  };
  const closeTicket = useCallback(() => {
    setTicketId(null);
    const el = ticketReturnRef.current;
    ticketReturnRef.current = null;
    window.setTimeout(() => el?.focus(), 0);
  }, []);
  useEffect(() => {
    if (!ticketId) return;
    const t = window.setTimeout(() => ticketCloseRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeTicket();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [ticketId, closeTicket]);
  // ---- 감사 로그 필터 ----
  const [auditFilter, setAuditFilter] = useState('all');
  /** 운영 데이터를 마지막으로 확인한 시각(ms). 0이면 아직 한 번도 받지 못했다. */
  const [escSyncAt, setEscSyncAt] = useState(0);
  /**
   * 뒤늦게 도착한 옛 응답이 새 응답을 덮지 않게 한다 — 자동 확인이 돌기 시작하면 같은 목록을
   * 부르는 요청이 겹칠 수 있고(배경 확인 ↔ 상태 변경 뒤 다시 읽기), 응답 순서는 보낸 순서와
   * 다를 수 있다. 가장 늦게 **시작한** 요청의 결과만 화면에 올린다(DS 20-2 의 `followLatest`).
   */
  const escSeqRef = useRef(0);
  /**
   * 자동 확인은 운영자가 쓰는 중에는 건너뛴다. 값을 ref 로 두는 이유: 상태를 의존성에 넣으면
   * 타이머가 매번 다시 걸려 간격이 어긋난다.
   */
  const escPauseRef = useRef(false);
  escPauseRef.current = ticketBusy;

  const loadEsc = useCallback(async (quiet = false) => {
    // 배경 확인(quiet)은 화면을 「불러오는 중」으로 되돌리지 않는다 — 30초마다 스켈레톤이
    // 끼어들면 읽던 표가 사라진다. 실패해도 마지막으로 받은 값을 그대로 둔다.
    const seq = ++escSeqRef.current;
    if (!quiet) markPhase('esc', 'loading');
    try {
      const res = await afetch(`/api/admin/escalations?logs=true&tickets=${ticketLimitRef.current}`, { headers: authHeaders() });
      if (seq !== escSeqRef.current) return;
      if (on401(res)) return;
      const data = await res.json();
      if (seq !== escSeqRef.current) return;
      if (data.ok) {
        setTickets(data.tickets);
        setTicketPage(data.ticketPage ?? null);
        setStats(data.stats);
        setRecentTurns(data.recentTurns || []);
        setSessionTurns(data.sessionTurns || {});
        setTurnPage(data.turnPage ?? null);
        setUnanswered(data.unanswered || null);
        setEscSyncAt(Date.now());
      }
      if (data.ok || !quiet) markPhase('esc', data.ok ? 'done' : 'error');
    } catch {
      if (seq === escSeqRef.current && !quiet) markPhase('esc', 'error');
    }
  }, []);

  // ---- 파트너(채널)·고객사 귀속 ----
  const [partners, setPartners] = useState<PartnerView[]>([]);
  const [accounts, setAccounts] = useState<AccountView[]>([]);
  const [rollup, setRollup] = useState<RollupView[]>([]);
  const [partnerFilter, setPartnerFilter] = useState('');
  const [partnerErr, setPartnerErr] = useState('');
  const [partnerBusy, setPartnerBusy] = useState(false);
  const [partnerLoaded, setPartnerLoaded] = useState(false);
  const [pForm, setPForm] = useState<PartnerForm>(EMPTY_PARTNER_FORM);
  const [aForm, setAForm] = useState<AccountForm>(EMPTY_ACCOUNT_FORM);
  /** 파트너·고객사 폼을 프로그램이 채운다 — 기준선도 함께 옮긴다(DS 27-2). */
  const loadPartnerForm = useCallback((next: PartnerForm) => { formBase.current.partner = next; setPForm(next); }, []);
  const loadAccountForm = useCallback((next: AccountForm) => { formBase.current.account = next; setAForm(next); }, []);
  // 우측 폼은 고객사/파트너 중 하나만 보여준다(한 화면에 긴 폼 두 개를 쌓지 않는다).
  const [partnerFormKind, setPartnerFormKind] = useState<'account' | 'partner'>('account');
  const [pErr, setPErr] = useState<{ name?: string; feeRatePct?: string }>({});
  const [aErr, setAErr] = useState<{ name?: string; partnerId?: string; contractedAt?: string; monthlyFeeKrw?: string }>({});
  /**
   * 파트너·고객사 편집을 **시작할 때 본 모습**과 그 사이 바뀌었다는 사실 (DS 46-1 · DS 56-3).
   * 안내 자료 쪽(`editingRev`·`kbConflict`)과 같은 규칙이다 — 이 탭만 그 관문 밖에 있었고,
   * 하필 여기가 **월 이용료**(정산 수수료의 기준)를 고치는 화면이다.
   */
  const [pEditRev, setPEditRev] = useState<string | null>(null);
  const [aEditRev, setAEditRev] = useState<string | null>(null);
  const [pConflict, setPConflict] = useState<Conflict<PartnerView> | null>(null);
  const [aConflict, setAConflict] = useState<Conflict<AccountView> | null>(null);
  const [partnerSaving, setPartnerSaving] = useState(false);
  const [accountQuery, setAccountQuery] = useState('');
  const partnerFormRef = useRef<HTMLDivElement | null>(null);
  // 파트너 담당자 계정은 읽기 전용이다 — 서버가 403으로 막지만, 화면에서도 쓰기 UI를 감춘다.
  const [canWrite, setCanWrite] = useState(true);

  // 고객사 상세 서랍(귀속 이력) — 연 행으로 초점을 되돌린다.
  const [accountId, setAccountId] = useState<string | null>(null);
  const accountReturnRef = useRef<HTMLElement | null>(null);
  const accountCloseRef = useRef<HTMLButtonElement>(null);
  const openAccount = (id: string, from: HTMLElement | null) => {
    accountReturnRef.current = from;
    setAccountId(id);
  };
  const closeAccount = useCallback(() => {
    setAccountId(null);
    const el = accountReturnRef.current;
    accountReturnRef.current = null;
    window.setTimeout(() => el?.focus(), 0);
  }, []);
  useEffect(() => {
    if (!accountId) return;
    const t = window.setTimeout(() => accountCloseRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAccount();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [accountId, closeAccount]);

  const loadPartners = useCallback(async (filter = '') => {
    if (!claim('partners')) return;
    setPartnerBusy(true);
    setPartnerErr('');
    try {
      const qs = filter ? `?partnerId=${encodeURIComponent(filter)}` : '';
      const res = await afetch(`/api/admin/partners${qs}`, { headers: authHeaders(), cache: 'no-store' });
      if (on401(res)) return;
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setPartnerErr(data?.message || data?.error || '파트너 정보를 불러오지 못했습니다.');
        return;
      }
      setPartners(data.partners || []);
      setAccounts(data.accounts || []);
      setRollup(data.rollup || []);
      setCanWrite(data.canWrite !== false);
      setPartnerLoaded(true);
    } catch {
      setPartnerErr('네트워크 오류로 파트너 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setPartnerBusy(false);
      release('partners');
    }
  }, [claim, release]);

  /** 폼으로 스크롤(좁은 화면에서는 폼이 목록 아래에 있다). */
  const focusPartnerForm = (kind: 'account' | 'partner') => {
    setPartnerFormKind(kind);
    window.setTimeout(() => partnerFormRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }), 0);
  };
  // 적던 내용을 말없이 갈아 끼우지 않는다(DS 27-2) — `confirmDiscard` 는 아래에 있다(이벤트에서만 불린다).
  const editPartner = async (p: PartnerView) => {
    if (!(await confirmDiscard(formDirty(pForm, formBase.current.partner), '파트너 등록 폼'))) return;
    loadPartnerForm({ id: p.id, name: p.name, managerName: p.managerName ?? '', feeRatePct: p.feeRateBp === null ? '' : bpToPct(p.feeRateBp), status: p.status, memo: p.memo ?? '' });
    // 무엇을 보고 고치기 시작했는지 함께 들고 간다 (DS 46-1 · DS 56-3).
    setPEditRev(p.rev ?? null);
    setPConflict(null);
    setPErr({});
    focusPartnerForm('partner');
  };
  const editAccount = async (a: AccountView) => {
    if (!(await confirmDiscard(formDirty(aForm, formBase.current.account), '고객사 등록 폼'))) return;
    loadAccountForm({
      id: a.id, name: a.name, partnerId: a.partnerId ?? '', source: a.source,
      status: a.status, contractedAt: a.contractedAt ?? '', ownerName: a.ownerName ?? '',
      monthlyFeeKrw: typeof a.monthlyFeeKrw === 'number' ? String(a.monthlyFeeKrw) : '', attributionNote: '',
    });
    setAEditRev(a.rev ?? null);
    setAConflict(null);
    setAErr({});
    focusPartnerForm('account');
  };

  const submitPartner = async () => {
    if (partnerSaving) return;
    // 서버도 같은 규칙으로 거절하지만, 어느 칸이 왜 틀렸는지는 화면에서 먼저 알린다.
    const errs: typeof pErr = {};
    if (blank(pForm.name)) errs.name = '파트너명을 입력해 주세요.';
    // 수를 읽는 자는 `parseNum` 하나다 (DS 65-2) — 빈 값만 「안 적었다」이고, 공백 한 칸·
    // 다른 표기법(`0x64`·`1e2`)은 **0 이 아니라 오타**다.
    const rate = parseNum(pForm.feeRatePct, { min: 0, max: MAX_FEE_RATE_PCT });
    if (!rate.ok && rate.issue !== 'blank') {
      errs.feeRatePct = `수수료율은 0~${MAX_FEE_RATE_PCT} 사이의 숫자(%)여야 합니다.`;
    }
    setPErr(errs);
    if (Object.keys(errs).length > 0) {
      focusErrorField(firstErrorId(errs, PARTNER_FIELD_ORDER));
      return;
    }
    setPartnerErr('');
    setPartnerSaving(true);
    try {
      const res = await afetch('/api/admin/partners', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          kind: 'partner', id: pForm.id, name: pForm.name, managerName: pForm.managerName, status: pForm.status, memo: pForm.memo,
          feeRateBp: pForm.feeRatePct.trim() === '' ? null : pctToBp(pForm.feeRatePct),
          // 수정은 **내가 본 모습 위에서만** 한다 (DS 46-1 · DS 56-3). 새 파트너에는 겨룰 상대가 없다.
          ...(pForm.id && pEditRev ? { baseRev: pEditRev } : {}),
        }),
      });
      if (on401(res)) return;
      const data = await res.json();
      if (!data.ok) {
        // 그 사이 다른 화면에서 바뀐 것은 적던 글을 버릴 이유가 아니다 — 폼을 그대로 두고
        // 그 자리에 사유와 길을 띄운다(안내 자료 쪽과 같은 관문이다).
        if (data.conflict) {
          setPConflict({ kind: data.conflict, message: data.message || data.error || '', ...(data.current ? { current: data.current as PartnerView } : {}) });
          await loadPartners(partnerFilter);
          notify(data.message || data.error || '', 'fail');
          return;
        }
        setPartnerErr(data.message || data.error || '저장하지 못했습니다.');
        return;
      }
      loadPartnerForm(EMPTY_PARTNER_FORM);
      setPEditRev(null);
      setPConflict(null);
      await loadPartners(partnerFilter);
      flashSaved(
        // 새로 만들지 않았으면 그 사실을 말한다 (DS 72-3).
        data.duplicate ? duplicateSavedText('파트너') : data.created ? '파트너를 등록했습니다.' : '파트너를 수정했습니다.',
        data.saved as SavedView | undefined,
      );
    } catch {
      setPartnerErr('네트워크 오류로 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setPartnerSaving(false);
    }
  };

  const submitAccount = async () => {
    if (partnerSaving) return;
    const errs: typeof aErr = {};
    if (blank(aForm.name)) errs.name = '고객사명을 입력해 주세요.';
    if (aForm.source === 'partner' && !aForm.partnerId) errs.partnerId = '유입 경로가 「파트너 유치」이면 귀속 파트너를 골라야 합니다.';
    const date = aForm.contractedAt.trim();
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) errs.contractedAt = '계약일은 2026-09-01 처럼 연-월-일 형식이어야 합니다.';
    if (!date && aForm.status === 'contracted') errs.contractedAt = '계약 상태로 두려면 계약일이 필요합니다(정산 기준일).';
    // 서버와 **같은 자·같은 한계**로 잰다 (DS 65-2) — 종전에는 공백 한 칸이 검사를 건너뛰고
    // 그대로 보내져 **0원 계약**으로 저장됐고(정산이 「산출 완료 · 0원」으로 센다), 상한을
    // 화면이 몰라 자릿수가 튄 값의 거절이 칸 아래가 아니라 폼 맨 위로 떨어졌다.
    const fee = parseNum(aForm.monthlyFeeKrw, { min: 0, max: MAX_MONTHLY_FEE, integer: true });
    if (!fee.ok && fee.issue !== 'blank') {
      errs.monthlyFeeKrw = fee.issue === 'too_large'
        ? `월 이용료는 ${comma(MAX_MONTHLY_FEE)}원 이하여야 합니다.`
        : '월 이용료는 0 이상의 숫자(원)여야 합니다.';
    }
    setAErr(errs);
    if (Object.keys(errs).length > 0) {
      focusErrorField(firstErrorId(errs, ACCOUNT_FIELD_ORDER));
      return;
    }
    setPartnerErr('');
    setPartnerSaving(true);
    try {
      const res = await afetch('/api/admin/partners', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          kind: 'account',
          ...aForm,
          ...(aForm.id && aEditRev ? { baseRev: aEditRev } : {}),
        }),
      });
      if (on401(res)) return;
      const data = await res.json();
      if (!data.ok) {
        if (data.conflict) {
          setAConflict({ kind: data.conflict, message: data.message || data.error || '', ...(data.current ? { current: data.current as AccountView } : {}) });
          await loadPartners(partnerFilter);
          notify(data.message || data.error || '', 'fail');
          return;
        }
        setPartnerErr(data.message || data.error || '저장하지 못했습니다.');
        return;
      }
      loadAccountForm(EMPTY_ACCOUNT_FORM);
      setAEditRev(null);
      setAConflict(null);
      await loadPartners(partnerFilter);
      flashSaved(
        // 새로 만들지 않았으면 그 사실을 말한다 (DS 72-3) — 고객사가 두 줄이면 정산이 두 번 센다.
        data.duplicate ? duplicateSavedText('고객사') : data.created ? '고객사를 등록했습니다.' : '고객사를 수정했습니다.',
        data.saved as SavedView | undefined,
      );
    } catch {
      setPartnerErr('네트워크 오류로 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setPartnerSaving(false);
    }
  };

  /**
   * 그 사이 바뀐 고객사를 **지금 저장된 내용으로** 다시 연다 (DS 46-1 · DS 56-3).
   * 내가 적던 글을 버리는 일이므로 확인을 거친다(DS 27-2 와 같은 관문).
   */
  const reloadAccountConflict = async () => {
    const cur = aConflict?.current;
    if (!cur) return;
    const ok = await askConfirm({
      title: '지금 저장된 내용을 불러올까요?',
      target: cur.name,
      body: '이 폼에 적던 내용은 사라지고, 다른 화면에서 저장한 내용이 그 자리에 들어옵니다.',
      confirmLabel: '불러오기',
    });
    if (!ok) return;
    setAEditRev(cur.rev ?? null);
    setAConflict(null);
    setAErr({});
    loadAccountForm({
      id: cur.id, name: cur.name, partnerId: cur.partnerId ?? '', source: cur.source,
      status: cur.status, contractedAt: cur.contractedAt ?? '', ownerName: cur.ownerName ?? '',
      monthlyFeeKrw: typeof cur.monthlyFeeKrw === 'number' ? String(cur.monthlyFeeKrw) : '', attributionNote: '',
    });
  };

  const reloadPartnerConflict = async () => {
    const cur = pConflict?.current;
    if (!cur) return;
    const ok = await askConfirm({
      title: '지금 저장된 내용을 불러올까요?',
      target: cur.name,
      body: '이 폼에 적던 내용은 사라지고, 다른 화면에서 저장한 내용이 그 자리에 들어옵니다.',
      confirmLabel: '불러오기',
    });
    if (!ok) return;
    setPEditRev(cur.rev ?? null);
    setPConflict(null);
    setPErr({});
    loadPartnerForm({ id: cur.id, name: cur.name, managerName: cur.managerName ?? '', feeRatePct: cur.feeRateBp === null ? '' : bpToPct(cur.feeRateBp), status: cur.status, memo: cur.memo ?? '' });
  };

  const removePartner = async (p: PartnerView) => {
    // 되돌릴 수 없는 동작 — 확인 절차를 거친다(연결 고객사가 있으면 서버가 거절한다).
    const ok = await askConfirm({
      title: '파트너를 삭제할까요?',
      target: p.name,
      body: '삭제하면 되돌릴 수 없습니다. 연결된 고객사가 있으면 삭제되지 않습니다.',
      confirmLabel: '삭제',
    });
    if (!ok) return;
    try {
      /**
       * **지우는 자리에도 「내가 본 모습」을 들고 간다** (DS 46-1 · DS 57-1).
       *
       * 이 표는 30초마다 갱신되지만, 확인 대화상자를 읽는 동안에도 다른 화면은 같은 파트너를
       * 고치고 있을 수 있다. 종전에는 식별자만 보냈다 — 그러면 운영자가 대화상자에서 **읽고
       * 승인한 이름**(옛 목록의 이름)과 실제로 지워지는 것이 다를 수 있었고, 그 사이 올라간
       * 수수료율도 아무 말 없이 함께 사라졌다.
       */
      const qs = new URLSearchParams({ partnerId: p.id });
      if (p.rev) qs.set('baseRev', p.rev);
      const res = await afetch(`/api/admin/partners?${qs.toString()}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (on401(res)) return;
      const data = await res.json();
      if (!data.ok) {
        // 그 사이 바뀐 것은 **입력이 틀린 것이 아니다** — 지금 저장된 내용을 함께 적어 주고
        // 목록을 새로 받는다(다음 삭제는 새 모습으로 간다). 지워진 것은 하나도 없다.
        const nowLabel =
          data.conflict === 'changed' && data.current
            ? ` 지금 저장된 내용: ${(data.current as PartnerView).name} / 수수료율 ${feeLabel((data.current as PartnerView).feeRateBp)} / ${(data.current as PartnerView).status === 'active' ? '운영 중' : '중지'}`
            : '';
        // 목록을 먼저 받고 **그 뒤에** 적는다 — `loadPartners` 가 이 칸을 비우고 시작한다.
        if (data.conflict) await loadPartners(partnerFilter);
        setPartnerErr(`${data.message || data.error || '삭제하지 못했습니다.'}${nowLabel}`);
        return;
      }
      if (pForm.id === p.id) { loadPartnerForm(EMPTY_PARTNER_FORM); setPEditRev(null); setPConflict(null); }
      await loadPartners(partnerFilter);
      flashSaved('파트너를 삭제했습니다.', data.saved as SavedView | undefined);
    } catch {
      setPartnerErr('연결이 원활하지 않아 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    }
  };

  // ---- 정산 리포트 ----
  const [settleMonth, setSettleMonth] = useState(() => kstMonthNow());
  const [settlePartner, setSettlePartner] = useState('');
  const [settleReport, setSettleReport] = useState<SettlementReportView | null>(null);
  const [settleErr, setSettleErr] = useState('');
  const [settleBusy, setSettleBusy] = useState(false);
  // 지금 화면이 보고 있는 조건. 주소를 읽을 때 「이미 같은 조건인가」를 판단하는 기준이다.
  const settleCond = useRef({ month: settleMonth, partnerId: settlePartner });
  // 지금 화면이 **결과로 보고 싶어 하는** 조건(위 settleCond 는 주소와 맞추는 쪽이다).
  // 계산이 도는 중에 기준월·파트너를 다시 골라도 여기만 바뀌고, 돌고 있는 조회가 끝나면
  // 이 조건까지 따라간다(followLatest) — 종전에는 두 번째 호출이 조용히 버려졌다(DS 20-2).
  const settleWant = useRef<SettleCond>({ month: settleMonth, partnerId: settlePartner });

  // DS 6-3 은 탭만 주소에 남겼다 — 그래서 「정산 화면 좀 봐주세요」로 보낸 `#settle` 링크는
  // 받는 사람에게 **언제나 이번 달**로 열렸고, 지난달을 보다 F5 를 누르면 조건이 사라졌다(DS 9-3).
  // 주소 → 조건. 깊은 링크(첫 진입)와 뒤로/앞으로(hashchange) 둘 다 여기로 들어온다.
  useEffect(() => {
    const apply = () => {
      const { tab: t, params } = viewFromHash(window.location.hash);
      if (t !== 'settle') return;
      const m = params.get('m') ?? '';
      const pid = (params.get('p') ?? '').slice(0, 64);
      const asked = MONTH_RE.test(m) ? m : settleCond.current.month;
      // 아직 오지 않은 달은 주소로도 열 수 없다 — 서버가 거절하는 조건을 화면이 먼저 지킨다(DS 30-3).
      const thisMonth = kstMonthNow();
      const month = asked > thisMonth ? thisMonth : asked;
      if (month === settleCond.current.month && pid === settleCond.current.partnerId) return;
      settleCond.current = { month, partnerId: pid };
      // 뒤로/앞으로도 「보고 싶어 하는 조건」의 변경이다 — 도는 계산이 이 조건까지 따라오게 한다.
      settleWant.current = { month, partnerId: pid };
      setSettleMonth(month);
      setSettlePartner(pid);
      // 조건이 달라졌으니 이전 달의 표를 그대로 두지 않는다 — 비우면 탭 진입 로더가 새 조건으로 계산한다.
      setSettleReport(null);
      setSettleErr('');
    };
    apply();
    window.addEventListener('hashchange', apply);
    return () => window.removeEventListener('hashchange', apply);
  }, []);

  // 조건 → 주소. 정산 탭을 보고 있는 동안에는 조건이 항상 주소에 남는다(메뉴로 들어와도 마찬가지).
  useEffect(() => {
    if (tab !== 'settle') return;
    settleCond.current = { month: settleMonth, partnerId: settlePartner };
    try {
      const qs = new URLSearchParams({ m: settleMonth });
      if (settlePartner) qs.set('p', settlePartner);
      const next = `#settle?${qs.toString()}`;
      // 기준월을 바꾸는 것은 「이동」이 아니다 — 방문 기록을 쌓지 않아 뒤로가기는 이전 탭으로 간다(DS 6-3).
      if (window.location.hash !== next) window.history.replaceState(null, '', next);
    } catch {
      /* 주소를 바꾸지 못하는 환경에서도 정산 계산 자체는 막지 않는다 */
    }
  }, [tab, settleMonth, settlePartner]);

  const loadSettlement = useCallback(async (month: string, partnerId: string) => {
    settleWant.current = { month, partnerId };
    // 이미 도는 계산이 있으면 그 계산이 위 조건을 이어받는다(중복 요청은 그대로 막는다).
    if (!claim('settlement')) return;
    setSettleBusy(true);
    try {
      await followLatest(settleWant, sameSettleCond, async (cond, stillWanted) => {
        setSettleErr('');
        try {
          const qs = new URLSearchParams({ month: cond.month });
          if (cond.partnerId) qs.set('partnerId', cond.partnerId);
          const res = await afetch(`/api/admin/settlement?${qs.toString()}`, { headers: authHeaders(), cache: 'no-store' });
          if (on401(res)) return false;
          const data = await res.json();
          // 그새 조건이 바뀌었다 — 이 결과는 지금 화면의 답이 아니므로 싣지 않는다.
          if (!stillWanted()) return true;
          if (!res.ok || !data.ok) {
            setSettleReport(null);
            setSettleErr(data?.message || data?.error || '수수료 정산을 불러오지 못했습니다.');
            return true;
          }
          setSettleReport(data.report as SettlementReportView);
        } catch {
          if (!stillWanted()) return true;
          setSettleReport(null);
          setSettleErr('네트워크 오류로 수수료 정산을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
        }
        return true;
      });
    } finally {
      setSettleBusy(false);
      release('settlement');
    }
  }, [claim, release]);

  /**
   * 화면에 그릴 리포트 — **고른 조건이 답한 것**일 때만이다.
   * 금액은 운영자가 화면에서 그대로 옮겨 적는 숫자라, 조건과 결과가 어긋나면 그리지 않는다.
   * 위 `followLatest` 가 어긋나는 경로를 막지만, 그리기 직전에 한 번 더 대조한다(KPI·표·CSV 가
   * 같은 값을 본다). 기준월 칸을 비운 동안에는 서버가 이번 달로 채워 돌려주므로 대조 대상이 아니다.
   */
  const settleView = settleReport && (!MONTH_RE.test(settleMonth) || settleReport.month === settleMonth)
    ? settleReport
    : null;

  const downloadSettlementCsv = () => {
    // 잠긴 버튼도 눌러 볼 수 있다(초점을 잃지 않으려고 `disabled` 를 쓰지 않는다) — 이유를 밝힌다.
    if (!settleView || settleView.rows.length === 0) {
      notify('다운로드할 산출 근거가 없습니다. 기준월을 바꾸거나 「다시 계산」을 눌러 주세요.', 'fail');
      return;
    }
    const qs = new URLSearchParams({ month: settleMonth, format: 'csv' });
    if (settlePartner) qs.set('partnerId', settlePartner);
    // downloadFile 은 아래에서 선언되지만, 이 함수는 사용자가 누를 때 실행되므로 그때는 이미 초기화돼 있다.
    downloadFile(`/api/admin/settlement?${qs.toString()}`, '수수료 정산', `settlement-${settleMonth}.csv`);
  };

  // ---- Audit ----
  const [auditEvents, setAuditEvents] = useState<AuditView[]>([]);
  /** 「언제부터 몇 건까지 들고 있는가」 — 보여 준 수의 모수 (DS 48-1). 옛 응답에는 없다. */
  const [auditRange, setAuditRange] = useState<RetentionView | null>(null);
  const auditSeqRef = useRef(0);
  const loadAudit = useCallback(async (quiet = false) => {
    const seq = ++auditSeqRef.current;
    if (!quiet) markPhase('audit', 'loading');
    try {
      const res = await afetch('/api/admin/audit?limit=100', { headers: authHeaders() });
      if (seq !== auditSeqRef.current) return;
      if (on401(res)) return;
      const data = await res.json();
      if (seq !== auditSeqRef.current) return;
      if (data.ok) {
        setAuditEvents(data.events || []);
        setAuditRange((data.retention as RetentionView | undefined) || null);
      }
      if (data.ok || !quiet) markPhase('audit', data.ok ? 'done' : 'error');
    } catch {
      if (seq === auditSeqRef.current && !quiet) markPhase('audit', 'error');
    }
  }, []);

  // ---- 저장소·오류 수집 상태(/api/health) ----
  const [storage, setStorage] = useState<StorageView | null>(null);
  const [monitor, setMonitor] = useState<MonitoringView | null>(null);
  const [storageErr, setStorageErr] = useState('');
  const [storageBusy, setStorageBusy] = useState(false);
  const loadStorage = useCallback(async () => {
    if (!claim('storage')) return;
    setStorageBusy(true);
    setStorageErr('');
    try {
      // 토큰을 함께 보낸다 — 「리포트가 접수되는가」는 토큰을 맞춘 사람에게만 적히는 칸이다
      // (DS 49-2·76-3). 이 주소는 인증을 요구하지 않으므로 토큰이 없어도 응답은 온다.
      const res = await afetch('/api/health', { headers: authHeaders(), cache: 'no-store' });
      const data = await res.json();
      const st = data?.dependencies?.storage;
      if (!res.ok || !st) {
        setStorage(null);
        setMonitor(null);
        setStorageErr('저장소 상태를 확인하지 못했습니다. 잠시 후 새로고침해 주세요.');
        return;
      }
      setStorage(st as StorageView);
      const flags = data?.flags;
      setMonitor({
        enabled: Boolean(flags?.monitoring),
        reports: flags?.monitoringReports
          ? {
              sent: Number(flags.monitoringReports.sent) || 0,
              failed: Number(flags.monitoringReports.failed) || 0,
              lastFailure: (flags.monitoringReports.lastFailure as ReportFailureCode | null) ?? null,
            }
          : null,
      });
    } catch {
      setStorage(null);
      setMonitor(null);
      setStorageErr('네트워크 오류로 저장소 상태를 확인하지 못했습니다.');
    } finally {
      setStorageBusy(false);
      release('storage');
    }
  }, [claim, release]);

  // ---- 테넌트 지식(읽기 전용) ----
  // 편집 화면이 아니다. "지금 배포본이 무엇을 근거로 답하는가"를 확인하는 창구다.
  const [tenantId, setTenantId] = useState('eum');
  /**
   * 등록된 고객사 목록 — 식별자만이 아니라 **이름까지** 들고 있는다(DS 36-3).
   * 종전에는 id 만 받아 선택 상자에 `eum` 이라는 코드가 그대로 떴다(운영자 화면의 내부 문구).
   * 「응답 테스트」의 기준 선택도 같은 목록을 쓴다.
   */
  const [tenantList, setTenantList] = useState<TenantOptionView[]>([]);
  const [tenantView, setTenantView] = useState<TenantDetailView | null>(null);
  const [tenantErr, setTenantErr] = useState('');
  const [tenantBusy, setTenantBusy] = useState(false);
  /** 목록만 가져온다 — 「응답 테스트」는 상세(FAQ 전문)가 필요 없다. */
  const loadTenantList = useCallback(async () => {
    if (!claim('tenantlist')) return;
    try {
      const res = await afetch('/api/admin/tenants', { headers: authHeaders(), cache: 'no-store' });
      if (on401(res)) return;
      const data = await res.json();
      if (data.ok) setTenantList((data.tenants || []) as TenantOptionView[]);
    } catch {
      /* 기준 선택이 비어 있으면 기본 구성으로만 시험한다 — 화면을 막지 않는다 */
    } finally {
      release('tenantlist');
    }
  }, [claim, release]);
  const loadTenant = useCallback(async (id: string) => {
    if (!claim('tenant')) return;
    setTenantBusy(true);
    setTenantErr('');
    try {
      const list = await afetch('/api/admin/tenants', { headers: authHeaders(), cache: 'no-store' });
      if (on401(list)) return;
      const listData = await list.json();
      if (listData.ok) setTenantList((listData.tenants || []) as TenantOptionView[]);

      const res = await afetch(`/api/admin/tenants?id=${encodeURIComponent(id)}`, { headers: authHeaders(), cache: 'no-store' });
      if (on401(res)) return;
      const data = await res.json();
      if (!data.ok || !data.tenant) {
        setTenantView(null);
        setTenantErr(data.message || '고객사 자료를 불러오지 못했습니다.');
        return;
      }
      setTenantView(data.tenant as TenantDetailView);
    } catch {
      setTenantView(null);
      setTenantErr('네트워크 오류로 고객사 자료를 불러오지 못했습니다.');
    } finally {
      setTenantBusy(false);
      release('tenant');
    }
  }, [claim, release]);

  /** 토큰 검증(/api/admin/auth) 후 통과 시 데이터 로드. 실패 시 잠금 화면 + 사유 표시. */
  const verifyAuth = useCallback(async () => {
    if (!claim('auth')) return;
    setAuthBusy(true);
    try {
      const res = await afetch('/api/admin/auth', { headers: authHeaders() });
      const data = await res.json();
      if (data.ok) {
        setAuthInfo({ authRequired: data.authRequired, tokenConfigured: data.tokenConfigured, allowed: data.allowed, authed: data.authed });
        if (data.allowed) {
          setAuthMsg('');
          if (data.authed || !data.tokenConfigured) setLoginOpen(false);
          else if (tokenRef.current) setAuthMsg('토큰이 올바르지 않습니다. 다시 확인해 주세요.');
          loadKB();
          loadRules();
          loadEsc();
          loadAudit();
          loadStorage();
        } else {
          setAuthMsg(data.reason || '관리 토큰을 확인해 주세요.');
        }
      } else if (data.code === 'rate_limited') {
        setAuthMsg(`시도가 너무 잦습니다. ${data.retryAfterSec ?? 60}초 후 다시 시도해 주세요.`);
      } else {
        setAuthMsg(data.message || data.error || '인증 상태를 확인하지 못했습니다.');
      }
    } catch {
      setAuthMsg('네트워크 오류로 인증 상태를 확인하지 못했습니다.');
    } finally {
      setAuthBusy(false);
      release('auth');
    }
  }, [loadKB, loadRules, loadEsc, loadAudit, loadStorage, claim, release]);

  useEffect(() => {
    verifyAuth();
  }, [verifyAuth]);

  // 파트너 탭은 열었을 때만 불러온다(불필요한 관리 API 호출을 만들지 않는다).
  useEffect(() => {
    if (tab === 'partner' && !partnerLoaded && !partnerBusy) loadPartners(partnerFilter);
    // 정산 탭은 파트너 목록(필터 선택지)이 필요하므로 함께 채운다.
    if (tab === 'settle') {
      if (!partnerLoaded && !partnerBusy) loadPartners('');
      // 그릴 수 있는 리포트가 없으면(없거나·고른 조건과 어긋나면) 지금 조건으로 계산한다.
      if (!settleView && !settleBusy && !settleErr) loadSettlement(settleMonth, settlePartner);
    }
    // 테넌트 지식도 탭을 열었을 때만 불러온다.
    if (tab === 'tenant' && !tenantView && !tenantBusy && !tenantErr) loadTenant(tenantId);
    // 「응답 테스트」는 기준(고객사) 선택에 목록만 필요하다 — 상세(FAQ 전문)는 받지 않는다(DS 36-3).
    if ((tab === 'test' || tab === 'kb') && tenantList.length === 0) loadTenantList();
    // 설치 화면도 같은 목록을 쓴다 — 고객사를 고르면 그 식별자가 든 한 줄을 만들어 준다(DS 59-3).
    if (tab === 'install' && tenantList.length === 0) loadTenantList();
  }, [tab, partnerLoaded, partnerBusy, loadPartners, partnerFilter, settleView, settleBusy, settleErr, loadSettlement, settleMonth, settlePartner, tenantView, tenantBusy, tenantErr, loadTenant, tenantId, tenantList.length, loadTenantList]);

  /**
   * 알림을 띄우는 **한 문** (DS 29-2).
   * ① 앞의 안내가 걸어 둔 타이머를 반드시 거둔다 — 거두지 않으면 2.5초 안에 두 번째 일이
   *    일어났을 때 **첫 번째의 타이머가 두 번째 안내를 지운다**(종전에는 두 번째가 0.5초만 떴다).
   * ② 실패는 스스로 사라지지 않는다. 운영자는 저장을 누른 뒤 표·다른 탭을 보므로, 2.5초 뒤
   *    사라지는 안내는 **실패한 줄 모르고 다음 일을 하게** 만든다(QUALITY_BAR §1·§3).
   */
  const notify = (msg: string, kind: 'ok' | 'fail') => {
    if (noticeTimer.current !== null) { window.clearTimeout(noticeTimer.current); noticeTimer.current = null; }
    noticeSeq.current += 1;
    setNotice({ msg, kind, seq: noticeSeq.current });
    if (kind === 'ok') noticeTimer.current = window.setTimeout(() => setNotice(null), NOTICE_MS);
  };
  const dismissNotice = () => {
    if (noticeTimer.current !== null) { window.clearTimeout(noticeTimer.current); noticeTimer.current = null; }
    setNotice(null);
  };
  // 화면을 떠날 때 타이머를 남기지 않는다(없어진 화면에 setState 하지 않는다).
  useEffect(() => () => { if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current); }, []);

  const flash = (msg: string) => notify(msg, 'ok');

  /**
   * 저장·삭제가 **끝났다고 말하는 한 문** (DS 47-1).
   * 서버에 보관되지 않았으면 그 사실을 같은 문장에 적고 **머물러 있게** 한다(2.5초 뒤 사라지는
   * 안내로는 「백업을 받아 두세요」가 전달되지 않는다 — DS 29-2 가 실패에 세운 규칙과 같다).
   */
  const flashSaved = (msg: string, saved: SavedView | undefined | null) => {
    const warn = savedWarning(saved);
    if (warn) notify(`${msg} ${warn}`, 'fail');
    else flash(msg);
  };

  // ── 보이는 동안에만 도는 자동 확인 (DS 24-1) ──
  // 로그인 전에는 돌지 않는다(잠금 화면에서 관리 API를 두드리지 않는다).
  useEffect(() => {
    if (!authInfo?.allowed) return;
    const tick = () => {
      if (!shouldPoll(document.visibilityState, navigator.onLine !== false, escPauseRef.current)) return;
      loadEsc(true);
    };
    const timer = window.setInterval(tick, OPS_POLL_MS);
    // 자리를 비웠다 돌아온 운영자가 30초를 더 기다리지 않게, 화면이 다시 보이면 곧바로 한 번.
    const wake = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
    };
  }, [authInfo?.allowed, loadEsc]);

  // ── 새 요청이 들어온 순간 (DS 24-1) ──
  // 대기 건수는 운영자가 아니라 **고객이** 늘린다. 어느 탭에 있든 사이드바 배지로 남기고,
  // 늘어난 순간에는 토스트(`role="status"`)로 한 번 알린다 — 스크린리더도 같은 글을 읽는다.
  // 콘솔을 연 순간 이미 쌓여 있던 건수는 「새로 들어온 것」이 아니므로 알리지 않는다.
  const openCount = stats?.escalation.open ?? 0;
  const openSeenRef = useRef<number | null>(null);
  useEffect(() => {
    if (escSyncAt === 0) return; // 아직 한 번도 받지 못했다
    const msg = newRequestNotice(openSeenRef.current, openCount);
    openSeenRef.current = openCount;
    if (msg) flash(msg);
    // flash 는 렌더마다 새로 만들어지는 함수라 의존성에 넣지 않는다(넣으면 매 렌더 다시 돈다).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCount, escSyncAt]);

  // ── 변경 이력은 탭을 열 때마다 다시 읽는다 (DS 24-2) ──
  // 이 탭에 쌓이는 것은 **이 콘솔이 방금 한 일**이다. 마운트 때 한 번만 읽으면, 자료를 고치고
  // 규칙을 바꾸고 접수 상태를 바꾼 뒤 열어도 그 기록이 하나도 보이지 않는다.
  // 보관 상태도 같이 다시 읽는다 (DS 48-2) — 이 탭이 「지금 보관되는가」를 말하게 되었는데
  // 그 값을 로그인할 때 한 번만 받으면, 그 뒤 쓰기가 막혀도 화면은 계속 괜찮다고 말한다.
  useEffect(() => {
    if (tab !== 'audit' || !authInfo?.allowed) return;
    loadAudit(true);
    loadStorage();
  }, [tab, authInfo?.allowed, loadAudit, loadStorage]);

  // 다운로드 중인 항목 이름(빈 문자열이면 진행 중 아님) — 버튼에 진행 표시를 달고 중복 클릭을 막는다.
  const [dlBusy, setDlBusy] = useState('');
  // 백업 복원 진행 중 — 덮어쓰기는 시간이 걸릴 수 있어 멈춘 것처럼 보이지 않게 한다.
  const [restoreBusy, setRestoreBusy] = useState(false);

  // ---- 확인 대화상자 ----
  // 되돌릴 수 없는 동작은 전부 이 함수를 거친다. `await askConfirm(...)` 가 false 면 아무것도 하지 않는다.
  const [confirmReq, setConfirmReq] = useState<ConfirmReq | null>(null);
  const askConfirm = useCallback((opts: Omit<ConfirmReq, 'resolve'>) => new Promise<boolean>((resolve) => {
    setConfirmReq({ ...opts, resolve: (ok) => { setConfirmReq(null); resolve(ok); } });
  }), []);

  /**
   * 적던 내용을 **덮어쓰기 전에** 묻는다 (DS 27-2).
   *
   * 지금까지 확인을 거치는 것은 삭제·초기화뿐이었다. 그런데 20분 걸려 쓴 답변이 사라지는 더 흔한
   * 길은 표에서 **다른 행의 「수정」을 한 번 누르는 것**이었다 — 폼이 그 행의 값으로 통째로 갈리고,
   * 적던 글은 되돌릴 수단도 알림도 없이 사라진다. 적은 것이 없으면 묻지 않는다: 뜻 없는 확인이
   * 잦아지면 정작 삭제 확인(DS 5-4)까지 읽지 않고 누르게 된다.
   * 위에서 선언한 `askConfirm` 을 쓰므로 여기 두지만, 호출하는 `edit*` 는 위쪽에 있다(이벤트에서만 불린다).
   */
  const confirmDiscard = useCallback(async (dirty: boolean, what: string) => {
    if (!dirty) return true;
    return askConfirm({
      title: '적던 내용을 버릴까요?',
      target: what,
      body: '이 폼에 저장하지 않은 내용이 있습니다. 계속하면 적던 내용은 사라집니다. 먼저 저장하려면 「취소」를 누르세요.',
      confirmLabel: '버리고 계속',
    });
  }, [askConfirm]);

  /**
   * 적던 내용을 들고 **이 문서를 떠나려 할 때** 브라우저가 되묻게 한다 (DS 27-2).
   *
   * 콘솔 안에서 탭을 옮기는 것은 같은 문서라 폼이 그대로 있으므로 묻지 않는다(DS 6-3 이 탭을 주소에
   * 남긴 뒤에도 탭 전환은 `pushState` 다). 걸리는 것은 새로고침·창 닫기·주소 이동·콘솔 밖으로 나가는
   * 뒤로가기 — 모두 적던 내용이 **되돌릴 수 없이** 사라지는 길이다(QUALITY_BAR §2).
   * 적은 것이 없으면 아예 걸지 않는다 — 걸어 두면 아무것도 쓰지 않은 사람에게도 경고가 뜬다.
   */
  /**
   * 답변 설정·추천 질문·테스트 질문 화면이 알려 온 「저장하지 않은 글」 (B17). 세 화면은 메뉴를 옮기면 내려가므로
   * 메뉴 이동·뒤로 가기(`leaveGuard`)와 창 닫기(`anyFormDirty`) 모두에서 묻는다.
   */
  const [panelDirty, setPanelDirty] = useState<Partial<Record<DraftPanel, boolean>>>({});
  const onPanelDirty = useCallback((panel: DraftPanel, dirty: boolean) => {
    setPanelDirty((p) => (!!p[panel] === dirty ? p : { ...p, [panel]: dirty }));
  }, []);
  const panelDraft = dirtyPanelNames(panelDirty);
  leaveGuard.current = () => (panelDraft ? confirmDiscard(true, panelDraft) : true);
  const anyFormDirty = formDirty(form, formBase.current.kb)
    || formDirty(imp, formBase.current.imp)
    || formDirty(crForm, formBase.current.rule)
    || formDirty(aForm, formBase.current.account)
    || formDirty(pForm, formBase.current.partner)
    || !!panelDraft;
  useEffect(() => {
    if (!anyFormDirty) return;
    const onLeave = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // 문구는 브라우저가 자기 것으로 바꿔 보여준다 — 값이 비어 있으면 묻지 않는 브라우저가 있어 채운다.
      e.returnValue = '저장하지 않은 내용이 있습니다.';
    };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [anyFormDirty]);

  /**
   * 실패한 동작을 조용히 넘기지 않는다(QUALITY_BAR §3).
   * 네트워크 예외·JSON 파싱 실패까지 잡아 사용자가 읽을 수 있는 문구로 알린다.
   * 실패는 성공과 **다른 통로**로 알린다(DS 29-2) — 머물러 있고, 스크린리더가 먼저 끼어들어 읽는다.
   */
  const failed = (what: string, detail?: unknown) => {
    const hint = typeof detail === 'string' && detail.trim() ? detail.trim() : '';
    notify(hint ? `${what}: ${hint}` : `${what}. 잠시 후 다시 시도해 주세요.`, 'fail');
  };

  const submitKB = async () => {
    const errs: { question?: string; keywords?: string; answer?: string } = {};
    if (blank(form.question)) errs.question = '대표 질문을 입력해 주세요.';
    if (blank(form.answer)) errs.answer = '답변을 입력해 주세요.';
    // 새 자료는 키워드가 한 개 이상 있어야 서버가 받는다 — 보내 보고 토스트로 거절당하는 대신
    // 그 칸에서 먼저 말한다(DS 29-1). 수정할 때는 서버도 요구하지 않으므로 묻지 않는다.
    if (!editingId && splitKeywords(form.keywords).length === 0) {
      errs.keywords = '고객이 쓸 표현을 한 개 이상 입력해 주세요(쉼표로 구분).';
    }
    /**
     * 상한도 **그 칸에서** 말한다 (DS 74-1) — 종전에는 이 세 칸에 상한이 아예 없어서, 긴 글을
     * 적은 운영자는 보낼 때까지 아무 말도 듣지 못했다(본문 32KB 를 넘기면 그때서야 「보낸 내용이
     * 너무 큽니다」가 토스트로 떴고, 그 문장은 **얼마까지 되는지**를 말하지 않는다).
     * 재는 자는 서버와 같다(`fieldLen`) — 적은 글자 수와 거절 사유가 어긋나지 않게.
     */
    if (!errs.question && fieldLen(form.question) > KB_QUESTION_LEN) {
      errs.question = `대표 질문은 ${comma(KB_QUESTION_LEN)}자까지 적을 수 있습니다.`;
    }
    if (!errs.answer && fieldLen(form.answer) > KB_ANSWER_LEN) {
      errs.answer = `답변은 ${comma(KB_ANSWER_LEN)}자까지 적을 수 있습니다. 긴 안내는 자료를 나눠 등록해 주세요.`;
    }
    if (!errs.keywords && fieldLen(form.keywords) > KEYWORDS_LEN) {
      errs.keywords = `고객이 쓸 표현은 ${comma(KEYWORDS_LEN)}자까지 적을 수 있습니다.`;
    }
    setKbErr(errs);
    if (Object.keys(errs).length > 0) {
      focusErrorField(firstErrorId(errs, KB_FIELD_ORDER));
      return;
    }
    if (kbBusy) return;
    setKbBusy(true);
    const body = {
      id: editingId ?? form.id,
      category: form.category,
      question: form.question,
      keywords: form.keywords,
      answer: form.answer,
      // 수정은 **내가 본 모습 위에서만** 한다 (DS 46-1). 새 자료에는 겨룰 상대가 없다.
      ...(editingId && editingRev ? { baseRev: editingRev } : {}),
    };
    // 세션이 만료된 채로 저장하면 401 이 온다 — 다른 쓰기 경로와 같이 잠금 화면으로 넘긴다
    // (종전에는 「저장하지 못했습니다: 관리자 토큰이 필요합니다」 라는 내부 문구만 토스트로 떴다).
    // `duplicate` — 이미 같은 내용이 있어 새로 만들지 않았다 (DS 72-3).
    let data: { ok?: boolean; error?: string; conflict?: 'gone' | 'changed'; current?: KBEntryView; saved?: SavedView; duplicate?: boolean } | null;
    try {
      const res = await afetch('/api/admin/kb', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(body),
      });
      data = on401(res) ? null : await res.json();
    } catch {
      data = { ok: false, error: '연결이 원활하지 않습니다. 잠시 후 다시 시도해 주세요.' };
    } finally {
      setKbBusy(false);
    }
    if (!data) return;
    if (!data.ok) {
      /**
       * 그 사이 다른 화면에서 바뀐 것은 **적던 글을 버릴 이유가 아니다** (DS 46-1).
       * 폼은 그대로 두고 그 자리에 사유와 길(지금 값 불러오기 · 그대로 덮어쓰기)을 띄운다.
       * 목록은 새로 받는다 — 운영자가 바뀐 결과를 바로 볼 수 있어야 한다.
       */
      if (data.conflict) {
        setKbConflict({ kind: data.conflict, message: data.error || '', ...(data.current ? { current: data.current } : {}) });
        await loadKB();
        notify(data.error || '', 'fail');
        return;
      }
      failed('저장하지 못했습니다', data.error);
      return;
    }
    loadKbForm(EMPTY_FORM);
    setEditingId(null);
    setEditingRev(null);
    setKbConflict(null);
    setKbErr({});
    await loadKB();
    // 새로 만들지 않았으면 그 사실을 말한다 (DS 72-3) — 자료가 두 벌이면 하나만 고쳐도
    // 다른 쪽이 계속 답한다(그래서 「추가되었습니다」는 틀린 말이다).
    flashSaved(data.duplicate ? duplicateSavedText('자료') : editingId ? '수정되었습니다.' : '추가되었습니다.', data.saved);
  };

  /**
   * 그 사이 바뀐 자료를 **지금 저장된 내용으로** 다시 연다 (DS 46-1).
   * 내가 적던 글을 버리는 일이므로 확인을 거친다(DS 27-2 와 같은 관문).
   */
  const reloadKbConflict = async () => {
    const cur = kbConflict?.current;
    if (!cur) return;
    const ok = await askConfirm({
      title: '지금 저장된 내용을 불러올까요?',
      target: cur.question,
      body: '이 폼에 적던 내용은 사라지고, 다른 화면에서 저장한 내용이 그 자리에 들어옵니다.',
      confirmLabel: '불러오기',
    });
    if (!ok) return;
    setEditingId(cur.id);
    setEditingRev(cur.rev ?? null);
    setKbConflict(null);
    setKbErr({});
    loadKbForm({ id: cur.id, category: cur.category, question: cur.question, keywords: cur.keywords.join(', '), answer: cur.answer });
  };

  /** 그래도 내가 적은 것으로 간다 — **지금 값 위에** 덮어쓴다(무엇을 덮는지 보고 고른 길이다). */
  const overwriteKbConflict = () => {
    setEditingRev(kbConflict?.current?.rev ?? null);
    setKbConflict(null);
  };

  /**
   * 그 사이 **지워진** 자료 — 되살릴지는 운영자가 정한다 (DS 46-1).
   * 「수정」이 아니라 「추가」로 바꿔 둔다: 지워진 자료를 수정했다고 말하면 변경 이력(생성)과 어긋난다.
   */
  const recreateKbConflict = () => {
    setEditingId(null);
    setEditingRev(null);
    setKbConflict(null);
  };

  const editKB = async (e: KBEntryView) => {
    // 적던 내용을 말없이 갈아 끼우지 않는다 — 표에서 「수정」을 잘못 누르는 것이 가장 흔한 길이다.
    if (!(await confirmDiscard(formDirty(form, formBase.current.kb), '안내 자료 편집 폼'))) return;
    setEditingId(e.id);
    // 무엇을 보고 고치기 시작했는지 함께 들고 간다 (DS 46-1).
    setEditingRev(e.rev ?? null);
    setKbConflict(null);
    setKbErr({});
    loadKbForm({ id: e.id, category: e.category, question: e.question, keywords: e.keywords.join(', '), answer: e.answer });
    goTab('kb');
    // 좁은 화면에서는 편집 폼이 표 아래에 있으므로 보이는 곳으로 옮긴다.
    window.setTimeout(() => kbFormRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }), 0);
  };

  /**
   * 「이 질문으로 자료 만들기」(DS 32-2) — 답하지 못한 질문을 등록 폼의 질문 칸에 그대로 채운다.
   * 목록에서 질문을 베껴 적게 하면 오타가 생기고, 그 오타가 다음 매칭을 또 놓친다.
   * 편집 중이던 자료가 있으면 그것을 말없이 갈아 끼우지 않는다(DS 27-2) — `editKB` 와 같은 관문이다.
   */
  const draftKbFromQuestion = async (question: string) => {
    if (!(await confirmDiscard(formDirty(form, formBase.current.kb), '안내 자료 편집 폼'))) return;
    setEditingId(null);
    setEditingRev(null);
    setKbConflict(null);
    setKbErr({});
    loadKbForm({ ...EMPTY_FORM, question });
    goTab('kb');
    window.setTimeout(() => kbFormRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }), 0);
  };

  const removeKB = async (id: string) => {
    // 되돌릴 수 없는 동작 — 확인을 거친다(QUALITY_BAR §3).
    const target = entries.find((e) => e.id === id);
    const ok = await askConfirm({
      title: '이 안내 자료를 삭제할까요?',
      ...(target ? { target: target.question } : {}),
      body: '삭제하면 되돌릴 수 없습니다. 이 자료를 근거로 답하던 질문은 더 이상 답변되지 않습니다.',
      confirmLabel: '삭제',
    });
    if (!ok) return;
    try {
      const res = await afetch(`/api/admin/kb?id=${encodeURIComponent(id)}`, { method: 'DELETE', headers: authHeaders() });
      if (on401(res)) return;
      const data = await res.json();
      if (data.ok) {
        // 편집 폼이 방금 지운 자료를 가리키고 있으면 거둔다 (DS 27-3).
        // 남겨 두면 「수정 저장」이 **지운 자료를 다시 만들고**(서버는 없는 식별자를 새로 만든다)
        // 화면은 「수정되었습니다」라고 말한다 — 변경 이력에는 「생성」으로 남아 둘이 어긋난다.
        // 규칙 쪽(`removeCustomRule`)은 처음부터 거두고 있었다. 같은 일을 두 탭이 다르게 하고 있었다.
        if (editingId === id) { setEditingId(null); setEditingRev(null); setKbConflict(null); loadKbForm(EMPTY_FORM); setKbErr({}); }
        await loadKB();
        flashSaved('삭제되었습니다.', data.saved as SavedView | undefined);
      } else {
        failed('삭제하지 못했습니다', data.message || data.error);
      }
    } catch {
      failed('삭제하지 못했습니다');
    }
  };

  /**
   * 지난 판에서 남은 조각을 지운다 (DS 44-1).
   *
   * 문서를 다시 올릴 때 서버는 **지우지 않는다** — 지우는 것은 운영자가 정할 일이고, 이 문서를
   * 쓰지 않기로 한 것인지 다른 곳에서 쓰는 것인지는 사람만 안다. 그래서 「남았다」고 말해 두고
   * 지우는 길만 여기 둔다. 한 건이라도 실패하면 거기서 멈추고 몇 건을 지웠는지 말한다
   * (조용히 반만 지우고 성공이라 하지 않는다).
   */
  const removeStaleDoc = async (items: { id: string; question: string }[]) => {
    if (staleBusy || items.length === 0) return;
    const ok = await askConfirm({
      title: `지난 등록분 ${items.length}건을 지울까요?`,
      target: items.map((x) => x.question).slice(0, 3).join(', ') + (items.length > 3 ? ` 외 ${items.length - 3}건` : ''),
      body: '이번에 올린 문서에 없는 항목입니다. 삭제하면 되돌릴 수 없고, 이 항목을 근거로 답하던 질문은 더 이상 답변되지 않습니다.',
      confirmLabel: `${items.length}건 삭제`,
    });
    if (!ok) return;
    setStaleBusy(true);
    let done = 0;
    // 여러 번 지워도 운영자에게 할 말은 한 번이다 — **마지막** 보관 결과를 들고 간다(DS 47-1).
    let lastSaved: SavedView | undefined;
    try {
      for (const it of items) {
        const res = await afetch(`/api/admin/kb?id=${encodeURIComponent(it.id)}`, { method: 'DELETE', headers: authHeaders() });
        if (on401(res)) return;
        const data = await res.json();
        if (!data.ok) {
          failed(`${done}건을 지웠고 나머지는 지우지 못했습니다`, data.message || data.error);
          return;
        }
        done += 1;
        lastSaved = data.saved as SavedView | undefined;
      }
      setImpOverlap(null);
      flashSaved(`지난 등록분 ${done}건을 지웠습니다.`, lastSaved);
    } catch {
      failed(done > 0 ? `${done}건을 지웠고 나머지는 지우지 못했습니다` : '지우지 못했습니다');
    } finally {
      setStaleBusy(false);
      await loadKB();
    }
  };

  const resetAll = async () => {
    const ok = await askConfirm({
      title: '기본 자료로 되돌릴까요?',
      body: '등록한 안내 자료를 모두 지우고 처음 상태로 되돌립니다. 되돌릴 수 없으니, 필요하면 먼저 「백업 다운로드」로 받아 두세요.',
      confirmLabel: '모두 지우고 초기화',
    });
    if (!ok) return;
    try {
      const res = await afetch('/api/admin/kb', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ reset: true }),
      });
      if (on401(res)) return;
      const data = await res.json();
      if (!data.ok) {
        failed('초기화하지 못했습니다', data.message || data.error);
        return;
      }
      // 초기화는 모든 자료를 지운다 — 수정 중이던 자료도 사라졌으므로 폼을 거둔다 (DS 27-3).
      // **새 자료를 적던 중**이면 건드리지 않는다: 그 글은 지워진 것과 아무 상관이 없다.
      if (editingId) { setEditingId(null); setEditingRev(null); setKbConflict(null); loadKbForm(EMPTY_FORM); setKbErr({}); }
      await loadKB();
      flashSaved('기본 답변 지식으로 초기화했습니다.', data.saved as SavedView | undefined);
    } catch {
      failed('초기화하지 못했습니다');
    }
  };

  const patchRule = async (intent: string, patch: { enabled?: boolean; reply?: string | null }) => {
    /**
     * 답변을 덮어쓰는 저장만 **내가 본 모습**을 들고 간다 (DS 46-1).
     * 켜기/끄기는 한 칸 패치라 남의 글을 밀어낼 일이 없다 — 들고 가면 목록이 30초 묵었을 때
     * 스위치가 영문 없이 거절당한다(길을 막기만 하고 주는 것이 없는 거절은 두지 않는다).
     */
    const base = patch.reply !== undefined ? rules.find((r) => r.intent === intent)?.rev : undefined;
    try {
      const res = await afetch('/api/admin/rules', {
        method: 'PATCH',
        headers: authHeaders(true),
        body: JSON.stringify({ intent, ...patch, ...(base ? { baseRev: base } : {}) }),
      });
      if (on401(res)) return;
      const data = await res.json();
      if (data.ok) {
        setRules((prev) => prev.map((r) => (r.intent === intent ? data.rule : r)));
      } else if (data.conflict) {
        /**
         * 적은 글은 입력칸에 그대로 둔다(브라우저가 들고 있는 값이다 — 지우지 않는다).
         * 대신 ① 어느 규칙인지 이름을 붙여 말하고 ② 목록의 그 줄을 **지금 저장된 값**으로 바꾼다
         * — 다시 저장하면 그 값 위에서 저장된다(묵은 모습으로 영영 거절당하지 않는다).
         */
        const label = rules.find((r) => r.intent === intent)?.label ?? '';
        if (data.current) setRules((prev) => prev.map((r) => (r.intent === intent ? (data.current as RuleView) : r)));
        notify(`${label ? `「${label}」: ` : ''}${data.message || data.error} 입력칸의 글은 그대로 있습니다.`, 'fail');
      } else {
        failed('저장하지 못했습니다', data.message || data.error);
      }
    } catch {
      failed('저장하지 못했습니다');
    }
  };

  /**
   * 가려진 규칙에서 **먼저 답하는 기본 규칙**으로 데려간다 (DS 44-3).
   * 거기서 할 수 있는 일이 두 가지 있다: 그 규칙의 답변을 고치기, 또는 그 규칙을 끄기(끄면 내 규칙이 산다).
   * 검색어가 걸려 있으면 그 규칙이 목록에 없을 수 있으므로 먼저 걷고, 그려진 뒤에 초점을 옮긴다.
   */
  const goToBuiltinRule = (intent: string) => {
    setRuleQuery('');
    if (typeof window === 'undefined') return;
    window.setTimeout(() => focusErrorField(`ac-rule-reply-${intent}`), 0);
  };

  const submitCustomRule = async () => {
    const errs: { label?: string; keywords?: string; reply?: string } = {};
    if (blank(crForm.label)) errs.label = '규칙 이름을 입력해 주세요.';
    if (splitKeywords(crForm.keywords).length === 0) errs.keywords = '고객이 쓸 표현을 한 개 이상 입력해 주세요.';
    if (blank(crForm.reply)) errs.reply = '고객에게 보낼 답변을 입력해 주세요.';
    // 상한은 자료 쪽과 같은 자리에서 말한다 (DS 74-3) — 답변 칸은 이미 상한에서 멈추지만
    // (`maxLength`), 이름·표현 칸은 종전에 아무도 재지 않았다.
    if (!errs.label && fieldLen(crForm.label) > RULE_LABEL_LEN) {
      errs.label = `규칙 이름은 ${comma(RULE_LABEL_LEN)}자까지 적을 수 있습니다.`;
    }
    if (!errs.keywords && fieldLen(crForm.keywords) > KEYWORDS_LEN) {
      errs.keywords = `고객이 쓸 표현은 ${comma(KEYWORDS_LEN)}자까지 적을 수 있습니다.`;
    }
    if (!errs.reply && fieldLen(crForm.reply) > MAX_RULE_REPLY_LEN) {
      errs.reply = `답변은 ${comma(MAX_RULE_REPLY_LEN)}자까지 적을 수 있습니다.`;
    }
    setCrErr(errs);
    if (Object.keys(errs).length) {
      focusErrorField(firstErrorId(errs, CR_FIELD_ORDER));
      return;
    }
    if (!claim('rule')) return;
    const body = {
      ...(crEditing ? { intent: crEditing } : {}),
      label: crForm.label,
      keywords: crForm.keywords,
      reply: crForm.reply,
      escalate: crForm.escalate,
      // 수정은 **내가 본 모습 위에서만** 한다 (DS 46-1) — 자료 쪽과 같은 규칙이다.
      ...(crEditing && crEditingRev ? { baseRev: crEditingRev } : {}),
    };
    setCrBusy(true);
    try {
      const res = await afetch('/api/admin/rules', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(body),
      });
      if (on401(res)) return;
      const data = await res.json();
      if (!data.ok) {
        // 그 사이 다른 화면에서 바뀌었거나 지워진 규칙 — 적던 글은 그대로 두고 길만 준다 (DS 46-1).
        if (data.conflict) {
          setCrConflict({ kind: data.conflict, message: data.message || data.error || '', ...(data.current ? { current: data.current as CustomRuleView } : {}) });
          await loadRules();
          notify(data.message || data.error || '', 'fail');
          return;
        }
        failed('저장하지 못했습니다', data.message || data.error);
        return;
      }
      loadRuleForm(EMPTY_CR_FORM);
      setCrEditing(null);
      setCrEditingRev(null);
      setCrConflict(null);
      await loadRules();
      // 저장했다고만 말하고 끝내지 않는다 — 쓰이지 않을 규칙이면 그 사실을 **저장한 자리에서** 알린다(DS 44-3).
      const shadow = data.shadowedBy as RuleShadowView | null | undefined;
      const savedWarn = savedWarning(data.saved as SavedView | undefined);
      if (shadow) {
        notify(
          // 운영자가 적은 키워드·규칙 이름에 조사를 **손으로** 붙이지 않는다 (DS 61-3) —
          // 「「환불」는」·「「요금 안내」이」가 운영자가 저장할 때 보는 첫 문장이었다.
          `규칙을 저장했지만 상담창에서는 쓰이지 않습니다. 「${shadow.keyword}」${particle(shadow.keyword, '은', '는')}${shadow.kind === 'builtin' ? ' 기본 규칙' : ' 먼저 만든 규칙'} 「${shadow.label}」${particle(shadow.label, '이', '가')} 먼저 답합니다. 목록에서 다음에 할 일을 확인해 주세요.${savedWarn ? ` ${savedWarn}` : ''}`,
          'fail',
        );
      } else {
        flashSaved(
          // 새로 만들지 않았으면 그 사실을 말한다 (DS 72-3) — 같은 내용의 규칙을 두 벌 만들면
          // 뒤에 만든 쪽은 영영 걸리지 않는다(바로 위 「쓰이지 않습니다」와 같은 종류의 사실이다).
          data.duplicate ? duplicateSavedText('규칙') : crEditing ? '규칙을 수정했습니다.' : '규칙을 추가했습니다.',
          data.saved as SavedView | undefined,
        );
      }
    } catch {
      notify('네트워크 오류로 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', 'fail');
    } finally {
      setCrBusy(false);
      release('rule');
    }
  };

  /** 그 사이 바뀐 규칙을 지금 저장된 내용으로 다시 연다 (DS 46-1) — 자료 쪽과 같은 관문이다. */
  const reloadCrConflict = async () => {
    const cur = crConflict?.current;
    if (!cur) return;
    const ok = await askConfirm({
      title: '지금 저장된 내용을 불러올까요?',
      target: cur.label,
      body: '이 폼에 적던 내용은 사라지고, 다른 화면에서 저장한 내용이 그 자리에 들어옵니다.',
      confirmLabel: '불러오기',
    });
    if (!ok) return;
    setCrEditing(cur.intent);
    setCrEditingRev(cur.rev ?? null);
    setCrConflict(null);
    setCrErr({});
    loadRuleForm({ label: cur.label, keywords: cur.keywords.join(', '), reply: cur.reply, escalate: cur.escalate });
  };

  /** 그래도 내가 적은 것으로 간다 — 지금 값 위에 덮어쓴다. */
  const overwriteCrConflict = () => {
    setCrEditingRev(crConflict?.current?.rev ?? null);
    setCrConflict(null);
  };

  /** 그 사이 지워진 규칙 — 되살릴지는 운영자가 정한다(새 규칙으로 간다). */
  const recreateCrConflict = () => {
    setCrEditing(null);
    setCrEditingRev(null);
    setCrConflict(null);
  };

  // 규칙 켜기/끄기 스위치. DS 5-4 가 삭제·수정만 손봤던 탓에 여기만 예외 처리가 빠져 있었다 —
  // 오프라인·서버 오류에서 예외가 그대로 사라져, 스위치는 되돌아가는데 **왜 안 됐는지 아무 말이 없었다**(§3).
  const toggleCustomRule = async (r: CustomRuleView) => {
    try {
      const res = await afetch('/api/admin/rules', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ intent: r.intent, enabled: !r.enabled }),
      });
      if (on401(res)) return;
      const data = await res.json();
      if (data.ok) {
        await loadRules();
        flashSaved(r.enabled ? `「${r.label}」 규칙을 껐습니다.` : `「${r.label}」 규칙을 켰습니다.`, data.saved as SavedView | undefined);
      } else {
        failed('변경하지 못했습니다', data.message || data.error);
      }
    } catch {
      failed('변경하지 못했습니다', '연결을 확인한 뒤 다시 시도해 주세요.');
    }
  };

  const removeCustomRule = async (intent: string) => {
    const target = customRules.find((r) => r.intent === intent);
    const ok = await askConfirm({
      title: '이 규칙을 삭제할까요?',
      target: target?.label ?? intent,
      body: '삭제하면 되돌릴 수 없습니다. 이 규칙이 처리하던 질문은 안내 자료 검색으로 넘어갑니다.',
      confirmLabel: '삭제',
    });
    if (!ok) return;
    try {
      const res = await afetch(`/api/admin/rules?intent=${encodeURIComponent(intent)}`, { method: 'DELETE', headers: authHeaders() });
      if (on401(res)) return;
      const data = await res.json();
      if (data.ok) {
        if (crEditing === intent) {
          setCrEditing(null);
          setCrEditingRev(null);
          setCrConflict(null);
          loadRuleForm(EMPTY_CR_FORM);
        }
        await loadRules();
        flashSaved('규칙을 삭제했습니다.', data.saved as SavedView | undefined);
      } else {
        failed('삭제하지 못했습니다', data.message || data.error);
      }
    } catch {
      failed('삭제하지 못했습니다');
    }
  };

  // ---- 다운로드 ----
  /**
   * 파일 다운로드 공통 경로.
   *
   * 종전에는 `window.open('...?token=…')` 으로 열었다. 두 가지가 잘못이다.
   *  1) **관리 토큰이 주소창·브라우저 방문 기록·서버 접근 로그에 그대로 남는다.** 콘솔을 잠깐 빌려준
   *     사람도 기록에서 토큰을 그대로 읽을 수 있다(QUALITY_BAR §3 — 자격 증명 노출).
   *  2) 실패하면 **빈 탭이나 JSON 오류 본문**이 뜬다. 사용자는 무엇이 잘못됐는지 알 수 없고,
   *     콘솔에는 아무 안내도 남지 않는다(§1 — 오류 시 사용자가 이해할 수 있는 안내).
   *
   * 헤더로 인증해 받은 뒤 Blob 으로 저장한다 — 주소에는 아무것도 싣지 않는다.
   * 서버의 `?token=` 지원은 그대로 둔다(외부 스크립트 호환 — API 계약 무변경).
   */
  const downloadFile = async (url: string, what: string, fallbackName: string) => {
    if (dlBusy) return;
    setDlBusy(what);
    try {
      const res = await afetch(url, { headers: authHeaders(), cache: 'no-store' });
      if (on401(res)) return;
      if (!res.ok) {
        // 오류 본문은 JSON 이 아닐 수도 있다(프록시 HTML 등) — 파싱 실패로 안내까지 잃지 않게 감싼다.
        let detail = '';
        try {
          const d = await res.json();
          detail = typeof d?.message === 'string' ? d.message : typeof d?.error === 'string' ? d.error : '';
        } catch { /* 본문을 읽지 못해도 아래에서 일반 안내를 보여준다 */ }
        failed(`${josa(what, '을', '를')} 다운로드하지 못했습니다`, detail);
        return;
      }
      const blob = await res.blob();
      // 서버가 지정한 파일명을 그대로 쓴다(없으면 대체 이름).
      const cd = res.headers.get('content-disposition') || '';
      const m = /filename="?([^";]+)"?/.exec(cd);
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = m?.[1] || fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(href);
      flash(`${josa(what, '을', '를')} 다운로드했습니다.`);
    } catch {
      failed(`${josa(what, '을', '를')} 다운로드하지 못했습니다`, '연결을 확인한 뒤 다시 시도해 주세요.');
    } finally {
      setDlBusy('');
    }
  };

  const reportGet = async (url: string) => {
    const res = await afetch(url, { headers: authHeaders(), cache: 'no-store' });
    return on401(res) ? null : res;
  };

  /** 테스트 케이스 일괄 확인용 요청 — 토큰을 붙이고, 401 이면 로그인 화면으로 돌린다(그때는 null). */
  const testcasesCall = async (url: string, init?: { method: string; body?: string }) => {
    const res = await afetch(url, {
      ...(init ?? {}),
      headers: authHeaders(Boolean(init?.body)),
      cache: 'no-store',
    }, init?.method === 'POST' ? CHAT_TEST_TIMEOUT_MS : undefined);
    return on401(res) ? null : res;
  };

  const downloadLogsCsv = () => downloadFile('/api/admin/logs/export', '대화 기록', 'chat-logs.csv');

  // ---- 관리 콘텐츠 백업·복원(KB·룰 — 개인정보 없음) ----
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const downloadBackup = () => downloadFile('/api/admin/backup', '백업', 'chatbot-admin-backup.json');
  /** 고객사 서버로 옮길 때 쓰는 파일 — 안내 자료와 규칙만 담는다(파트너 정산 정보, 변경 이력 제외). */
  const downloadContent = () => downloadFile('/api/admin/backup?scope=content', '이관 파일', 'chatbot-content.json');

  /**
   * 백업 복원 — 지금 등록된 안내 자료·규칙을 파일 내용으로 **덮어쓴다**. 되돌릴 수 없다.
   * 종전에는 파일을 고르는 즉시 덮어썼고(§3 「되돌릴 수 없는 동작에 확인 절차 없음」),
   * 네트워크가 끊기면 예외가 조용히 사라져 **복원된 줄 알고 떠나는** 경로가 있었다(§3).
   */
  const restoreBackup = async (file: File) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      failed('복원하지 못했습니다', '선택한 파일이 백업 파일(JSON) 형식이 아닙니다.');
      return;
    }
    const ok = await askConfirm({
      title: '이 파일로 덮어쓸까요?',
      target: file.name,
      // 변경 이력만은 덮지 않는다 (DS 48-3) — 무엇이 바뀌고 무엇이 그대로인지 묻기 전에 말한다.
      body: '지금 등록된 안내 자료와 규칙이 파일의 내용으로 바뀝니다. 변경 이력은 덮어쓰지 않고, 파일에만 있는 기록을 더합니다. 되돌릴 수 없으니, 먼저 「백업 다운로드」로 현재 상태를 받아 두세요.',
      confirmLabel: '덮어쓰기',
    });
    if (!ok) return;
    setRestoreBusy(true);
    try {
      const res = await afetch('/api/admin/backup', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(parsed),
      });
      if (on401(res)) return;
      const data = await res.json();
      if (!data.ok) {
        failed('복원하지 못했습니다', data.message || data.error);
        return;
      }
      await Promise.all([loadKB(), loadRules(), loadAudit(true)]);
      // 복원은 「모두 덮어씁니다」라고 말하고 확인까지 받은 일이다 — 그것이 **디스크까지 갔는지**를
      // 같은 자리에서 말한다(DS 47-1). 파트너·고객사 복원은 종전에는 디스크에 적히지도 않았다.
      // 변경 이력은 **더한 수**로 말한다(덮은 것이 아니다 · DS 48-3). 더한 것이 없으면 적지 않는다.
      const added = typeof data.auditAdded === 'number' ? data.auditAdded : 0;
      /**
       * 귀속이 가리키는 파트너가 **이 파일에 없는** 고객사는 그 자리에서 말한다 (DS 53-3).
       * 종전에는 그 건들을 직접 계약으로 바꿔 두고 「복원 완료」만 띄웠다 — 정산 리포트는
       * 그 뒤로 「직접 계약 n건은 파트너 정산 대상이 아니라 제외했습니다」라고 적었다.
       */
      const orphans = typeof data.orphanAccounts === 'number' ? data.orphanAccounts : 0;
      /**
       * 같은 id 가 두 번 적혀 **건너뛴** 항목도 같은 자리에서 말한다 (DS 55-3).
       * 들어온 파일이 성한 스냅샷이 아니었다는 뜻이라, 「복원 완료: 고객사 3곳」만 띄우면
       * 파일에 네 줄이 있었다는 사실이 어디에도 남지 않는다.
       */
      const dupes = typeof data.duplicateEntries === 'number' ? data.duplicateEntries : 0;
      const done = `복원 완료: 안내 자료 ${data.kb}건, 규칙 ${data.customRules}건, 기본 규칙 답변 수정 ${data.overrides}건`
        + (added > 0 ? `, 변경 이력 ${added}건 추가` : '');
      const issues: string[] = [];
      if (orphans > 0) {
        issues.push(
          `고객사 ${orphans}곳은 귀속 파트너가 이 파일에 없어 귀속을 그대로 두었습니다.`
            + ' 수수료 정산에서 「수수료율 미설정」으로 합계에서 빠집니다. 파트너를 다시 등록하거나 귀속을 옮겨 주세요.',
        );
      }
      if (dupes > 0) {
        issues.push(
          `같은 식별자가 두 번 이상 적힌 항목 ${dupes}건은 먼저 나온 것만 남기고 건너뛰었습니다.`
            + ' 파일을 합치는 과정에서 생긴 중복일 수 있으니 고객사, 파트너 수를 확인해 주세요.',
        );
      }
      if (issues.length > 0) {
        // 운영자가 **읽고 손을 써야 하는** 사실이라 2.5초 뒤 사라지는 알림으로 띄우지 않는다
        // (저장 실패 안내와 같은 자리 · 닫기 버튼이 있고 스스로 사라지지 않는다).
        const warn = savedWarning(data.saved as SavedView | undefined);
        notify(`${done}. ${issues.join(' ')}${warn ? ` ${warn}` : ''}`, 'fail');
      } else {
        flashSaved(done, data.saved as SavedView | undefined);
      }
    } catch {
      failed('복원하지 못했습니다', '연결을 확인한 뒤 다시 시도해 주세요. 기존 자료는 그대로입니다.');
    } finally {
      setRestoreBusy(false);
    }
  };

  const patchTicket = async (id: string, status: TicketView['status']) => {
    // 완료·취소는 서버에서 연락처를 파기한다(방침 4조) — 되돌릴 수 없으므로 먼저 확인을 받는다.
    // 아직 연락처가 없는 접수에는 묻지 않는다(지울 것이 없는데 경고를 띄우면 다음부터 안 읽는다).
    const target = tickets.find((t) => t.id === id);
    if ((status === 'resolved' || status === 'canceled') && target?.contact) {
      const agreed = await askConfirm({
        title: status === 'resolved' ? '완료로 바꾸면 연락처를 파기합니다' : '취소로 바꾸면 연락처를 파기합니다',
        target: `접수 ${shortTicket(id)}, ${maskContact(target.contact)}`,
        body: '상담이 끝난 연락처는 지체 없이 파기한다고 개인정보처리방침에 약속했습니다. 파기한 연락처는 다시 열어도 되살릴 수 없습니다. 이관 사유, 요약, 대화 기록은 그대로 남습니다.',
        confirmLabel: '파기하고 바꾸기',
      });
      if (!agreed) return;
    }
    if (!claim('ticket')) return;
    setTicketBusy(true);
    try {
      const res = await afetch('/api/admin/escalations', {
        method: 'PATCH',
        headers: authHeaders(true),
        // **내가 본 그 줄 위에서만** 바꾼다 (DS 46-2) — 목록은 30초마다 갱신되지만 그 사이에도
        // 다른 운영자의 손은 움직인다. 옛 응답(rev 없음)에는 들고 갈 값이 없다.
        body: JSON.stringify({ id, status, ...(target?.rev ? { baseRev: target.rev } : {}) }),
      });
      if (on401(res)) return;
      const data = await res.json();
      if (data.ok) {
        await loadEsc();
        // 파기는 조용히 하지 않는다 — 무엇이 사라졌는지 운영자가 알아야 한다.
        const purged = (status === 'resolved' || status === 'canceled') && Boolean(target?.contact);
        flash(`접수 ${shortTicket(id)} → ${TICKET_STATUS_LABELS[status]}${purged ? ', 연락처 파기' : ''}`);
      } else if (data.conflict) {
        /**
         * 그 사이 다른 화면에서 바뀐 접수 (DS 46-2) — **바꾸지 않았다**는 사실과 지금 무엇인지를
         * 함께 말하고, 목록을 새로 받아 그 줄을 지금 값으로 되돌린다. 종전에는 완료 처리돼
         * 연락처가 파기된 접수를 묵은 화면이 「상담 시작」으로 되돌릴 수 있었다.
         */
        await loadEsc();
        notify(`접수 ${shortTicket(id)}: ${data.message || data.error} 이번 변경은 적용되지 않았습니다.`, 'fail');
      } else {
        failed('상태를 바꾸지 못했습니다', data.message || data.error);
      }
    } catch {
      notify('상태를 바꾸지 못했습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.', 'fail');
    } finally {
      setTicketBusy(false);
      release('ticket');
    }
  };

  // ---- Test ----
  const [testInput, setTestInput] = useState('');
  /**
   * 어느 고객사 기준으로 시험하는가 — 빈 값이면 기본 구성(고원 안내 자료)이다 (DS 36-3).
   *
   * 종전에는 「응답 테스트」가 고객사를 실어 보내지 않아 **언제나 기본 구성으로** 답했다.
   * 운영자는 최근 대화에서 이음 손님이 못 받은 답을 보고 같은 말을 그대로 쳐 보는데, 돌아온
   * 답은 고원 자료로 만든 **다른 답**이었고 화면은 그것을 「실제 상담창과 같은 답변」이라 말했다.
   */
  const [testTenant, setTestTenant] = useState('');
  const [testLog, setTestLog] = useState<
    {
      q: string;
      reply: string;
      /** 주제 표시명 — 서버가 붙여 준다(`@/lib/intents`). 코드(`kb:환불`)를 화면에 쓰지 않는다. */
      intentLabel: string;
      /** 보낼 때 고른 기준(고객사 표시명). 뒤에 기준을 바꿔도 지난 항목의 기준은 바뀌지 않는다. */
      basis: string;
      source: string;
      confidence?: number;
      citation?: { source: string; snippet: string };
    }[]
  >([]);

  const [testBusy, setTestBusy] = useState(false);
  /**
   * 이 콘솔의 시험 대화 식별자 — **이 탭만의 것**이다 (DS 51-2).
   *
   * 종전에는 「응답 테스트」가 세션을 아예 보내지 않았고, 서버는 세션 없는 요청을 모두
   * `'anon'` 한 칸에 몰아넣었다(`lib/session`). 그래서 ① 두 운영자의 시험 대화가 한 세션을
   * 함께 썼고 ② 밖에서 세션 없이 들어온 요청과도 섞여, 시험 중에 켜진 연락처 수집 상태가
   * 남의 다음 질문을 **연락처로** 받아 적고 시험으로 생긴 접수에 남의 말이 요약으로 들어갔다
   * ③ 그 접수는 주인이 `'anon'` 이라 `?id=ESC-0001&sessionId=anon` 으로 누구에게나 열렸다.
   * 멀티턴 시험(슬롯 수집 폼)은 이 값이 있어야 이어진다 — 탭을 여는 동안 한 번만 만든다.
   */
  const testSessionRef = useRef('');
  if (!testSessionRef.current) testSessionRef.current = newConsoleSessionId();
  const testEndRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    testEndRef.current?.scrollIntoView({ block: 'end' });
  }, [testLog, testBusy]);
  // 미리보기 대화도 말풍선뿐인 스크롤 상자다 — 넘치면 목록 자체가 초점을 받는다(DS 26-2).
  const [previewRef, previewScrolls] = useScrollableY<HTMLDivElement>(testLog.length);

  /** 지금 고른 기준의 표시명 — 선택 상자·미리보기 헤더·기록이 같은 이름을 쓴다. */
  const testTenantName = testTenant
    ? (tenantList.find((t) => t.id === testTenant)?.name || testTenant)
    : DEFAULT_TENANT_VIEW_LABEL;

  const runTest = async () => {
    const q = testInput.trim();
    if (!q || testBusy) return;
    // 보낼 때 고른 기준을 그 자리에서 붙들어 둔다 — 답을 기다리는 사이에 바꿀 수 있다(DS 33-x 와 같은 규칙).
    const basis = testTenantName;
    const tenantAtSend = testTenant;
    setTestInput('');
    setTestBusy(true);
    let data: Record<string, unknown> = {};
    // 답이 실제로 서버에서 왔는가 — 아래 `catch` 가 만들어 넣는 안내 문구와 구분해야 한다.
    let answered = false;
    try {
      // 이 요청만 기한이 길다 — 서버가 LLM 을 부르면 16초까지 쓸 수 있다(그보다 짧게 끊으면 올 답을 끊는다).
      const res = await afetch(
        '/api/chat',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // 고객사를 실어 보낸다 — 위젯이 보내는 것과 같은 값이다(DS 36-3).
          // 세션도 실어 보낸다 — 이 탭만의 값이다(DS 51-2). 보내지 않으면 서버가 발급하므로
          // 시험 대화가 턴마다 끊기고, 종전에는 공용 칸(`anon`)에 남의 대화와 함께 쌓였다.
          body: JSON.stringify({
            message: q,
            sessionId: testSessionRef.current,
            ...(tenantAtSend ? { tenant: tenantAtSend } : {}),
          }),
        },
        CHAT_TEST_TIMEOUT_MS,
      );
      data = (await res.json()) as Record<string, unknown>;
      answered = true;
    } catch {
      data = { reply: '연결이 원활하지 않습니다. 잠시 후 다시 시도해 주세요.', intentLabel: '연결 오류', source: 'error' };
    } finally {
      setTestBusy(false);
    }
    const c = data.citation as { source?: unknown; snippet?: unknown } | undefined;
    const cite = c && typeof c.source === 'string' && typeof c.snippet === 'string'
      ? { source: c.source, snippet: c.snippet }
      : undefined;
    setTestLog((prev) =>
      [
        {
          q,
          reply: typeof data.reply === 'string' ? data.reply : '답변을 받지 못했습니다. 다시 시도해 주세요.',
          intentLabel: typeof data.intentLabel === 'string' && data.intentLabel ? data.intentLabel : UNNAMED_TOPIC,
          basis,
          source: typeof data.source === 'string' ? data.source : '-',
          confidence: typeof data.confidence === 'number' ? data.confidence : undefined,
          citation: cite,
        },
        ...prev,
      ].slice(0, 20),
    );
    // 「응답 테스트」로 주고받은 말도 그대로 대화 기록이 된다(DS 24-2) — 대시보드의 빈 상태가
    // 「응답 테스트에서 대화하면 여기에 쌓입니다」라고 안내하고 버튼까지 두는데, 종전에는 그대로
    // 따라 해도 돌아온 화면이 똑같이 비어 있었다. 시킨 대로 했으면 결과가 보여야 한다.
    // 전환이 일어났다면 접수도 함께 생기므로 상담사 전환 요청·KPI 도 같이 갱신된다.
    if (answered) loadEsc(true);
  };

  // ---- 로그인 화면: 인증 게이트에 막혔거나 운영자가 직접 열었을 때 콘솔 대신 보여준다 ----
  if ((authInfo && !authInfo.allowed) || loginOpen) {
    const canReturn = Boolean(authInfo?.allowed);
    return (
      <main className="ac-login" aria-labelledby="ac-login-title">
        <form
          className="ac-login-card"
          onSubmit={(e) => {
            e.preventDefault();
            if (!authBusy) verifyAuth();
          }}
        >
          <div className="ac-brand" style={{ padding: '0 0 16px' }}>
            <BrandMark size={34} />
            <span style={{ minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 15, fontWeight: 800, letterSpacing: '-.01em' }}>GOWON Chat</span>
              <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: 'var(--brand-600)' }}>관리 콘솔</span>
            </span>
          </div>
          <h1 id="ac-login-title" style={{ fontSize: 20, fontWeight: 800, letterSpacing: '-.02em', marginBottom: 6 }}>로그인</h1>
          <p style={{ fontSize: 14, color: 'var(--sub)', marginBottom: 16 }}>운영 담당자에게 받은 관리 토큰을 입력하면 콘솔이 열립니다.</p>
          <div className="ac-field">
            <label htmlFor="ac-login-token">관리 토큰</label>
            <div className="ac-login-input">
              <input
                id="ac-login-token"
                style={{ ...S.input, marginBottom: 0, paddingRight: 64 }}
                type={showToken ? 'text' : 'password'}
                autoComplete="current-password"
                autoFocus
                value={adminToken}
                aria-describedby={authMsg ? 'ac-login-err' : 'ac-login-help'}
                aria-invalid={authMsg ? 'true' : undefined}
                onChange={(e) => applyToken(e.target.value)}
              />
              <button type="button" className="ac-login-eye" aria-pressed={showToken} onClick={() => setShowToken((v) => !v)}>
                {showToken ? '숨기기' : '보기'}
              </button>
            </div>
            {authMsg ? (
              <p id="ac-login-err" role="alert" className="ac-err">{authMsg}</p>
            ) : (
              <p id="ac-login-help" className="ac-rulehint">토큰은 이 탭에만 보관되고 브라우저를 닫으면 지워집니다. 서버에는 확인할 때만 전송됩니다.</p>
            )}
          </div>
          <button type="submit" {...busyBtn(authBusy, authBusy, { ...S.btn, width: '100%', padding: '12px 12px' })}>
            {authBusy ? '확인 중…' : '로그인'}
          </button>
          {canReturn && (
            <button type="button" className="ac-linkbtn" style={{ width: '100%', marginTop: 8 }} onClick={() => setLoginOpen(false)}>
              로그인하지 않고 돌아가기
            </button>
          )}
          <p className="ac-login-foot">토큰을 모르시면 서비스 운영자에게 문의하세요. 잘못된 토큰을 여러 번 입력하면 잠시 잠깁니다.</p>
        </form>
      </main>
    );
  }

  /**
   * 전역 검색 색인 — 화면에 이미 불러온 목록만 뒤진다(추가 API 호출 없음). 연락처·세션 원문은 색인하지 않는다.
   *
   * 종류별로 상위 몇 건만 집어 오는데(목록이 화면을 덮지 않게), **찾은 수는 그와 다르다**(DS 31-3) —
   * 그래서 집어 온 건수와 함께 **실제로 몇 건을 찾았는지**를 돌려주고, 넘치는 종류에는
   * 「모두 보기」 한 줄을 붙여 그 탭의 같은 검색어로 데려간다. 보여 준 수를 찾은 수라고 말하면
   * 운영자는 「세 건뿐」이라고 읽고 나머지를 영영 찾지 않는다.
   */
  const searchAll = (term: string, raw: string): SearchResult => {
    const hits: SearchHit[] = [];
    const found: Partial<Record<SearchKind, number>> = {};
    const word = raw.trim();
    /** @param all 「모두 보기」가 데려갈 곳. 없으면(화면 목록처럼 전부 보이는 종류) 붙이지 않는다. */
    const take = (kind: SearchKind, list: SearchHit[], all?: () => void) => {
      found[kind] = list.length;
      hits.push(...list.slice(0, SEARCH_PER_KIND));
      if (all && list.length > SEARCH_PER_KIND) {
        hits.push({
          key: `more:${kind}`,
          kind,
          more: true,
          title: `${kind} ${list.length}건 모두 보기`,
          detail: `상위 ${SEARCH_PER_KIND}건만 여기에 보입니다`,
          run: all,
        });
      }
    };

    take('화면', TAB_GROUPS.flatMap((g) => g.tabs.map(([key, label]) => ({ key, label, group: g.group })))
      .filter(({ key, label, group }) => searchMatch(term, label, TAB_DESC[key], group))
      .map(({ key, label }) => ({
        key: `tab:${key}`,
        kind: '화면' as const,
        title: label,
        detail: TAB_DESC[key],
        run: () => goTab(key),
      })));

    take('상담사 전환 요청', tickets
      .filter((t) => searchMatch(term, t.message, t.reason, shortTicket(t.id), HANDOFF_REASON_LABELS[t.reasonCode ?? ''], TICKET_STATUS_LABELS[t.status]))
      .map((t) => ({
        key: `ticket:${t.id}`,
        kind: '상담사 전환 요청' as const,
        title: `${shortTicket(t.id)}, ${TICKET_STATUS_LABELS[t.status]}`,
        detail: clip(t.message),
        run: (from: HTMLElement | null) => { goTab('esc'); setEscFilter('all'); setEscQuery(''); openTicket(t.id, from); },
      })), () => { goTab('esc'); setEscFilter('all'); setEscQuery(word); });

    take('최근 대화', recentTurns
      .filter((t) => searchMatch(term, t.message, t.reply, shortSession(t.sessionId)))
      .map((t) => ({
        key: `turn:${t.id}`,
        kind: '최근 대화' as const,
        title: clip(t.message, 48),
        detail: `${timeLabel(t.at)}, 대화 ${shortSession(t.sessionId)}, ${t.escalate ? '상담사 전환 제안' : '자동 응대'}`,
        run: (from: HTMLElement | null) => { goTab('dash'); openDrawer(t.sessionId, from); },
      })), () => goTab('dash'));

    take('답변 지식', entries
      .filter((e) => searchMatch(term, e.question, e.answer, e.category, e.keywords.join(' ')))
      .map((e) => ({
        key: `kb:${e.id}`,
        kind: '답변 지식' as const,
        title: clip(e.question, 48),
        detail: `${e.category || '분류 없음'}: ${clip(e.answer, 56)}`,
        run: () => { goTab('kb'); setKbCat(''); setKbQuery(e.question); },
      })), () => { goTab('kb'); setKbCat(''); setKbQuery(word); });

    take('답변 규칙', [
      ...customRules
        .filter((r) => searchMatch(term, r.label, r.keywords.join(' '), r.reply))
        .map((r) => ({
          key: `rule:${r.intent}`,
          kind: '답변 규칙' as const,
          title: r.label,
          detail: `내가 만든 규칙: ${r.keywords.slice(0, 4).join(', ')}`,
          run: () => { goTab('rules'); setRuleQuery(r.label); },
        })),
      ...rules
        .filter((r) => searchMatch(term, r.label, ruleExamples(r).join(' '), r.effectiveReply))
        .map((r) => ({
          key: `builtin:${r.intent}`,
          kind: '답변 규칙' as const,
          title: r.label,
          detail: `기본 규칙: ${ruleExamples(r).slice(0, 4).join(', ')}`,
          run: () => { goTab('rules'); setRuleQuery(r.label); },
        })),
    ], () => { goTab('rules'); setRuleQuery(word); });

    take('고객사', accounts
      .filter((a) => searchMatch(term, a.name, a.ownerName, ACCOUNT_STATUS_LABELS[a.status]))
      .map((a) => ({
        key: `account:${a.id}`,
        kind: '고객사' as const,
        title: a.name,
        detail: `${ACCOUNT_STATUS_LABELS[a.status]}, ${a.partnerId ? `${partners.find((p) => p.id === a.partnerId)?.name ?? missingPartnerName(a.partnerId)} 귀속` : '직접 계약'}`,
        run: () => { goTab('partner'); setAccountQuery(a.name); },
      })), () => { goTab('partner'); setAccountQuery(word); });

    take('파트너', partners
      .filter((p) => searchMatch(term, p.name, p.managerName))
      .map((p) => ({
        key: `partner:${p.id}`,
        kind: '파트너' as const,
        title: p.name,
        detail: `파트너, ${p.status === 'active' ? '운영 중' : '일시 중지'}${p.managerName ? `, 담당 ${p.managerName}` : ''}`,
        run: () => { goTab('partner'); setAccountQuery(''); setPartnerFormKind('partner'); },
      })), () => { goTab('partner'); setAccountQuery(''); setPartnerFormKind('partner'); });

    return { hits, found };
  };

  const currentLabel = TAB_LABEL[tab] ?? '운영 현황';
  const currentGroup = TAB_GROUPS.find((g) => g.tabs.some(([k]) => k === tab))?.group ?? '운영';

  // 테넌트 FAQ·감사 로그 표는 탭 본문이 IIFE 가 아니라 여기서 한 장을 만든다(그릴 때 쓰는 값은 같다).
  const tenantFaqView = tableView('tenantFaq', tenantView?.faq ?? [], {
    citation: (f: TenantFAQView) => f.citation,
    question: (f: TenantFAQView) => f.question,
    answer: (f: TenantFAQView) => f.answer,
    keywords: (f: TenantFAQView) => f.keywords.length,
  }, tenantId);

  return (
    <div className="ac-shell">
      {/* 키보드 사용자는 메뉴 10개·전역 검색·인증 버튼을 지나야 본문에 닿는다 — 건너뛰기 링크(DS 5-6). */}
      <a href="#ac-main" className="skip-link">본문 바로가기</a>

      {/* ── 좌측 내비게이션(좁은 화면에서는 상단 가로 스크롤 바) ── */}
      <aside className="ac-side">
        <div className="ac-brand">
          <BrandMark size={30} />
          <span style={{ minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 14, fontWeight: 800, letterSpacing: '-.01em' }}>GOWON Chat</span>
            <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: 'var(--brand-600)' }}>관리 콘솔</span>
          </span>
        </div>
        <nav aria-label="콘솔 메뉴" className="ac-nav">
          {TAB_GROUPS.map((g) => (
            <div key={g.group} className="ac-navgroup">
              <div className="ac-group">{g.group}</div>
              {g.tabs.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="ac-navbtn"
                  aria-current={tab === key ? 'page' : undefined}
                  onClick={() => goTab(key)}
                >
                  <NavIcon tab={key} />
                  <span>{label}</span>
                  {/* 대기 중인 상담사 전환 요청은 다른 탭에서 일하는 동안에도 보여야 한다(DS 24-1).
                      숫자 모양은 눈으로, 뜻은 스크린리더로 — 「99+」를 그대로 읽히지 않는다. */}
                  {key === 'esc' && openCount > 0 && (
                    <>
                      <span className="ac-navcount" aria-hidden="true">{waitingBadge(openCount)}</span>
                      <span className="ac-srhide">{`대기 ${openCount}건`}</span>
                    </>
                  )}
                </button>
              ))}
            </div>
          ))}
        </nav>
      </aside>

      <div style={{ minWidth: 0 }}>
        {/* ── 상단 헤더: 현재 화면 · 인증 상태 · 관리 토큰 ── */}
        <header className="ac-top">
          <nav className="ac-crumb" aria-label="현재 위치">
            <span>관리 콘솔</span>
            <span aria-hidden="true" className="ac-crumb-sep">/</span>
            <span>{currentGroup}</span>
          </nav>
          <GlobalSearch
            search={searchAll}
            onHelpKey={(close) => setKeysOpen((v) => (close ? false : !v))}
            // 고객사·파트너는 탭을 열기 전엔 비어 있으므로, 검색을 처음 열 때 한 번 채운다
            onFirstOpen={() => { if (!partnerLoaded && !partnerBusy) loadPartners(''); }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {/* 「큰 글씨」(DS 25-1) — 콘솔의 글자는 전부 px 라 브라우저의 기본 글꼴 크기 설정이 닿지 않는다.
                눌린 상태는 aria-pressed 로 읽히고, 「가」 모양은 장식이라 숨긴다. */}
            <button
              type="button"
              className="ac-viewbtn"
              aria-pressed={bigText}
              onClick={toggleBigText}
              title={bigText ? '보통 크기로 돌아갑니다.' : '화면 전체를 조금 크게 봅니다. 다음에 열 때도 그대로입니다.'}
            >
              <span aria-hidden="true" style={{ fontSize: 15, fontWeight: 800, lineHeight: 1 }}>가</span>
              큰 글씨
            </button>
            <button
              type="button"
              className="ac-viewbtn ac-keysbtn"
              aria-expanded={keysOpen}
              aria-controls="ac-keys"
              onClick={() => setKeysOpen((v) => !v)}
            >
              단축키
            </button>
            {authInfo && (
              <span
                className="ac-badge"
                data-tone={authInfo.authed ? 'on' : authInfo.tokenConfigured ? 'warn' : 'off'}
                title={authInfo.authed ? '관리 토큰으로 로그인한 상태입니다.' : authInfo.tokenConfigured ? '로그인하면 변경 이력에 관리자 인증이 남습니다.' : '로그인 절차가 아직 정해지지 않아 주소를 아는 사람은 누구나 열 수 있습니다.'}
              >
                {authInfo.authed ? '로그인됨' : authInfo.tokenConfigured ? '로그인 전' : '로그인 없이 열림'}
              </span>
            )}
            {authInfo?.authed ? (
              <button
                type="button"
                className="ac-linkbtn"
                onClick={() => {
                  applyToken('');
                  setAuthMsg('');
                  setLoginOpen(true);
                }}
              >
                로그아웃
              </button>
            ) : (
              <button type="button" className="ac-linkbtn" onClick={() => { setAuthMsg(''); setLoginOpen(true); }}>
                로그인
              </button>
            )}
          </div>
        </header>
        {keysOpen && (
          <section
            id="ac-keys"
            aria-label="단축키"
            style={{ margin: '12px 24px 0', padding: '12px 16px', border: '1px solid var(--line)', borderRadius: 8, background: 'var(--surface)', fontSize: 13, lineHeight: 1.7 }}
          >
            <strong>단축키</strong>
            <ul style={{ margin: '4px 0 0', paddingLeft: 16 }}>
              <li>/ 또는 Ctrl+K: 전체 검색 열기</li>
              <li>?: 이 안내 열기와 닫기</li>
              <li>Esc: 안내, 서랍, 대화상자 닫기</li>
            </ul>
          </section>
        )}
        {offline && (
          <div className="ac-offline" role="status" aria-live="assertive">
            <svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2 2l20 20" /><path d="M8.5 16.4a5 5 0 0 1 7 0" /><path d="M5 12.9a10 10 0 0 1 4.2-2.5" /><path d="M12 8a14 14 0 0 1 10 4.1" /><circle cx="12" cy="20" r=".8" /></svg>
            인터넷 연결이 끊겼습니다. 화면은 볼 수 있지만 저장, 새로고침은 연결이 돌아온 뒤에 됩니다.
          </div>
        )}

        <main id="ac-main" ref={mainRef} tabIndex={-1} aria-label={currentLabel} className="ac-body">
      <div className="ac-pagehead">
        <h1>{currentLabel}</h1>
        <p>{TAB_DESC[tab]}</p>
      </div>
      {tab === 'dash' && (
        <div className="ac-dash">
          <section className="ac-dash-head">
            <h2 style={{ ...S.h2, marginRight: 'auto' }}>상담 현황</h2>
            <SyncStatus at={escSyncAt} onRefresh={() => loadEsc()} />
            <details className="ac-data">
              <summary>자료 관리</summary>
              <div className="ac-data-body">
                <button type="button" {...busyBtn(dlBusy === '대화 기록', dlBusy !== '')} onClick={downloadLogsCsv}>
                  {dlBusy === '대화 기록' ? '다운로드 중…' : '대화 기록 다운로드'}
                </button>
                <button type="button" {...busyBtn(dlBusy === '백업', dlBusy !== '')} onClick={downloadBackup}>
                  {dlBusy === '백업' ? '다운로드 중…' : '백업 다운로드'}
                </button>
                <button
                  type="button"
                  {...busyBtn(dlBusy === '이관 파일', dlBusy !== '')}
                  onClick={downloadContent}
                  title="안내 자료와 규칙만 담습니다. 파트너 정산 정보와 변경 이력은 넣지 않습니다."
                >
                  {dlBusy === '이관 파일' ? '다운로드 중…' : '이관 파일 다운로드'}
                </button>
                <button
                  type="button"
                  {...busyBtn(restoreBusy, restoreBusy)}
                  onClick={() => { if (!restoreBusy) restoreInputRef.current?.click(); }}
                >
                  {restoreBusy ? '복원하는 중…' : '백업 복원'}
                </button>
                <input
                  ref={restoreInputRef}
                  type="file"
                  accept="application/json,.json"
                  style={{ display: 'none' }}
                  aria-label="복원할 백업 파일 선택"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) restoreBackup(f);
                    e.target.value = '';
                  }}
                />
              </div>
            </details>
          </section>

          {/* ── 먼저 볼 것: 전환 대기, 답하지 못한 질문, 오늘 대화. 값이 없으면 0을 지어내지 않고 「측정 중」 ── */}
          {stats ? (
            <>
              <div className="ac-kpi ac-kpi--now">
                <KpiCard
                  label="상담사 전환 대기"
                  value={`${comma(stats.escalation.open)}건`}
                  urgent={stats.escalation.open > 0}
                  note={`오늘 전환 제안 ${comma(stats.conversation.today?.escalated ?? 0)}건, 누적 접수 ${comma(stats.escalation.total)}건`}
                >
                  {stats.escalation.open > 0 && (
                    <button type="button" className="ac-linkbtn ac-kpigo" onClick={() => { setEscFilter('open'); setEscQuery(''); goTab('esc'); }}>대기 요청 보기</button>
                  )}
                </KpiCard>
                <KpiCard
                  label="답하지 못한 질문"
                  value={unanswered ? `${comma(unanswered.turns)}번` : MEASURING}
                  empty={!unanswered}
                  note={unanswered
                    ? unanswered.groups > 0 ? `${comma(unanswered.groups)}가지 질문에 기본 안내로 답했습니다` : '답을 찾지 못한 질문이 없습니다'
                    : '대화가 쌓이면 계산됩니다.'}
                >
                  {unanswered && unanswered.items.length > 0 && (
                    <button type="button" className="ac-linkbtn ac-kpigo" onClick={() => document.getElementById('ac-unanswered')?.scrollIntoView()}>질문 보기</button>
                  )}
                </KpiCard>
                <KpiCard
                  label="오늘 대화"
                  value={`${comma(stats.conversation.today?.turns ?? 0)}건`}
                  /* 이 수의 **모수**를 함께 적는다 (DS 43-1) — 보관 경계가 오늘 안에 있으면 오늘 수도
                     그날 전부가 아니다(새 인스턴스는 올라온 시각 이후만 안다). 종전에는 그 사실이
                     어디에도 없어 운영자는 이 수를 그날 전부로 읽었다. */
                  note={
                    `대화 상대 ${comma(stats.conversation.today?.sessions ?? 0)}명, 보관 중 ${comma(stats.conversation.totalTurns)}건`
                    + (stats.conversation.today?.coverage === 'partial' && stats.conversation.retention
                      ? `, ${timeLabel(stats.conversation.retention.knownFrom).replace(/-/g, '\u2060-\u2060')} 이후만 집계`
                      : '')
                  }
                >
                  {recentTurns.length > 0 && (
                    <button type="button" className="ac-linkbtn ac-kpigo" onClick={() => document.getElementById('ac-recent')?.scrollIntoView()}>대화 보기</button>
                  )}
                </KpiCard>
              </div>
            </>
          ) : (
            <>
              <div className="ac-kpi ac-kpi--now" aria-busy="true">
                {['상담사 전환 대기', '답하지 못한 질문', '오늘 대화'].map((k) => (
                  <KpiCard key={k} label={k} value="" loading note={phase.esc === 'error' ? '현황을 불러오지 못했습니다.' : '현황을 불러오는 중입니다.'} />
                ))}
              </div>
            </>
          )}

          {!stats && phase.esc === 'error' && (
            <section style={S.sec}>
              <LoadState phase="error" busy="" fail="현황을 불러오지 못했습니다" onRetry={() => loadEsc()} />
            </section>
          )}

          {/* ── 먼저 처리할 것: 전환을 기다리는 요청과 답하지 못한 질문 ── */}
          <div className="ac-first">
            {waiting.length > 0 && (
              <section className="ac-firstbox" aria-labelledby="ac-waiting">
                <div className="ac-firsth">
                  <h2 id="ac-waiting" style={S.h2}>전환 대기 요청</h2>
                  <button type="button" className="ac-linkbtn" onClick={() => { setEscFilter('open'); setEscQuery(''); goTab('esc'); }}>전체 보기</button>
                </div>
                <ul className="ac-rows" aria-label="전환 대기 요청 목록">
                  {waiting.slice(0, 5).map((t) => (
                    <li key={t.id}>
                      <div className="ac-row" data-static="">
                        <span className="ac-row-main">
                          <span className="ac-row-msg" title={t.message}>{clip(t.message || '남긴 말 없이 상담사를 요청했습니다', 90)}</span>
                          <span className="ac-row-reply">
                            {shortTicket(t.id)}, {timeLabel(t.createdAt)} 접수, {t.reasonCode ? (HANDOFF_REASON_LABELS[t.reasonCode] ?? t.reasonCode) : t.reason}
                          </span>
                        </span>
                        <span className="ac-row-side">
                          <span className="ac-pill">{t.tenantLabel || UNNAMED_TENANT}</span>
                          <button type="button" className="ac-viewbtn" aria-label={`${clip(t.message || shortTicket(t.id), 40)} 요청 열기`} onClick={(e) => openTicket(t.id, e.currentTarget)}>열기</button>
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {unanswered && unanswered.items.length > 0 && (
              <section id="ac-unanswered" className="ac-firstbox">
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                  <h2 style={S.h2}>답하지 못한 질문</h2>
                  <span style={S.tag} role="status">
                    {unanswered.groups > unanswered.items.length
                      ? `${comma(unanswered.groups)}가지 중 ${comma(unanswered.items.length)}가지, 모두 ${comma(unanswered.turns)}번`
                      : `${comma(unanswered.groups)}가지, 모두 ${comma(unanswered.turns)}번`}
                  </span>
                </div>
                <p style={{ fontSize: 13, color: 'var(--sub)', marginBottom: 12 }}>
                  등록된 자료, 규칙에서 답을 찾지 못해 기본 안내로 끝난 질문입니다. 자주 온 질문이 위에 있습니다.
                  고객사마다 답변 근거로 쓰는 자료가 달라 묶음도 고객사별로 나뉩니다.
                </p>
                <ul className="ac-rows" aria-label="답하지 못한 질문 목록">
                  {unanswered.items.map((u) => {
                    /**
                     * 고객사 자료(테넌트 FAQ)는 파일이 원본이라 콘솔에서 고칠 수 없다 — 「자료 만들기」가
                     * 데려가는 「안내 자료」는 **기본 구성**이 쓰는 자료다(DS 36-1).
                     * 종전에는 두 고객사의 질문이 한 묶음에 섞인 채 모두 그 버튼을 달고 있어, 운영자가
                     * 이음 손님이 못 받은 답을 고원 자료에 적어 넣고도 이음 위젯은 그대로였다.
                     */
                    const ownKb = !u.tenant;
                    return (
                      <li key={u.key}>
                        <div className="ac-row" data-static="">
                          <span className="ac-row-main">
                            <span className="ac-row-msg" title={u.question}>{clip(u.question, 90)}</span>
                            <span className="ac-row-reply">
                              마지막 {timeLabel(u.lastAt)}
                              {!ownKb && `, ${u.tenantLabel || UNNAMED_TENANT} 안내 자료(파일)에 없는 질문입니다`}
                            </span>
                          </span>
                          <span className="ac-row-side">
                            <span className="ac-pill">{u.tenantLabel || UNNAMED_TENANT}</span>
                            <span className="ac-pill" style={TONE.warn}>{u.count}번</span>
                            {ownKb ? (
                              <button
                                type="button"
                                className="ac-viewbtn"
                                onClick={() => draftKbFromQuestion(u.question)}
                              >
                                이 질문으로 자료 만들기
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="ac-viewbtn"
                                aria-label={`${u.tenantLabel || UNNAMED_TENANT} 자료 확인하기`}
                                onClick={() => {
                                  goTab('tenant');
                                  if (!u.tenant) return;
                                  setTenantId(u.tenant);
                                  setTenantView(null);
                                  loadTenant(u.tenant);
                                }}
                              >
                                고객사 자료 확인
                              </button>
                            )}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </div>

          {stats ? (
            <>
              <div className="ac-kpi ac-kpi--sub">
                <KpiCard
                  label="봇 처리율"
                  /* 비율을 적는 자는 한 곳이다 (DS 67-1) — 종전 식(`Math.round(autoRate * 100)`)은
                     999/1000 을 「100%」로 적어 상담사으로 넘어간 한 건을 지웠다. 셈도 서버가
                     미리 반올림해 둔 `autoRate` 가 아니라 **괄호 안에 적는 그 두 수**로 한다. */
                  value={stats.conversation.totalTurns > 0
                    ? percentLabel(stats.conversation.autoHandled, stats.conversation.totalTurns) ?? MEASURING
                    : MEASURING}
                  empty={stats.conversation.totalTurns === 0}
                  note={
                    stats.conversation.totalTurns > 0
                      ? `등록된 안내 자료, 규칙으로 바로 답한 비율 (${comma(stats.conversation.autoHandled)}/${comma(stats.conversation.totalTurns)})`
                      : '대화가 쌓이면 계산됩니다.'
                  }
                />
                <KpiCard
                  label="평균 응답 시간"
                  value={typeof stats.conversation.avgLatencyMs === 'number' ? latencyLabel(stats.conversation.avgLatencyMs) : MEASURING}
                  empty={typeof stats.conversation.avgLatencyMs !== 'number'}
                  note={
                    typeof stats.conversation.avgLatencyMs === 'number'
                      ? `서버가 답을 만드는 데 걸린 시간, 최근 ${comma(stats.conversation.latencySamples ?? 0)}건 평균`
                      : '대화가 쌓이면 서버 처리 시간 기준으로 계산됩니다.'
                  }
                />
              </div>
            </>
          ) : (
            <>
              <div className="ac-kpi ac-kpi--sub" aria-busy="true">
                {['봇 처리율', '평균 응답 시간'].map((k) => (
                  <KpiCard key={k} label={k} value="" loading note="" />
                ))}
              </div>
            </>
          )}

          <OpenStepsCard call={testcasesCall} go={goTab} />

          {/*
            ── 보완 목록 ──
            이 제품의 고리는 「자료 등록 → 근거로 답변 → 못 답한 것·나쁜 평가 → 자료 보완」인데
            돌아오는 쪽 절반이 화면에 없었다(DS 32-1·32-2). 숫자는 보여 주면서 **무엇을 고칠지**는
            말하지 않았고, 평가는 받아 두고도 부르는 곳이 없었다. 두 카드가 그 자리를 메운다.
          */}
          {/* 아무 기록이 없으면 「측정 중」 상자를 되풀이하지 않고 한 줄로 줄인다 */}
          {stats && stats.conversation.totalTurns === 0 && stats.conversation.topIntents.length === 0 && !(stats.feedback && stats.feedback.total > 0)
            && !stats.conversation.daily?.some((x) => x.turns > 0) ? (
            <p className="ac-dash-quiet">{MEASURING}: 기록된 대화가 없습니다. 위젯이나 「응답 테스트」에서 대화하면 대화량, 많이 묻는 주제, 채널별 현황, 답변 평가가 여기에 나타납니다.</p>
          ) : (
            <>
              <div className="ac-pair">
              {!stats && phase.esc !== 'error' && (
                <section style={S.sec} aria-busy="true">
                  <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                    <h2 style={S.h2}>최근 7일 대화량</h2>
                    <span style={S.tag}>보관 중인 기록 기준</span>
                  </div>
                  <div className="ac-skelchart" role="status" aria-live="polite">
                    <span className="ac-srhide">현황을 불러오는 중입니다</span>
                    {[46, 70, 58, 92, 64, 80, 52].map((h, i) => <Skeleton key={i} h={h} style={{ height: `${h}%` }} />)}
                  </div>
                </section>
              )}

              {/* ── 최근 7일 대화량 ── */}
              {stats && (
                <section style={S.sec}>
                  <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                    <h2 style={S.h2}>최근 7일 대화량</h2>
                    {/* 모수를 한 줄로 밝힌다 (DS 43-1) — 「보관 중인 기록 기준」만으로는
                        어느 날이 빠졌는지 알 수 없다. 옛 응답(retention 없음)에는 종전 문구를 쓴다. */}
                    <span style={S.tag}>
                      {stats.conversation.retention
                        ? `${timeLabel(stats.conversation.retention.knownFrom)} 이후 보관된 기록 기준, 최대 ${comma(stats.conversation.retention.limit)}건, ${KST_SCREEN_NOTE}`
                        : '보관 중인 기록 기준'}
                    </span>
                  </div>
                  {stats.conversation.daily && stats.conversation.daily.some((d) => d.turns > 0) ? (
                    <TrendChart daily={stats.conversation.daily} />
                  ) : (
                    <p style={{ fontSize: 14, color: 'var(--mut)' }}>
                      {/* 기록이 밀려나 비어 있는 것을 「대화가 없었다」고 말하지 않는다 (DS 43-1). */}
                      {stats.conversation.daily?.some((d) => d.coverage === 'none')
                        ? `${MEASURING}: 보관된 기록 안에는 대화가 없습니다. 그 앞의 날은 보관 한도에 밀려 기록이 남지 않았습니다(대화 0건이라는 뜻이 아닙니다).`
                        : `${MEASURING}: 최근 7일 안에 기록된 대화가 없습니다. 위젯이나 「응답 테스트」에서 대화하면 여기에 쌓입니다.`}
                    </p>
                  )}
                </section>
              )}
              {/* ── 무엇을 많이 묻는가 ── */}
              {stats && (
                <section style={S.sec}>
                  {/* 글이 길어졌으므로 375px 에서 접힌다 — 고정 너비가 없다. */}
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                    <h2 style={S.h2}>많이 묻는 주제</h2>
                    {/* 「상위 10개」만 적던 자리 — 몇 가지 중 몇 가지인지 말한다 (DS 73-2 · DS 31-3).
                        바로 아랫 카드(「답하지 못한 질문」)와 **같은 틀**로 적는다. 옛 응답에는
                        모수가 없으므로 그때는 보여 준 수만 적는다(모르는 수를 지어내지 않는다). */}
                    <span style={S.tag} role="status">
                      {typeof stats.conversation.topics === 'number'
                        ? stats.conversation.topics > stats.conversation.topIntents.length
                          ? `${comma(stats.conversation.topics)}가지 중 ${comma(stats.conversation.topIntents.length)}가지`
                          : `${comma(stats.conversation.topics)}가지`
                        : `상위 ${stats.conversation.topIntents.length || 0}개`}
                    </span>
                  </div>
                  {stats.conversation.topIntents.length > 0 ? (
                    stats.conversation.topIntents.map((t) => {
                      const max = stats.conversation.topIntents[0].count || 1;
                      return (
                        <div key={t.intent} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                          <span style={{ width: 150, fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={t.label || UNNAMED_TOPIC}>
                            {t.label || UNNAMED_TOPIC}
                          </span>
                          <div style={{ flex: 1, background: 'var(--brand-50)', borderRadius: 999, height: 10, minWidth: 60 }}>
                            {/* 바닥을 두는 까닭은 추세 차트와 같다 (DS 67-3) — 자는 한 곳이다. */}
                            <div style={{ width: `${barLen(t.count, max, 100, TOPIC_BAR_MIN)}%`, background: 'var(--brand)', borderRadius: 999, height: 10 }} />
                          </div>
                          <span style={{ ...S.tag, width: 40, textAlign: 'right' }}>{t.count}건</span>
                        </div>
                      );
                    })
                  ) : (
                    <p style={{ fontSize: 14, color: 'var(--mut)' }}>{MEASURING}: 아직 집계할 대화가 없습니다.</p>
                  )}
                  {stats.conversation.topIntents.length > 0 && (
                    <p className="ac-dash-sum">
                      응답 근거: {Object.entries(stats.conversation.bySource).map(([k, v]) => `${sourceView(k)} ${comma(Number(v))}건`).join(', ')}
                      <br />
                      채널: {Object.entries(stats.conversation.byChannel).map(([k, v]) => `${CHANNEL_LABELS[k] || k} ${comma(Number(v))}건`).join(', ')}
                    </p>
                  )}
                </section>
              )}
              {/* 많이 묻는 주제 끝 */}
              </div>

            {/* ── 고객사별 현황 ──
                고객사가 둘 이상일 때만 그린다 — 한 곳뿐이면 위의 KPI 와 같은 수라 보탤 사실이 없다.
                종전에는 모든 고객사를 하나로 합쳐 세어, 이음에 리포트로 줄 수 있는 수치가 한 줄도
                없었다(DS 36-1). */}
            {stats && (stats.conversation.byTenant?.length ?? 0) > 1 && (
              <section style={S.sec}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 12 }}>
                  <h2 style={S.h2}>고객사별 현황</h2>
                  <span style={S.tag}>보관 중인 기록 기준, 대화 많은 곳부터</span>
                </div>
                <ScrollX label="고객사별 현황">
                  <table className="ac-table">
                    <caption className="ac-srhide">고객사별 현황</caption>
                    <thead>
                      <tr>
                        <th scope="col">고객사</th>
                        <th scope="col">대화</th>
                        <th scope="col">사람 수(대화 단위)</th>
                        <th scope="col">상담사 전환 제안</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(stats.conversation.byTenant ?? []).map((t) => (
                        <tr key={t.tenant ?? ''}>
                          <th scope="row" style={{ fontWeight: 700 }}>{t.label || UNNAMED_TENANT}</th>
                          <td style={{ fontVariantNumeric: 'tabular-nums' }}>{comma(t.turns)}건</td>
                          <td style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--sub)' }}>{comma(t.sessions)}</td>
                          <td style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--sub)' }}>{comma(t.escalated)}건</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollX>
              </section>
            )}

            {/* ── 채널별 현황 (PolyFlow 챗봇 1): 콜봇 통계와 같은 열 구조, 합계 행, 칸 안 막대 ── */}
            {stats && (stats.conversation.channelRows?.length ?? 0) > 0 && (() => {
              const rows = stats.conversation.channelRows ?? [];
              const sum = rows.reduce(
                (a, r) => ({ turns: a.turns + r.turns, sessions: a.sessions + r.sessions, answered: a.answered + r.answered, escalated: a.escalated + r.escalated }),
                { turns: 0, sessions: 0, answered: 0, escalated: 0 },
              );
              const cell = { fontVariantNumeric: 'tabular-nums' as const, textAlign: 'right' as const };
              const rateCell = (part: number, whole: number) => {
                const label = percentLabel(part, whole);
                const w = whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0;
                return (
                  <td style={cell}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, justifyContent: 'flex-end' }}>
                      <span aria-hidden="true" className="ac-chan-bar" style={{ width: 48, height: 4, background: 'var(--line)', borderRadius: 2, display: 'inline-block' }}>
                        <span style={{ display: 'block', width: `${w}%`, height: 4, background: 'var(--sub)', borderRadius: 2 }} />
                      </span>
                      {label ?? MEASURING}
                    </span>
                  </td>
                );
              };
              return (
                <section style={S.sec} className="ac-chan">
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                    <h2 style={S.h2}>채널별 현황</h2>
                    <span style={S.tag}>보관 중인 기록 기준, 대화 많은 채널부터</span>
                  </div>
                  <ScrollX label="채널별 현황">
                    <table className="ac-table">
                      <caption className="ac-srhide">채널별 현황</caption>
                      <thead>
                        <tr>
                          <th scope="col">채널</th>
                          <th scope="col" style={cell}>대화</th>
                          <th scope="col" style={cell}>대화 단위 사람 수</th>
                          <th scope="col" style={cell}>응답</th>
                          <th scope="col" style={cell}>응답률</th>
                          <th scope="col" style={cell}>상담 전환</th>
                          <th scope="col" style={cell}>상담 전환율</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r) => (
                          <tr key={r.channel}>
                            <th scope="row" style={{ fontWeight: 700 }}>{CHANNEL_LABELS[r.channel] || r.channel}</th>
                            <td style={cell}>{comma(r.turns)}건</td>
                            <td style={cell}>{comma(r.sessions)}</td>
                            <td style={cell}>{comma(r.answered)}건</td>
                            {rateCell(r.answered, r.turns)}
                            <td style={cell}>{comma(r.escalated)}건</td>
                            {rateCell(r.escalated, r.turns)}
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <th scope="row">합계</th>
                          <td style={cell}>{comma(sum.turns)}건</td>
                          <td style={cell}>{comma(sum.sessions)}</td>
                          <td style={cell}>{comma(sum.answered)}건</td>
                          {rateCell(sum.answered, sum.turns)}
                          <td style={cell}>{comma(sum.escalated)}건</td>
                          {rateCell(sum.escalated, sum.turns)}
                        </tr>
                      </tfoot>
                    </table>
                  </ScrollX>
                  <p style={{ fontSize: 13, color: 'var(--sub)', marginTop: 8 }}>
                    응답은 등록된 규칙이나 안내 자료로 바로 답한 대화, 상담 전환은 상담사 전환을 제안한 대화입니다.
                  </p>
                </section>
              );
            })()}
            {/* 채널별 현황 끝 */}

            {/* ── 답변 평가(고객이 누른 👍/👎) ── */}
            {stats && (
              <section style={S.sec}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                  <h2 style={S.h2}>답변 평가</h2>
                  <span style={S.tag}>상담창에서 고객이 누른 평가</span>
                </div>
                {stats.feedback && stats.feedback.total > 0 ? (
                  <>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-.02em', fontVariantNumeric: 'tabular-nums' }}>
                        {/* 서버의 `helpfulRate` 는 **이미 정수로 반올림된** 값이라 199/200 이
                            「100%」로 온다 (DS 67-2) — 바로 옆 알약이 「아쉬워요 1건」이라고
                            적고 있는데도 그렇다. 화면은 받은 두 수로 직접 적는다. */}
                        {percentLabel(stats.feedback.up, stats.feedback.total) ?? MEASURING}
                      </span>
                      <span style={{ fontSize: 13, color: 'var(--sub)' }}>도움이 됐다는 응답</span>
                      <span className="ac-pill" style={TONE.ok}>도움됐어요 {comma(stats.feedback.up)}건</span>
                      <span className="ac-pill" style={TONE.warn}>아쉬워요 {comma(stats.feedback.down)}건</span>
                    </div>
                    {stats.feedback.topDown.length > 0 && (
                      <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
                        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                          <h3 style={{ fontSize: 14, fontWeight: 800 }}>보완이 필요한 자료</h3>
                          {/* 다섯 줄이 전부인 것처럼 보이던 자리 (DS 73-3 · DS 31-3) — 몇 가지 중
                              몇 가지인지 말한다. 옛 응답에는 모수가 없으므로 아무 말도 하지 않는다. */}
                          {typeof stats.feedback.downTargets === 'number' && stats.feedback.downTargets > stats.feedback.topDown.length && (
                            <span style={S.tag} role="status">
                              {comma(stats.feedback.downTargets)}가지 중 {comma(stats.feedback.topDown.length)}가지
                            </span>
                          )}
                        </div>
                        <ul className="ac-rows" aria-label="아쉬워요가 많은 자료">
                          {stats.feedback.topDown.map((d) => {
                            /**
                             * **분모를 함께 적는다** (DS 73-3).
                             *
                             * 자료는 많이 쓰일수록 👎도 받는다 — 종전에는 「아쉬워요 1건」만 적어,
                             * 👍 30건·👎 1건인 자료가 👍 0건·👎 1건인 자료와 같은 줄로 보였다.
                             * 바로 위 큰 글씨가 비율인 화면에서 이 줄만 분모가 없었다(DS 67-1).
                             * 옛 응답에는 👍 수가 없다 — 그때는 「0건」이 아니라 **모른다**이므로
                             * 종전처럼 👎 수만 적는다(없는 수를 지어내지 않는다 · §13).
                             */
                            const pill =
                              typeof d.up === 'number' ? (
                                <span className="ac-pill" style={TONE.warn}>
                                  평가 {comma(d.up + d.down)}건 중 아쉬워요 {comma(d.down)}건
                                </span>
                              ) : (
                                <span className="ac-pill" style={TONE.warn}>아쉬워요 {d.down}건</span>
                              );
                            // 열쇠는 서버가 만든 것을 쓴다(DS 43-2) — 라벨을 열쇠로 쓰면 같은 이름을
                            // 공유하는 자료 둘이 한 줄로 합쳐지고, 이름을 고치면 줄이 새로 생긴다.
                            const key = d.key || d.citation;
                            // 데려갈 곳이 없는 **세 가지**는 버튼으로 만들지 않는다: 근거 없이 답한
                            // 답변(고칠 자료가 없다), 지워진 자료(검색해도 0건이다 — 누른 사람을
                            // 빈 목록 앞에 세우지 않는다), 그리고 이름을 되돌리지 못한 복원분
                            // (DS 58-2 — 검색할 이름 자체가 없다).
                            const lost = Boolean(d.citationLost);
                            const dead = d.citation === NO_CITATION_LABEL || lost || d.missing;
                            if (dead) {
                              const gone = Boolean(d.missing) && d.citation !== NO_CITATION_LABEL;
                              /**
                               * 세 줄은 **서로 다른 사실**이라 다르게 적는다 (DS 58-2).
                               *
                               * 종전에는 「근거 없음」 한 줄이 둘을 겸했다 — 복원된 평가(근거는
                               * 있었으나 어느 자료인지 모른다)까지 「등록된 자료 없이 답한
                               * 답변입니다. 위의 「답하지 못한 질문」부터 채워 주세요」로 적어,
                               * 없던 일을 사실로 말하고 운영자를 엉뚱한 일로 보냈다.
                               */
                              return (
                                <li key={key}>
                                  <div className="ac-row" data-static="">
                                    <span className="ac-row-main">
                                      <span className="ac-row-msg" title={d.citation}>
                                        {gone ? clip(d.citation, 90) : lost ? UNKNOWN_KB_LABEL : NO_CITATION_LABEL}
                                      </span>
                                      {/* 데려갈 곳이 없는 줄에서는 **설명이 그 줄의 내용**이다 — 한 줄로 깎아
                                          말줄임하면(`.ac-row-reply` 의 기본값) 375px 에서 다음에 할 일이
                                          잘려 보이지 않는다. 누를 수 없는 줄이라 높이가 늘어도 괜찮다. */}
                                      <span className="ac-row-reply" style={{ whiteSpace: 'normal', overflow: 'visible' }}>
                                        {gone
                                          ? '지금은 없는 자료입니다(지워졌습니다). 같은 질문이 또 오면 새로 등록해 주세요.'
                                          : lost
                                            ? '백업에서 되살린 평가입니다. 근거를 들고 답한 평가이지만 어느 자료였는지는 남아 있지 않습니다. 이 수만으로 고칠 자료를 고르지 마세요.'
                                            : '등록된 자료 없이 답한 답변입니다. 위의 「답하지 못한 질문」부터 채워 주세요.'}
                                      </span>
                                    </span>
                                    <span className="ac-row-side">{pill}</span>
                                  </div>
                                </li>
                              );
                            }
                            return (
                              <li key={key}>
                                <button
                                  type="button"
                                  className="ac-row"
                                  onClick={() => { goTab('kb'); setKbCat(''); setKbQuery(d.citation); }}
                                >
                                  <span className="ac-row-main">
                                    <span className="ac-row-msg" title={d.citation}>{clip(d.citation, 90)}</span>
                                    <span className="ac-row-reply">답변 지식에서 이 자료를 찾습니다</span>
                                  </span>
                                  <span className="ac-row-side">{pill}</span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </>
                ) : (
                  <p style={{ fontSize: 14, color: 'var(--mut)' }}>
                    {MEASURING}: 아직 평가가 없습니다. 상담창의 답변 아래 「도움이 됐나요」를 고객이 누르면 여기에 모입니다.
                  </p>
                )}
                <p style={{ ...S.tag, marginTop: 12 }}>
                  평가에는 대화 내용이 들어 있지 않습니다. 어떤 자료를 근거로 답했는지와 평가값만 기록합니다.
                </p>
              </section>
            )}
            </>
          )}

          {/* ── 최근 대화 ── */}
          <section id="ac-recent" style={S.sec}>
            {/* 글이 길어졌으므로 375px 에서 접힌다 — 고정 너비가 없다(DS 71-3). */}
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
              <h2 style={S.h2}>최근 대화</h2>
              {/* 창 크기를 적던 자리 — 서버가 말한 전체 수로 바꾼다 (DS 71-3). 옛 응답에는 없다. */}
              <span style={S.tag}>
                {turnPage
                  ? turnPage.truncated
                    ? `전체 ${comma(turnPage.total)}건 중 최근 ${comma(turnPage.shown)}건`
                    : `전체 ${comma(turnPage.total)}건`
                  : `최대 ${TURN_PAGE_STEP}건`}
              </span>
            </div>
            {recentTurns.length === 0 && phase.esc !== 'done' ? (
              <LoadState phase={phase.esc} busy="최근 대화를 불러오는 중입니다" fail="최근 대화를 불러오지 못했습니다" onRetry={() => loadEsc()} rows={5} />
            ) : recentTurns.length === 0 ? (
              <div className="ac-empty">
                <EmptyArt kind="chat" />
                <p style={{ fontSize: 14, fontWeight: 700 }}>아직 기록된 대화가 없습니다</p>
                <p style={{ fontSize: 13, color: 'var(--mut)', marginTop: 4 }}>홈페이지의 상담창이나 「응답 테스트」에서 대화하면 여기에 쌓입니다.</p>
                <button type="button" style={{ ...S.btnGhost, marginTop: 12 }} onClick={() => goTab('test')}>응답 테스트 열기</button>
              </div>
            ) : (
              <ul className="ac-rows" aria-label="최근 대화 목록">
                {recentTurns.map((t) => (
                  <li key={t.id}>
                  <button
                    type="button"
                    className="ac-row"
                    aria-haspopup="dialog"
                    onClick={(e) => openDrawer(t.sessionId, e.currentTarget)}
                  >
                    <span className="ac-row-main">
                      <span className="ac-row-msg">{t.message}</span>
                      <span className="ac-row-reply">{t.reply}</span>
                    </span>
                    <span className="ac-row-side">
                      <span style={{ fontSize: 13, color: 'var(--mut)', whiteSpace: 'nowrap' }}>{timeLabel(t.at)}</span>
                      {/* 어느 고객사 손님의 말인가 — 주제·근거보다 먼저 거르는 값이다(DS 36-1). */}
                      <span className="ac-pill">{t.tenantLabel || UNNAMED_TENANT}</span>
                      <span className="ac-pill">{t.intentLabel || UNNAMED_TOPIC}</span>
                      <span className="ac-pill">{sourceView(t.source)}</span>
                      {t.escalate && <span className="ac-pill" style={TONE.warn}>상담사 전환 제안</span>}
                    </span>
                  </button>
                  </li>
                ))}
              </ul>
            )}
            <p style={{ ...S.tag, marginTop: 12 }}>
              대화 기록은 최근 분량만 보관합니다. 오래 보관하려면 위 「자료 관리」의 「대화 기록 다운로드」를 이용해 주세요.
            </p>
          </section>
        </div>
      )}

      {tab === 'kb' && (() => {
        const q = searchNorm(kbQuery);
        // 거르개도 표와 **같은 차례**로 선다 (DS 64-2) — 종전의 맨 `sort()` 는 코드포인트 순이라
        // 영문 대문자가 한글보다 앞에 왔다(바로 밑 표의 「카테고리」 열과 차례가 갈렸다).
        const cats = Array.from(new Set(entries.map((e) => e.category).filter(Boolean))).sort(compareText);
        const shown = entries.filter((e) => {
          if (kbCat && e.category !== kbCat) return false;
          if (!q) return true;
          return searchMatch(q, e.question, e.answer, e.category, e.id, e.keywords.join(' '), e.source || '');
        });
        const kbView = tableView('kb', shown, {
          cat: (e: KBEntryView) => e.category || '',
          q: (e: KBEntryView) => e.question,
        }, `${kbQuery}|${kbCat}`);
        return (
        <>
          <div className="ac-split">
            {/* ── 좌: 검색·필터 + 표 ── */}
            <div style={{ minWidth: 0 }}>
              <section style={{ ...S.card, padding: 0, overflow: 'hidden' }} aria-labelledby="ac-kb-list">
                <div className="ac-toolbar">
                  <h2 id="ac-kb-list" style={{ ...S.h2, marginRight: 'auto' }}>안내 자료 <span style={{ fontSize: 13, color: 'var(--mut)', fontWeight: 600 }}>{shown.length}/{entries.length}건</span></h2>
                  <label htmlFor="ac-kb-q" className="ac-srhide">검색</label>
                  <input
                    id="ac-kb-q"
                    className="ac-search"
                    type="search"
                    placeholder="질문, 답변, 키워드 검색"
                    value={kbQuery}
                    onChange={(e) => setKbQuery(e.target.value)}
                  />
                  <label htmlFor="ac-kb-cat" className="ac-srhide">카테고리</label>
                  <select id="ac-kb-cat" className="ac-select" value={kbCat} onChange={(e) => setKbCat(e.target.value)}>
                    <option value="">모든 카테고리</option>
                    {cats.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                {entries.length === 0 && phase.kb !== 'done' ? (
                  <LoadState phase={phase.kb} busy="안내 자료를 불러오는 중입니다" fail="안내 자료를 불러오지 못했습니다" onRetry={loadKB} rows={5} />
                ) : entries.length === 0 ? (
                  <div className="ac-empty">
                    <EmptyArt kind="kb" />
                    <p style={{ fontSize: 14, fontWeight: 700 }}>등록된 안내 자료가 없습니다</p>
                    <p style={{ fontSize: 13, color: 'var(--mut)', marginTop: 4 }}>오른쪽 폼에서 질문과 답변을 넣거나, 아래에서 문서를 붙여넣어 한 번에 만드세요.</p>
                    <button type="button" style={{ ...S.btnGhost, marginTop: 12 }} onClick={resetAll}>기본 자료 불러오기</button>
                  </div>
                ) : shown.length === 0 ? (
                  <div className="ac-empty">
                    <p style={{ fontSize: 14, fontWeight: 700 }}>검색 결과가 없습니다</p>
                    <p style={{ fontSize: 13, color: 'var(--mut)', marginTop: 4 }}>다른 말로 검색하거나 카테고리 필터를 풀어 보세요.</p>
                    <button type="button" style={{ ...S.btnGhost, marginTop: 12 }} onClick={() => { setKbQuery(''); setKbCat(''); }}>필터 지우기</button>
                  </div>
                ) : (
                  <ScrollX label="안내 자료 목록">
                    <table className="ac-table">
                      <caption className="ac-srhide">안내 자료 목록</caption>
                      <thead>
                        <tr>
                          <SortTh label="카테고리" col="cat" width={96} sort={tableSort.kb} onSort={toggleSort('kb')} />
                          <SortTh label="질문과 답변" col="q" sort={tableSort.kb} onSort={toggleSort('kb')} />
                          <th scope="col" style={{ width: 160 }} className="ac-col-wide">키워드</th>
                          <th scope="col" style={{ width: 116 }}><span className="ac-srhide">작업</span></th>
                        </tr>
                      </thead>
                      <tbody>
                        {kbView.rows.map((e) => (
                          <tr key={e.id} data-editing={editingId === e.id ? 'true' : undefined}>
                            <td><span className="ac-pill">{e.category || '미분류'}</span></td>
                            <td style={{ minWidth: 220 }}>
                              <div style={{ fontWeight: 700, color: 'var(--ink)' }}>{e.question}</div>
                              <div className="ac-clamp" style={{ fontSize: 13, color: 'var(--sub)', marginTop: 4 }}>{e.answer}</div>
                              {e.source && <div style={{ fontSize: 13, color: 'var(--mut)', marginTop: 4 }}>출처: {e.source}</div>}
                            </td>
                            <td className="ac-col-wide" style={{ fontSize: 13, color: 'var(--sub)' }}>{e.keywords.join(', ')}</td>
                            <td>
                              <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                                <button type="button" className="ac-linkbtn" onClick={() => editKB(e)} aria-label={`수정: ${e.question}`}>수정</button>
                                <button type="button" className="ac-linkbtn" data-tone="danger" onClick={() => removeKB(e.id)} aria-label={`삭제: ${e.question}`}>삭제</button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </ScrollX>
                )}
                <Pager info={kbView} label="안내 자료" onPage={kbView.onPage} />
              </section>

          <section style={S.card} aria-labelledby="ac-kb-import">
            <h2 id="ac-kb-import" style={{ ...S.h2, marginBottom: 6 }}>문서로 안내 자료 만들기</h2>
            <p style={{ fontSize: 13, color: 'var(--mut)', marginBottom: 8 }}>
              안내문, 약관, 매뉴얼을 붙여넣으면 제목과 문단 단위로 잘라 질문과 답변 후보를 만듭니다. 미리보기로 확인한 뒤 등록하세요.
            </p>
            {/* 무엇을 읽는지 적는다 (DS 79-1·79-2·79-3) — 종전에는 제목만 읽는다고 적어 두고
                글머리표·표·강조 표시를 고객 말풍선에 글자로 내보냈다. */}
            <ul className="ac-notes">
              <li>목록(<code>-</code>, <code>•</code>)과 표(<code>|</code> 또는 탭)는 고객이 읽을 줄로 바꾸고, 강조, 링크 표시는 떼어 냅니다.</li>
              <li>등록한 항목으로 답하면 <strong>출처(근거)</strong>가 함께 보입니다.</li>
              <li>키워드는 자동으로 뽑은 값이므로 등록한 뒤 다듬어 주세요.</li>
            </ul>
            <div className="ac-grid3">
              <div className="ac-field">
                <label htmlFor="kb-imp-title">문서명 <span aria-hidden="true" style={{ color: 'var(--danger)' }}>*</span> <span style={{ color: 'var(--mut)', fontWeight: 500 }}>(답변에 출처로 표시)</span></label>
                <input
                  id="kb-imp-title"
                  style={{ ...S.input, ...(impErr.title ? { borderColor: 'var(--danger)' } : {}) }}
                  placeholder="예: 2026 이용안내"
                  value={imp.title}
                  maxLength={120}
                  aria-required="true"
                  aria-invalid={impErr.title ? 'true' : undefined}
                  aria-describedby={impErr.title ? 'kb-imp-title-err' : undefined}
                  onChange={(e) => { setImp({ ...imp, title: e.target.value }); clearImpErr('title'); }}
                />
                {impErr.title && <p id="kb-imp-title-err" className="ac-err">{impErr.title}</p>}
              </div>
              <div className="ac-field">
                <label htmlFor="kb-imp-cat">카테고리</label>
                <input id="kb-imp-cat" style={S.input} placeholder="예: 문서" value={imp.category} maxLength={40} onChange={(e) => setImp({ ...imp, category: e.target.value })} />
              </div>
              <div className="ac-field">
                <label htmlFor="kb-imp-chunk">한 항목 길이 <span style={{ color: 'var(--mut)', fontWeight: 500 }}>({MIN_CHUNK_CHARS}~{MAX_CHUNK_CHARS}자)</span></label>
                <input
                  id="kb-imp-chunk"
                  type="number"
                  inputMode="numeric"
                  min={MIN_CHUNK_CHARS}
                  max={MAX_CHUNK_CHARS}
                  style={{ ...S.input, ...(impErr.maxChars ? { borderColor: 'var(--danger)' } : {}) }}
                  value={imp.maxChars}
                  aria-invalid={impErr.maxChars ? 'true' : undefined}
                  aria-describedby={impErr.maxChars ? 'kb-imp-chunk-err' : undefined}
                  onChange={(e) => { setImp({ ...imp, maxChars: e.target.value }); clearImpErr('maxChars'); }}
                />
                {impErr.maxChars && <p id="kb-imp-chunk-err" className="ac-err">{impErr.maxChars}</p>}
              </div>
            </div>
            <KbSourcePicker
              token={authHeaders() as Record<string, string>}
              filled={!blank(imp.text)}
              onFill={(title, text) => { setImp((v) => ({ ...v, text, title: blank(v.title) ? title : v.title })); clearImpErr('text'); clearImpErr('title'); }}
            />
            <div className="ac-field">
              <label htmlFor="kb-imp-text">문서 본문 <span aria-hidden="true" style={{ color: 'var(--danger)' }}>*</span></label>
              <textarea
                id="kb-imp-text"
                style={{ ...S.input, minHeight: 150, fontFamily: 'inherit', ...(impErr.text ? { borderColor: 'var(--danger)' } : {}) }}
                placeholder={'문서 본문을 붙여넣으세요.\n# 제목, ## 소제목, "1. 항목", "제1조" 형식을 구분 기준으로 인식합니다.\n글머리표, 표는 고객이 읽을 줄로 바뀝니다.'}
                value={imp.text}
                aria-required="true"
                aria-invalid={impErr.text ? 'true' : undefined}
                aria-describedby={`kb-imp-count${impErr.text ? ' kb-imp-text-err' : ''}`}
                onChange={(e) => { setImp({ ...imp, text: e.target.value }); clearImpErr('text'); }}
              />
              {impErr.text && <p id="kb-imp-text-err" className="ac-err">{impErr.text}</p>}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <button id="kb-imp-preview" type="button" {...busyBtn(impBusy === 'preview', impBusy !== '')} onClick={() => runImport(false)}>
                {impBusy === 'preview' ? '미리보기 만드는 중…' : impChanged ? '다시 미리보기' : '미리보기'}
              </button>
              {/* 보지 않은 것을 등록하지 않는다 — 칸이 바뀌면 등록은 막히고 사유를 글로 남긴다(DS 44-2). */}
              <button type="button" {...busyBtn(impBusy === 'commit', impBusy !== '' || !candidates || impChanged, S.btn)} onClick={() => runImport(true)}>
                {impBusy === 'commit' ? '등록하는 중…' : '등록'}
              </button>
              {candidates && (
                <button type="button" style={S.btnGhost} onClick={() => { setCandidates(null); setImpSeen(''); setImpOverlap(null); setImpDropped([]); setImpRejected([]); }}>미리보기 지우기</button>
              )}
              {!candidates && impBusy === '' && (
                <span style={S.tag}>먼저 「미리보기」로 잘린 결과를 확인하세요.</span>
              )}
              {impChanged && impBusy === '' && (
                <p className="ac-err" role="status" style={{ margin: 0, flexBasis: '100%' }}>
                  미리보기를 만든 뒤 입력이 바뀌었습니다. 아래 후보는 지난 내용이므로 「다시 미리보기」로 확인한 뒤 등록할 수 있습니다.
                </p>
              )}
              {/* 본문 길이는 서버 한계(MAX_DOC_CHARS)와 같은 값·같은 기준(docLen)으로 미리 알린다 — 보낸 뒤 거절당하지 않게. */}
              <span
                id="kb-imp-count"
                style={{ ...S.tag, marginLeft: 'auto', ...(docLen(imp.text) > MAX_DOC_CHARS ? { color: 'var(--danger)', fontWeight: 700 } : {}) }}
              >
                {comma(docLen(imp.text))} / {comma(MAX_DOC_CHARS)}자
              </span>
            </div>
            {/* 등록하면 답변 지식에서 무엇이 바뀌는가 — 미리보기에도, 등록한 뒤에도 같은 자리에서 말한다(DS 44-1). */}
            {impOverlap && (impOverlap.overwrite.length > 0 || impOverlap.stale.length > 0) && (
              <div role="status" style={{ marginTop: 12, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
                {impOverlap.overwrite.length > 0 && (
                  <p className="ac-rulehint" style={{ marginTop: 0 }}>
                    같은 문서명으로 등록된 <strong>{impOverlap.overwrite.length}건</strong>의 내용이 이번 문서로 바뀝니다(수정판 반영).
                  </p>
                )}
                {impOverlap.otherTitles.length > 0 && (
                  <p className="ac-err">
                    이 자리에는 다른 문서(「{impOverlap.otherTitles.join('」, 「')}」)의 자료가 들어 있습니다. 문서명이 달라도 띄어쓰기, 문장부호를 뺀 이름이 같으면 같은 자리를 씁니다. 등록하면 그 자료를 덮어씁니다.
                  </p>
                )}
                {impOverlap.stale.length > 0 && (
                  <>
                    <p className="ac-err">
                      지난 등록분 {impOverlap.stale.length}건은 이번 문서에 없습니다. 등록해도 지워지지 않고 남아, 챗봇이 지난 판과 새 판을 함께 근거로 씁니다.
                    </p>
                    <ul className="ac-rulehint" style={{ margin: '4px 0 8px 16px' }}>
                      {impOverlap.stale.slice(0, 5).map((s) => (
                        <li key={s.id}>{s.question}{s.source ? `, 출처 ${s.source}` : ''}</li>
                      ))}
                      {impOverlap.stale.length > 5 && <li>외 {impOverlap.stale.length - 5}건</li>}
                    </ul>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <button type="button" {...busyBtn(staleBusy, staleBusy)} onClick={() => removeStaleDoc(impOverlap.stale)}>
                        {staleBusy ? '지우는 중…' : `지난 등록분 ${impOverlap.stale.length}건 지우기`}
                      </button>
                      <span style={S.tag}>다른 곳에서 쓰는 항목이면 그대로 두고 목록에서 하나씩 고쳐도 됩니다.</span>
                    </div>
                  </>
                )}
              </div>
            )}
            {/* 검색어가 없어 **등록되지 않는 조각**을 적는다 (DS 58-3).
                종전에는 「후보 N개」만 있었고, 빠진 대목은 목록 번호(`#n`)의 구멍이 유일한
                단서였다 — 올린 문서가 통째로 들어간 줄 알고 넘어가던 자리다. 등록한 뒤에도
                남긴다(그때가 고칠 때다 · DS 44-1 의 「남는 조각」과 같은 자리·같은 모양). */}
            {impDropped.length > 0 && (
              <div role="status" style={{ marginTop: 12, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
                <p className="ac-err">
                  검색어를 찾지 못해 <strong>{impDropped.length}조각</strong>은 등록되지 않습니다. 그 대목을 물어 오면 챗봇은 기본 안내로 답합니다. 두 글자 이상인 낱말이 하나는 있어야 합니다(숫자, 기호, 한 글자만 있는 표가 여기 걸립니다).
                </p>
                <ul className="ac-rulehint" style={{ margin: '4px 0 0 16px' }}>
                  {impDropped.slice(0, 5).map((d) => (
                    <li key={d.index}>
                      #{d.index}, {d.heading || '제목 없음(문서 맨 앞)'}, {comma(d.chars)}자
                      {d.head ? `, 「${d.head}」` : ''}
                    </li>
                  ))}
                  {impDropped.length > 5 && <li>외 {impDropped.length - 5}조각</li>}
                </ul>
                <p className="ac-rulehint" style={{ marginTop: 6 }}>
                  그 대목이 필요하면 제목이나 본문에 찾을 말을 한 낱말 적어 다시 올리거나, 오른쪽 「새 자료 추가」로 직접 넣어 주세요.
                </p>
              </div>
            )}
            {/* 지식 묶음에서 등록하지 않는 문서와 까닭 (B6) — 형식 오류, 같은 번호, 유효일 지남, 개인정보 포함. */}
            {impRejected.length > 0 && (
              <div role="status" style={{ marginTop: 12, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
                <p className="ac-err">
                  지식 묶음의 문서 <strong>{impRejected.length}건</strong>은 등록하지 않습니다.
                </p>
                <ul className="ac-rulehint" style={{ margin: '4px 0 0 16px' }}>
                  {impRejected.slice(0, 10).map((r, i) => (
                    <li key={`${r.id}-${i}`}>
                      {r.title || '제목 없음'}{r.id ? ` (${r.id})` : ''}, {r.label}
                    </li>
                  ))}
                  {impRejected.length > 10 && <li>외 {impRejected.length - 10}건</li>}
                </ul>
                <p className="ac-rulehint" style={{ marginTop: 6 }}>
                  지식 검색에서 그 문서를 고치거나 유효일을 늘린 뒤 다시 내보내 주세요. 나머지 문서는 그대로 등록할 수 있습니다.
                </p>
              </div>
            )}
            {/* 지난 미리보기는 흐리게 하지 않는다(대비가 떨어진다) — 머리말의 **글자**로 말한다. */}
            {candidates && (
              <div style={{ marginTop: 12, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
                <div style={{ ...S.tag, marginBottom: 6 }}>
                  {impChanged ? '지난 미리보기' : '후보'} {candidates.length}개
                  {/* 번호에 구멍이 났으면 **왜 났는지**가 같은 줄에 있어야 한다 (DS 58-3). */}
                  {impDropped.length > 0 && `, 빠진 번호 ${impDropped.length}개는 위에 적은 조각입니다`}
                </div>
                {candidates.map((c) => (
                  <div key={c.id} style={{ border: '1px solid var(--line)', borderRadius: 'var(--r-sm)', padding: 8, marginBottom: 8 }}>
                    <div style={S.tag}>#{c.chunkIndex}, {c.id}, 출처: {c.source}</div>
                    <strong style={{ fontSize: 14 }}>{c.question}</strong>
                    <p style={{ fontSize: 13, color: 'var(--sub)', margin: '4px 0', whiteSpace: 'pre-wrap' }}>{c.answer}</p>
                    <div style={S.tag}>키워드: {c.keywords.join(', ')}</div>
                  </div>
                ))}
              </div>
            )}
          </section>
            </div>

            {/* ── 우: 편집 폼(스티키) ── */}
            <div ref={kbFormRef} style={{ minWidth: 0 }}>
              <section className="ac-sticky" style={S.card} aria-labelledby="ac-kb-form">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                  <h2 id="ac-kb-form" style={{ ...S.h2, marginRight: 'auto' }}>{editingId ? '자료 수정' : '새 자료 추가'}</h2>
                  {editingId && <span className="ac-pill">{editingId}</span>}
                </div>
                <div className="ac-field">
                  <label htmlFor="kb-category">카테고리</label>
                  {/* 짧은 칸은 애초에 넘기지 않게 막는다 — 문서 등록의 같은 칸과 같은 수·같은 방식(DS 74-1). */}
                  <input id="kb-category" style={S.input} placeholder="예: 요금" value={form.category} maxLength={KB_CATEGORY_LEN} onChange={(e) => setForm({ ...form, category: e.target.value })} />
                </div>
                <div className="ac-field">
                  <label htmlFor="kb-question">대표 질문 <span aria-hidden="true" style={{ color: 'var(--danger)' }}>*</span></label>
                  <input
                    id="kb-question"
                    style={{ ...S.input, ...(kbErr.question ? { borderColor: 'var(--danger)' } : {}) }}
                    placeholder="고객이 묻는 말 그대로"
                    value={form.question}
                    aria-required="true"
                    aria-invalid={kbErr.question ? 'true' : undefined}
                    aria-describedby={kbErr.question ? 'kb-question-err' : undefined}
                    onChange={(e) => { setForm({ ...form, question: e.target.value }); if (kbErr.question) setKbErr({ ...kbErr, question: undefined }); }}
                  />
                  {kbErr.question && <p id="kb-question-err" className="ac-err">{kbErr.question}</p>}
                </div>
                <div className="ac-field">
                  <label htmlFor="kb-keywords">
                    키워드 <span style={{ color: 'var(--mut)', fontWeight: 500 }}>(쉼표로 구분)</span>
                    {!editingId && <span aria-hidden="true" style={{ color: 'var(--danger)' }}> *</span>}
                  </label>
                  <input
                    id="kb-keywords"
                    style={{ ...S.input, ...(kbErr.keywords ? { borderColor: 'var(--danger)' } : {}) }}
                    placeholder="예: 요금, 가격, 얼마"
                    value={form.keywords}
                    aria-required={!editingId ? 'true' : undefined}
                    aria-invalid={kbErr.keywords ? 'true' : undefined}
                    aria-describedby={kbErr.keywords ? 'kb-keywords-err' : undefined}
                    onChange={(e) => { setForm({ ...form, keywords: e.target.value }); if (kbErr.keywords) setKbErr({ ...kbErr, keywords: undefined }); }}
                  />
                  {kbErr.keywords && <p id="kb-keywords-err" className="ac-err">{kbErr.keywords}</p>}
                </div>
                <div className="ac-field">
                  {/* 글자 수가 라벨 옆에 선다 — 375px 에서는 아래로 흐른다(고정 너비 없음 · DS 71-3). */}
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                    <label htmlFor="kb-answer">답변 <span aria-hidden="true" style={{ color: 'var(--danger)' }}>*</span></label>
                    {/* 상한을 **적는 동안** 알린다 (DS 74-1) — 서버와 같은 자로 세고(`fieldLen`),
                        끊는 자도 한 곳이다(`comma` · DS 60-3). 문서 본문 칸과 같은 모양이다. */}
                    <span
                      id="kb-answer-count"
                      style={{ ...S.tag, marginLeft: 'auto', ...(fieldLen(form.answer) > KB_ANSWER_LEN ? { color: 'var(--danger)', fontWeight: 700 } : {}) }}
                    >
                      {comma(fieldLen(form.answer))} / {comma(KB_ANSWER_LEN)}자
                    </span>
                  </div>
                  <textarea
                    id="kb-answer"
                    style={{ ...S.input, minHeight: 110, ...(kbErr.answer ? { borderColor: 'var(--danger)' } : {}) }}
                    placeholder="고객에게 그대로 나가는 문장입니다."
                    value={form.answer}
                    aria-required="true"
                    aria-invalid={kbErr.answer ? 'true' : undefined}
                    aria-describedby={`${kbErr.answer ? 'kb-answer-err ' : ''}kb-answer-count`}
                    onChange={(e) => { setForm({ ...form, answer: e.target.value }); if (kbErr.answer) setKbErr({ ...kbErr, answer: undefined }); }}
                  />
                  {kbErr.answer && <p id="kb-answer-err" className="ac-err">{kbErr.answer}</p>}
                </div>
                {!editingId && (
                  <details style={{ marginBottom: 8 }}>
                    <summary style={{ fontSize: 13, color: 'var(--mut)', cursor: 'pointer' }}>고급: 식별자 직접 지정</summary>
                    <div className="ac-field" style={{ marginTop: 8 }}>
                      <label htmlFor="kb-id">식별자 <span style={{ color: 'var(--mut)', fontWeight: 500 }}>(비우면 자동 생성)</span></label>
                      <input id="kb-id" style={S.input} value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} />
                    </div>
                  </details>
                )}
                {/* 그 사이 다른 화면에서 바뀐 자료 — 적던 글은 그대로 두고 길만 준다 (DS 46-1). */}
                {kbConflict && (
                  <ConflictNote
                    notice={kbConflict}
                    {...(kbConflict.current ? { nowLabel: `${kbConflict.current.question} / ${clip(kbConflict.current.answer, 40)}` } : {})}
                    onReload={reloadKbConflict}
                    onOverwrite={overwriteKbConflict}
                    onRecreate={recreateKbConflict}
                  />
                )}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                  <button type="button" {...busyBtn(kbBusy, kbBusy, S.btn)} onClick={submitKB}>
                    {kbBusy ? '저장 중…' : editingId ? '수정 저장' : '추가'}
                  </button>
                  {editingId && (
                    <button
                      type="button"
                      style={S.btnGhost}
                      onClick={() => {
                        setEditingId(null);
                        setEditingRev(null);
                        setKbConflict(null);
                        loadKbForm(EMPTY_FORM);
                        setKbErr({});
                      }}
                    >
                      취소
                    </button>
                  )}
                </div>
                <p style={{ ...S.tag, marginTop: 12 }}>저장하면 바로 상담창 답변에 반영되고, 답변 아래에 출처로 표시됩니다.</p>
                <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
                  <button type="button" className="ac-linkbtn" onClick={resetAll}>기본 자료로 초기화</button>
                </div>
              </section>
            </div>
          </div>
        </>
        );
      })()}

      {tab === 'kb' && <StartersPanel call={testcasesCall} tenantIds={tenantList.map((t) => t.id)} onDirty={onPanelDirty} confirmDiscard={confirmDiscard} />}

      {tab === 'rules' && (
        <section className="ac-order" aria-labelledby="ac-order-h">
          <h2 id="ac-order-h">답을 찾는 순서</h2>
          <ol>
            <li><b>기본 규칙</b><span>인사, 요금, 상담사 전환</span></li>
            <li><b>내가 만든 규칙</b><span>이 화면에서 추가</span></li>
            <li><b>안내 자료</b><span>「답변 지식」에 등록</span></li>
            <li><b>못 찾으면</b><span>기본 안내, 상담사 전환</span></li>
          </ol>
          <p>올린 문서에 답이 있으면 상담사 전환을 뺀 기본 규칙보다 문서로 먼저 답합니다.</p>
        </section>
      )}
      {tab === 'rules' && (() => {
        const q = searchNorm(ruleQuery);
        const shownCustom = customRules.filter((r) => !q || searchMatch(q, r.label, r.keywords.join(' '), r.reply));
        const shownBuiltin = rules.filter((r) => !q || searchMatch(q, r.label, ruleExamples(r).join(' '), r.effectiveReply));
        const formKeywords = splitKeywords(crForm.keywords);
        const probeHits = probeKeywords(ruleProbe, formKeywords);
        const onEdit = async (r: CustomRuleView) => {
          // 빌더에 적던 규칙을 말없이 갈아 끼우지 않는다(DS 27-2).
          if (!(await confirmDiscard(formDirty(crForm, formBase.current.rule), '새 규칙'))) return;
          setCrEditing(r.intent);
          // 무엇을 보고 고치기 시작했는지 함께 들고 간다 (DS 46-1).
          setCrEditingRev(r.rev ?? null);
          setCrConflict(null);
          loadRuleForm({ label: r.label, keywords: r.keywords.join(', '), reply: r.reply, escalate: r.escalate });
          setCrErr({});
          ruleFormRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
        };
        return (
        <div className="ac-split">
          {/* ── 좌: 규칙 카드 목록(조건 → 응답) ── */}
          <div style={{ minWidth: 0 }}>
            <section style={{ ...S.card, padding: 0, overflow: 'hidden' }} aria-labelledby="ac-rule-custom">
              <div className="ac-toolbar">
                <h2 id="ac-rule-custom" style={{ ...S.h2, marginRight: 'auto' }}>내가 만든 규칙 <span style={{ fontSize: 13, color: 'var(--mut)', fontWeight: 600 }}>{shownCustom.length}/{customRules.length}건</span></h2>
                <label htmlFor="ac-rule-q" className="ac-srhide">규칙 검색</label>
                <input id="ac-rule-q" className="ac-search" type="search" placeholder="이름, 표현, 답변 검색" value={ruleQuery} onChange={(e) => setRuleQuery(e.target.value)} />
              </div>
              <p style={{ ...S.tag, padding: '8px 16px 0' }}>고객 말에 아래 표현이 들어 있으면 정해진 답을 보냅니다.</p>
              {customRules.length === 0 ? (
                <div className="ac-empty">
                  <svg width="72" height="56" viewBox="0 0 72 56" aria-hidden="true" fill="none" stroke="var(--line-2)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="4" y="10" width="26" height="18" rx="6" />
                    <path d="M30 19h10m0 0-4-4m4 4-4 4" stroke="var(--brand)" />
                    <rect x="42" y="10" width="26" height="18" rx="6" />
                    <path d="M12 18h10M50 18h10" />
                    <rect x="20" y="36" width="32" height="14" rx="6" strokeDasharray="3 3" />
                  </svg>
                  <p style={{ fontSize: 14, fontWeight: 700, marginTop: 8 }}>아직 만든 규칙이 없습니다</p>
                  <p style={{ fontSize: 13, color: 'var(--sub)', marginTop: 4 }}>오른쪽에서 고객이 쓰는 표현과 그에 맞는 답변을 정하면 바로 상담창에 적용됩니다.</p>
                </div>
              ) : shownCustom.length === 0 ? (
                <div className="ac-empty">
                  <p style={{ fontSize: 14, fontWeight: 700 }}>검색 결과가 없습니다</p>
                  <button type="button" className="ac-linkbtn" onClick={() => setRuleQuery('')}>검색 지우기</button>
                </div>
              ) : (
                <ul className="ac-rulelist">
                  {shownCustom.map((r) => (
                    <li key={r.intent} className="ac-rulecard" data-editing={crEditing === r.intent ? 'true' : undefined} data-off={r.enabled ? undefined : 'true'}>
                      <div className="ac-rulehead">
                        <strong className="ac-rulename">{r.label}</strong>
                        {r.escalate && <span className="ac-pill" style={TONE.warn}>상담사 전환</span>}
                        {r.shadowedBy && <span className="ac-pill" style={TONE.danger}>가려짐</span>}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={r.enabled}
                          aria-label={`${r.label} 규칙 ${r.enabled ? '사용 중' : '사용 안 함'}`}
                          className="ac-switch"
                          onClick={() => toggleCustomRule(r)}
                        >
                          <span className="ac-switch-knob" aria-hidden="true" />
                        </button>
                      </div>
                      {/* 저장은 됐지만 **쓰이지 않는** 규칙 — 그 사실과 다음에 할 일을 함께 적는다(DS 44-3). */}
                      {r.shadowedBy && (
                        <p className="ac-err" style={{ margin: '0 0 6px' }}>
                          「{r.shadowedBy.keyword}」{particle(r.shadowedBy.keyword, '은', '는')}{r.shadowedBy.kind === 'builtin' ? ' 기본 규칙' : ' 먼저 만든 규칙'} 「{r.shadowedBy.label}」{particle(r.shadowedBy.label, '이', '가')} 먼저 답합니다. 이 규칙은 상담창에서 쓰이지 않습니다.{' '}
                          {r.shadowedBy.kind === 'builtin' ? (
                            <button type="button" className="ac-linkbtn" onClick={() => goToBuiltinRule(r.shadowedBy!.intent)}>
                              「{r.shadowedBy.label}」 기본 규칙 열기
                            </button>
                          ) : (
                            '그 규칙의 표현을 좁히거나 이 규칙의 표현을 바꿔 주세요.'
                          )}
                        </p>
                      )}
                      <div className="ac-ruleflow">
                        <div className="ac-rulecond">
                          <span className="ac-rulekey">고객이 이렇게 말하면</span>
                          <div className="ac-chips">
                            {r.keywords.map((k) => <span key={k} className="ac-chip">{k}</span>)}
                          </div>
                        </div>
                        <span className="ac-rulearrow" aria-hidden="true">→</span>
                        <div className="ac-rulereply">
                          <span className="ac-rulekey">이렇게 답합니다</span>
                          <p className="ac-clamp">{r.reply}</p>
                        </div>
                      </div>
                      <div className="ac-ruleactions">
                        <button type="button" className="ac-linkbtn" onClick={() => onEdit(r)}>수정</button>
                        <button type="button" className="ac-linkbtn" data-tone="danger" onClick={() => removeCustomRule(r.intent)}>삭제</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section style={{ ...S.card, padding: 0, overflow: 'hidden' }} aria-labelledby="ac-rule-builtin">
              <div className="ac-toolbar">
                <h2 id="ac-rule-builtin" style={{ ...S.h2, marginRight: 'auto' }}>기본 규칙 <span style={{ fontSize: 13, color: 'var(--mut)', fontWeight: 600 }}>{shownBuiltin.length}/{rules.length}건</span></h2>
              </div>
              <p style={{ ...S.tag, padding: '8px 16px 0' }}>인사, 요금, 상담사 전환처럼 어느 상담에나 필요한 규칙입니다. 켜고 끄거나 답변 문구만 바꿀 수 있고, 조건은 바꿀 수 없습니다.</p>
              {rules.length === 0 ? (
                <LoadState phase={phase.rules === 'done' ? 'error' : phase.rules} busy="규칙을 불러오는 중입니다" fail="규칙을 불러오지 못했습니다" onRetry={loadRules} rows={4} />
              ) : shownBuiltin.length === 0 ? (
                <div className="ac-empty">
                  <p style={{ fontSize: 14, fontWeight: 700 }}>검색 결과가 없습니다</p>
                  <button type="button" className="ac-linkbtn" onClick={() => setRuleQuery('')}>검색 지우기</button>
                </div>
              ) : (
                <ul className="ac-rulelist">
                  {shownBuiltin.map((r) => {
                    const ex = ruleExamples(r);
                    return (
                      <li key={r.intent} className="ac-rulecard" data-off={r.enabled ? undefined : 'true'}>
                        <div className="ac-rulehead">
                          <strong className="ac-rulename">{r.label}</strong>
                          {r.escalate && <span className="ac-pill" style={TONE.warn}>상담사 전환</span>}
                          {r.replyOverride && <span className="ac-pill">답변 수정됨</span>}
                          <button
                            type="button"
                            role="switch"
                            aria-checked={r.enabled}
                            aria-label={`${r.label} 규칙 ${r.enabled ? '사용 중' : '사용 안 함'}`}
                            className="ac-switch"
                            onClick={() => patchRule(r.intent, { enabled: !r.enabled })}
                          >
                            <span className="ac-switch-knob" aria-hidden="true" />
                          </button>
                        </div>
                        <div className="ac-ruleflow">
                          <div className="ac-rulecond">
                            <span className="ac-rulekey">예를 들어</span>
                            <div className="ac-chips">
                              {ex.map((k) => <span key={k} className="ac-chip">{k}</span>)}
                              {ex.length === RULE_EXAMPLE_CAP && <span className="ac-chip" style={{ color: 'var(--mut)' }}>…</span>}
                            </div>
                          </div>
                          <span className="ac-rulearrow" aria-hidden="true">→</span>
                          <div className="ac-rulereply">
                            <label htmlFor={`ac-rule-reply-${r.intent}`} className="ac-rulekey">이렇게 답합니다</label>
                            <textarea
                              id={`ac-rule-reply-${r.intent}`}
                              className="ac-rulereply-input"
                              defaultValue={r.effectiveReply}
                              rows={3}
                              /* 서버와 같은 상한 — 넘겨 적고 칸을 벗어난 뒤 토스트로 거절당하지 않게
                                 브라우저가 먼저 막는다(DS 29-1). */
                              maxLength={MAX_RULE_REPLY_LEN}
                              onBlur={(ev) => {
                                const v = ev.target.value.trim();
                                if (v !== r.effectiveReply) patchRule(r.intent, { reply: v === r.defaultReply ? null : v });
                              }}
                            />
                            <span className="ac-rulehint">입력칸을 벗어나면 저장됩니다.</span>
                          </div>
                        </div>
                        {r.replyOverride && (
                          <div className="ac-ruleactions">
                            <button type="button" className="ac-linkbtn" onClick={() => patchRule(r.intent, { reply: null })}>기본 답변으로 되돌리기</button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {/* ── 우: 규칙 만들기(조건 → 응답) + 미리보기 ── */}
          <div ref={ruleFormRef} style={{ minWidth: 0 }}>
            <section className="ac-sticky" style={S.card} aria-labelledby="ac-rule-form">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <h2 id="ac-rule-form" style={{ ...S.h2, marginRight: 'auto' }}>{crEditing ? '규칙 수정' : '새 규칙 만들기'}</h2>
                {crEditing && <span className="ac-pill">수정 중</span>}
              </div>

              <div className="ac-field">
                <label htmlFor="cr-label">규칙 이름 <span aria-hidden="true" style={{ color: 'var(--danger)' }}>*</span></label>
                <input
                  id="cr-label"
                  style={{ ...S.input, ...(crErr.label ? { borderColor: 'var(--danger)' } : {}) }}
                  placeholder="예: 배송 문의"
                  value={crForm.label}
                  aria-required="true"
                  aria-invalid={crErr.label ? 'true' : undefined}
                  aria-describedby={crErr.label ? 'cr-label-err' : undefined}
                  onChange={(e) => { setCrForm({ ...crForm, label: e.target.value }); if (crErr.label) setCrErr({ ...crErr, label: undefined }); }}
                />
                {crErr.label && <p id="cr-label-err" className="ac-err">{crErr.label}</p>}
              </div>

              <div className="ac-step">
                <span className="ac-stepno" aria-hidden="true">1</span>
                <div className="ac-field" style={{ flex: 1, marginBottom: 0 }}>
                  <label htmlFor="cr-keywords">고객이 이렇게 말하면 <span aria-hidden="true" style={{ color: 'var(--danger)' }}>*</span> <span style={{ color: 'var(--mut)', fontWeight: 500 }}>(쉼표로 구분)</span></label>
                  <input
                    id="cr-keywords"
                    style={{ ...S.input, ...(crErr.keywords ? { borderColor: 'var(--danger)' } : {}) }}
                    placeholder="예: 배송, 택배, 언제 와"
                    value={crForm.keywords}
                    aria-required="true"
                    aria-invalid={crErr.keywords ? 'true' : undefined}
                    aria-describedby={crErr.keywords ? 'cr-keywords-err' : 'cr-keywords-help'}
                    onChange={(e) => { setCrForm({ ...crForm, keywords: e.target.value }); if (crErr.keywords) setCrErr({ ...crErr, keywords: undefined }); }}
                  />
                  {crErr.keywords ? (
                    <p id="cr-keywords-err" className="ac-err">{crErr.keywords}</p>
                  ) : (
                    <p id="cr-keywords-help" className="ac-rulehint">한 표현만 들어 있어도 규칙이 적용됩니다.</p>
                  )}
                  {formKeywords.length > 0 && (
                    <div role="group" className="ac-chips" style={{ marginTop: 6 }} aria-label="입력한 표현">
                      {formKeywords.map((k) => <span key={k} className="ac-chip" data-hit={probeHits.includes(k) ? 'true' : undefined}>{k}</span>)}
                    </div>
                  )}
                </div>
              </div>

              <div className="ac-step">
                <span className="ac-stepno" aria-hidden="true">2</span>
                <div className="ac-field" style={{ flex: 1, marginBottom: 0 }}>
                  <label htmlFor="cr-reply">이렇게 답합니다 <span aria-hidden="true" style={{ color: 'var(--danger)' }}>*</span></label>
                  <textarea
                    id="cr-reply"
                    style={{ ...S.input, minHeight: 90, ...(crErr.reply ? { borderColor: 'var(--danger)' } : {}) }}
                    placeholder="고객에게 그대로 나가는 문장입니다."
                    value={crForm.reply}
                    aria-required="true"
                    aria-invalid={crErr.reply ? 'true' : undefined}
                    aria-describedby={crErr.reply ? 'cr-reply-err' : undefined}
                    onChange={(e) => { setCrForm({ ...crForm, reply: e.target.value }); if (crErr.reply) setCrErr({ ...crErr, reply: undefined }); }}
                  />
                  {crErr.reply && <p id="cr-reply-err" className="ac-err">{crErr.reply}</p>}
                  <label className="ac-check">
                    <input type="checkbox" checked={crForm.escalate} onChange={(e) => setCrForm({ ...crForm, escalate: e.target.checked })} />
                    <span>답변 뒤에 상담사 접수를 안내합니다<span className="ac-rulehint" style={{ display: 'block' }}>접수번호를 발급하고 연락처를 받습니다.</span></span>
                  </label>
                </div>
              </div>

              {/* 미리보기: 시험 문장 → 규칙 적용 여부 + 고객에게 보일 말풍선 */}
              <div role="group" className="ac-rulepreview" aria-labelledby="ac-rule-pv">
                <div className="ac-field" style={{ marginBottom: 8 }}>
                  <label id="ac-rule-pv" htmlFor="cr-probe">미리보기: 고객이 보낼 말을 적어 보세요</label>
                  <input id="cr-probe" style={S.input} placeholder="예: 택배가 언제 오나요?" value={ruleProbe} onChange={(e) => setRuleProbe(e.target.value)} />
                </div>
                <div className="ac-pv-mini" role="log" aria-live="polite">
                  {ruleProbe.trim() && <div className="ac-pv-user">{ruleProbe.trim()}</div>}
                  {ruleProbe.trim() && probeHits.length > 0 && crForm.reply.trim() ? (
                    <div className="ac-pv-bot">
                      {crForm.reply.trim()}
                      {/* 「적용됩니다」라고 단정하지 않는다 — 먼저 걸리는 규칙이 있으면 이 답은 나가지 않는다(DS 44-3). */}
                      <span className="ac-pv-cite">이 문장에 「{probeHits[0]}」 표현이 있습니다{crForm.escalate ? ', 적용되면 이어서 상담사 접수 안내' : ''}</span>
                    </div>
                  ) : ruleProbe.trim() ? (
                    <p className="ac-pv-note">{probeHits.length === 0 ? '이 문장에는 입력한 표현이 없어 규칙이 적용되지 않습니다.' : '답변을 입력하면 말풍선으로 미리 봅니다.'}</p>
                  ) : (
                    <p className="ac-pv-note">문장을 입력하면 이 규칙의 표현이 들어 있는지 바로 확인할 수 있습니다.</p>
                  )}
                </div>
                {/* 가려진 규칙을 고치는 중이면 **그 사실**이 미리보기 옆에 있어야 한다 — 말풍선만 보면 나가는 답이라 믿는다. */}
                {crEditing && customRules.find((r) => r.intent === crEditing)?.shadowedBy && (
                  <p className="ac-err" style={{ marginTop: 6 }}>
                    지금은 기본 규칙, 먼저 만든 규칙이 먼저 답해 이 규칙이 쓰이지 않습니다(목록의 「가려짐」 참고).
                  </p>
                )}
                <p className="ac-rulehint" style={{ marginTop: 6 }}>여기서는 표현 포함 여부만 봅니다. 기본 규칙이나 먼저 만든 규칙이 같은 표현을 쓰면 그쪽이 먼저 답하므로, 저장한 뒤 목록의 「가려짐」 표시와 「응답 테스트」에서 확인하세요.</p>
              </div>

              {/* 자료 쪽과 같은 자리·같은 말 (DS 46-1) — 같은 일을 두 탭이 다르게 하지 않는다. */}
              {crConflict && (
                <ConflictNote
                  notice={crConflict}
                  {...(crConflict.current ? { nowLabel: `${crConflict.current.label} / ${clip(crConflict.current.reply, 40)}` } : {})}
                  onReload={reloadCrConflict}
                  onOverwrite={overwriteCrConflict}
                  onRecreate={recreateCrConflict}
                />
              )}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                <button type="button" {...busyBtn(crBusy, crBusy, S.btn)} onClick={submitCustomRule}>
                  {crBusy ? '저장 중…' : crEditing ? '수정 저장' : '규칙 추가'}
                </button>
                {crEditing && (
                  <button type="button" style={S.btnGhost} onClick={() => { setCrEditing(null); setCrEditingRev(null); setCrConflict(null); loadRuleForm(EMPTY_CR_FORM); setCrErr({}); }}>
                    취소
                  </button>
                )}
              </div>
            </section>
          </div>
        </div>
        );
      })()}

      {tab === 'esc' && (() => {
        /**
         * 상태별 수는 **서버가 센 전체**를 쓴다 (DS 43-3). 목록은 상한까지만 내려오므로
         * 불러온 행을 세면 「완료 1,240건」이 「완료 180건」으로 보인다 — 운영자가 처리한 일의
         * 수가 화면 상한에 따라 달라지면 그 수는 쓸 수 없다. 옛 응답에는 `ticketPage` 가 없고
         * 그때는 전부 내려오므로 불러온 행을 센다.
         */
        const counts = { open: 0, in_progress: 0, resolved: 0, canceled: 0 } as Record<TicketView['status'], number>;
        for (const t of tickets) counts[t.status] += 1;
        const totals = stats
          ? {
            open: stats.escalation.open,
            in_progress: stats.escalation.inProgress,
            resolved: stats.escalation.resolved,
            canceled: stats.escalation.canceled,
          }
          : counts;
        const ticketTotal = ticketPage?.total ?? (stats?.escalation.total ?? tickets.length);
        const q = searchNorm(escQuery);
        const filtered = tickets
          .filter((t) => escFilter === 'all' || t.status === escFilter)
          // 고객사 이름으로도 걸러진다 — 「이음 건만 보기」가 운영자가 가장 먼저 하는 일이다(DS 36-2).
          .filter((t) => !q || searchMatch(q, t.message, t.reason, t.id, t.tenantLabel ?? '', HANDOFF_REASON_LABELS[t.reasonCode ?? ''] ?? ''))
          .slice()
          .sort((x, y) => new Date(y.createdAt).getTime() - new Date(x.createdAt).getTime());
        // 상태는 글자 순(대기·상담 중·완료·취소)이 아니라 **처리 순서**로 센다 — 운영자가 상태로
        // 정렬하는 까닭은 「먼저 손대야 하는 것」을 위로 올리기 위해서다.
        const statusRank: Record<TicketView['status'], number> = { open: 0, in_progress: 1, resolved: 2, canceled: 3 };
        const escView = tableView('esc', filtered, {
          id: (t: TicketView) => t.id,
          status: (t: TicketView) => statusRank[t.status],
          tenant: (t: TicketView) => t.tenantLabel || '',
          msg: (t: TicketView) => t.message || '',
          reason: (t: TicketView) => (t.reasonCode ? HANDOFF_REASON_LABELS[t.reasonCode] ?? t.reasonCode : t.reason),
          at: (t: TicketView) => t.createdAt,
        }, `${escFilter}|${escQuery}`);
        const turnsTotal = stats?.conversation.totalTurns ?? 0;
        // 같은 지표가 두 탭에 있다 — 적는 자도 하나다 (DS 67-1).
        const autoRate = (stats && turnsTotal > 0 ? percentLabel(stats.conversation.autoHandled, turnsTotal) : null) ?? MEASURING;
        const FILTERS: { key: 'all' | TicketView['status']; label: string; n: number }[] = [
          { key: 'all', label: '전체', n: ticketTotal },
          { key: 'open', label: '대기', n: totals.open },
          { key: 'in_progress', label: '상담 중', n: totals.in_progress },
          { key: 'resolved', label: '완료', n: totals.resolved },
          { key: 'canceled', label: '취소', n: totals.canceled },
        ];
        const nextAction = (t: TicketView): { label: string; status: TicketView['status']; primary: boolean } =>
          t.status === 'open' ? { label: '상담 시작', status: 'in_progress', primary: true }
          : t.status === 'in_progress' ? { label: '완료', status: 'resolved', primary: true }
          : { label: '다시 열기', status: 'open', primary: false };
        // 접수가 **지금 서버에 보관되지 않는가**, 그리고 **왜인가** (DS 47-2).
        // 종전에는 `persisted` 한 칸을 보고 사유를 「저장 승인 전」으로 단정했다. 그 값은
        // 「보관한 적이 있는가」라서, 승인이 **이미 난** 환경에서도 첫 접수가 들어오기 전에는
        // false 다 — 운영자는 멀쩡히 보관되는 접수를 두고 「재시작되면 사라집니다」라고 읽었고,
        // 반대로 쓰기가 실패하는 환경에서는 승인 탓이라는 **틀린 사유**를 읽었다.
        // 사유를 아는 칸은 `health` 하나이고, 그 문장도 한 벌(`STORAGE_HEALTH`)로 쓴다.
        const ticketsHealth = storage?.namespaces.find((n) => n.ns === 'tickets')?.health ?? null;
        const ticketsWarn = ticketsHealth && ticketsHealth !== 'ok' && ticketsHealth !== 'empty'
          ? STORAGE_HEALTH[ticketsHealth].hint
          : null;
        return (
          <>
            <div className="ac-kpi" style={{ marginBottom: 16 }}>
              <KpiCard label="대기 중" value={`${comma(totals.open)}건`} note="아직 상담을 시작하지 않은 요청" />
              <KpiCard label="상담 중" value={`${comma(totals.in_progress)}건`} note="상담사가 응대하고 있는 요청" />
              <KpiCard label="완료" value={`${comma(totals.resolved)}건`} note={`취소 ${totals.canceled}건 별도`} />
              <KpiCard label="자동 응대 완료율" value={autoRate} empty={autoRate === MEASURING} note={turnsTotal > 0 ? `전체 ${turnsTotal}쌍 중 ${stats?.conversation.autoHandled ?? 0}쌍은 챗봇이 마무리` : '대화가 쌓이면 계산합니다'} />
            </div>

            <InboxPanel headers={authHeaders} onChanged={() => loadEsc(true)} />

            <section style={{ ...S.card, padding: 0 }} aria-labelledby="esc-h">
              <div className="ac-toolbar">
                <h2 id="esc-h" style={{ ...S.h2, marginRight: 4 }}>요청 목록</h2>
                <div role="group" aria-label="처리 상태로 거르기" className="ac-chips">
                  {FILTERS.map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      className="ac-chip"
                      data-hit={escFilter === f.key ? 'true' : undefined}
                      aria-pressed={escFilter === f.key}
                      onClick={() => setEscFilter(f.key)}
                    >
                      {f.label} {f.n}
                    </button>
                  ))}
                </div>
                <input
                  className="ac-search"
                  type="search"
                  aria-label="요청 검색(고객 말, 고객사, 사유, 접수번호)"
                  placeholder="고객 말, 고객사, 사유, 접수번호 검색"
                  value={escQuery}
                  onChange={(e) => setEscQuery(e.target.value)}
                  style={{ marginLeft: 'auto' }}
                />
                {/* 보여 준 수를 전체라고 말하지 않는다 (DS 31-3·43-3) — 거른 수 / 불러온 수 / 전체 수 셋을
                    따로 적는다. 검색칸도 **불러온 범위**만 뒤진다(추가 요청을 보내지 않는다). */}
                <span style={S.tag} aria-live="polite">
                  {filtered.length}/{tickets.length}건
                  {ticketPage?.truncated ? `, 전체 ${comma(ticketTotal)}건 중 최근 ${comma(tickets.length)}건만 불러왔습니다` : ''}
                </span>
                {ticketPage?.truncated && ticketLimit < TICKET_PAGE_MAX && (
                  <button
                    type="button"
                    {...busyBtn(phase.esc === 'loading', phase.esc === 'loading')}
                    onClick={() => {
                      if (phase.esc === 'loading') return;
                      // 다음 요청이 **이번에 늘린 수**로 나가야 한다 — 상태가 반영되기를 기다리면
                      // 한 번 더 같은 묶음을 받는다(요청은 ref 를 읽는다).
                      const next = Math.min(ticketLimit + TICKET_PAGE_STEP, TICKET_PAGE_MAX);
                      ticketLimitRef.current = next;
                      setTicketLimit(next);
                      loadEsc();
                    }}
                  >
                    {TICKET_PAGE_STEP}건 더 불러오기
                  </button>
                )}
                <SyncStatus at={escSyncAt} onRefresh={() => loadEsc()} />
              </div>
              {ticketPage?.truncated && (
                /* 대기·상담 중 접수는 상한에 밀려 사라지지 않는다(서버가 먼저 담는다) — 그 사실을
                   적지 않으면 운영자는 「대기 건이 빠졌을 수도 있다」고 의심하며 일한다 (DS 43-3). */
                <p className="ac-rulehint" style={{ margin: '0 16px 12px' }}>
                  대기, 상담 중 요청은 모두 들어 있고, 완료, 취소는 최신 것부터 채웁니다.
                  {ticketLimit >= TICKET_PAGE_MAX
                    ? ` 한 번에 불러오는 상한(${comma(TICKET_PAGE_MAX)}건)에 닿았습니다. 그보다 오래된 완료와 취소 요청은 이 화면에서 볼 수 없습니다.`
                    : ' 더 오래된 완료, 취소 요청은 「더 불러오기」를 눌러 주세요.'}
                </p>
              )}

              {tickets.length === 0 && phase.esc !== 'done' ? (
                <LoadState phase={phase.esc} busy="상담사 전환 요청을 불러오는 중입니다" fail="상담사 전환 요청을 불러오지 못했습니다" onRetry={() => loadEsc()} rows={4} />
              ) : tickets.length === 0 ? (
                <div className="ac-empty">
                  <EmptyArt kind="chat" />
                  <p style={{ fontSize: 14, fontWeight: 700 }}>접수된 상담사 전환 요청이 없습니다</p>
                  <p style={{ fontSize: 13, color: 'var(--mut)', marginTop: 4 }}>고객이 상담창에서 「상담사 전환하기」를 누르거나 챗봇이 답하지 못하면 여기에 쌓입니다.</p>
                  <button type="button" style={{ ...S.btnGhost, marginTop: 12 }} onClick={() => goTab('test')}>응답 테스트에서 시험해 보기</button>
                </div>
              ) : filtered.length === 0 ? (
                <div className="ac-empty">
                  <p style={{ fontSize: 14, fontWeight: 700 }}>조건에 맞는 요청이 없습니다</p>
                  <button type="button" style={{ ...S.btnGhost, marginTop: 12 }} onClick={() => { setEscFilter('all'); setEscQuery(''); }}>필터 지우기</button>
                </div>
              ) : (
                <ScrollX label="상담사 전환 요청 목록">
                  <table className="ac-table">
                    <caption className="ac-srhide">상담사 전환 요청 목록</caption>
                    <thead>
                      <tr>
                        <SortTh label="접수" col="id" sort={tableSort.esc} onSort={toggleSort('esc')} />
                        <SortTh label="상태" col="status" sort={tableSort.esc} onSort={toggleSort('esc')} />
                        {/* 좁은 화면에서는 접히는 열이다 — 서랍에는 언제나 적힌다(DS 36-2). */}
                        <SortTh label="고객사" col="tenant" className="ac-col-wide" sort={tableSort.esc} onSort={toggleSort('esc')} />
                        <SortTh label="고객이 마지막으로 한 말" col="msg" sort={tableSort.esc} onSort={toggleSort('esc')} />
                        <SortTh label="사유" col="reason" className="ac-col-wide" sort={tableSort.esc} onSort={toggleSort('esc')} />
                        <SortTh label="접수 시각" col="at" className="ac-col-wide" sort={tableSort.esc} onSort={toggleSort('esc')} />
                        <th scope="col"><span className="ac-srhide">처리</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {escView.rows.map((t) => {
                        const act = nextAction(t);
                        return (
                          <tr key={t.id}>
                            <td style={{ whiteSpace: 'nowrap' }}>
                              <button
                                type="button"
                                className="ac-linkbtn"
                                aria-haspopup="dialog"
                                aria-label={`접수 ${shortTicket(t.id)} 상세 보기`}
                                onClick={(e) => openTicket(t.id, e.currentTarget)}
                              >
                                {shortTicket(t.id)}
                              </button>
                            </td>
                            <td><span className="ac-pill" style={TICKET_STATUS_TONE[t.status]}>{TICKET_STATUS_LABELS[t.status]}</span></td>
                            <td className="ac-col-wide" style={{ color: 'var(--sub)', whiteSpace: 'nowrap' }}>{t.tenantLabel || UNNAMED_TENANT}</td>
                            <td style={{ minWidth: 160 }}>
                              <span className="ac-clamp" style={{ color: t.message ? 'var(--ink)' : 'var(--mut)' }}>{t.message || '남긴 메시지 없음'}</span>
                              {t.contact
                                ? <span style={{ ...S.tag, display: 'block', marginTop: 2 }}>연락처 남김</span>
                                : t.contactPurgedAt
                                  ? <span style={{ ...S.tag, display: 'block', marginTop: 2, color: 'var(--mut)' }}>연락처 파기됨</span>
                                  : null}
                            </td>
                            <td className="ac-col-wide" style={{ color: 'var(--sub)' }}>{t.reasonCode ? (HANDOFF_REASON_LABELS[t.reasonCode] ?? t.reasonCode) : t.reason}</td>
                            {/* 시각은 자릿수가 고정된 글자다 — 숫자 폭을 고정해 열이 흔들리지 않게 한다
                                (대화량 표의 수가 쓰는 `tabular-nums` 와 같은 규격 · DS 60-1). */}
                            <td className="ac-col-wide" style={{ color: 'var(--sub)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{timeLabel(t.createdAt)}</td>
                            <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                              <button
                                type="button"
                                className="ac-linkbtn"
                                {...busyBtn(ticketBusy, ticketBusy, act.primary ? { background: 'var(--brand)', color: '#fff' } : {})}
                                aria-label={`접수 ${shortTicket(t.id)} ${act.label}`}
                                onClick={() => patchTicket(t.id, act.status)}
                              >
                                {act.label}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </ScrollX>
              )}
              <Pager info={escView} label="상담사 전환 요청" onPage={escView.onPage} />
            </section>
            {ticketsWarn && (
              <p style={{ ...S.tag, marginTop: -6 }}>
                지금 들어온 상담 요청은 서버를 다시 켜면 사라집니다. {ticketsWarn} 자세한 상태는 「작업 기록」의 저장소 상태에서 볼 수 있습니다.
              </p>
            )}
          </>
        );
      })()}

      {tab === 'rules' && <BotSettingsPanel call={testcasesCall} onDirty={onPanelDirty} />}

      {tab === 'partner' && (() => {
        const counts = { prospect: 0, contracted: 0, churned: 0 } as Record<AccountView['status'], number>;
        for (const a of accounts) counts[a.status] += 1;
        const activePartners = partners.filter((p) => p.status === 'active').length;
        // 찾을 수 없는 귀속의 이름은 서버·정산 리포트와 **같은 말**을 쓴다 (DS 55-1).
        const partnerName = (id: string | null) => (id ? partners.find((p) => p.id === id)?.name ?? missingPartnerName(id) : '직접 계약');
        const q = searchNorm(accountQuery);
        const filteredAccounts = accounts
          .filter((a) => !q || searchMatch(q, a.name, partnerName(a.partnerId), a.ownerName ?? '', SOURCE_LABELS[a.source] ?? '', ACCOUNT_STATUS_LABELS[a.status]))
          .slice()
          .sort((x, y) => compareText(x.name, y.name));
        const rollupOf = (id: string | null) => rollup.find((r) => (r.partnerId ?? null) === id);
        const directRollup = rollupOf(null);
        /**
         * 귀속이 가리키는 파트너가 **지금 등록 목록에 없는** 줄 (DS 55-1).
         *
         * 서버 집계(`rollupByPartner`)는 DS 53-3 이후 이 줄을 세워 보낸다 — 그 고객사를
         * 어느 줄에도 넣지 않으면 파트너별 합이 고객사 수와 조용히 어긋나기 때문이다.
         * 그런데 화면은 **등록된 파트너만** 돌며 표를 그려 그 줄을 그대로 떨어뜨렸다:
         * 위의 「고객사 n곳」 KPI 와 아래 표의 합이 맞지 않는데 화면은 아무 말도 하지 않았다.
         * 수정·삭제 단추는 달지 않는다 — 고칠 대상이 지금 없다.
         */
        const missingRollups = rollup.filter((r) => r.partnerId !== null && !partners.some((p) => p.id === r.partnerId));
        /** 편집 중인 고객사가 **고르개에 없는 귀속**을 들고 있는가 (DS 56-1). */
        const aFormOrphan = Boolean(aForm.partnerId) && !partners.some((p) => p.id === aForm.partnerId);
        const accountView = tableView('account', filteredAccounts, {
          name: (a: AccountView) => a.name,
          partner: (a: AccountView) => partnerName(a.partnerId),
          status: (a: AccountView) => ACCOUNT_STATUS_LABELS[a.status],
          source: (a: AccountView) => SOURCE_LABELS[a.source] ?? '',
          date: (a: AccountView) => a.contractedAt || '',
          fee: (a: AccountView) => a.monthlyFeeKrw,
        }, `${partnerFilter}|${accountQuery}`);
        // 파트너 표는 페이지를 나누지 않는다 — 행 수가 계약한 파트너 수(수십 곳)로 묶여 있고,
        // 마지막에 세는 단위가 다른 「직접 계약」 합계 행이 붙는다(장을 나누면 그 행이 중간 장에 떨어진다).
        const partnerRows = sortedRows('partner', partners, {
          name: (p: PartnerView) => p.name,
          status: (p: PartnerView) => (p.status === 'active' ? '운영 중' : '중지'),
          fee: (p: PartnerView) => p.feeRateBp,
          manager: (p: PartnerView) => p.managerName || '',
          accounts: (p: PartnerView) => rollupOf(p.id)?.total ?? 0,
        });
        const filtering = Boolean(partnerFilter) || Boolean(q);
        const inputStyle = (bad?: string) => ({ ...S.input, ...(bad ? { borderColor: 'var(--danger)' } : {}) });
        return (
          <>
            <div className="ac-kpi" style={{ marginBottom: 16 }}>
              <KpiCard label="운영 중 파트너" value={partnerLoaded ? `${comma(activePartners)}곳` : MEASURING} empty={!partnerLoaded} note={partnerLoaded ? `중지 ${partners.length - activePartners}곳 별도` : '파트너 정보를 불러오는 중'} />
              <KpiCard label="고객사" value={partnerLoaded ? `${comma(accounts.length)}곳` : MEASURING} empty={!partnerLoaded} note={partnerFilter ? '현재 귀속 필터 기준' : '직접 계약 포함 전체'} />
              <KpiCard label="계약 중" value={partnerLoaded ? `${comma(counts.contracted)}곳` : MEASURING} empty={!partnerLoaded} note={`해지 ${counts.churned}곳 별도`} />
              <KpiCard label="검토 중" value={partnerLoaded ? `${comma(counts.prospect)}곳` : MEASURING} empty={!partnerLoaded} note="아직 계약 전인 고객사" />
            </div>

            {partnerErr && (
              <p role="alert" style={{ fontSize: 13, color: 'var(--danger)', fontWeight: 600, marginBottom: 12 }}>{partnerErr}</p>
            )}
            {!canWrite && (
              <p role="note" style={{ ...S.card, fontSize: 13, padding: '12px 16px' }}>
                <b>조회 전용 계정</b>입니다. 파트너 담당자 계정은 자기 파트너에 귀속된 고객사만 볼 수 있고 등록, 수정은 할 수 없습니다. 변경이 필요하면 고원 관리자에게 요청해 주세요.
              </p>
            )}

            <div className="ac-split">
              {/* ── 좌: 고객사 표 → 파트너 표 ── */}
              <div style={{ minWidth: 0 }}>
                <section style={{ ...S.card, padding: 0 }} aria-labelledby="account-list-h">
                  <div className="ac-toolbar">
                    <h2 id="account-list-h" style={{ ...S.h2, marginRight: 4 }}>고객사</h2>
                    <input
                      className="ac-search"
                      type="search"
                      aria-label="고객사 검색(고객사명, 파트너, 담당자)"
                      placeholder="고객사명, 파트너, 담당자 검색"
                      value={accountQuery}
                      onChange={(e) => setAccountQuery(e.target.value)}
                    />
                    <label htmlFor="a-filter" className="ac-srhide">귀속으로 거르기</label>
                    <select
                      id="a-filter"
                      className="ac-select"
                      value={partnerFilter}
                      onChange={(e) => { setPartnerFilter(e.target.value); loadPartners(e.target.value); }}
                    >
                      <option value="">모든 귀속</option>
                      <option value="direct">직접 계약</option>
                      {partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      {/**
                        * 찾을 수 없는 귀속도 **골라 볼 수 있다** (DS 56-2 · DS 55-1 에 적어 둔 다음 차례).
                        *
                        * DS 55-1 이 그 줄을 파트너 표에 세워 보이게 했는데, 고르개는 등록된 파트너만
                        * 돌아서 「그것만 골라 보기」가 되지 않았다 — 고객사가 수백 곳이면 표에서 눈으로
                        * 찾는 수밖에 없고, 그 몇 곳이 바로 **정산에서 빠지는 고객사**다(리포트의
                        * `partial: true` 가 가리키는 줄). 거르개는 서버가 그 식별자를 그대로 받으므로
                        * (`queryAccounts`) 고르개에 세우는 것만으로 동작한다. 이름은 한 벌이다
                        * (`missingPartnerName` — 서버가 집계에 붙여 보낸 그 이름을 그대로 쓴다).
                        */}
                      {missingRollups.map((r) => <option key={r.partnerId} value={r.partnerId ?? ''}>{r.partnerName}</option>)}
                    </select>
                    <span style={{ ...S.tag, marginLeft: 'auto' }} aria-live="polite">{filteredAccounts.length}/{accounts.length}곳</span>
                    <button type="button" {...busyBtn(partnerBusy, partnerBusy)} onClick={() => loadPartners(partnerFilter)}>
                      {partnerBusy ? '불러오는 중…' : '새로고침'}
                    </button>
                  </div>

                  {!partnerLoaded && partnerBusy ? (
                    <SkeletonRows rows={4} label="고객사와 파트너 정보를 불러오는 중입니다" />
                  ) : accounts.length === 0 && !filtering ? (
                    <div className="ac-empty">
                      <EmptyArt kind="kb" />
                      <p style={{ fontSize: 14, fontWeight: 700 }}>등록된 고객사가 없습니다</p>
                      <p style={{ fontSize: 13, color: 'var(--mut)', marginTop: 4 }}>첫 고객사를 등록하면 유입 경로와 귀속 이력이 함께 기록되고, 수수료 정산의 기준이 됩니다.</p>
                      {canWrite && <button type="button" style={{ ...S.btnGhost, marginTop: 12 }} onClick={() => focusPartnerForm('account')}>첫 고객사 등록</button>}
                    </div>
                  ) : filteredAccounts.length === 0 ? (
                    <div className="ac-empty">
                      <p style={{ fontSize: 14, fontWeight: 700 }}>조건에 맞는 고객사가 없습니다</p>
                      <button type="button" style={{ ...S.btnGhost, marginTop: 12 }} onClick={() => { setAccountQuery(''); if (partnerFilter) { setPartnerFilter(''); loadPartners(''); } }}>필터 지우기</button>
                    </div>
                  ) : (
                    <ScrollX label="고객사 목록">
                      <table className="ac-table">
                        <caption className="ac-srhide">고객사 목록</caption>
                        <thead>
                          <tr>
                            <SortTh label="고객사" col="name" sort={tableSort.account} onSort={toggleSort('account')} />
                            <SortTh label="귀속" col="partner" sort={tableSort.account} onSort={toggleSort('account')} />
                            <SortTh label="상태" col="status" sort={tableSort.account} onSort={toggleSort('account')} />
                            <SortTh label="유입 경로" col="source" className="ac-col-wide" sort={tableSort.account} onSort={toggleSort('account')} />
                            <SortTh label="계약일" col="date" className="ac-col-wide" sort={tableSort.account} onSort={toggleSort('account')} />
                            <SortTh label="월 이용료" col="fee" className="ac-col-wide" sort={tableSort.account} onSort={toggleSort('account')} />
                            <th scope="col"><span className="ac-srhide">동작</span></th>
                          </tr>
                        </thead>
                        <tbody>
                          {accountView.rows.map((a) => (
                            <tr key={a.id} data-editing={aForm.id === a.id ? 'true' : undefined}>
                              <td style={{ minWidth: 140 }}>
                                <button
                                  type="button"
                                  className="ac-linkbtn"
                                  style={{ padding: '2px 0', minHeight: 0, fontSize: 14, color: 'var(--ink)' }}
                                  aria-haspopup="dialog"
                                  aria-label={`${a.name} 상세 보기`}
                                  onClick={(e) => openAccount(a.id, e.currentTarget)}
                                >
                                  {a.name}
                                </button>
                                {a.ownerName && <span style={{ ...S.tag, display: 'block', marginTop: 2 }}>담당 {a.ownerName}</span>}
                              </td>
                              <td style={{ color: a.partnerId ? 'var(--ink)' : 'var(--sub)' }}>{partnerName(a.partnerId)}</td>
                              <td><span className="ac-pill" style={ACCOUNT_STATUS_TONE[a.status]}>{ACCOUNT_STATUS_LABELS[a.status]}</span></td>
                              <td className="ac-col-wide" style={{ color: 'var(--sub)' }}>{SOURCE_LABELS[a.source] ?? '미확인'}</td>
                              <td className="ac-col-wide" style={{ color: 'var(--sub)', whiteSpace: 'nowrap' }}>{a.contractedAt || '-'}</td>
                              <td className="ac-col-wide" style={{ whiteSpace: 'nowrap', color: typeof a.monthlyFeeKrw === 'number' ? 'var(--ink)' : 'var(--mut)' }}>{wonLabel(a.monthlyFeeKrw)}</td>
                              <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                                {canWrite && (
                                  <button type="button" className="ac-linkbtn" aria-label={`${a.name} 수정`} onClick={() => editAccount(a)}>수정</button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </ScrollX>
                  )}
                  <Pager info={accountView} label="고객사" unit="곳" onPage={accountView.onPage} />
                </section>

                <section style={{ ...S.card, padding: 0 }} aria-labelledby="partner-list-h">
                  <div className="ac-toolbar">
                    <h2 id="partner-list-h" style={{ ...S.h2, marginRight: 4 }}>파트너</h2>
                    <span style={S.tag}>
                      {partners.length}곳, 고객사 수는 귀속 기준 건수만 셉니다
                      {missingRollups.length > 0 ? `, 등록 목록에 없는 귀속 ${missingRollups.length}곳이 아래에 함께 있습니다` : ''}
                    </span>
                    {canWrite && partners.length > 0 && (
                      <button type="button" style={{ ...S.btnGhost, marginLeft: 'auto' }} onClick={async () => {
                        // 「추가」도 폼을 통째로 비운다 — 수정 중이던 내용을 말없이 버리지 않는다(DS 27-2).
                        if (!(await confirmDiscard(formDirty(pForm, formBase.current.partner), '파트너 등록 폼'))) return;
                        loadPartnerForm(EMPTY_PARTNER_FORM); setPEditRev(null); setPConflict(null); setPErr({}); focusPartnerForm('partner');
                      }}>파트너 추가</button>
                    )}
                  </div>
                  {partners.length === 0 && missingRollups.length === 0 ? (
                    <div className="ac-empty">
                      <p style={{ fontSize: 14, fontWeight: 700 }}>등록된 파트너가 없습니다</p>
                      <p style={{ fontSize: 13, color: 'var(--mut)', marginTop: 4 }}>파트너를 등록하면 고객사를 그 파트너에 귀속시키고 수수료를 집계할 수 있습니다.</p>
                      {canWrite && <button type="button" style={{ ...S.btnGhost, marginTop: 12 }} onClick={() => focusPartnerForm('partner')}>첫 파트너 등록</button>}
                    </div>
                  ) : (
                    <ScrollX label="파트너 목록">
                      <table className="ac-table">
                        <caption className="ac-srhide">파트너 목록</caption>
                        <thead>
                          <tr>
                            <SortTh label="파트너" col="name" sort={tableSort.partner} onSort={toggleSort('partner')} />
                            <SortTh label="상태" col="status" sort={tableSort.partner} onSort={toggleSort('partner')} />
                            <SortTh label="수수료율" col="fee" sort={tableSort.partner} onSort={toggleSort('partner')} />
                            <SortTh label="담당" col="manager" className="ac-col-wide" sort={tableSort.partner} onSort={toggleSort('partner')} />
                            <SortTh label="고객사" col="accounts" sort={tableSort.partner} onSort={toggleSort('partner')} />
                            <th scope="col"><span className="ac-srhide">동작</span></th>
                          </tr>
                        </thead>
                        <tbody>
                          {partnerRows.map((p) => {
                            const r = rollupOf(p.id);
                            return (
                              <tr key={p.id} data-editing={pForm.id === p.id ? 'true' : undefined}>
                                <td style={{ fontWeight: 700 }}>{p.name}</td>
                                <td><span className="ac-pill" style={PARTNER_STATUS_TONE[p.status]}>{p.status === 'active' ? '운영 중' : '중지'}</span></td>
                                <td style={{ color: p.feeRateBp === null ? 'var(--mut)' : 'var(--ink)', whiteSpace: 'nowrap' }}>{feeLabel(p.feeRateBp)}</td>
                                <td className="ac-col-wide" style={{ color: 'var(--sub)' }}>{p.managerName || '-'}</td>
                                <td style={{ whiteSpace: 'nowrap' }}>
                                  {r ? <>{r.total}곳<span style={{ ...S.tag, marginLeft: 4 }}>계약 {r.contracted}</span></> : <span style={S.tag}>0곳</span>}
                                </td>
                                <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                                  {canWrite && (
                                    <>
                                      <button type="button" className="ac-linkbtn" aria-label={`${p.name} 수정`} onClick={() => editPartner(p)}>수정</button>
                                      <button type="button" className="ac-linkbtn" data-tone="danger" aria-label={`${p.name} 삭제`} onClick={() => removePartner(p)}>삭제</button>
                                    </>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                          {/* 등록 목록에 없는 귀속 — 이름은 서버가 붙인 그대로다 (DS 55-1). */}
                          {missingRollups.map((r) => (
                            <tr key={`missing-${r.partnerId}`}>
                              <td style={{ fontWeight: 700, color: 'var(--sub)' }}>{r.partnerName}</td>
                              <td><span className="ac-pill" style={TONE.warn}>찾을 수 없음</span></td>
                              <td style={{ color: 'var(--mut)' }}>-</td>
                              <td className="ac-col-wide" style={{ color: 'var(--mut)' }}>-</td>
                              <td style={{ whiteSpace: 'nowrap' }}>{r.total}곳<span style={{ ...S.tag, marginLeft: 4 }}>계약 {r.contracted}</span></td>
                              <td />
                            </tr>
                          ))}
                          {directRollup && directRollup.total > 0 && (
                            <tr>
                              <td style={{ fontWeight: 700, color: 'var(--sub)' }}>직접 계약</td>
                              <td><span className="ac-pill" style={TONE.mute}>고원 직접</span></td>
                              <td style={{ color: 'var(--mut)' }}>-</td>
                              <td className="ac-col-wide" style={{ color: 'var(--mut)' }}>-</td>
                              <td style={{ whiteSpace: 'nowrap' }}>{directRollup.total}곳<span style={{ ...S.tag, marginLeft: 4 }}>계약 {directRollup.contracted}</span></td>
                              <td />
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </ScrollX>
                  )}
                </section>
                {missingRollups.length > 0 && (
                  <p role="note" style={{ ...S.card, fontSize: 13, padding: '12px 16px' }}>
                    <b>찾을 수 없는 귀속</b>이 있습니다. 고객사가 가리키는 파트너가 지금 등록 목록에 없어 수수료 정산에서 「수수료율 미설정」으로 합계에서 빠집니다. 같은 식별자로 파트너를 다시 등록하거나, 고객사의 귀속을 옮겨 주세요. 귀속을 옮기면 그 사유가 이력에 남습니다.
                  </p>
                )}
                <p style={S.tag}>
                  계약 주체는 고원이고 파트너는 유치와 운영을 맡습니다. 여기에는 어느 고객사를 누가 데려왔는지만 기록하며, 담당자는 이름만 저장합니다. 실제 정산, 청구는 계약서가 확정된 뒤에 진행합니다.
                </p>
              </div>

              {/* ── 우: 등록·수정 폼(스티키) — 고객사/파트너 전환 ── */}
              {canWrite && (
                <div ref={partnerFormRef} style={{ minWidth: 0 }}>
                  <section className="ac-sticky" style={S.card} aria-labelledby="partner-form-h">
                    <div role="group" aria-label="등록 대상" className="ac-seg" style={{ marginBottom: 12 }}>
                      <button type="button" className="ac-segbtn" aria-pressed={partnerFormKind === 'account'} onClick={() => setPartnerFormKind('account')}>고객사</button>
                      <button type="button" className="ac-segbtn" aria-pressed={partnerFormKind === 'partner'} onClick={() => setPartnerFormKind('partner')}>파트너</button>
                    </div>

                    {partnerFormKind === 'account' ? (
                      <form onSubmit={(e) => { e.preventDefault(); submitAccount(); }} noValidate>
                        <h2 id="partner-form-h" style={{ ...S.h2, marginBottom: 12 }}>{aForm.id ? '고객사 수정' : '새 고객사'}</h2>
                        <div className="ac-field">
                          <label htmlFor="a-name">고객사명 <span aria-hidden="true" style={{ color: 'var(--danger)' }}>*</span></label>
                          <input id="a-name" style={inputStyle(aErr.name)} value={aForm.name} placeholder="예: OO의원" aria-required="true"
                            aria-invalid={aErr.name ? 'true' : undefined} aria-describedby={aErr.name ? 'a-name-err' : undefined}
                            onChange={(e) => { setAForm({ ...aForm, name: e.target.value }); if (aErr.name) setAErr({ ...aErr, name: undefined }); }} />
                          {aErr.name && <p id="a-name-err" className="ac-err">{aErr.name}</p>}
                        </div>
                        <div className="ac-field">
                          <label htmlFor="a-partner">귀속 파트너</label>
                          {/**
                            * 지금 가진 귀속이 **고르개에 없으면** 그 칸은 빈 칸으로 떴다 (DS 56-1).
                            *
                            * 고르개는 등록된 파트너만 돌며 그려서, 가리키는 파트너를 찾을 수 없는
                            * 고객사(복원으로 들어오는 길이 있다)를 열면 귀속이 **아무것도 고르지 않은
                            * 모양**이 되었다. 화면은 그 고객사의 표 칸에 「(삭제된 파트너 PTR-0001)」이라
                            * 적고 있는데 편집 폼만 그 사실을 말하지 않았고, 운영자가 손대지 않고 저장하면
                            * 서버가 요청 전체를 거절했다(이름·월 이용료까지 고칠 수 없었다).
                            * 지금은 그 귀속을 **골라진 그대로** 세워 보여 준다 — 다른 칸만 고쳐 저장할 수
                            * 있고(귀속이 바뀌지 않으므로 이력도 늘지 않는다), 옮기려면 목록에서 고르면 된다.
                            */}
                          <select id="a-partner" className="ac-select" style={{ width: '100%', ...(aErr.partnerId ? { borderColor: 'var(--danger)' } : {}) }} value={aForm.partnerId}
                            aria-invalid={aErr.partnerId ? 'true' : undefined}
                            aria-describedby={[aErr.partnerId ? 'a-partner-err' : '', aFormOrphan ? 'a-partner-missing' : ''].filter(Boolean).join(' ') || undefined}
                            onChange={(e) => { setAForm({ ...aForm, partnerId: e.target.value }); if (aErr.partnerId) setAErr({ ...aErr, partnerId: undefined }); }}>
                            <option value="">직접 계약(파트너 없음)</option>
                            {partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                            {aFormOrphan && <option value={aForm.partnerId}>{missingPartnerName(aForm.partnerId)}</option>}
                          </select>
                          {aErr.partnerId && <p id="a-partner-err" className="ac-err">{aErr.partnerId}</p>}
                          {aFormOrphan && (
                            <p id="a-partner-missing" className="ac-rulehint" style={{ marginTop: 4 }}>
                              이 귀속이 가리키는 파트너를 지금 찾을 수 없습니다. 다른 칸만 고쳐 저장하면 귀속은 그대로 남습니다. 바로잡으려면 같은 식별자로 파트너를 다시 등록하거나, 위에서 다른 귀속을 고르세요(고르면 그 사유가 이력에 남습니다).
                            </p>
                          )}
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                          <div className="ac-field">
                            <label htmlFor="a-source">유입 경로</label>
                            <select id="a-source" className="ac-select" style={{ width: '100%' }} value={aForm.source} onChange={(e) => setAForm({ ...aForm, source: e.target.value })}>
                              {Object.entries(SOURCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                            </select>
                          </div>
                          <div className="ac-field">
                            <label htmlFor="a-status">계약 상태</label>
                            <select id="a-status" className="ac-select" style={{ width: '100%' }} value={aForm.status} onChange={(e) => setAForm({ ...aForm, status: e.target.value as AccountView['status'] })}>
                              {Object.entries(ACCOUNT_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                            </select>
                          </div>
                        </div>
                        <div className="ac-field">
                          <label htmlFor="a-date">계약일 <span style={{ color: 'var(--mut)', fontWeight: 500 }}>(계약 상태면 필수, 정산 기준일)</span></label>
                          <input id="a-date" type="date" style={inputStyle(aErr.contractedAt)} value={aForm.contractedAt}
                            aria-invalid={aErr.contractedAt ? 'true' : undefined} aria-describedby={aErr.contractedAt ? 'a-date-err' : undefined}
                            onChange={(e) => { setAForm({ ...aForm, contractedAt: e.target.value }); if (aErr.contractedAt) setAErr({ ...aErr, contractedAt: undefined }); }} />
                          {aErr.contractedAt && <p id="a-date-err" className="ac-err">{aErr.contractedAt}</p>}
                        </div>
                        <div className="ac-field">
                          <label htmlFor="a-fee">월 이용료(원) <span style={{ color: 'var(--mut)', fontWeight: 500 }}>(계약서 금액, 비우면 정산 합계에서 제외)</span></label>
                          <input id="a-fee" style={inputStyle(aErr.monthlyFeeKrw)} inputMode="numeric" value={aForm.monthlyFeeKrw} placeholder="예: 300000"
                            aria-invalid={aErr.monthlyFeeKrw ? 'true' : undefined} aria-describedby={aErr.monthlyFeeKrw ? 'a-fee-err' : undefined}
                            onChange={(e) => { setAForm({ ...aForm, monthlyFeeKrw: e.target.value }); if (aErr.monthlyFeeKrw) setAErr({ ...aErr, monthlyFeeKrw: undefined }); }} />
                          {aErr.monthlyFeeKrw && <p id="a-fee-err" className="ac-err">{aErr.monthlyFeeKrw}</p>}
                        </div>
                        <div className="ac-field">
                          <label htmlFor="a-owner">고원 담당자 이름</label>
                          <input id="a-owner" style={S.input} value={aForm.ownerName} placeholder="예: 이담당" onChange={(e) => setAForm({ ...aForm, ownerName: e.target.value })} />
                        </div>
                        <div className="ac-field">
                          <label htmlFor="a-note">귀속 근거 <span style={{ color: 'var(--mut)', fontWeight: 500 }}>(이력에 남습니다)</span></label>
                          <input id="a-note" style={S.input} value={aForm.attributionNote} placeholder="예: 파트너 소개로 최초 미팅(2026-08-20)" onChange={(e) => setAForm({ ...aForm, attributionNote: e.target.value })} />
                        </div>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <button type="submit" {...busyBtn(partnerSaving, partnerSaving, S.btn)}>
                            {partnerSaving ? '저장 중…' : aForm.id ? '수정 저장' : '고객사 등록'}
                          </button>
                          {aForm.id && <button type="button" style={S.btnGhost} onClick={() => { loadAccountForm(EMPTY_ACCOUNT_FORM); setAEditRev(null); setAConflict(null); setAErr({}); }}>취소</button>}
                        </div>
                        {aConflict && (
                          <ConflictNote
                            notice={aConflict}
                            {...(aConflict.current ? { nowLabel: `${aConflict.current.name} / 귀속 ${partnerName(aConflict.current.partnerId)} / 월 이용료 ${wonLabel(aConflict.current.monthlyFeeKrw)}` } : {})}
                            onReload={reloadAccountConflict}
                            onOverwrite={() => { setAEditRev(aConflict.current?.rev ?? null); setAConflict(null); }}
                            onRecreate={() => { setAForm({ ...aForm, id: '' }); setAEditRev(null); setAConflict(null); }}
                          />
                        )}
                      </form>
                    ) : (
                      <form onSubmit={(e) => { e.preventDefault(); submitPartner(); }} noValidate>
                        <h2 id="partner-form-h" style={{ ...S.h2, marginBottom: 12 }}>{pForm.id ? '파트너 수정' : '새 파트너'}</h2>
                        <div className="ac-field">
                          <label htmlFor="p-name">파트너명 <span aria-hidden="true" style={{ color: 'var(--danger)' }}>*</span></label>
                          <input id="p-name" style={inputStyle(pErr.name)} value={pForm.name} placeholder="예: 운영 대행사명" aria-required="true"
                            aria-invalid={pErr.name ? 'true' : undefined} aria-describedby={pErr.name ? 'p-name-err' : undefined}
                            onChange={(e) => { setPForm({ ...pForm, name: e.target.value }); if (pErr.name) setPErr({ ...pErr, name: undefined }); }} />
                          {pErr.name && <p id="p-name-err" className="ac-err">{pErr.name}</p>}
                        </div>
                        <div className="ac-field">
                          <label htmlFor="p-manager">담당자 이름 <span style={{ color: 'var(--mut)', fontWeight: 500 }}>(연락처는 저장하지 않습니다)</span></label>
                          <input id="p-manager" style={S.input} value={pForm.managerName} placeholder="예: 김담당" onChange={(e) => setPForm({ ...pForm, managerName: e.target.value })} />
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                          <div className="ac-field">
                            <label htmlFor="p-fee">수수료율(%) <span style={{ color: 'var(--mut)', fontWeight: 500 }}>(비우면 미설정)</span></label>
                            <input id="p-fee" style={inputStyle(pErr.feeRatePct)} inputMode="decimal" value={pForm.feeRatePct} placeholder="예: 15"
                              aria-invalid={pErr.feeRatePct ? 'true' : undefined} aria-describedby={pErr.feeRatePct ? 'p-fee-err' : undefined}
                              onChange={(e) => { setPForm({ ...pForm, feeRatePct: e.target.value }); if (pErr.feeRatePct) setPErr({ ...pErr, feeRatePct: undefined }); }} />
                            {pErr.feeRatePct && <p id="p-fee-err" className="ac-err">{pErr.feeRatePct}</p>}
                          </div>
                          <div className="ac-field">
                            <label htmlFor="p-status">상태</label>
                            <select id="p-status" className="ac-select" style={{ width: '100%' }} value={pForm.status} onChange={(e) => setPForm({ ...pForm, status: e.target.value as PartnerForm['status'] })}>
                              <option value="active">운영 중</option>
                              <option value="paused">중지</option>
                            </select>
                          </div>
                        </div>
                        <div className="ac-field">
                          <label htmlFor="p-memo">메모</label>
                          <input id="p-memo" style={S.input} value={pForm.memo} placeholder="예: 경기 남부 병의원 전담" onChange={(e) => setPForm({ ...pForm, memo: e.target.value })} />
                        </div>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <button type="submit" {...busyBtn(partnerSaving, partnerSaving, S.btn)}>
                            {partnerSaving ? '저장 중…' : pForm.id ? '수정 저장' : '파트너 등록'}
                          </button>
                          {pForm.id && <button type="button" style={S.btnGhost} onClick={() => { loadPartnerForm(EMPTY_PARTNER_FORM); setPEditRev(null); setPConflict(null); setPErr({}); }}>취소</button>}
                        </div>
                        {pConflict && (
                          <ConflictNote
                            notice={pConflict}
                            {...(pConflict.current ? { nowLabel: `${pConflict.current.name} / 수수료율 ${feeLabel(pConflict.current.feeRateBp)} / ${pConflict.current.status === 'active' ? '운영 중' : '중지'}` } : {})}
                            onReload={reloadPartnerConflict}
                            onOverwrite={() => { setPEditRev(pConflict.current?.rev ?? null); setPConflict(null); }}
                            onRecreate={() => { setPForm({ ...pForm, id: '' }); setPEditRev(null); setPConflict(null); }}
                          />
                        )}
                      </form>
                    )}
                  </section>
                </div>
              )}
            </div>
          </>
        );
      })()}

      {tab === 'settle' && (() => {
        const r = settleView;
        const won = (v: number) => `${comma(v)}원`;
        const feeTotal = !r ? MEASURING : r.rows.length === 0 ? '대상 없음' : r.totals.billable === 0 ? '산출 불가' : won(r.totals.feeAmountKrw);
        const feeEmpty = !r || r.rows.length === 0 || r.totals.billable === 0;
        const monthLabel = r ? `${r.month.slice(0, 4)}년 ${Number(r.month.slice(5, 7))}월` : '';
        const ISSUE_TONE = TONE.warn;
        // 합계 표는 파트너 수만큼이라 페이지가 생길 일이 없다 — 정렬만. 근거 표는 고객사 수만큼 길어진다.
        const sumRows = r ? sortedRows('settleSum', r.partnerTotals, {
          name: (t: SettlementPartnerTotalView) => t.partnerName,
          accounts: (t: SettlementPartnerTotalView) => t.accounts,
          billable: (t: SettlementPartnerTotalView) => t.billable,
          incomplete: (t: SettlementPartnerTotalView) => t.incomplete,
          base: (t: SettlementPartnerTotalView) => t.baseAmountKrw,
          fee: (t: SettlementPartnerTotalView) => t.feeAmountKrw,
        }) : [];
        const rowView = tableView('settleRows', r ? r.rows : [], {
          name: (row: SettlementRowView) => row.accountName,
          partner: (row: SettlementRowView) => row.partnerName,
          date: (row: SettlementRowView) => row.contractedAt,
          base: (row: SettlementRowView) => row.baseAmountKrw,
          rate: (row: SettlementRowView) => row.feeRateBp,
          fee: (row: SettlementRowView) => row.feeAmountKrw,
        }, `${settleMonth}|${settlePartner}`);
        return (
          <>
            <section style={{ ...S.card, padding: 0 }} aria-labelledby="settle-h">
              <div className="ac-toolbar">
                <h2 id="settle-h" style={{ ...S.h2, marginRight: 4 }}>정산 조건</h2>
                <label htmlFor="s-month" className="ac-srhide">기준월</label>
                <input
                  id="s-month"
                  type="month"
                  className="ac-select"
                  // 달 고르개가 아직 오지 않은 달을 내주지 않는다(DS 30-3). 손으로 적어 넣으면
                  // 서버가 사유와 함께 거절하고 그 문장이 그대로 뜬다 — 두 겹으로 막는다.
                  max={kstMonthNow()}
                  value={settleMonth}
                  onChange={(e) => { setSettleMonth(e.target.value); loadSettlement(e.target.value, settlePartner); }}
                />
                <label htmlFor="s-partner" className="ac-srhide">파트너</label>
                <select
                  id="s-partner"
                  className="ac-select"
                  value={settlePartner}
                  onChange={(e) => { setSettlePartner(e.target.value); loadSettlement(settleMonth, e.target.value); }}
                >
                  <option value="">모든 파트너</option>
                  {partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <span role="status" aria-live="polite" style={{ ...S.tag, marginLeft: 'auto' }}>
                  {settleBusy ? '계산하는 중…' : r ? `${r.periodStart} ~ ${r.periodEnd}` : ''}
                </span>
                <button type="button" {...busyBtn(settleBusy, settleBusy)} onClick={() => loadSettlement(settleMonth, settlePartner)}>다시 계산</button>
                <button
                  type="button"
                  {...busyBtn(dlBusy === '수수료 정산', dlBusy !== '' || !r || r.rows.length === 0, S.btn)}
                  onClick={downloadSettlementCsv}
                >
                  {dlBusy === '수수료 정산' ? '다운로드 중…' : 'CSV 다운로드'}
                </button>
              </div>
              <p style={{ ...S.tag, padding: '8px 16px' }}>
                월 이용료(계약서 입력값) × 수수료율로 산출 근거를 만듭니다. 값이 없는 항목은 0으로 채우지 않고 합계에서 빼며 사유를 표시합니다. 실제 청구와 지급은 계약서가 확정된 뒤에 진행합니다.
              </p>
            </section>

            {settleErr && (
              <div role="alert" style={{ ...S.card, borderColor: 'var(--danger-200)', background: 'var(--danger-50)', padding: '12px 16px', fontSize: 13, color: 'var(--danger)', fontWeight: 600 }}>
                {settleErr}
                <button type="button" className="ac-linkbtn" style={{ marginLeft: 8 }} onClick={() => loadSettlement(settleMonth, settlePartner)}>다시 시도</button>
              </div>
            )}

            <div className="ac-kpi" style={{ marginBottom: 16 }}>
              <KpiCard label="대상 고객사" value={r ? `${comma(r.totals.accounts)}곳` : MEASURING} empty={!r} note={r ? `${monthLabel} 기준 계약 중` : '리포트를 불러오는 중'} />
              <KpiCard label="산출 완료" value={r ? `${comma(r.totals.billable)}건` : MEASURING} empty={!r} note="월 이용료, 수수료율이 모두 있는 건" />
              <KpiCard label="미산출" value={r ? `${comma(r.totals.incomplete)}건` : MEASURING} empty={!r} note={r && r.totals.incomplete > 0 ? '근거가 부족해 합계에서 뺐습니다' : '근거 부족 건 없음'} />
              <KpiCard label="수수료 합계" value={feeTotal} empty={feeEmpty} note={r && r.totals.partial ? '확정 금액 아님, 미산출 건 제외' : r && r.totals.billable > 0 ? `기준금액 ${won(r.totals.baseAmountKrw)}` : '산출된 건이 없습니다'} />
            </div>

            {r && r.totals.partial && (
              <p role="alert" style={{ ...S.card, borderColor: 'var(--warn-200)', background: 'var(--warn-50)', padding: '12px 16px', fontSize: 13, color: 'var(--warn)', fontWeight: 600 }}>
                근거가 부족한 {r.totals.incomplete}건이 합계에서 빠져 있습니다. 이 합계는 확정 금액이 아닙니다. 「파트너 관리」에서 월 이용료와 수수료율을 채우면 다시 계산됩니다.
              </p>
            )}

            {r && r.rows.length === 0 && !settleErr && (
              // 상자의 여백은 `.ac-empty`(36px 20px)와 아래 주석이 각자 가진다 — 표가 있는
              // 자리와 같은 모양으로 둔다(그러지 않으면 좁은 화면에서 주석만 두 겹으로 밀린다).
              <section style={{ ...S.card, padding: 0 }}>
                <div className="ac-empty">
                  <EmptyArt kind="kb" />
                  <p style={{ fontSize: 14, fontWeight: 700 }}>{monthLabel}에 정산 대상 고객사가 없습니다</p>
                  <p style={{ fontSize: 13, color: 'var(--mut)', marginTop: 4 }}>파트너 귀속 고객사를 「계약」 상태로 두고 계약일을 입력하면 그 달부터 여기에 나타납니다.</p>
                  <button type="button" style={{ ...S.btnGhost, marginTop: 12 }} onClick={() => goTab('partner')}>파트너 관리 열기</button>
                </div>
                {/* 「왜 한 건도 없는가」 — 제외 사유를 펼쳐 둔 채로 보여 준다 (DS 57-3). */}
                <SettleNotes notes={r.notes} open />
              </section>
            )}

            {r && r.rows.length > 0 && (
              <>
                <section style={{ ...S.card, padding: 0 }} aria-labelledby="settle-sum-h">
                  <div className="ac-toolbar">
                    <h2 id="settle-sum-h" style={S.h2}>파트너별 합계</h2>
                    <span style={S.tag}>근거가 갖춰진 건만 합산</span>
                  </div>
                  <ScrollX label="파트너별 합계">
                    <table className="ac-table">
                      <caption className="ac-srhide">파트너별 합계</caption>
                      <thead>
                        <tr>
                          <SortTh label="파트너" col="name" sort={tableSort.settleSum} onSort={toggleSort('settleSum')} />
                          <SortTh label="대상" col="accounts" sort={tableSort.settleSum} onSort={toggleSort('settleSum')} />
                          <SortTh label="산출" col="billable" sort={tableSort.settleSum} onSort={toggleSort('settleSum')} />
                          <SortTh label="미산출" col="incomplete" sort={tableSort.settleSum} onSort={toggleSort('settleSum')} />
                          <SortTh label="기준금액" col="base" className="ac-col-wide" sort={tableSort.settleSum} onSort={toggleSort('settleSum')} />
                          <SortTh label="수수료" col="fee" align="right" sort={tableSort.settleSum} onSort={toggleSort('settleSum')} />
                        </tr>
                      </thead>
                      <tbody>
                        {sumRows.map((t) => (
                          <tr key={t.partnerId}>
                            <td style={{ fontWeight: 700 }}>{t.partnerName}</td>
                            <td>{t.accounts}</td>
                            <td>{t.billable}</td>
                            <td>{t.incomplete > 0 ? <span className="ac-pill" style={ISSUE_TONE}>{t.incomplete}건</span> : <span style={{ color: 'var(--mut)' }}>0</span>}</td>
                            <td className="ac-col-wide" style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{won(t.baseAmountKrw)}</td>
                            <td style={{ whiteSpace: 'nowrap', textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{won(t.feeAmountKrw)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </ScrollX>
                </section>

                <section style={{ ...S.card, padding: 0 }} aria-labelledby="settle-rows-h">
                  <div className="ac-toolbar">
                    <h2 id="settle-rows-h" style={S.h2}>고객사별 산출 근거</h2>
                    <span style={S.tag}>{r.rows.length}건</span>
                  </div>
                  <ScrollX label="고객사별 산출 근거">
                    <table className="ac-table">
                      <caption className="ac-srhide">고객사별 산출 근거</caption>
                      <thead>
                        <tr>
                          <SortTh label="고객사" col="name" sort={tableSort.settleRows} onSort={toggleSort('settleRows')} />
                          <SortTh label="파트너" col="partner" sort={tableSort.settleRows} onSort={toggleSort('settleRows')} />
                          <SortTh label="계약일" col="date" className="ac-col-wide" sort={tableSort.settleRows} onSort={toggleSort('settleRows')} />
                          <SortTh label="월 이용료" col="base" className="ac-col-wide" sort={tableSort.settleRows} onSort={toggleSort('settleRows')} />
                          <SortTh label="수수료율" col="rate" className="ac-col-wide" sort={tableSort.settleRows} onSort={toggleSort('settleRows')} />
                          <SortTh label="수수료" col="fee" align="right" sort={tableSort.settleRows} onSort={toggleSort('settleRows')} />
                        </tr>
                      </thead>
                      <tbody>
                        {rowView.rows.map((row) => (
                          <tr key={row.accountId}>
                            <td style={{ fontWeight: 700, minWidth: 120 }}>
                              {row.accountName}
                              {row.issue !== 'none' && <span className="ac-pill" style={{ ...ISSUE_TONE, display: 'block', width: 'fit-content', marginTop: 4 }}>{ISSUE_LABELS[row.issue]}</span>}
                            </td>
                            <td style={{ color: 'var(--sub)' }}>{row.partnerName}</td>
                            <td className="ac-col-wide" style={{ color: 'var(--sub)', whiteSpace: 'nowrap' }}>{row.contractedAt}</td>
                            <td className="ac-col-wide" style={{ whiteSpace: 'nowrap', color: row.baseAmountKrw === null ? 'var(--mut)' : 'var(--ink)' }}>{wonLabel(row.baseAmountKrw)}</td>
                            <td className="ac-col-wide" style={{ color: row.feeRateBp === null ? 'var(--mut)' : 'var(--ink)' }}>{feeLabel(row.feeRateBp)}</td>
                            <td style={{ whiteSpace: 'nowrap', textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: row.feeAmountKrw === null ? 500 : 700, color: row.feeAmountKrw === null ? 'var(--mut)' : 'var(--ink)' }}>
                              {row.feeAmountKrw === null ? '산출 불가' : won(row.feeAmountKrw)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </ScrollX>
                  <Pager info={rowView} label="고객사별 산출 근거" onPage={rowView.onPage} />
                  {/* 표가 있는 자리와 없는 자리가 **같은 요소**를 쓴다 (DS 57-3). */}
                  <SettleNotes notes={r.notes} />
                </section>
              </>
            )}
          </>
        );
      })()}

      {tab === 'report' && (
        <MonthlyReportPanel
          get={reportGet}
          download={(url, name) => downloadFile(url, '월간 운영 보고서', name)}
          downloading={dlBusy === '월간 운영 보고서'}
        />
      )}

      {tab === 'tenant' && (
        <>
          <section style={S.card} aria-labelledby="tenant-h">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div>
                <h2 id="tenant-h" style={S.h2}>상담창이 답할 때 쓰는 자료</h2>
                <p style={{ ...S.tag, marginTop: 4 }}>
                  고객사별 상담창이 답할 때 쓰는 질문과 답변입니다. 설치 파일에 담긴 자료라 이 화면에서는 <strong>볼 수만</strong> 있습니다.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <label htmlFor="tenant-select" style={{ ...S.tag, fontWeight: 700 }}>고객사</label>
                <select
                  id="tenant-select"
                  className="ac-select"
                  value={tenantId}
                  onChange={(e) => {
                    setTenantId(e.target.value);
                    setTenantView(null);
                    loadTenant(e.target.value);
                  }}
                >
                  {(tenantList.length ? tenantList : [{ id: tenantId, name: tenantId }]).map((t) => (
                    <option key={t.id} value={t.id}>{t.name || t.id}</option>
                  ))}
                </select>
                <button type="button" {...busyBtn(tenantBusy, tenantBusy)} onClick={() => loadTenant(tenantId)}>
                  {tenantBusy ? '불러오는 중…' : '새로고침'}
                </button>
              </div>
            </div>

            <div role="status" aria-live="polite">
              {tenantErr && (
                <p style={{ fontSize: 14, color: 'var(--danger)', marginTop: 12 }}>
                  {tenantErr} <button style={{ ...S.btnGhost, marginLeft: 6 }} onClick={() => loadTenant(tenantId)}>다시 시도</button>
                </p>
              )}
              {!tenantErr && tenantBusy && !tenantView && (
                <SkeletonRows rows={4} label="고객사 자료를 불러오는 중입니다" />
              )}
              {!tenantErr && !tenantBusy && !tenantView && (
                <p style={{ fontSize: 14, color: 'var(--sub)', marginTop: 12 }}>등록된 고객사가 없습니다.</p>
              )}
            </div>

            {tenantView && (
              <>
                <div className="ac-statgrid">
                  <div className="ac-stat">
                    <div className="ac-statlabel">상담창 이름</div>
                    <div className="ac-statvalue" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span aria-hidden="true" style={{ width: 14, height: 14, borderRadius: '50%', background: tenantView.config.brandColor, flexShrink: 0, border: '1px solid var(--line)' }} />
                      {tenantView.status.name}
                    </div>
                  </div>
                  <div className="ac-stat">
                    <div className="ac-statlabel">등록 자료</div>
                    <div className="ac-statvalue">
                      {tenantView.status.entries}건
                      {tenantView.status.skipped > 0 && <span className="ac-pill" style={{ marginLeft: 6, ...TONE.danger }}>제외 {tenantView.status.skipped}건</span>}
                    </div>
                  </div>
                  <div className="ac-stat">
                    <div className="ac-statlabel">신청 버튼 주소</div>
                    <div className="ac-statvalue">
                      <ExternalLink href={tenantView.status.ctaUrl} label={tenantView.status.ctaUrl} />
                      <span className="ac-pill" style={{ marginLeft: 6, ...(tenantView.status.ctaFromEnv ? TONE.ok : TONE.warn) }}>
                        {tenantView.status.ctaFromEnv ? '설정한 주소' : '기본 주소 사용 중'}
                      </span>
                    </div>
                  </div>
                  <div className="ac-stat">
                    <div className="ac-statlabel">AI 고지 문구</div>
                    <div className="ac-statvalue" style={{ fontWeight: 500, color: 'var(--sub)' }}>{tenantView.config.aiNotice}</div>
                  </div>
                </div>
                {tenantView.status.skipped > 0 && (
                  <ul style={{ marginTop: 8, paddingLeft: 16, fontSize: 13, color: 'var(--danger)' }}>
                    {tenantView.warnings.map((w) => (
                      <li key={w}>형식 오류로 제외됨: {w}</li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>

          {tenantView && (
            <section style={{ ...S.card, padding: 0 }} aria-labelledby="tenant-faq-h">
              <div className="ac-toolbar">
                <h2 id="tenant-faq-h" style={S.h2}>질문과 답변</h2>
                <span style={S.tag}>{tenantView.faq.length}건. 「근거」 열의 이름이 상담창 답변 아래에 그대로 보입니다.</span>
              </div>
              {tenantView.faq.length === 0 ? (
                <div className="ac-empty">
                  <EmptyArt kind="kb" />
                  <p style={{ fontSize: 14, fontWeight: 700, color: 'var(--danger)' }}>등록된 자료가 없습니다</p>
                  <p style={{ fontSize: 13, color: 'var(--mut)', marginTop: 4 }}>자료가 없으면 모든 질문이 담당자 연결로 넘어갑니다. 설치 파일의 고객사 자료를 확인해 주세요.</p>
                </div>
              ) : (
                <ScrollX label="고객사 자료 목록">
                  <table className="ac-table">
                    <caption className="ac-srhide">고객사 자료 목록</caption>
                    <thead>
                      <tr>
                        <SortTh label="근거" col="citation" sort={tableSort.tenantFaq} onSort={toggleSort('tenantFaq')} />
                        <SortTh label="질문" col="question" sort={tableSort.tenantFaq} onSort={toggleSort('tenantFaq')} />
                        <SortTh label="답변" col="answer" className="ac-col-wide" sort={tableSort.tenantFaq} onSort={toggleSort('tenantFaq')} />
                        <SortTh label="표현" col="keywords" className="ac-col-wide" sort={tableSort.tenantFaq} onSort={toggleSort('tenantFaq')} />
                      </tr>
                    </thead>
                    <tbody>
                      {tenantFaqView.rows.map((f) => (
                        <tr key={f.id}>
                          <td style={{ whiteSpace: 'nowrap' }}><span className="ac-pill">{f.citation}</span></td>
                          <td style={{ minWidth: 160 }}>
                            <span style={{ fontWeight: 700 }}>{f.question}</span>
                            {f.category && <span style={{ ...S.tag, display: 'block', marginTop: 2 }}>{f.category}</span>}
                          </td>
                          <td className="ac-col-wide" style={{ color: 'var(--sub)', maxWidth: 420 }}><span className="ac-clamp">{f.answer}</span></td>
                          <td className="ac-col-wide" style={{ color: 'var(--sub)', whiteSpace: 'nowrap' }}>{f.keywords.length}개</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollX>
              )}
              <Pager info={tenantFaqView} label="고객사 자료" onPage={tenantFaqView.onPage} />
            </section>
          )}
        </>
      )}

      {tab === 'audit' && (() => {
        // 필터 선택지도 이름으로 보여준다 — 이름은 이벤트가 들고 온 것을 쓴다(사전을 또 두지 않는다).
        const actionNames = new Map<string, string>();
        for (const e of auditEvents) if (!actionNames.has(e.action)) actionNames.set(e.action, e.actionLabel || UNNAMED_AUDIT_ACTION);
        const actions = Array.from(actionNames.keys());
        const shown = auditEvents.filter((e) => auditFilter === 'all' || e.action === auditFilter);
        const auditView = tableView('audit', shown, {
          at: (e: AuditView) => e.at,
          action: (e: AuditView) => e.actionLabel || UNNAMED_AUDIT_ACTION,
          target: (e: AuditView) => e.target || e.detail || '',
          authed: (e: AuditView) => (e.authed ? '로그인됨' : '인증 없이 수행'),
        }, auditFilter);
        /**
         * 이 기록이 **지금 서버에 보관되는가**, 그리고 **왜 아닌가** (DS 48-2).
         * 변경 이력은 「누가 무엇을 바꿨는가」의 증거인데, 쓰기가 막힌 환경에서는 그 증거가
         * 메모리에만 남아 다음 재시작에 통째로 사라진다 — 자료·규칙 저장은 그 사실을 말하게
         * 되었는데(DS 47-1) 정작 이 기록 자신은 아무 말도 하지 않았다.
         * 사유를 아는 칸은 `health` 하나이고, 문장은 한 벌(`STORAGE_HEALTH`)에서 꺼낸다.
         */
        const auditHealth = storage?.namespaces.find((n) => n.ns === 'audit')?.health ?? null;
        const auditWarn = auditHealth && auditHealth !== 'ok' && auditHealth !== 'empty'
          ? STORAGE_HEALTH[auditHealth].hint
          : null;
        return (
          <>
            <section style={{ ...S.card, padding: 0 }} aria-labelledby="audit-h">
              <div className="ac-toolbar">
                <div style={{ marginRight: 4 }}>
                  <h2 id="audit-h" style={S.h2}>관리 작업 기록</h2>
                  <p style={{ ...S.tag, marginTop: 2 }}>안내 자료와 규칙 편집, 상담 요청 처리, 백업 복원 이력. 토큰 값은 기록하지 않습니다.</p>
                  {/* 보여 준 수를 전부라고 말하지 않는다 (DS 48-1) — 이 표는 최근 100건만 받고,
                      서버가 든 것도 한도까지뿐이다. 옛 응답(모수 없음)에는 종전 문구를 쓴다. */}
                  <p style={{ ...S.tag, marginTop: 2 }}>
                    {auditRange
                      ? `보관 중인 ${comma(auditRange.kept)}건 중 최근 ${comma(auditEvents.length)}건, ${timeLabel(auditRange.knownFrom)} 이후, 보관 한도 ${comma(auditRange.limit)}건, ${KST_SCREEN_NOTE}`
                      : '최근 100건'}
                    {auditRange?.dropped && ', 한도를 넘어선 더 오래된 기록은 서버에도 남아 있지 않습니다'}
                  </p>
                  {/* 경계보다 앞선 줄이 섞여 있으면 **그 사이를 성한 기록으로 읽히게 두지 않는다**
                      (DS 58-1). 복원은 덮지 않고 더하므로(DS 48-3) 파일이 들고 온 옛 기록과 지금
                      들고 있는 기록 사이가 비어 있을 수 있고, 그 구간은 「변경 없음」이 아니다. */}
                  {auditRange?.mergedFrom && (
                    <p style={{ ...S.tag, marginTop: 2 }}>
                      {`${timeLabel(auditRange.mergedFrom)}~${timeLabel(auditRange.knownFrom)} 사이에는 올린 백업에 적혀 있던 기록만 있습니다. 그 사이가 비어 있는 것은 「변경 없음」이 아니라 「기록 없음」입니다.`}
                    </p>
                  )}
                </div>
                <label htmlFor="audit-filter" className="ac-srhide">작업 종류로 거르기</label>
                <select id="audit-filter" className="ac-select" value={auditFilter} onChange={(e) => setAuditFilter(e.target.value)} style={{ marginLeft: 'auto' }}>
                  <option value="all">모든 작업</option>
                  {actions.map((a) => (
                    <option key={a} value={a}>{actionNames.get(a) || UNNAMED_AUDIT_ACTION}</option>
                  ))}
                </select>
                <span style={S.tag}>{shown.length}/{auditEvents.length}건</span>
                <button type="button" style={S.btnGhost} onClick={() => loadAudit()}>새로고침</button>
                <button
                  type="button"
                  {...busyBtn(dlBusy === '변경 이력', dlBusy !== '')}
                  onClick={() => downloadFile('/api/admin/audit?format=csv', '변경 이력', 'chatbot-audit.csv')}
                >
                  {dlBusy === '변경 이력' ? '다운로드 중…' : 'CSV 다운로드'}
                </button>
              </div>
              {auditEvents.length === 0 && phase.audit !== 'done' ? (
                <LoadState phase={phase.audit} busy="변경 이력을 불러오는 중입니다" fail="변경 이력을 불러오지 못했습니다" onRetry={() => loadAudit()} rows={4} />
              ) : auditEvents.length === 0 ? (
                <div className="ac-empty">
                  <EmptyArt kind="kb" />
                  <p style={{ fontSize: 14, fontWeight: 700 }}>기록된 관리 작업이 없습니다</p>
                  <p style={{ fontSize: 13, color: 'var(--mut)', marginTop: 4 }}>답변 지식나 규칙을 수정하면 누가 언제 무엇을 바꿨는지 이곳에 남습니다.</p>
                  <button type="button" style={{ ...S.btnGhost, marginTop: 12 }} onClick={() => goTab('kb')}>답변 지식 열기</button>
                </div>
              ) : shown.length === 0 ? (
                <div className="ac-empty">
                  <p style={{ fontSize: 14, fontWeight: 700 }}>선택한 종류의 작업이 없습니다</p>
                  <button type="button" style={{ ...S.btnGhost, marginTop: 12 }} onClick={() => setAuditFilter('all')}>필터 지우기</button>
                </div>
              ) : (
                <ScrollX label="관리 작업 기록">
                  <table className="ac-table">
                    <caption className="ac-srhide">관리 작업 기록</caption>
                    <thead>
                      <tr>
                        <SortTh label="시각" col="at" sort={tableSort.audit} onSort={toggleSort('audit')} />
                        <SortTh label="작업" col="action" sort={tableSort.audit} onSort={toggleSort('audit')} />
                        <SortTh label="대상, 내용" col="target" sort={tableSort.audit} onSort={toggleSort('audit')} />
                        <SortTh label="인증" col="authed" className="ac-col-wide" sort={tableSort.audit} onSort={toggleSort('audit')} />
                      </tr>
                    </thead>
                    <tbody>
                      {auditView.rows.map((e) => (
                        // 번호는 인스턴스마다 1번부터 다시 매겨진다 — 백업을 합치면(DS 48-3)
                        // 같은 번호가 둘일 수 있으므로 시각까지 합쳐 줄을 가른다.
                        <tr key={`${e.id}\u0000${e.at}`}>
                          <td style={{ whiteSpace: 'nowrap', color: 'var(--sub)', fontVariantNumeric: 'tabular-nums' }}>{timeLabel(e.at)}</td>
                          <td style={{ whiteSpace: 'nowrap' }}><span className="ac-pill">{e.actionLabel || UNNAMED_AUDIT_ACTION}</span></td>
                          <td style={{ minWidth: 160 }}>
                            {e.target && <span style={{ fontWeight: 700 }}>{e.target}</span>}
                            {e.detail && <span className="ac-clamp" style={{ color: 'var(--sub)', display: 'block' }}>{e.detail}</span>}
                            {!e.target && !e.detail && <span style={{ color: 'var(--mut)' }}>-</span>}
                          </td>
                          <td className="ac-col-wide">
                            <span className="ac-pill" style={e.authed ? TONE.ok : TONE.warn}>
                              {e.authed ? '로그인됨' : '인증 없이 수행'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollX>
              )}
              <Pager info={auditView} label="관리 작업 기록" onPage={auditView.onPage} />
            </section>
            {/* 접수 탭이 자기 보관 상태를 말하는 것과 같은 한 줄 (DS 47-2·48-2). 색만으로
                말하지 않는다 — 문장 자체가 일어난 일과 할 일을 적는다. */}
            {auditWarn && (
              <p style={{ ...S.tag, marginTop: -6 }}>
                이 기록은 지금 서버에 보관되지 않습니다. 재시작하면 사라집니다. {auditWarn}
              </p>
            )}

            <section style={S.card} aria-labelledby="storage-h">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div>
                  <h2 id="storage-h" style={S.h2}>저장소 상태</h2>
                  <p style={{ ...S.tag, marginTop: 2 }}>데이터가 어디에 저장되는지와 최근 저장 결과입니다. 저장이 막혀도 서비스는 계속 동작하며, 사유가 여기에 표시됩니다.</p>
                </div>
                <button type="button" {...busyBtn(storageBusy, storageBusy)} onClick={loadStorage}>
                  {storageBusy ? '확인 중…' : '새로고침'}
                </button>
              </div>

              <div role="status" aria-live="polite">
                {storageErr && (
                  <p style={{ fontSize: 14, color: 'var(--danger)', marginTop: 8 }}>
                    {storageErr} <button style={{ ...S.btnGhost, marginLeft: 6 }} onClick={loadStorage}>다시 시도</button>
                  </p>
                )}
                {!storageErr && storageBusy && !storage && (
                  <p style={{ fontSize: 14, color: 'var(--sub)', marginTop: 8 }}>저장소 상태를 확인하는 중입니다…</p>
                )}
                {!storageErr && !storageBusy && !storage && (
                  <p style={{ fontSize: 14, color: 'var(--sub)', marginTop: 8 }}>표시할 저장소 정보가 없습니다.</p>
                )}
              </div>

              {storage && (
                <>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
                    <span className="ac-pill">저장 방식: {storage.driver === 'file' ? '파일' : '메모리'}</span>
                    <span className="ac-pill" style={storage.piiApproved ? TONE.ok : TONE.warn}>
                      개인정보 저장 {storage.piiApproved ? '승인됨' : '미승인'}
                    </span>
                  </div>
                  <ul className="ac-nsgrid">
                    {storage.namespaces.map((n) => {
                      const meta = STORAGE_HEALTH[n.health] ?? STORAGE_HEALTH.empty;
                      const tone = n.health === 'ok' ? TONE.ok
                        : n.health === 'error' || n.health === 'readonly' ? TONE.danger
                        : n.health === 'empty' ? undefined
                        : TONE.warn;
                      return (
                        <li key={n.ns} className="ac-nscard" data-health={n.health}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                            <strong style={{ fontSize: 14 }}>{n.label || UNNAMED_STORAGE_NS}</strong>
                            <span className="ac-pill" style={tone}>{meta.label}</span>
                          </div>
                          <p style={{ fontSize: 13, color: 'var(--sub)', marginTop: 6, lineHeight: 1.5 }}>{meta.hint}</p>
                          {n.lastSavedAt && <p style={{ ...S.tag, marginTop: 4 }}>최근 저장 {timeLabel(n.lastSavedAt)}</p>}
                          {n.lastError && (
                            <p style={{ fontSize: 13, color: 'var(--danger)', marginTop: 4 }}>오류: {n.lastError}</p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </section>

            {/* ── 오류 수집 (DS 76-3) ──
                종전에 이 사실을 말하는 자는 /api/health 의 `monitoring` 한 칸뿐이었고, 그 값은
                「수집처가 설정됐는가」였다 — 키가 틀려 리포트가 전부 거절되는 동안에도 같은
                말을 했다. 운영자 화면에는 아예 없던 자리다. 색만으로 말하지 않는다(문장이
                일어난 일과 할 일을 적는다 · DS 47-2 와 같은 규칙). */}
            <section style={S.card} aria-labelledby="monitor-h">
              <h2 id="monitor-h" style={S.h2}>오류 수집</h2>
              <p style={{ ...S.tag, marginTop: 2 }}>
                서비스에서 오류가 났을 때 그 사실이 수집처로 전달되는지 보여 줍니다. 전달되지 않아도 고객 응답은 그대로 동작합니다.
              </p>
              <div role="status" aria-live="polite">
                {!storageErr && !monitor && (
                  <p style={{ fontSize: 14, color: 'var(--sub)', marginTop: 8 }}>
                    {storageBusy ? '오류 수집 상태를 확인하는 중입니다…' : '표시할 오류 수집 정보가 없습니다.'}
                  </p>
                )}
                {monitor && (
                  <>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
                      <span className="ac-pill" style={monitor.enabled ? TONE.ok : TONE.warn}>
                        수집처 {monitor.enabled ? '설정됨' : '미설정'}
                      </span>
                      {monitor.reports && (
                        <span className="ac-pill" style={monitor.reports.failed > 0 ? TONE.danger : undefined}>
                          전달 {monitor.reports.sent}건, 실패 {monitor.reports.failed}건
                        </span>
                      )}
                    </div>
                    {!monitor.enabled && (
                      <p style={{ fontSize: 14, color: 'var(--sub)', marginTop: 8, lineHeight: 1.6 }}>
                        오류 수집처가 설정되지 않았습니다. 지금은 오류가 서버 기록에만 남습니다.
                      </p>
                    )}
                    {monitor.enabled && monitor.reports && monitor.reports.failed > 0 && (
                      <p style={{ fontSize: 14, color: 'var(--danger)', marginTop: 8, lineHeight: 1.6 }}>
                        최근 오류 리포트 {monitor.reports.failed}건이 수집처에 접수되지 않았습니다.
                        {monitor.reports.lastFailure ? ` ${REPORT_FAILURE[monitor.reports.lastFailure]}` : ''}
                      </p>
                    )}
                    {monitor.enabled && monitor.reports && monitor.reports.failed === 0 && monitor.reports.sent === 0 && (
                      <p style={{ fontSize: 14, color: 'var(--sub)', marginTop: 8, lineHeight: 1.6 }}>
                        아직 전달된 리포트가 없습니다. 오류가 나지 않았다는 뜻입니다.
                      </p>
                    )}
                    {monitor.enabled && !monitor.reports && (
                      <p style={{ fontSize: 14, color: 'var(--sub)', marginTop: 8, lineHeight: 1.6 }}>
                        전달 결과는 관리 토큰으로 접속했을 때 표시됩니다.
                      </p>
                    )}
                    {/* 보여 준 수를 전부라고 말하지 않는다 (DS 31-3) — 이 수는 프로세스 메모리다. */}
                    {monitor.reports && (
                      <p style={{ ...S.tag, marginTop: 8 }}>
                        이 수는 지금 응답한 서버 1대가 센 값이며, 재시작하면 0부터 다시 셉니다.
                      </p>
                    )}
                  </>
                )}
              </div>
            </section>
          </>
        );
      })()}

      {tab === 'test' && (
        <div className="ac-split ac-split-test">
          {/* ── 좌: 입력 + 응답 분석 ── */}
          <div style={{ minWidth: 0 }}>
            <section style={S.card} aria-labelledby="ac-test-in">
              <h2 id="ac-test-in" style={{ ...S.h2, marginBottom: 4 }}>고객이 보낼 말</h2>
              <p style={{ ...S.tag, marginBottom: 8 }}>여기서 보낸 대화도 기록에 남습니다. 실제 고객 정보는 넣지 마세요.</p>
              {/* ── 어느 고객사 기준으로 시험하는가 (DS 36-3) ──
                  고객사마다 답변 근거로 쓰는 자료·문구·버튼이 다르다. 기준을 고르지 않으면 기본
                  구성으로만 시험하게 되어, 고객사 위젯에서 실제로 돌아온 답을 여기서 재현할 수 없다. */}
              {tenantList.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                  <label htmlFor="ac-test-tenant" style={{ ...S.tag, fontWeight: 700 }}>기준</label>
                  <select
                    id="ac-test-tenant"
                    className="ac-select"
                    value={testTenant}
                    onChange={(e) => setTestTenant(e.target.value)}
                  >
                    <option value="">{DEFAULT_TENANT_VIEW_LABEL}</option>
                    {tenantList.map((t) => (
                      <option key={t.id} value={t.id}>{t.name || t.id}</option>
                    ))}
                  </select>
                  <span style={S.tag}>
                    {testTenant
                      ? '고객사 전용 안내 자료, 문구로 답합니다(「고객사 자료」의 자료).'
                      : '「답변 지식」에 등록한 안내 자료로 답합니다.'}
                  </span>
                </div>
              )}
              <label htmlFor="ac-test-msg" className="ac-srhide">고객 메시지</label>
              <textarea
                id="ac-test-msg"
                style={{ ...S.input, minHeight: 84, marginBottom: 8 }}
                placeholder="예: 요금이 얼마인가요?"
                value={testInput}
                onChange={(e) => setTestInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !composingKey(e)) {
                    e.preventDefault();
                    runTest();
                  }
                }}
              />
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <button type="button" {...busyBtn(testBusy, testBusy, S.btn)} onClick={runTest}>
                  {testBusy ? '답변 기다리는 중…' : '보내기'}
                </button>
                <span style={S.tag}>Enter 로 보내고 Shift+Enter 로 줄을 바꿉니다.</span>
                {testLog.length > 0 && (
                  <button type="button" className="ac-linkbtn" style={{ marginLeft: 'auto' }} onClick={() => setTestLog([])}>기록 지우기</button>
                )}
              </div>
            </section>

            <section style={S.card} aria-labelledby="ac-test-why">
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8 }}>
                <h2 id="ac-test-why" style={S.h2}>왜 이렇게 답했나</h2>
                <span style={S.tag}>최근 답변부터</span>
              </div>
              {testLog.length === 0 ? (
                <p style={{ fontSize: 14, color: 'var(--mut)' }}>메시지를 보내면 어떤 자료, 규칙을 근거로 답했는지 여기에 표시됩니다.</p>
              ) : (
                testLog.map((t, i) => (
                  <div key={i} className="ac-why" data-latest={i === 0 ? 'true' : undefined}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink)', marginBottom: 6 }}>“{t.q}”</div>
                    <dl className="ac-dl">
                      {/* 보낼 때 고른 기준 — 지금 고른 것이 아니라 그때 보낸 것이다(DS 36-3). */}
                      <dt>기준</dt><dd>{t.basis || DEFAULT_TENANT_VIEW_LABEL}</dd>
                      <dt>주제</dt><dd>{t.intentLabel || UNNAMED_TOPIC}</dd>
                      <dt>근거</dt><dd>{sourceView(t.source)}{t.citation ? `, ${t.citation.source}` : ''}</dd>
                      {t.citation && (<><dt>인용</dt><dd style={{ color: 'var(--sub)' }}>“{t.citation.snippet}”</dd></>)}
                      {/* 비율을 적는 자는 한 곳이다 (DS 67-1) — 엔진 값은 0.01 자리로 이미
                          떨어져 있어 종전 식도 거짓말을 하지 않았지만, 같은 일을 두 벌로 두면
                          다음에 값의 자릿수가 바뀔 때 이 자리만 남는다. */}
                      {t.confidence !== undefined && (<><dt>확신도</dt><dd>{percentLabel(t.confidence, 1) ?? MEASURING} <span style={{ color: 'var(--mut)' }}>(엔진 판정값)</span></dd></>)}
                    </dl>
                  </div>
                ))
              )}
            </section>
          </div>

          {/* ── 우: 고객에게 보이는 화면 미리보기 ── */}
          <div style={{ minWidth: 0 }}>
            {/* 고른 기준의 상담창 모습으로 보여준다 — 브랜드색·헤더 한 글자는 위젯이 받는 공개
                설정값 그대로다(DS 36-3). 종전에는 이음 기준으로 시험해도 헤더가 고원이었고,
                그 화면이 자기를 「실제 상담창과 같은 답변」이라 말했다. */}
            {(() => {
              const sel = testTenant ? tenantList.find((t) => t.id === testTenant) : undefined;
              return (
            <section
              className="ac-sticky ac-preview"
              aria-label="상담창 미리보기"
              style={sel?.brandColor ? ({ '--brand': sel.brandColor } as CSSProperties) : undefined}
            >
              <div className="ac-preview-head">
                <span className="ac-preview-avatar" aria-hidden="true">{sel?.badge || 'G'}</span>
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: 800 }}>{sel ? `${sel.name} 안내 챗봇` : 'GOWON Chat'}</span>
                  <span style={{ display: 'block', fontSize: 13, opacity: .88 }}>미리보기, {testTenantName} 기준</span>
                </span>
                <span className="ac-preview-ai"><span aria-hidden="true">●</span> AI가 응대합니다</span>
              </div>
              <div ref={previewRef} className="ac-preview-body" role="log" aria-live="polite" aria-label="미리보기 대화" {...scrollFocusProps(previewScrolls)}>
                <div className="ac-pv-bot">안녕하세요! 무엇을 도와드릴까요?</div>
                {testLog.slice().reverse().map((t, i) => (
                  <div key={i} className="ac-pv-turn">
                    <div className="ac-pv-user">{t.q}</div>
                    <div className="ac-pv-bot">
                      {t.reply}
                      {t.citation && <span className="ac-pv-cite">근거: {t.citation.source}</span>}
                    </div>
                  </div>
                ))}
                {testBusy && (
                  <div role="status" className="ac-pv-bot" aria-label="답변을 작성하고 있습니다">
                    <span className="gw-dot" /> <span className="gw-dot" /> <span className="gw-dot" />
                  </div>
                )}
                <div ref={testEndRef} />
              </div>
              <div className="ac-preview-foot">
                {sel
                  ? `${sel.name} 고객에게는 이렇게 보입니다. 이 고객사의 안내 자료는 파일이 원본이라 콘솔에서 고칠 수 없습니다(「고객사 자료」에서 확인).`
                  : '고객에게는 이렇게 보입니다. 문구를 바꾸려면 「답변 지식」이나 「답변 규칙」에서 수정하세요.'}
              </div>
            </section>
              );
            })()}
          </div>
        </div>
      )}

      {tab === 'test' && <TestCasesPanel call={testcasesCall} tenantIds={tenantList.map((t) => t.id)} onDirty={onPanelDirty} />}

      {tab === 'install' && (
        <section style={S.card} aria-label="설치">
          <h2 style={{ fontSize: 15 }}>사이트에 상담창 붙이기</h2>
          <p style={{ fontSize: 14, color: 'var(--sub)', lineHeight: 1.7, margin: '8px 0 12px' }}>
            아래 한 줄을 홈페이지 <code>&lt;body&gt;</code> 끝에 넣으면 상담창이 나타납니다. 닫혀 있을 때는 버튼만 차지하므로 기존 페이지 클릭을 방해하지 않습니다.
          </p>
          {/* ── 보낼 한 줄을 고른 대로 만든다 (DS 59-3) ──
              종전에는 기본 한 줄만 주고 고객사·위치·여백은 아래 표를 보고 손으로 붙이게 했다.
              식별자를 손으로 적다 틀리면 상담창은 멀쩡히 뜨고 **고객사 안내 자료가 아닌 기본
              구성**으로 답한다 — 화면에서는 보이지 않는 사고라, 애초에 손으로 적지 않게 한다. */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 12 }}>
            <label htmlFor="ac-install-tenant" style={{ ...S.tag, fontWeight: 700 }}>고객사</label>
            <select
              id="ac-install-tenant"
              className="ac-select"
              value={installTenant}
              onChange={(e) => setInstallTenant(e.target.value)}
            >
              <option value="">{DEFAULT_TENANT_VIEW_LABEL}</option>
              {tenantList.map((t) => (
                <option key={t.id} value={t.id}>{t.name || t.id}</option>
              ))}
            </select>
            <label htmlFor="ac-install-side" style={{ ...S.tag, fontWeight: 700 }}>위치</label>
            <select
              id="ac-install-side"
              className="ac-select"
              value={installSide}
              onChange={(e) => setInstallSide(e.target.value === 'left' ? 'left' : 'right')}
            >
              <option value="right">오른쪽 아래</option>
              <option value="left">왼쪽 아래</option>
            </select>
            <label htmlFor="ac-install-gap" style={{ ...S.tag, fontWeight: 700 }}>여백</label>
            <input
              id="ac-install-gap"
              type="number"
              inputMode="numeric"
              min={0}
              max={INSTALL_OFFSET_MAX}
              // 한 줄에 라벨·고르개와 나란히 서는 칸이라 공통 입력칸의 아래 여백은 덜어낸다
              // (그대로 두면 375px 에서 줄이 접힐 때 이 칸만 위로 떠 보인다).
              style={{ ...S.input, width: 92, marginBottom: 0 }}
              value={installGap}
              onChange={(e) => setInstallGap(e.target.value)}
            />
            <span style={S.tag}>px, 0~{INSTALL_OFFSET_MAX}</span>
          </div>
          <p style={{ ...S.tag, marginBottom: 8 }}>
            {installTenant
              ? '고른 고객사의 안내 자료, 문구, 색으로 답합니다.'
              : '「답변 지식」에 등록한 안내 자료로 답합니다.'}
          </p>
          {/* 한 줄짜리 스니펫이라 좁은 화면에서는 반드시 넘친다 — 마우스 휠 없이도 끝까지 볼 수 있어야 한다. */}
          <ScrollX label="설치 코드">
            <pre style={{ background: 'var(--ink)', color: 'var(--line)', fontSize: 13, borderRadius: 'var(--r-sm)', padding: '12px 16px', margin: 0, width: 'max-content', minWidth: '100%' }}>
              <code>{installSnippet(origin, installOpts)}</code>
            </pre>
          </ScrollX>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            <button
              style={S.btn}
              onClick={async () => {
                try {
                  // 복사하는 것은 **화면에 보이는 그 줄**이다(같은 함수·같은 값).
                  await navigator.clipboard.writeText(installSnippet(origin, installOpts));
                  setCopied('설치 코드를 복사했습니다.');
                } catch {
                  setCopied('복사에 실패했습니다. 코드를 직접 선택해 복사해 주세요.');
                }
              }}
            >
              설치 코드 복사
            </button>
            <ExternalLink href="/" label="동작 화면 보기" style={{ ...S.btnGhost, display: 'inline-flex', alignItems: 'center' }} />
          </div>
          {copied && <p role="status" style={{ fontSize: 13, color: 'var(--brand-600)', marginTop: 8 }}>{copied}</p>}

          <h3 style={{ fontSize: 14, fontWeight: 800, margin: '20px 0 8px' }}>선택 옵션</h3>
          {/* 콘솔의 다른 표와 같은 규격(.ac-table)을 쓴다 — 여기만 테두리·여백을 따로 적어 두면
              표 규격을 손볼 때 이 화면만 어긋난다(DS 6-2 「단일 출처」와 같은 종류, DS 9-2). */}
          <ScrollX label="설치 선택 옵션">
            <table className="ac-table">
              <caption className="ac-srhide">설치 선택 옵션</caption>
              <thead>
                <tr>
                  <th scope="col" style={{ width: 150 }}>옵션</th>
                  <th scope="col">설명</th>
                </tr>
              </thead>
              <tbody>
                {INSTALL_OPTIONS.map(([opt, desc]) => (
                  <tr key={opt}>
                    <td><code style={{ whiteSpace: 'nowrap' }}>{opt}</code></td>
                    <td style={{ color: 'var(--sub)' }}>{desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollX>
          <p style={{ ...S.tag, marginTop: 8, lineHeight: 1.7 }}>
            값을 손으로 고쳐 넣을 때 형식이 맞지 않으면 상담창은 그대로 뜨되, 무엇을 어떤 값으로 대신했는지
            설치한 페이지의 브라우저 개발자 도구 콘솔에 한국어로 적습니다. 인쇄할 때는 상담창이 종이에 찍히지
            않습니다(필요하면 고객사 CSS 에서 <code>#gowon-chat-frame</code> 으로 고를 수 있습니다).
          </p>
          <p style={{ ...S.tag, marginTop: 12 }}>
            설치 코드는 운영자용 정보라 홈페이지에는 표시하지 않습니다. 이 화면에서만 확인해 주세요.
          </p>
        </section>
      )}
        </main>
      </div>

      {ticketId && (() => {
        const t = tickets.find((x) => x.id === ticketId);
        if (!t) return null;
        return (
          <TicketDrawer
            ticket={t}
            hasConversation={recentTurns.some((r) => r.sessionId === t.sessionId)}
            busy={ticketBusy}
            onClose={closeTicket}
            onStatus={(st) => patchTicket(t.id, st)}
            onOpenConversation={() => {
              const from = ticketReturnRef.current;
              closeTicket();
              openDrawer(t.sessionId, from);
            }}
            closeRef={ticketCloseRef}
          />
        );
      })()}

      {accountId && (() => {
        const a = accounts.find((x) => x.id === accountId);
        if (!a) return null;
        return (
          <AccountDrawer
            account={a}
            partnerName={(id) => (id ? partners.find((p) => p.id === id)?.name ?? missingPartnerName(id) : '직접 계약')}
            canWrite={canWrite}
            onClose={closeAccount}
            onEdit={() => { closeAccount(); editAccount(a); }}
            closeRef={accountCloseRef}
          />
        );
      })()}

      {drawerSession && (
        <ConversationDrawer
          sessionId={drawerSession}
          turns={recentTurns
            .filter((t) => t.sessionId === drawerSession)
            .slice()
            .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())}
          kept={sessionTurns[drawerSession] ?? 0}
          ticket={tickets.find((tk) => tk.sessionId === drawerSession)}
          onClose={closeDrawer}
          onOpenTicket={() => {
            closeDrawer();
            goTab('esc');
          }}
          closeRef={drawerCloseRef}
        />
      )}

      {/* 되돌릴 수 없는 동작 확인 — 삭제·초기화는 전부 이 대화상자를 거친다(DS 5-4). */}
      {confirmReq && <ConfirmDialog req={confirmReq} />}

      {/* 저장·삭제 결과 알림(토스트) — 화면 어디에 있든 같은 자리에서 알린다.
          실패는 성공과 다르게 말한다(DS 29-2): 머물러 있고, 아이콘·색이 다르고,
          스크린리더가 읽던 것을 끊고 먼저 읽는다(`role="alert"`). `key` 는 같은 문장이
          연달아 올 때 다시 읽히게 하는 장치다. */}
      {notice && (
        <div
          key={notice.seq}
          className={notice.kind === 'fail' ? 'ac-toast ac-toast-fail' : 'ac-toast'}
          role={notice.kind === 'fail' ? 'alert' : 'status'}
          aria-live={notice.kind === 'fail' ? 'assertive' : 'polite'}
        >
          {notice.kind === 'fail' && (
            <svg className="ac-toast-icon" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7.5v5.5M12 16.4v.2" strokeLinecap="round" />
            </svg>
          )}
          <span className="ac-toast-msg">{notice.msg}</span>
          {notice.kind === 'fail' && (
            <button type="button" className="ac-toast-x" onClick={dismissNotice} aria-label="알림 닫기">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
