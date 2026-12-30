// 지식 문서 인제스트 — 텍스트/마크다운 문서를 청크로 나눠 KB 후보로 변환한다.
// 벡터 검색·임베딩 없이(비용·의존성 0) 제목 계층 + 문단 경계로 자르고 키워드를 뽑는 방식.
// [승인 필요] 임베딩 기반 시맨틱 검색·외부 스토리지 업로드 — 전까지 서버 메모리·관리 콘솔 등록만.
import type { KBEntry } from '@/lib/knowledge';
import { cut, cutEnd, ellipsize, KB_QUESTION_LEN, KB_SOURCE_LEN, KEYWORD_LEN } from '@/lib/limits';
import { compact, overlapsTerm, toNfc } from '@/lib/normalize';
import { compareText } from '@/lib/order';
import {
  bulletLine,
  readsAsSentence,
  splitSentences,
  stripAddresses,
  stripInlineMarks,
  tableCells,
  tableLines,
} from '@/lib/prose';

export const MAX_DOC_CHARS = 100_000;

/**
 * 문서에서 떠온 **첫머리**를 보일 글자 수 — 대표 질문·빠진 조각 미리보기가 같은 수를 쓴다
 * (DS 62-2). 종전에는 한 쪽이 `slice(0, 39)`(결과 40자), 다른 쪽이 `slice(0, 40)`
 * (결과 41자)였고 주석에는 둘 다 「40자」라 적혀 있었다.
 */
export const DOC_HEAD_LEN = 40;
export const DEFAULT_CHUNK_CHARS = 500;
export const MIN_CHUNK_CHARS = 40;

/**
 * 운영자가 고를 수 있는 **「한 항목 길이」의 범위** (DS 65-1).
 *
 * 바로 위 `MIN_CHUNK_CHARS` 와는 **다른 수**다 — 그쪽은 「이보다 짧은 조각은 앞 조각에
 * 붙인다」는 내부 기준이고, 이쪽은 화면이 묻고 운영자가 적는 값의 한계다. 이름이 비슷해
 * 서로를 가렸다.
 *
 * 종전에는 이 두 수가 라우트 안에 `Math.min(Math.max(…, 120), 2000)` 으로 손으로 적혀
 * 있었고 콘솔에 또 한 벌 적혀 있었다. 라우트는 HTTP 메서드·설정 외 export 가 금지되어
 * (★ 안전 원칙) **다른 곳이 가져다 쓸 수 없는 자리**다 — 38차가 웹 발화 상한에서 본 것과
 * 같은 자리이고, 그래서 상한이 자리마다 손으로 적히면 갈라지는지 아무도 알 수 없다.
 */
export const CHUNK_CHARS_MIN = 120;
export const CHUNK_CHARS_MAX = 2000;

export interface DocChunk {
  /** 문서 내 순번(1부터) */
  index: number;
  /** 이 청크가 속한 제목 경로(예: "요금 안내 > 할인"). 제목이 없으면 빈 문자열. */
  heading: string;
  text: string;
  /** 표(엑셀) 한 행에서 온 조각이면 「머리글: 값」 쌍 (B16). 일반 글이면 없다. */
  fields?: [string, string][];
  /** 문장형 소개 글에서 문장(묶음) 하나를 한 대목으로 나눈 조각이면 true (B62). */
  solo?: boolean;
}

/** 「머리글: 값」 한 줄 — 엑셀 가져오기(`xlsxToText`)가 행마다 이렇게 적는다 (B16). */
const RECORD_LINE = /^([^:\n]{1,20}?)\s*:\s+(\S.*)$/;
function recordFields(lines: string[]): [string, string][] | null {
  const out: [string, string][] = [];
  for (const l of lines) {
    const m = l.trim().match(RECORD_LINE);
    if (!m || /^https?$/i.test(m[1])) return null;
    out.push([m[1].trim(), m[2].trim()]);
  }
  return out.length ? out : null;
}
/** 질문 열·답변 열 이름 — 질문 열은 대표 질문, 답변 열은 답이 된다 (B16). */
const QUESTION_KEY = /^(질문|문의|물음|자주\s*묻는\s*질문|q|question)$/i;
const ANSWER_KEY = /^(답변|답|응답|a|answer)$/i;

/**
 * 「Q. 주차 되나요?」 / 「A. 건물 지하…」 꼴의 질문·답 표시 (B21 체험, B22 자료 가져오기가 함께 쓴다).
 * 「문의:」, 「답례품」처럼 「문」·「답」으로 시작하는 말은 표시가 아니다.
 */
export const QA_Q = /^(?:[Qq]\s*\d*\s*[.:)：]|질문\s*\d*\s*[:：)]|문\s*\d*\s*[).:：])\s*/;
export const QA_A = /^(?:[Aa]\s*\d*\s*[.:)：]|답변\s*\d*\s*[:：)]|답\s*\d*\s*[).:：])\s*/;
/** 질문 줄 안에 이어 적은 답(「Q. 콘센트 있나요? A. 창가 자리마다…」) */
export const QA_A_INLINE = /\s(?:[Aa]\s*\d*\s*[.:)：]|답변\s*\d*\s*[:：)]|답\s*\d*\s*[):：])\s*/;

/**
 * B22(12-29): 「Q. … / A. …」 FAQ 글을 엑셀 행과 같은 「질문: … / 답변: …」 문단으로 바꾼다 — 그러면 B16 의 행 처리가
 * 쌍마다 자료 한 건(대표 질문은 그 질문, 답은 답 글만)으로 만든다. 종전에는 빈 줄 없이 적은 다섯 쌍이 자료 한 건이 되어
 * 어느 질문에나 다섯 쌍을 이어 붙인 글이 나갔다.
 * 답은 다음 질문이나 제목 앞까지 한 덩이(여러 줄은 한 줄로 잇는다). 답이 없는 질문은 질문 글만으로 자료를 만들지 않는다.
 * 질문 표시가 두 줄 이상일 때만 바꾼다(한 쌍뿐이면 행으로 보지 않는 B16 과 같다).
 */
export function qaToRows(text: string): string {
  if (qaQuestionCount(text) < 2) return text;
  const segs = parseQa(text);
  // 표시 없는 물음표 질문(B23)은 답이 두 줄을 넘는 쌍이 있으면 FAQ 로 보지 않는다 — 홍보 글의 「고민이신가요?」 아래
  // 영업시간·주차 줄이 한 자료의 답으로 묶였다(B23 다시 봄). 그때는 글 그대로(B23 전과 같다).
  if (segs.some((s) => s.kind === 'pair' && s.plain && s.a.length > 2)) return text;
  const out: string[] = [];
  for (const s of segs) {
    if (s.kind === 'line') out.push(s.line);
    else if (s.kind === 'record') out.push('', ...s.lines, '');
    else {
      const a = s.a.join(' ').replace(/\s+/g, ' ').trim();
      if (s.q && a) out.push('', `질문: ${s.q}`, `답변: ${a}`, '');
    }
  }
  return out.join('\n');
}

/**
 * 질문 답변 글을 읽은 조각 — 그대로 둘 줄, 질문과 답 한 쌍, 엑셀 한 행(B22 다시 봄).
 * `record` 는 「번호: 1 / 질문: … / 답변: …」처럼 머리글이 겹치지 않는 「머리글: 값」 줄만으로 된 문단이다.
 */
export type QaSeg =
  | { kind: 'line'; line: string }
  | { kind: 'pair'; q: string; a: string[]; plain?: boolean }
  | { kind: 'record'; lines: string[]; q: string; a: string };

/**
 * B24(12-29): 「[주차 안내]」, 「■ 주차」, 「▶ 오시는 길」, 「【가격】」처럼 괄호나 기호로 단 제목 줄의 제목 글. 제목이 아니면 null.
 * 숫자가 든 줄(「● 커트 2만 원」)과 문장으로 끝나는 줄은 제목이 아니다. 다음 글 줄도 같은 꼴이면(목록) 쓰는 쪽에서 뺀다.
 * 체험(`tryAnswer.ts`)과 자료 가져오기(`labelsToHeadings`)가 함께 쓴다.
 */
const LABEL_LINE = /^(?:\[([^\]\d]{1,30})\]|【([^】\d]{1,30})】|〔([^〕\d]{1,30})〕|<([^>\d]{1,30})>|〈([^〉\d]{1,30})〉|[■□▶▷►●○◆◇★☆▣◎◈]\s*([^\d]{1,30}))$/;
export function labelOf(t: string): string | null {
  const m = LABEL_LINE.exec(t);
  if (!m) return null;
  const label = m.slice(1).find((x) => x !== undefined)?.trim() ?? '';
  // 한글이 없는 것(「<br>」, 「[x]」)은 제목이 아니다
  return label && /[가-힣]/.test(label) && !/[.。!?？]$/.test(label) ? label : null;
}

