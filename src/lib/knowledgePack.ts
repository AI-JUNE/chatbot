/**
 * 지식 묶음 읽기 (B6).
 *
 * 지식 검색(KMS)이 내보내는 「지식 묶음」 JSON 을 자료 가져오기로 받는다. 형식의 단일 출처는 플랫폼 저장소의
 * `shared/knowledgePack.ts` 이고(읽기만 한다), 이 저장소는 따로 배포되어 그 파일을 가져다 쓸 수 없으므로
 * **같은 검사를 같은 순서로** 옮겨 적었다. 쓰는 쪽(지식 검색)이 걸러 낸 문서가 여기서 되살아나지 않게,
 * 묶음 꼴 → 문서 꼴 → 겹친 번호 → 개인정보 → 유효일 순서와 상한, 문구를 그대로 둔다.
 *
 * - 유효일은 그 날 자정(UTC 하루 자리)에 끝난다. 읽을 수 없는 기준일에는 지난 것으로 보지 않는다.
 * - 개인정보 꼴(주민등록번호, 이메일, 전화번호)이 든 문서는 등록하지 않는다(가리는 규칙도 원본과 같다).
 * - 쓸 수 있는 문서는 문서마다 답변 지식 한 건(본문이 2,000자를 넘으면 문장 단위로 몇 건)이 된다.
 *
 * 이 파일은 Next 와 React 를 모르고 `process.env` 를 읽지 않는다. 어떤 값이 와도 던지지 않는다.
 */
import { extractKeywords, type KBCandidate } from '@/lib/ingest';
import { ellipsize, KB_ANSWER_LEN, KB_QUESTION_LEN, KB_SOURCE_LEN } from '@/lib/limits';

export const KNOWLEDGE_PACK_FORMAT = 'gowon-knowledge-pack';
export const KNOWLEDGE_PACK_VERSION = 1;

/** 한 묶음에 담는 문서 수와 칸 길이의 윗선(원본과 같은 값) */
export const PACK_LIMITS = Object.freeze({
  docs: 500,
  title: 200,
  sentences: 50,
  sentence: 1000,
  questions: 20,
  question: 100,
});

export interface KnowledgePackDoc {
  id: string;
  title: string;
  body: string[];
  questions: string[];
  revision: number;
  updatedAt: string;
  validUntil: string;
}

export type PackDocProblem = 'shape' | 'duplicate' | 'expired' | 'pii';

export const PACK_DOC_PROBLEM_LABEL: Readonly<Record<PackDocProblem, string>> = Object.freeze({
  shape: '형식 오류',
  duplicate: '같은 문서 번호가 두 번 있음',
  expired: '유효일 지남',
  pii: '개인정보 포함',
});

export interface PackRejected {
  id: string;
  title: string;
  reason: PackDocProblem;
  label: string;
}

export interface PackCheck {
  ok: boolean;
  problems: string[];
  exportedAt: string;
  docs: KnowledgePackDoc[];
  rejected: PackRejected[];
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

function dayMs(iso: unknown): number {
  const t = Date.parse(`${String(iso ?? '')}T00:00:00Z`);
  return Number.isNaN(t) ? NaN : t;
}

/** 그 날 자정에 끝나는 기한이 기준 시각에 이미 지났는가. 읽을 수 없으면 지나지 않은 것으로 본다. */
function dayPassed(iso: string, nowMs: number): boolean {
  const end = dayMs(iso);
  return Number.isFinite(end) && end <= nowMs;
}

function isYmd(v: unknown): v is string {
  return typeof v === 'string' && DAY_RE.test(v) && Number.isFinite(dayMs(v)) && new Date(dayMs(v)).toISOString().slice(0, 10) === v;
}

const PII_RULES: readonly { re: RegExp; to: string }[] = Object.freeze([
  { re: /\b\d{6}[-\s]?[1-4]\d{6}\b/g, to: '[주민등록번호]' },
  { re: /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,24}/g, to: '[이메일]' },
  { re: /\b0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, to: '[전화번호]' },
]);

function maskPii(raw: string): { text: string; count: number } {
  let count = 0;
  let text = raw;
  for (const r of PII_RULES) {
    text = text.replace(r.re, () => {
      count += 1;
      return r.to;
    });
  }
  return { text, count };
}

function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim();
  return s && s.length <= max ? s : null;
}