/**
 * B24 콘솔 쪽(12-29): 괄호·기호 제목 안내문을 올리면 글 전체가 자료 한 건이 되어 어느 질문에나 전체가 나가고, 「주차」는 검색어
 * 여덟 칸에도 들지 않았다. 그런 제목 줄을 가장 아래 단계 제목(`######`)으로 바꿔 제목마다 자료 한 건이 되게 한다(있던 `#` 제목
 * 아래에 들어간다). 다음 글 줄이 없거나 같은 꼴(목록)이면 그대로 둔다.
 */
export function labelsToHeadings(text: string): string {
  const lines = text.split('\n');
  return lines
    .map((line, i) => {
      const label = labelHeadingAt(lines, i);
      return label ? `###### ${label}` : line;
    })
    .join('\n');
}

/**
 * `lines[i]` 가 괄호·기호 제목 줄이면 제목 글, 아니면 null. 다음 글 줄이 있고 제목 꼴도 `#` 제목도 아니어야 하며,
 * 앞이나 뒤의 글 줄이 같은 기호로 시작하면(「● 주차 가능 / ● 포장 가능」) 목록이라 제목이 아니다.
 */
export function labelHeadingAt(lines: string[], i: number): string | null {
  const t = lines[i].trim();
  const label = labelOf(t);
  if (!label) return null;
  const mark = t[0];
  let prev = '';
  for (let k = i - 1; k >= 0; k -= 1) if (lines[k].trim()) { prev = lines[k].trim(); break; }
  const next = lines.slice(i + 1).find((l) => l.trim())?.trim() ?? '';
  if (!next || labelOf(next) || HEADING_RE.test(next)) return null;
  if (next[0] === mark || prev[0] === mark) return null;
  return label;
}

/** 답 다음에 빈 줄을 두고 이어 적어도 답으로 보는 줄(목록) */
const LIST_LINE = /^(?:[-•·*▪◦]\s|\d{1,2}[.)]\s)/;

/**
 * B23(12-29): 「Q.」 표시 없이 물음표로 끝나는 질문 줄 다음에 답을 적은 FAQ(「주차 되나요?」 / 「건물 지하에 2시간…」,
 * 「1. 포장 되나요?」, 같은 줄 「주차 되나요? 지하 2대」)는 질문 줄이 그대로 답으로 나갔다. 질문 표시가 하나도 없는 글에서는
 * 이런 줄을 질문 표시로 본다. 주소(`?x=1`)·목록·제목 줄은 아니다.
 */
const PLAIN_Q = /^(?:\d{1,2}[.)]\s*)?([^?？\n]{2,80}[?？])(?:\s+(\S.*))?$/;
function plainQuestion(t: string): { q: string; a: string } | null {
  if (!t || /https?:|www\./i.test(t) || HEADING_RE.test(t) || /^[-•·*▪◦]\s/.test(t)) return null;
  const m = PLAIN_Q.exec(t);
  return m ? { q: m[1].trim(), a: (m[2] ?? '').trim() } : null;
}

/** 표시 없는 질문 줄 가운데 답이 붙은 것(같은 줄 답, 또는 다음 글 줄이 질문·제목이 아님)의 수 */
function plainQaCount(lines: string[]): number {
  let n = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const p = plainQuestion(lines[i].trim());
    if (!p) continue;
    if (p.a) { n += 1; continue; }
    const next = lines.slice(i + 1).find((l) => l.trim())?.trim() ?? '';
    if (next && !plainQuestion(next) && !HEADING_RE.test(next)) n += 1;
  }
  return n;
}

/** 질문 표시 줄의 수 — 「Q.」 같은 표시가 있으면 그 수, 없으면 답이 붙은 물음표 질문 줄의 수(B23). */
export function qaQuestionCount(text: string): number {
  const lines = text.split('\n');
  const marked = lines.filter((l) => QA_Q.test(l.trim())).length;
  return marked || plainQaCount(lines);
}

/**
 * 체험(`tryAnswer.ts`, B21)과 자료 가져오기(`qaToRows`, B22)가 함께 쓰는 질문 답변 읽기.
 *
 * B22 다시 봄(12-29)에서 고친 것:
 * - 엑셀·CSV 의 질문 답변 표에 「번호」, 「분류」, 「비고」 열이 있으면 「질문:」 줄만 질문 표시로 보고 다음 행의
 *   「번호: 2」를 앞 행 답에 붙였고, 첫 행의 「번호: 1」은 그것만으로 자료 한 건이 됐다. 머리글이 겹치지 않는
 *   「머리글: 값」 문단은 한 행으로 그대로 둔다(B16 행 처리가 답변 열만 답으로 쓴다).
 * - 마지막 답 뒤에 빈 줄을 두고 적은 꼬리 글(「그 밖의 문의는 02-…」)이 마지막 답에 붙었다. 답이 있는 뒤의 빈 줄
 *   다음에 질문·답 표시도 목록도 아닌 줄이 오면 쌍을 닫고 그 줄은 일반 글로 둔다.
 * - 「Q. 비타민 A. 들어 있나요?」처럼 질문 안의 「A.」를 답 표시로 읽어 질문이 「비타민」이 됐다. 같은 줄에 이어 적은
 *   답은 앞이 물음표로 끝나거나 다음 줄에 답 표시가 없을 때만 떼어 낸다.
 */
export function parseQa(text: string): QaSeg[] {
  const lines = text.split('\n');
  const segs: QaSeg[] = [];
  // 엑셀 한 행처럼 보이는 문단(빈 줄로 나뉜 줄 묶음)의 첫 줄 자리 → 끝 자리
  const records = new Map<number, number>();
  for (let i = 0; i < lines.length; ) {
    if (!lines[i].trim()) { i += 1; continue; }
    let j = i;
    while (j < lines.length && lines[j].trim()) j += 1;
    const fields = j - i >= 2 ? recordFields(lines.slice(i, j)) : null;
    if (fields) {
      const keys = fields.map(([k]) => k.toLowerCase());
      if (new Set(keys).size === keys.length && fields.some(([k]) => QUESTION_KEY.test(k))) records.set(i, j);
    }
    i = j;
  }
  let cur: { q: string; a: string[]; gap: boolean } | null = null;
  const close = () => {
    if (cur) segs.push(plain ? { kind: 'pair', q: cur.q, a: cur.a, plain: true } : { kind: 'pair', q: cur.q, a: cur.a });
    cur = null;
  };
  const nextLine = (from: number) => {
    for (let k = from; k < lines.length; k += 1) if (lines[k].trim()) return lines[k].trim();
    return '';
  };
  // 질문 표시가 하나도 없으면 물음표로 끝나는 줄을 질문 표시로 본다(B23).
  const plain = !lines.some((l) => QA_Q.test(l.trim())) && plainQaCount(lines) > 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const t = line.trim();
    const end = records.get(i);
    if (end !== undefined) {
      close();
      const block = lines.slice(i, end);
      const fields = recordFields(block) ?? [];
      const a = fields.find(([k]) => ANSWER_KEY.test(k))?.[1] ?? '';
      const q = fields.find(([k, v]) => QUESTION_KEY.test(k) && /[가-힣a-z]/i.test(v) && (a || !/^문의$/.test(k)))?.[1] ?? '';
      segs.push({ kind: 'record', lines: block, q, a });
      i = end - 1;
      continue;
    }
    if (HEADING_RE.test(t)) {
      close();
      segs.push({ kind: 'line', line });
      continue;
    }
    if (QA_Q.test(t)) {
      close();
      const body = t.replace(QA_Q, '');
      const m = QA_A_INLINE.exec(body);
      if (m && (/[?？]$/.test(body.slice(0, m.index).trim()) || !QA_A.test(nextLine(i + 1)))) {
        const rest = body.slice(m.index + m[0].length).trim();
        cur = { q: body.slice(0, m.index).trim(), a: rest ? [rest] : [], gap: false };
      } else {
        cur = { q: body.trim(), a: [], gap: false };
      }
      continue;
    }
    const pq = plain ? plainQuestion(t) : null;
    if (pq) {
      close();
      cur = { q: pq.q, a: pq.a ? [pq.a] : [], gap: false };
      continue;
    }
    if (cur) {
      const c = cur as { q: string; a: string[]; gap: boolean };
      if (!t) {
        if (c.a.length) c.gap = true;
        continue;
      }
      if (!(c.gap && !QA_A.test(t) && !LIST_LINE.test(t))) {
        c.a.push(t.replace(QA_A, ''));
        continue;
      }
      close();
      segs.push({ kind: 'line', line: '' });
    }
    segs.push({ kind: 'line', line });
  }
  close();
  return segs;
}

export interface ChunkOptions {
  /**
   * 한 조각의 길이 **상한**(문자) — 운영자가 「한 항목 길이」로 고르는 값이다 (DS 74-2).
   *
   * 종전 주석은 「목표 길이 … 초과할 수 있다」였고, 실제로는 **얼마든지** 초과했다: 빈 줄 없이
   * 붙여 넣은 약관 한 덩이는 문단이 하나라 조각도 하나다(돌려서 받아 냈다 — 500자로 고른
   * 7,500자 문서가 7,499자 한 조각이 됐고, 그 글이 그대로 자료의 답변이 되어 고객 말풍선에
   * 한 덩이로 나갔다). 운영자가 미리보기에서 눈으로 확인하는 수가 이 값이므로, 이제는 **넘지
   * 않는다** — 문단이 길면 문장 경계에서, 한 문장이 그보다 길면 글자 경계에서 나눈다.
   */
  maxChars?: number;
  /** 이보다 짧은 청크는 앞 청크에 합친다(합쳐도 상한을 넘지 않을 때만). */
  minChars?: number;
}

const HEADING_RE = /^(#{1,6})\s+(.*\S)\s*$/;
/** "1. 제목", "1.2 제목", "제1조 (목적)" 형태의 번호 제목 */
const NUMBERED_HEADING_RE = /^(?:제?\s?\d+(?:[.\-]\d+)*\s?(?:조|장|절)?[.)]?)\s+\S.{0,60}$/;

/**
 * 이 줄이 제목인가.
 *
 * `#` 은 글쓴이가 손으로 적은 표시라 그대로 믿는다. **번호 매김은 믿을 수 없다** (DS 66-1) —
 * 제목에도 붙고 목록 항목에도 붙는다. 종전에는 번호로 시작하는 줄을 전부 제목으로 읽었는데,
 * 제목으로 읽은 줄은 `chunkDocument` 에서 **본문에 담기지 않는다**(제목 경로로만 남는다).
 * 그래서 한국어 문서에 가장 흔한 모양 — 번호 매긴 규정·FAQ 목록 — 이 통째로 사라졌다:
 *
 *     환불 규정
 *     1. 구매 후 7일 이내에는 전액 환불됩니다.   ← 세 줄 모두 제목으로 읽혀
 *     2. 7일이 지나면 사용 기간을 제외합니다.      지식베이스에 남는 것은
 *     3. 프로모션 상품은 환불되지 않습니다.        「환불 규정」 넉 자뿐이었다
 *
 * 「빠진 조각」(DS 58-3)도 이것을 세지 않는다 — 조각이 **만들어지지 않았기** 때문이다. 목록만
 * 있는 문서는 조각이 0개가 되어 「본문이 너무 짧거나 키워드가 없습니다」로 거절됐다(DS 42-3 이
 * 분해형 한글에서 들었던 그 말이다 — 멀쩡한 문서를 올린 운영자가 사실이 아닌 사유를 읽는다).
 * 날짜로 시작하는 줄(`2026. 10. 25. 기준으로 …`)도 같은 길로 사라졌다.
 *
 * 그래서 번호 뒤에 **남은 글이 문장으로 읽히면 본문**으로 둔다(`lib/prose.readsAsSentence`).
 * 애매하면 본문이다 — 제목을 놓치면 제목 경로 한 줄이 비지만, 본문을 제목이라 읽으면 글이
 * 사라진다.
 */
function isHeadingLine(line: string): { level: number; title: string } | null {
  const md = line.match(HEADING_RE);
  if (md) return { level: md[1].length, title: md[2].trim() };
  const t = line.trim();
  if (t && t.length <= 70 && NUMBERED_HEADING_RE.test(t) && !readsAsSentence(t)) {
    return { level: 2, title: t };
  }
  return null;
}

/**
 * 번호로 시작하는 **목록 항목** 줄인가 — 제목 판정을 지난 뒤에 묻는다 (DS 66-1).
 *
 * 왜 따로 보는가: 본문 줄은 빈 줄까지 모아 **한 줄로 이어 붙인다**(`buf.join(' ')`). 그러면
 * 되살린 목록이 「1. … 2. … 3. …」 한 덩이가 되어, 고객이 받는 답변에서 번호가 줄바꿈을
 * 잃는다(규정·절차는 번호가 곧 읽는 순서다). 항목 하나를 **한 문단으로** 세워 두면 조각
 * 안에서 줄바꿈이 그대로 남고, 목록이 길면 「한 항목 길이」 기준으로 조각이 갈린다.
 */
const LIST_ITEM_RE = /^제?\s?\d+(?:[.\-]\d+)*\s?(?:조|장|절)?[.)]\s+\S/;

/** 금액·시각·비율이 든 줄 — 제목이 아니라 값이다(「1. 커트 20,000원」, 「1. 평일 10:00~20:00」). */
// 수와 「원·시」 사이가 띄어 있으면 뒤에 한글이 붙지 않을 때만 값이다 — 「1.2 시스템」, 「3.1 원인 분석」, 「2 시설 안내」는 제목이다(B15 다시 봄).
const VALUE_IN_LINE = /\d[\d,]*\s*(?:만|천)\s*원|\d[\d,]*원|\d[\d,]*\s+원(?![가-힣])|\d{1,2}:\d{2}|\d+시(?!간)|\d+\s+시(?![가-힣])|\d+(?:\.\d+)?\s*%/;
const NUMBER_HEAD = /^제?\s?(\d+(?:[.\-]\d+)*)/;

function numberOf(line: string): string {
  return (line.trim().match(NUMBER_HEAD)?.[1] ?? '').replace(/-/g, '.');
}

/**
 * 번호 제목처럼 생겼지만 **본문으로 둘 줄**과, 본문 없이 끝나는 `#` 제목을 미리 가린다 (B15).
 *
 * `isHeadingLine` 은 한 줄만 보므로 짧은 번호 목록(「1. 커트 20,000원 / 2. 염색 50,000원」)을 제목으로
 * 읽었고, 제목은 본문에 담기지 않아 값이 조용히 사라졌다(빠진 조각 0건이라 성공으로 보였다). 앞뒤 줄을 함께 본다:
 *  ① 금액·시각·비율이 들었으면 본문
 *  ② 번호 줄이 두 줄 이상 이어지면 본문(「1. 개요」 밑의 「1.1 배경」처럼 아래 단계 번호가 오면 제목 계층)
 *  ③ 뒤에 본문 없이 다음 제목이나 글 끝이 오면 본문
 * `#` 제목은 글쓴이 표시라 제목으로 두되, 뒤에 본문 없이 같은 단계 이상의 제목이나 글 끝이 오면 제목 글을 본문으로도 담는다.
 */
function bodyLikeHeadings(lines: string[]): { numbered: Set<number>; emptyMd: Set<number> } {
  const kind = lines.map((l) => {
    if (!l.trim() || tableCells(l)) return null;
    const md = l.match(HEADING_RE);
    if (md) return { md: true, level: md[1].length, num: '' };
    return isHeadingLine(l) ? { md: false, level: 2, num: numberOf(l) } : null;
  });
  const next = (i: number) => {
    for (let j = i + 1; j < lines.length; j += 1) if (lines[j].trim()) return j;
    return -1;
  };
  const prev = (i: number) => {
    for (let j = i - 1; j >= 0; j -= 1) if (lines[j].trim()) return j;
    return -1;
  };
  const childOf = (parent: string, child: string) => !!parent && !!child && child.startsWith(`${parent.replace(/\.$/, '')}.`);
  const numbered = new Set<number>();
  kind.forEach((k, i) => {
    if (!k || k.md) return;
    const p = prev(i);
    const n = next(i);
    const pk = p >= 0 ? kind[p] : null;
    const nk = n >= 0 ? kind[n] : null;
    if (VALUE_IN_LINE.test(lines[i])) numbered.add(i);
    else if (pk && !pk.md && !childOf(pk.num, k.num) && !childOf(k.num, pk.num)) numbered.add(i);
    else if (nk && !nk.md && !childOf(k.num, nk.num) && !childOf(nk.num, k.num)) numbered.add(i);
  });
  const emptyMd = new Set<number>();
  kind.forEach((k, i) => {
    if (!k) return;
    const n = next(i);
    const nk = n >= 0 ? kind[n] : null;
    const isHead = (j: number) => kind[j] && (kind[j]!.md || !numbered.has(j));
    if (k.md) {
      // 뒤가 글 끝이거나, 같은 단계 이상의 제목이면 본문이 없다(아래 단계 제목이 오면 큰 제목이다).
      // 번호 제목은 `#` 제목 밑의 단계로 본다.
      if (n < 0 || (nk && nk.md && nk.level <= k.level)) emptyMd.add(i);
    } else if (!numbered.has(i) && (n < 0 || (isHead(n) && !(nk && !nk.md && childOf(k.num, nk.num))))) {
      numbered.add(i);
    }
  });
  return { numbered, emptyMd };
}