function cleanList(v: unknown, maxItems: number, maxLen: number, needOne: boolean): string[] | null {
  if (!Array.isArray(v) || v.length > maxItems) return null;
  const out: string[] = [];
  for (const x of v) {
    const s = cleanText(x, maxLen);
    if (s === null) return null;
    if (!out.includes(s)) out.push(s);
  }
  return needOne && out.length === 0 ? null : out;
}

function readPackDoc(v: unknown): KnowledgePackDoc | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const d = v as Record<string, unknown>;
  const id = typeof d.id === 'string' && ID_RE.test(d.id) ? d.id : null;
  const title = cleanText(d.title, PACK_LIMITS.title);
  const body = cleanList(d.body, PACK_LIMITS.sentences, PACK_LIMITS.sentence, true);
  const questions = cleanList(d.questions ?? [], PACK_LIMITS.questions, PACK_LIMITS.question, false);
  const revision = typeof d.revision === 'number' && Number.isInteger(d.revision) && d.revision >= 1 ? d.revision : null;
  if (id === null || title === null || body === null || questions === null || revision === null) return null;
  if (!isYmd(d.updatedAt) || !isYmd(d.validUntil)) return null;
  return { id, title, body, questions, revision, updatedAt: d.updatedAt, validUntil: d.validUntil };
}

function hasPii(doc: KnowledgePackDoc): boolean {
  return [doc.title, ...doc.body, ...doc.questions].some((s) => maskPii(String(s ?? '')).count > 0);
}

function labelId(v: unknown): { id: string; title: string } {
  const d = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return {
    id: typeof d.id === 'string' ? maskPii(d.id.slice(0, 64)).text : '',
    title: typeof d.title === 'string' ? maskPii(d.title.slice(0, PACK_LIMITS.title)).text : '',
  };
}

/** 묶음 하나를 검사한다. `today` 는 유효일을 견줄 날(YYYY-MM-DD, 한국 날짜)이다. */
export function checkKnowledgePack(value: unknown, today: string): PackCheck {
  const fail = (msg: string): PackCheck => ({ ok: false, problems: [msg], exportedAt: '', docs: [], rejected: [] });
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('지식 묶음 파일이 아닙니다. 지식 검색에서 내보낸 JSON 파일을 고르세요.');
  const p = value as Record<string, unknown>;
  if (p.format !== KNOWLEDGE_PACK_FORMAT) return fail('지식 묶음 형식이 아닙니다. 지식 검색에서 내보낸 JSON 파일을 고르세요.');
  if (p.version !== KNOWLEDGE_PACK_VERSION) return fail(`지원하지 않는 판(${String(p.version).slice(0, 10)})입니다. 지식 검색에서 다시 내보내세요.`);
  if (!isYmd(p.exportedAt)) return fail('만든 날이 없거나 읽을 수 없습니다. 지식 검색에서 다시 내보내세요.');
  if (!Array.isArray(p.docs)) return fail('문서 목록이 없습니다. 지식 검색에서 다시 내보내세요.');
  if (p.docs.length > PACK_LIMITS.docs) return fail(`문서가 ${PACK_LIMITS.docs}건을 넘습니다. 나누어 내보내세요.`);
  const nowMs = dayMs(today);
  const docs: KnowledgePackDoc[] = [];
  const rejected: PackRejected[] = [];
  const seen = new Set<string>();
  const reject = (raw: unknown, reason: PackDocProblem) => rejected.push({ ...labelId(raw), reason, label: PACK_DOC_PROBLEM_LABEL[reason] });
  for (const raw of p.docs) {
    const d = readPackDoc(raw);
    if (!d) { reject(raw, 'shape'); continue; }
    if (seen.has(d.id)) { reject(raw, 'duplicate'); continue; }
    seen.add(d.id);
    if (hasPii(d)) { reject(raw, 'pii'); continue; }
    if (dayPassed(d.validUntil, nowMs)) { reject(raw, 'expired'); continue; }
    docs.push(d);
  }
  return { ok: true, problems: [], exportedAt: p.exportedAt, docs, rejected };
}

/**
 * 본문 칸의 글이 지식 묶음인가 — 자료 가져오기가 문서 나누기 대신 묶음 읽기로 갈지 가린다.
 * 묶음 이름표가 든 JSON 객체로 보일 때만 묶음으로 본다(그냥 글에 그 낱말이 든 경우는 읽어 본 뒤 가린다).
 */
export function looksLikePack(text: unknown): boolean {
  if (typeof text !== 'string') return false;
  const t = text.trim();
  return t.startsWith('{') && t.endsWith('}') && t.includes(KNOWLEDGE_PACK_FORMAT);
}