function headingPath(stack: string[]): string {
  return stack.filter(Boolean).join(' > ');
}

/**
 * 문단 하나를 **상한 안에 드는 토막들**로 나눈다 (DS 74-2).
 *
 * 어디서 끊는가(먼저 되는 쪽부터):
 *  ① 문장 경계 — `lib/prose.splitSentences` 가 가린다(소수 `1.5`·주소 `co.kr`·번호 매김의
 *    점을 문장 끝으로 읽지 않는 그 자다 · DS 66-2). 끊은 자리가 고객이 읽는 답변의 끝이므로
 *    말이 맺히는 자리여야 한다.
 *  ② 한 문장이 상한보다 길면 글자 경계 — `lib/limits.cut`(`cutEnd`)로 끊는다. 이모지·분해형
 *    한글의 **반쪽을 남기지 않는** 자다(DS 62-1). 표시(`…`)는 붙이지 않는다: 버리는 것이
 *    아니라 다음 토막으로 이어지므로, 표시를 붙이면 「여기서 끝났다」는 거짓말이 된다.
 */
function fitParagraph(para: string, maxChars: number): string[] {
  if (para.length <= maxChars) return [para];
  const out: string[] = [];
  let cur = '';
  const flush = () => {
    if (cur) out.push(cur);
    cur = '';
  };
  for (const sentence of splitSentences(para)) {
    let rest = sentence;
    // 한 문장이 상한보다 길면 글자 경계에서 나눈다(한 글자도 쪼개지 않는다).
    while (rest.length > maxChars) {
      flush();
      const head = cut(rest, maxChars);
      // 상한이 한 글자도 담을 수 없을 만큼 좁으면 더 나눌 수 없다 — 그 자리는 그대로 둔다.
      if (!head) break;
      out.push(head);
      rest = rest.slice(head.length).trimStart();
    }
    if (!rest) continue;
    if (cur && cur.length + 1 + rest.length > maxChars) flush();
    cur = cur ? `${cur} ${rest}` : rest;
  }
  flush();
  return out.length ? out : [para];
}

const PROSE_SPLIT_MIN_SENTENCES = 4;
const PROSE_SPLIT_MIN_CHARS = 150;

/** 앞 문장을 가리키는 말로 시작하는 문장 — 앞 문장과 한 대목이다(「단, …」, 「이 경우 …」). */
const FOLLOW_SENTENCE = /^(?:그|이|단|다만|또한|또는|그리고|하지만|그러나|해당|위|아래|이때|만약|예외)(?:\s|,|$|는|가|도|의|를|에)/;
/** 첫머리 인사말 — 다음 문장에 붙인다(인사말만 한 대목이 되어 「공방」 같은 말에 인사로 답하지 않게). */
const GREETING = /^(?:안녕하세요|안녕하십니까|환영합니다|어서 오세요|감사합니다)/;

/**
 * B62: 홈페이지 소개 글처럼 **문장마다 주제가 다른 한 문단**을 대목으로 나눈다. 종전에는 줄바꿈으로만 이어진 글이
 * 한 문단으로 합쳐져 대목 하나가 되었고, 「쉬는 날」을 물어도 글 전체로 답하거나 검색어 여덟 칸에 못 들어 못 찾았다.
 * 문장이 셋 미만이면 나누지 않는다(짧은 안내는 한 대목이 맞다). 같은 주제로 이어지는 문장(앞 문장을 가리키는 말,
 * 같은 낱말이 든 이웃 문장)은 한 대목으로 묶는다 — 「이틀 전 취소 전액」과 「하루 전 취소 절반」이 갈라지지 않게.
 */
function proseUnits(para: string): string[] {
  const sentences = splitSentences(para);
  // 짧은 안내(한 제목 아래 두세 문장)는 한 대목이 맞다 — 소개 글처럼 길고 문장이 많을 때만 나눈다.
  if (sentences.length < PROSE_SPLIT_MIN_SENTENCES || para.length < PROSE_SPLIT_MIN_CHARS) return [para];
  // 숫자로 시작하는 토막(「000원이며」, 「10분이면」)은 같은 주제의 증거가 아니다 — 값이 비슷한 이웃 문장이 묶이지 않게 뺀다.
  const stems = (s: string) => new Set(keywordTokens(s).filter((t) => /^[가-힣]/.test(t)).map((t) => t.slice(0, 2)));
  const units: { text: string; stems: Set<string> }[] = [];
  for (const s of sentences) {
    const st = stems(s);
    const prev = units[units.length - 1];
    const shared = prev ? [...st].some((x) => prev.stems.has(x)) : false;
    if (prev && (FOLLOW_SENTENCE.test(s) || GREETING.test(prev.text) && prev.text.length < 40 || s.length < 14 || shared)) {
      prev.text = `${prev.text} ${s}`;
      prev.stems = st; // 바로 앞 문장하고만 견준다(묶음이 끝없이 이어지지 않게)
    } else {
      units.push({ text: s, stems: st });
    }
  }
  return units.length > 1 ? units.map((u) => u.text) : [para];
}

/**
 * 문서를 청크로 나눈다.
 * 1) 마크다운/번호 제목에서 무조건 끊고, 제목 경로를 청크에 붙인다.
 * 2) 제목 사이 본문은 빈 줄(문단) 경계로 모아 maxChars 근처에서 끊는다.
 * 3) minChars 미만 조각은 직전 청크에 흡수한다(문맥 파편화 방지).
 */
export function chunkDocument(raw: string, opts: ChunkOptions = {}): DocChunk[] {
  const maxChars = Math.max(CHUNK_CHARS_MIN, opts.maxChars ?? DEFAULT_CHUNK_CHARS);
  const minChars = Math.max(10, opts.minChars ?? MIN_CHUNK_CHARS);
  // 유니코드 정규화를 **자르기 전에** 한다 — 분해형 한글은 한 글자가 코드 2~3개라,
  // 먼저 자르면 ① 글자 수 상한이 실제보다 일찍 걸리고 ② 자른 자리가 음절 한가운데가 되어
  // 마지막 글자가 자모 조각으로 남는다. 제목 판정(`제1조`)·키워드 추출의 한글 범위도
  // 완성형만 보므로, 이 한 줄이 없으면 아래 전부가 분해형 문서에서 조용히 빈손이 된다(DS 42-3).
  //
  // 정규화가 **덮지 못하는** 쪽은 따로 막는다 (DS 62-1) — 이모지는 NFC 로 합쳐지지 않는
  // 두 칸 글자라, 상한이 그 가운데 떨어지면 마지막 글자가 반쪽으로 남는다. 그 반쪽은 미리보기
  // 첫머리·대표 질문을 타고 지식베이스에 그대로 저장된다.
  const nfc = toNfc(raw);
  const text = nfc.slice(0, cutEnd(nfc, MAX_DOC_CHARS)).replace(/\r\n?/g, '\n');

  const stack: string[] = [];
  const chunks: { heading: string; parts: string[]; fields?: [string, string][]; solo?: boolean }[] = [];
  let cur: { heading: string; parts: string[]; fields?: [string, string][]; solo?: boolean } | null = null;
  let curLen = 0;

  const flush = () => {
    if (cur && cur.parts.length) chunks.push(cur);
    cur = null;
    curLen = 0;
  };
  /**
   * 문단 하나를 담는다 — **담은 뒤에 넘치는지 보지 않고, 넘칠 것 같으면 먼저 끊는다** (DS 74-2).
   *
   * 종전에는 담고 나서 `curLen >= maxChars` 면 끊었다. 그래서 상한을 **넘은 뒤에야** 끊겼고,
   * 조각 하나가 상한의 두 배 가까이 되는 일이 늘 있었다(문단 400자 + 400자 = 801자 한 조각이
   * 「500자로 나눠 주세요」의 답이었다). 넘지 않게 담는 쪽으로 돌리면 조각마다 상한이 지켜진다 —
   * 문단은 `fitParagraph` 가 이미 상한 안에 들게 나눠 둔다.
   */
  const push = (paragraph: string) => {
    const whole = paragraph.trim();
    if (!whole) return;
    for (const para of fitParagraph(whole, maxChars)) {
      // 줄로 이어 붙일 자리(`parts.join('\n')`)까지 세어 상한을 넘기지 않는다.
      if (cur && curLen + 1 + para.length > maxChars) flush();
      if (!cur) {
        cur = { heading: headingPath(stack), parts: [] };
        curLen = 0;
      }
      cur.parts.push(para);
      curLen += (cur.parts.length > 1 ? 1 : 0) + para.length;
    }
  };

  /**
   * B16: 「머리글: 값」 문단이 되풀이되면(엑셀 행) **한 행을 한 조각**으로 둔다. 종전에는 행들이 500자까지 한 조각으로
   * 합쳐져 검색어 8칸에 상품 이름이 들지 못했고, 질문·답변 표는 어느 질문에나 열 행을 이어 붙인 글이 나갔다.
   * 같은 머리글이 다른 문단에도 있을 때만 행으로 본다 — 「참고: …」 한 줄짜리 일반 글은 그대로다.
   */
  const keyCount = new Map<string, number>();
  for (const para of text.split(/\n\s*\n/)) {
    const lines = para.split('\n').map((l) => stripInlineMarks(l)).filter((l) => l.trim());
    const f = lines.length ? recordFields(lines) : null;
    if (f) for (const k of new Set(f.map(([key]) => key))) keyCount.set(k, (keyCount.get(k) ?? 0) + 1);
  }
  let buf: string[] = [];
  const flushBuf = () => {
    const f = buf.length ? recordFields(buf) : null;
    if (f && f.some(([k]) => (keyCount.get(k) ?? 0) >= 2)) {
      flush();
      // 한 행은 한 답이라 「한 항목 길이」로 가르지 않는다(자료 답변 상한 `CHUNK_CHARS_MAX` 까지) — 갈리면 앞 토막이
      // 「질문: … 답변: …」 그대로 손님에게 나가고 같은 행이 자료 두 건이 됐다(B16 다시 봄).
      const row = buf.join('\n').trim();
      if (row.length <= Math.max(maxChars, CHUNK_CHARS_MAX)) cur = { heading: headingPath(stack), parts: [row] };
      else push(row);
      const made = cur as { fields?: [string, string][] } | null;
      if (made) made.fields = f;
      flush();
    } else if (f && buf.length >= 2 && new Set(f.map(([k]) => k)).size === f.length) {
      /**
       * B27: 「영업시간: …」, 「주소: …」, 「주차: …」처럼 이름이 다른 「이름: 값」 줄이 이어지면 줄마다 한 대목이다.
       * 종전에는 한 문단으로 이어 붙여 자료 한 건이 되었고, 어느 질문에나 네 줄이 함께 나가거나 아무 줄도 못 찾았다.
       * 이름을 그 대목의 제목으로 둔다(앞 제목 아래). 한 줄짜리 「안내 말씀: …」은 그대로 문단이다.
       */
      flush();
      for (const [k, v] of f) {
        chunks.push({ heading: headingPath([...stack, k]), parts: [`${k}: ${v}`] });
      }
    } else if (buf.length) {
      const whole = buf.join(' ');
      const units = proseUnits(whole);
      if (units.length > 1) {
        flush();
        for (const u of units) {
          push(u);
          // 짧아도 앞 대목에 붙이지 않는다 — 문장마다 제 주제다(아래 짧은 조각 병합이 이 표시를 본다).
          (cur as { solo?: boolean } | null) && ((cur as { solo?: boolean }).solo = true);
          flush();
        }
      } else push(whole);
    }
    buf = [];
  };
  /**
   * 잇따른 표 행을 모아 두는 자리 (DS 79-2) — 머리 행·구분선을 가리려면 **한 덩이**로 봐야 한다.
   * 표가 끝나는 자리(표가 아닌 줄·빈 줄·제목·글 끝)에서 사람이 읽는 줄로 옮겨 담는다.
   */
  let rows: string[][] = [];
  const flushRows = () => {
    if (!rows.length) return;
    for (const row of tableLines(rows)) push(row);
    rows = [];
  };

  // B15: 앞뒤 줄을 함께 봐야 가릴 수 있는 제목(번호 목록, 본문 없는 제목)을 먼저 가린다.
  const { numbered: bodyNumbered, emptyMd } = bodyLikeHeadings(text.split('\n').map((l) => stripInlineMarks(l)));
  let li = -1;
  for (const raw of text.split('\n')) {
    li += 1;
    // 서식 표시는 **읽는 글에서 떼어 둔다** (DS 79-3) — 제목 판정보다 앞이다(`## **요금**`).
    const line = stripInlineMarks(raw);
    // 표 행은 모아서 함께 본다 (DS 79-2) — 제목·목록 판정보다 앞이다(`| --- |` 는 목록이 아니다).
    const cells = tableCells(line);
    if (cells) {
      flushBuf();
      rows.push(cells);
      continue;
    }
    flushRows();
    const h = bodyNumbered.has(li) ? null : isHeadingLine(line);
    if (h) {
      flushBuf();
      flush();
      stack.length = Math.max(0, h.level - 1);
      stack[h.level - 1] = h.title;
      // 본문 없이 끝나는 `#` 제목은 제목 글을 본문으로도 담는다 — 조용히 사라지지 않게(B15).
      if (emptyMd.has(li)) push(h.title);
      continue;
    }
    // 번호 제목 꼴이지만 본문으로 가린 줄은 한 줄을 한 문단으로 둔다(B15) — 이어 붙이면 줄바꿈을 잃는다.
    if (bodyNumbered.has(li)) {
      flushBuf();
      push(line.trim());
      continue;
    }
    if (!line.trim()) {
      flushBuf();
      continue;
    }
    // 글머리표 목록도 **한 문단**이다 (DS 79-1) — 표시를 떼고 하나로 모아 적는다.
    const bullet = bulletLine(line);
    if (bullet) {
      flushBuf();
      push(bullet);
      continue;
    }
    // 목록 항목은 **한 문단**이다 (DS 66-1) — 이어 붙이면 번호가 줄바꿈을 잃는다.
    if (LIST_ITEM_RE.test(line.trim())) {
      flushBuf();
      push(line.trim());
      continue;
    }
    buf.push(line.trim());
  }
  flushBuf();
  flushRows();
  flush();

  // 짧은 조각 병합 — **합쳐서 상한을 넘으면 합치지 않는다** (DS 74-2).
  // 종전에는 이 자리가 상한을 보지 않아, 꽉 찬 조각 뒤의 한 줄짜리 꼬리가 상한을 넘겼다.
  // 표의 한 행(B16)은 짧아도 앞 조각에 붙이지 않는다 — 행마다 제 답이어야 한다.
  const merged: { heading: string; text: string; fields?: [string, string][]; solo?: boolean }[] = [];
  for (const c of chunks) {
    const body = c.parts.join('\n');
    const prev = merged[merged.length - 1];
    if (prev && !c.fields && !prev.fields && !c.solo && !prev.solo && body.length < minChars && prev.heading === c.heading && prev.text.length + 1 + body.length <= maxChars) {
      prev.text = `${prev.text}\n${body}`;
    } else {
      merged.push({ heading: c.heading, text: body, ...(c.fields ? { fields: c.fields } : {}), ...(c.solo ? { solo: true } : {}) });
    }
  }

  return merged
    .filter((c) => c.text.trim().length > 0)
    .map((c, i) => ({ index: i + 1, heading: c.heading, text: c.text.trim(), ...(c.fields ? { fields: c.fields } : {}), ...(c.solo ? { solo: true } : {}) }));
}

// ---- 키워드 추출 ----

/** 조사·접미 제거 대상(긴 것부터 시도). 형태소 분석기 없이 쓰는 근사 규칙. */
const PARTICLES = [
  '으로부터', '에서부터', '이라고', '라고', '으로서', '으로써', '에게서', '한테서',
  '까지', '부터', '에서', '에게', '한테', '으로', '이나', '이란', '이라', '보다', '처럼', '만큼',
  '들의', '와의', '과의', '의', '은', '는', '이', '가', '을', '를', '에', '로', '와', '과', '도', '만', '요',
];

/**
 * 검색어로 쓰지 않는 말.
 *
 * 아래쪽 한 묶음은 78차에 더했다 (DS 78-2) — **토픽을 가리키지 않는 일반어**다. 이 칸의 이름은
 * 화면에서 「고객이 쓸 표현」이고, 그 칸에 든 말 하나가 걸리면 그 자료가 **확신 답변**으로
 * 나간다(2자 이상 키워드 한 건 = 2점 = `matchKnowledge` 의 문턱). 그래서 우리가 문서를 쓸 때
 * 쓰는 말이 그 칸에 들어가면, 그 말이 든 **아무 질문에나** 자료가 답한다. 돌려서 받아 냈다:
 *
 *     「교환은 상품 수령 후 14일 이내에 가능합니다. 교환 배송비는 고객 부담입니다.」
 *       → 뽑힌 검색어: 교환 · 14일 · 배송비 · **가능** · **고객** · **부담** · 상품 · 수령
 *       → 「주차 가능한가요?」 「예약 가능해요?」 에 이 자료가 2점으로 답했다(근거 줄까지 달고)
 *
 * 운영자가 손으로 적은 키워드는 건드리지 않는다 — 거르는 것은 **우리가 대신 적어 주는** 값뿐이다.
 */