/** 뺀 문서를 까닭별 수로 한 줄에 적는다(「유효일 지남 2건, 개인정보 포함 1건」). */
export function rejectedSummary(rejected: readonly PackRejected[]): string {
  const n = new Map<string, number>();
  for (const r of rejected) n.set(r.label, (n.get(r.label) ?? 0) + 1);
  return [...n.entries()].map(([label, c]) => `${label} ${c}건`).join(', ') || '뺀 문서 없음';
}

/** 글을 읽어 검사한다. JSON 이 아니면 묶음 꼴 문제로 돌려준다. */
export function readKnowledgePack(text: unknown, today: string): PackCheck {
  if (typeof text !== 'string' || text.trim() === '') {
    return { ok: false, problems: ['파일이 비어 있습니다. 지식 검색에서 내보낸 JSON 파일을 고르세요.'], exportedAt: '', docs: [], rejected: [] };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, problems: ['JSON 파일을 읽지 못했습니다. 지식 검색에서 내보낸 파일을 그대로 고르세요.'], exportedAt: '', docs: [], rejected: [] };
  }
  return checkKnowledgePack(value, today);
}

/** 묶음 문서가 쓰는 답변 지식 번호의 앞자리. 붙임표가 있어 문서 등록(`doc_<이름>_001`)과 겹치지 않는다. */
export const PACK_ID_PREFIX = 'doc_kpack-';

/** 의견(좋아요) 기록이 자료 번호를 60자에서 자르므로, 번호 전체를 60자 안에 둔다. */
const PACK_ID_MAX = 60;

function shortHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36).slice(0, 6);
}

/** 묶음 문서 번호 → 답변 지식 번호의 기본 자리(뒤에 `_2` 같은 순번이 붙을 수 있다). */
export function packEntryBase(docId: string): string {
  const room = PACK_ID_MAX - PACK_ID_PREFIX.length - 3; // `_nn` 자리
  const id = docId.length <= room ? docId : `${docId.slice(0, room - 7)}-${shortHash(docId)}`;
  return `${PACK_ID_PREFIX}${id}`;
}

/** 본문 문장들을 답변 상한(2,000자) 안의 덩이로 나눈다. 문장은 자르지 않는다(문장 하나는 1,000자 이하). */
function bodyParts(body: readonly string[]): string[] {
  const parts: string[] = [];
  let cur = '';
  for (const s of body) {
    if (cur && cur.length + 1 + s.length > KB_ANSWER_LEN) {
      parts.push(cur);
      cur = s;
    } else {
      cur = cur ? `${cur}\n${s}` : s;
    }
  }
  if (cur) parts.push(cur);
  return parts;
}

/**
 * 쓸 수 있는 문서를 답변 지식 후보로 바꾼다.
 * 대표 질문은 문서의 첫 질문 표현(없으면 「제목에 대해 알려주세요」), 답은 본문, 출처는 문서 제목이다.
 * 검색어는 제목과 질문 표현의 낱말을 앞에 둔다.
 */
export function packToCandidates(docs: readonly KnowledgePackDoc[], category = '지식 묶음'): KBCandidate[] {
  const out: KBCandidate[] = [];
  let index = 0;
  for (const d of docs) {
    const parts = bodyParts(d.body);
    const base = packEntryBase(d.id);
    const heading = [d.title, ...d.questions].join(' ');
    parts.forEach((answer, i) => {
      index += 1;
      const first = i === 0;
      const keywords = extractKeywords(`${heading}\n${answer}`, 8, heading);
      out.push({
        id: parts.length > 1 ? `${base}_${i + 1}` : base,
        category,
        question: ellipsize(first ? d.questions[0] || `${d.title}에 대해 알려주세요` : `${d.title} (${i + 1})`, KB_QUESTION_LEN),
        keywords: keywords.length ? keywords : [ellipsize(d.title, 30)],
        answer,
        source: ellipsize(d.title, KB_SOURCE_LEN),
        chunkIndex: index,
      });
    });
  }
  return out;
}

/** 묶음 문서 번호가 이미 등록된 답변 지식 번호 가운데 어느 것을 쓰는가(순번이 붙은 것 포함). */
export function packIdsOf(docId: string, kbIds: readonly string[]): string[] {
  const base = packEntryBase(docId);
  return kbIds.filter((id) => id === base || (id.startsWith(`${base}_`) && /^\d+$/.test(id.slice(base.length + 1))));
}