const STOPWORDS = new Set([
  '그리고', '그러나', '하지만', '또는', '또한', '경우', '대한', '대해', '위해', '통해', '해당', '관련',
  '있습니다', '없습니다', '합니다', '됩니다', '입니다', '수', '것', '등', '및', '이런', '저런', '그런',
  '때문', '하여', '하며', '한다', '있다', '없다', '한', '두', '세', '내용', '사항', '다음', '아래', '위',
  // DS 78-2 — 토픽이 아니라 「우리가 문서를 쓰는 말」
  '가능', '불가', '부담', '이내', '이후', '이전', '기준', '고객', '안내', '아닙니다', '받은', '같은',
  '모든', '모두', '여러', '다양', '참고', '유의', '주의', '필요', '제공', '포함',
  // 종결형이 조사 떼기(`요`)를 지나며 남긴 글자 — 「…로 접수해 주세요」의 꼬리다
  '주세', '해주세',
  /**
   * 76차에 더했다 (DS 79-2·79-3) — **표의 칸 이름**·강조어와, 어미 목록이 꼬리를 떼기에 한 글자 짧아
   * 그대로 남던 서술어다(`같습니다`(4자)는 `습니다`(3자)를 떼면 한 글자가 남아 `stripOnce` 가
   * 손대지 않는다 — 뽑은 값에서 받아 냈다).
   *
   * 칸 이름을 여기 적는 까닭: 표를 사람이 읽는 줄로 옮기면(DS 79-2) 머리 행의 이름이 **행마다**
   * 다시 적히므로 빈도가 행 수만큼 올라간다 — 「구분」·「비고」가 그 문서에서 가장 자주 나오는
   * 말이 되어 「고객이 쓸 표현」 칸을 먹는다. 둘 다 표의 살림이고 고객이 묻는 말이 아니다.
   */
  '구분', '비고', '같습니다', '중요',
  /**
   * 목록에 **이미 있는 말의 다른 꼴** — `있다`·`없다`·`같다` 는 종전부터 여기 있었는데, 그
   * 말이 문서에서 가장 많이 쓰는 꼴(연결형·관형형)은 어미 목록을 지나지 못했다(세 글자짜리
   * 토막은 `stripOnce` 가 한 글자만 남기지 않으려고 손대지 않는다). 새 말을 더하는 것이 아니라
   * 같은 말의 꼴을 맞추는 것이라 여기 적는다 — 어느 쪽도 고객이 묻는 말이 아니다.
   */
  '있으면', '없으면', '있는', '없는',
  // B16 — 질문 열(「주차 되나요」)에서 꼬리 「요」만 떼고 남는 묻는 말. 아무 질문에나 걸린다.
  '되나', '있나', '없나', '가능한', '가능한가', '가능한지', '가능할까', '어떻게', '언제인가', '무엇인가', '얼마인가',
  // B50(12-29) — 본문의 「…에 있어요」, 「…에 적혀 있어요」에서 꼬리 「요」만 떼고 남는 꼴. 「디카페인 있어요?」에
  // 콘센트·와이파이 대목이 후보로 나왔다(있다·없다와 같은 말의 다른 꼴).
  '있어', '없어', '적혀', '있음', '없음',
]);

/**
 * 용언 어미 — "운영합니다" → "운영"처럼 검색어로 쓸모없는 꼬리를 떼기 위한 근사 규칙.
 *
 * 긴 것부터 적는다(`stripOnce` 가 **먼저 걸린 것**을 뗀다) — 짧은 꼬리를 위에 두면 긴 꼬리가
 * 영영 걸리지 않는다.
 *
 * 아래 두 줄은 78차에 더했다 (DS 78-2). 종전 목록은 **정중한 종결형**(…합니다·…하세요)만 알아서,
 * 문서에 그만큼 흔한 관형형·연결형·부정형은 꼬리를 단 채로 「고객이 쓸 표현」 칸에 들어갔다 —
 * 돌려서 받아 낸 값이 그대로 증거다: `접수해`·`등록된`·`아닙니다`. 고객은 그렇게 치지 않는다.
 */
const ENDINGS = [
  '하겠습니다', '되었습니다', '있었습니다', '드리겠습니다', '드립니다', '했습니다', '하였습니다',
  '합니다', '입니다', '습니다', '됩니다', '십니다', '하세요', '해주세요', '주세요', '해요',
  '하려면', '되려면', '하거나', '되거나', '되어야', '하여야', '이어야',
  '하였다', '되었다', '이다', '한다', '된다', '하는', '되는', '하고', '되고', '하며', '되며',
  '하지', '되지', '하면', '되면', '하기', '되기', '해야', '되어', '하여', '된', '한', '해',
];

/**
 * **조사 하나만 남은 토막**은 검색어가 아니다 (DS 79-3).
 *
 * 조사 떼기는 「조사보다 긴 말」에만 손을 댄다(`stripOnce` — 한 글자만 남기지 않기 위해서다).
 * 그래서 조사와 글자까지 같은 토막은 그 자를 그냥 지나간다. 종전에는 그런 토막이 생길 자리가
 * 없었는데, 주소를 지우면서(바로 위) 주소에 붙어 있던 조사가 **홀로 남는다**:
 *
 *     「신청은 고객센터(https://…)에서 할 수 있습니다」 → 주소를 지운 자리에 「에서」가 남는다
 *
 * 그 글자가 「고객이 쓸 표현」 칸에 들어가면 「…에서」가 든 아무 질문에나 자료가 답한다
 * (DS 78-2 가 「가능」·「고객」에서 닫은 것과 같은 결함이다). 거르는 목록은 조사 떼기가 쓰는
 * 그 목록이다 — 두 벌로 적으면 한쪽만 늘어난다.
 */
const PARTICLE_ONLY = new Set(PARTICLES);

function stripOnce(token: string, list: string[]): string {
  for (const suffix of list) {
    if (token.length > suffix.length + 1 && token.endsWith(suffix)) return token.slice(0, -suffix.length);
  }
  return token;
}

/** 조사·어미를 더 이상 줄지 않을 때까지(최대 3회) 떼어낸다("결제일로부터" → "결제일"). */
function stripParticles(token: string): string {
  let t = stripOnce(token, ENDINGS);
  for (let i = 0; i < 3; i += 1) {
    const next = stripOnce(t, PARTICLES);
    if (next === t) break;
    t = next;
  }
  return t;
}

/**
 * 문서 청크에서 검색 키워드를 뽑는다(빈도 + 길이 가중).
 * 형태소 분석 없이 조사 제거 + 불용어 필터로 근사한다 — 운영자가 콘솔에서 보정하는 전제.
 *
 * 토큰 경계의 한글 범위(`가-힣`)는 **완성형 음절만** 가리킨다. 분해형(ㅎ+ㅏ+ㄴ)으로 들어온
 * 본문은 모든 한글이 구분자로 읽혀 토큰이 **0개**가 되고, 그러면 `documentToCandidates` 가
 * 모든 청크를 버려 업로드가 「본문이 너무 짧거나 키워드가 없습니다」로 끝난다 — 운영자는
 * 수만 자짜리 한글 문서를 올려 놓고 그 말을 듣는다. 세는 글자를 먼저 맞춘다(DS 42-3).
 */
export function extractKeywords(text: string, limit = 8, heading = ''): string[] {
  const tokens = keywordTokens(text);
  /**
   * **제목 낱말이 먼저다** (B3). 제목은 그 대목이 무엇에 관한 것인지 적은 자리인데, 본문 빈도로만
   * 줄을 세우면 「위치와 주차」의 `주차`, 「운영 시간」의 `시간` 이 본문 낱말에 밀려 여덟 칸
   * 밖으로 빠졌다(재 본 값: 「주차 되나요?」가 수건 안내로 답함). 제목 낱말에 무게를 더한다.
   */
  const headingTerms = new Set(heading ? keywordTokens(heading) : []);

  const freq = new Map<string, number>();
  for (const t of tokens) freq.set(t, (freq.get(t) ?? 0) + 1);

  return (
    [...freq.entries()]
      .map(([term, n]) => ({ term, weight: n + Math.min(term.length, 6) * 0.3 + (headingTerms.has(term) ? 3 : 0) }))
      /**
       * **같은 자리를 가리키는 두 표현은 한 칸만 쓴다** (DS 78-1).
       *
       * 낱말 빈도로 뽑으므로 `환불`·`환불금` 처럼 한쪽이 다른 쪽에 든 쌍이 흔하다(돌려서 받아
       * 냈다 — 환불 안내 문서 한 장에서 여덟 칸 중 두 칸이 그 쌍이었다). 77차가 **점수**에서는
       * 그 겹침을 한 번만 세게 했는데(DS 77-3), 뽑는 쪽은 그대로 두 칸을 썼다 — 여덟 칸은
       * 자료 한 건이 가질 수 있는 검색어 전부이므로, 한 칸이 겹침에 가면 **다른 개념 하나가
       * 검색어 없이 남는다**(그 대목을 물어 온 손님은 기본 안내를 받는다 · DS 58-3 의 옆칸).
       *
       * 남기는 쪽은 **짧은 쪽**이다. 매칭이 부분 일치라 짧은 쪽이 긴 쪽을 이미 덮는다 —
       * 「환불금은…」을 물어도 `환불` 이 걸린다. 거꾸로 긴 쪽만 남기면 「환불」 한 마디에는
       * 걸리지 않는다(오타 보정만 긴 쪽이 조금 더 멀리 가는데, 그 한 칸을 쓸 값이 아니다).
       * 거르는 자는 `lib/normalize.overlapsTerm` 한 곳 — 점수 쪽과 같은 자다.
       */
      .filter((a, i, all) => !all.some((b, j) => j !== i && b.term.length < a.term.length && overlapsTerm(a.term, b.term)))
      // 같은 무게면 이름순 — 줄 세우는 자는 `lib/order` 한 곳이다 (DS 64-2).
      .sort((a, b) => b.weight - a.weight || compareText(a.term, b.term))
      .slice(0, limit)
      .map((x) => x.term)
  );
}

/** 글을 검색어 후보 낱말로 끊는다(조사·어미 떼기, 불용어·단위 없는 수 거르기). */
function keywordTokens(text: string): string[] {
  // 주소·이메일·파일 이름은 **글이 아니다** (DS 79-3) — 토막으로 끊기면 `https`·`example`·
  // `center` 가 「고객이 쓸 표현」 칸을 차지하고, 그 문서가 말하는 낱말이 칸을 받지 못한다.
  const tokens = stripAddresses(toNfc(text))
    .toLowerCase()
    .split(/[^0-9a-z가-힣]+/u)
    .map(stripParticles)
    // 낱말 하나가 상한을 넘으면 버린다 (DS 74-2) — 띄어쓰기 없이 붙어 온 긴 덩이(표·코드·
    // 주소에서 온다)는 어떤 질문에도 걸리지 않는 검색어이고, 그 글자가 자료의 검색어 칸을
    // 통째로 먹는다(화면은 그 칸을 「고객이 쓸 표현」이라고 부른다).
    .filter((t) => t.length >= 2 && t.length <= KEYWORD_LEN && !STOPWORDS.has(t) && !PARTICLE_ONLY.has(t))
    /**
     * **단위 없는 수는 검색어가 아니다** (DS 79-3).
     *
     * 78차가 수의 경계를 세운 뒤에도(DS 78-4) 「10」은 「10시에 전화했어요」·「10개
     * 주문했어요」에 그대로 걸린다 — 경계는 **더 큰 수**를 가릴 뿐이고, 단위가 없으면 그 수가
     * 무엇의 값인지는 어디에도 없다. `3일`·`100원`처럼 단위가 붙은 수는 그대로 둔다.
     * 주소를 거른 자리에 칸이 남으므로(바로 위) 이 수가 칸을 받는 일이 오히려 늘어난다.
     */
    .filter((t) => !/^[0-9]+$/.test(t));
  return tokens;
}

// ---- KB 후보 변환 ----

export interface IngestOptions extends ChunkOptions {
  /** 출처 라벨(문서명). 필수 — 근거 인용에 그대로 노출된다. */
  title: string;
  category?: string;
  /** id 접두사. 비우면 문서명 기반 슬러그. */
  idPrefix?: string;
  keywordLimit?: number;
}

export interface KBCandidate extends KBEntry {
  source: string;
  /** 원본 청크 순번 — 콘솔 미리보기에서 순서 확인용. */
  chunkIndex: number;
}

function slugify(s: string): string {
  const base = compact(s).replace(/[^0-9a-z가-힣]/gu, '').slice(0, 24);
  return base || 'doc';
}

/**
 * 문서 하나가 쓰는 **id 앞자리** — `doc_<문서명 슬러그>` (DS 44-1).
 *
 * 왜 내보내는가: 같은 문서명으로 다시 올리면 후보 id 가 그대로 겹친다(그래서 수정판이
 * 덮어써지는 것은 의도다). 문제는 **줄어든 문서**다 — 지난번 10조각 중 4조각만 남긴 수정판을
 * 올리면 5~10번 조각이 지식베이스에 **그대로 남아** 봇이 두 판본을 섞어 답한다. 그걸 화면이
 * 말해 주려면 「이 문서가 쓰는 자리」를 등록하는 쪽(`adminStore.docOverlap`)도 같은 식으로
 * 계산할 수 있어야 한다. 두 벌로 적으면 어긋나는 날 경고가 조용히 사라진다.
 */
export function docIdPrefix(title: string): string {
  return `doc_${slugify((title || '').trim() || '업로드 문서')}`;
}

/**
 * 출처 라벨 — `문서명` 또는 `문서명 — 소제목` (DS 79-4).
 *
 * 이 글자는 **고객이 읽는다**(말풍선의 「근거 · …」 줄·카카오 말풍선·「응답 테스트」의 근거 칸)
 * 그리고 운영자가 지식베이스 표에서 어느 문서의 어느 대목인지 가리는 값이다. 종전에는 문서명과
 * 제목 경로를 그냥 이어 붙여, **문서의 큰 제목이 곧 문서명인 가장 흔한 모양**에서 같은 말이 두
 * 번 적혔다(돌려서 받아 냈다): 「환불 안내」 문서에 `# 환불 안내` 를 적으면 출처가
 * **「환불 안내 — 환불 안내」**, 소제목이 있으면 「요금 안내 — 요금 안내 > 기본 요금」이다.
 * 고객에게는 말을 더듬는 글이고, 운영자에게는 칸 폭을 먹어 **뒤쪽 소제목이 잘리는** 자리다
 * (상한은 `KB_SOURCE_LEN` 이다 · DS 74-2).
 *
 * 그래서 **같은 말은 한 번만** 적는다 — 문서명과 같은 토막·앞서 적은 토막을 뺀다. 같은 말인지는
 * 「같은 말인가」를 묻는 자(`lib/normalize.compact`)가 가린다: 띄어쓰기·문장부호만 다른 표기
 * (`환불안내`·「환불 안내」)도 같은 말이다(DS 78-1 의 겹침 거르기와 같은 자리).
 *
 * 앞자리는 **언제나 문서명**으로 남는다 — 등록하는 쪽이 그 글자로 「남의 문서를 덮어쓰는가」를
 * 가린다(`adminStore.docOverlap` 이 `' — '` 앞을 문서명으로 읽는다).
 */
function sourceLabel(title: string, heading: string): string {
  const seen = new Set<string>([compact(title)]);
  const segs: string[] = [];
  for (const raw of heading.split(' > ')) {
    const seg = raw.trim();
    const key = compact(seg);
    if (!seg || !key || seen.has(key)) continue;
    seen.add(key);
    segs.push(seg);
  }
  return segs.length ? `${title} — ${segs.join(' > ')}` : title;
}

/**
 * 청크 첫 문장(또는 제목)을 대표 질문으로 만든다.
 *
 * **제목 하나에 조각이 둘 이상이면 제목으로 묻지 않는다** (DS 78-3). 제목은 그 조각 하나를
 * 가리키지 못하는데, 종전에는 같은 제목 밑 조각 전부가 그 한 줄을 나눠 썼다 — 돌려서 받아 냈다:
 * 약관 한 장(「환불 규정」 한 제목 · 조각 여섯)이 **대표 질문도 출처도 똑같은 자료 여섯 건**이
 * 되고, 그러면
 *  ① 고객이 번호로 고르는 줄(「번호(1~3)로 답하셔도 돼요」 · `chat.ts` 의 연관 질문)이
 *     **같은 글 세 줄**로 찼다 — 1·2·3번이 서로 다른 답인데 글이 같아 무엇을 눌러야 할지 없다
 *  ② 콘솔의 지식베이스 표에서 운영자가 **어느 줄이 어느 대목인지 가릴 수 없었다**(질문·출처가
 *     같고 다른 칸은 본문뿐이다)
 * 그래서 형제가 있는 조각은 **제 첫머리**로 묻는다 — 제목이 없을 때 쓰던 자를 그대로 쓴다
 * (제목은 `source` 에 그대로 남아 어느 대목인지 말한다). 남는 자리 하나는 고객 쪽에서
 * `searchKnowledge` 가 막는다(같은 글을 두 번 내놓지 않는다).
 *
 * @param siblings 같은 제목을 쓰는 조각 수(1이면 이 조각 하나뿐)
 */
function toQuestion(chunk: DocChunk, title: string, siblings = 1, rowQuestion = ''): string {
  // 표의 질문 열이 있으면 그 행의 질문이 대표 질문이다 (B16).
  if (rowQuestion.trim()) return rowQuestion.trim();
  const head = chunk.heading.split(' > ').pop()?.trim();
  if (head && siblings <= 1) return `${head}에 대해 알려주세요`;
  const firstLine = chunk.text.split('\n')[0].trim();
  const own = ellipsize(firstLine, DOC_HEAD_LEN);
  if (own) return own;
  return head ? `${head}에 대해 알려주세요` : `${title} 안내`;
}

/**
 * 키워드를 뽑지 못해 **등록되지 않는 조각** (DS 58-3).
 *
 * 본문은 싣지 않는다 — 운영자가 「어느 대목인가」를 찾는 데 필요한 만큼(제목·순번·길이·첫
 * 글자)만 돌려준다. 이 값은 보관되지 않고 미리보기·등록 응답에만 실린다.
 */
export interface DroppedChunk {
  /** 문서 내 순번 — 미리보기 목록의 `#n` 과 **같은 수**다(빠진 번호가 곧 이 조각이다). */
  index: number;
  /** 그 조각의 제목 경로. 빈 문자열이면 첫 제목보다 앞에 있던 글이다. */
  heading: string;
  /** 본문 길이(자) — 「한 줄짜리인가 한 쪽인가」로 운영자가 급한 정도를 가린다. */
  chars: number;
  /** 본문 첫머리(`DOC_HEAD_LEN` 자 이하, 줄였으면 `…`). 제목이 없는 조각은 이 글자가 유일한 단서다. */
  head: string;
}

/** 문서 하나를 후보로 바꾼 결과 — **버린 것까지 센다** (DS 58-3). */
export interface IngestResult {
  candidates: KBCandidate[];
  /** 문서를 나눈 조각 수(버린 것 포함). */
  chunks: number;
  /** 키워드가 없어 후보에서 빠진 조각. 비어 있으면 빠진 것이 없다. */
  dropped: DroppedChunk[];
}

/**
 * 문서 텍스트 → KB 후보 + **빠진 조각** (DS 58-3).
 *
 * 왜 따로 세는가: 키워드를 하나도 뽑지 못한 조각은 후보에서 걸러진다(검색어가 없으면 그 자료는
 * 어떤 질문에도 걸리지 않으므로 거르는 것 자체는 맞다). 그런데 **걸렀다고 말하는 자리가 없었다** —
 * 화면은 「후보 N개」라고만 적고, 운영자는 올린 문서가 통째로 들어간 줄 알았다. 실제로 빠지는
 * 대목은 숫자·기호·한 글자만 있는 표나 첫 제목 앞의 머리글처럼 **문서 안에서 눈에 잘 띄는
 * 묶음**이고, 그 자리를 물어 온 손님은 영원히 기본 안내를 받는다. 미리보기 목록의 `#n` 에
 * 구멍이 나 있는 것이 유일한 단서였다(그 구멍이 무엇인지는 어디에도 적혀 있지 않았다).
 *
 * 42차가 같은 필터 뒤에서 본 것은 **전부 빠진 경우**였고(DS 42-3 — 분해형 한글), 그때
 * 고친 것은 토큰 경계였다. 이번에 보는 것은 **일부만 빠지는 경우**다 — 그때는 거절 문장조차
 * 뜨지 않는다.
 */
/**
 * 표 한 행을 검색어용 값, 머리글 낱말, 질문 열, 답변 열로 나눈다 (B16).
 * 머리글(「상품」, 「가격」)은 모든 행에 되풀이되어 검색어 칸을 먹으므로 검색어에서 뺀다.
 */
function rowParts(fields: [string, string][]): { values: string; headers: Set<string>; question: string; answer: string } {
  const headers = new Set(keywordTokens(fields.map(([k]) => k).join(' ')));
  // 「데려가도」, 「오셔도」 같은 동사는 행끼리 가르는 말이 아니다 — 「아이 데려가도 돼요」가 반려견 행으로 갔다.
  for (const w of fields.map(([, v]) => v).join(' ').split(/[^0-9a-zA-Z가-힣]+/)) {
    if (/(?:가|와|해|어|아|여|려|셔|와)도$/.test(w)) for (const t of keywordTokens(w)) headers.add(t);
  }
  const a = fields.find(([k]) => ANSWER_KEY.test(k.trim()))?.[1] ?? '';
  // 글자 없는 값(전화번호)은 질문이 아니고, 「문의」 열은 답변 열이 있을 때만 질문 열이다 — 매장 표의 「문의: 02-…」(B16 다시 봄).
  const qf = fields.find(([k, v]) => QUESTION_KEY.test(k.trim()) && /[가-힣a-z]/i.test(v) && (a || !/^문의$/.test(k.trim())));
  const q = qf?.[1] ?? '';
  return { values: fields.map(([, v]) => v).join('\n'), headers, question: q, answer: a };
}

export function ingestDocument(raw: string, opts: IngestOptions): IngestResult {
  const title = (opts.title || '').trim() || '업로드 문서';
  const category = (opts.category || '').trim() || '문서';
  const prefix = (opts.idPrefix || '').trim() || docIdPrefix(title);
  // 「Q. … / A. …」 FAQ 는 엑셀 행과 같은 꼴로 바꿔 쌍마다 자료 한 건(B22).
  // 괄호·기호 제목 줄은 제목으로 바꿔 제목마다 자료 한 건(B24).
  const chunks = chunkDocument(labelsToHeadings(qaToRows(String(raw ?? '').replace(/\r\n?/g, '\n'))), opts);
  // 제목마다 조각이 몇인가 — 대표 질문이 그 조각 하나를 가리키는지 가리는 수다 (DS 78-3).
  const perHeading = new Map<string, number>();
  for (const c of chunks) perHeading.set(c.heading, (perHeading.get(c.heading) ?? 0) + 1);

  const candidates: KBCandidate[] = [];
  const dropped: DroppedChunk[] = [];
  for (const chunk of chunks) {
    const row = chunk.fields ? rowParts(chunk.fields) : null;
    const keywords = row
      ? extractKeywords(`${chunk.heading} ${row.values}`, opts.keywordLimit ?? 8, chunk.heading).filter((k) => !row.headers.has(k))
      : // 문장 하나짜리 대목은 낱말이 열 개 안팎이라 여덟 칸으로 자르면 「택배」 같은 핵심 낱말이 빠진다(B62).
        extractKeywords(`${chunk.heading} ${chunk.text}`, opts.keywordLimit ?? (chunk.solo ? 12 : 8), chunk.heading);
    if (keywords.length === 0) {
      const flat = chunk.text.replace(/\s+/g, ' ').trim();
      dropped.push({
        index: chunk.index,
        heading: chunk.heading,
        chars: chunk.text.length,
        head: ellipsize(flat, DOC_HEAD_LEN),
      });
      continue;
    }
    candidates.push({
      id: `${prefix}_${String(chunk.index).padStart(3, '0')}`,
      category,
      /**
       * 대표 질문·출처는 **자료 한 건의 칸 상한**을 지킨다 (DS 74-1·74-2).
       * 문서의 제목 한 줄은 길이가 열려 있다(`# …` 는 글쓴이가 적는 대로다) — 그 글자가 그대로
       * 질문·출처가 되면, 손으로 적어 넣는 길에서는 거절되는 길이가 문서로 들어오는 길에서는
       * 통과한다. 줄일 때는 **줄였다고 적는다**(`ellipsize` · DS 62-2·62-3).
       */
      question: ellipsize(toQuestion(chunk, title, perHeading.get(chunk.heading) ?? 1, row?.question), KB_QUESTION_LEN),
      keywords,
      // 질문·답변 표는 답변 칸이 답이다(「질문: … 답변: …」을 손님에게 그대로 내지 않는다).
      answer: (row?.question && row.answer) || chunk.text,
      // 문서명과 제목 경로를 한 줄로 적는 자는 한 곳이다 — 같은 말을 두 번 적지 않는다 (DS 79-4).
      source: ellipsize(sourceLabel(title, chunk.heading), KB_SOURCE_LEN),
      chunkIndex: chunk.index,
    });
  }
  return { candidates, chunks: chunks.length, dropped };
}

/**
 * 문서 텍스트 → KB 후보 목록. 등록 전 관리 콘솔에서 미리보기·수정하는 것을 전제로 한다.
 * 「무엇이 빠졌는가」까지 필요한 자리는 `ingestDocument` 를 쓴다 (DS 58-3) — 거르는 규칙은
 * 한 곳이다(두 벌로 적으면 세는 수와 거르는 수가 어긋난다).
 */
export function documentToCandidates(raw: string, opts: IngestOptions): KBCandidate[] {
  return ingestDocument(raw, opts).candidates;
}
