/**
 * 첫 화면의 「그 자리에서 답하는 체험」 — 안내문 한 장을 문서 등록과 **같은 방식으로** 나누고, 질문의 낱말이 가장 많이 겹치는 대목으로 답한다.
 * 저장, 대화 기록, 집계, 생성 모델 호출이 없다. 요청이 끝나면 아무것도 남지 않는다.
 */
import { ingestDocument } from '@/lib/ingest';
import { buildCitation, type KBEntry } from '@/lib/knowledge';
import { toNfc } from '@/lib/normalize';

export const TRY_TEXT_MAX = 5000;
export const TRY_QUESTION_MAX = 200;

export type TryResult =
  | { found: true; answer: string; source: string; excerpt: string }
  | { found: false };

/** 조각의 첫 줄이 제목과 같으면 말풍선에서는 뺀다 — 제목은 근거 칸이 이미 말한다. */
function bodyOf(answer: string, question: string): string {
  const lines = answer.split('\n');
  const head = lines[0]?.replace(/^#+\s*/, '').trim();
  return lines.length > 1 && head === question.trim() ? lines.slice(1).join('\n').trim() : answer.trim();
}

/** 질문에서 뜻을 싣지 않는 말. 이것만 겹쳐서는 근거가 되지 않는다. */
const FILLER = /^(알려|주세요|되나|있나|있어|없나|인가|뭔가|뭐예|무엇|어떻게|어떤|얼마|언제|며칠|어디|하나요|해요|걸려|가능|문의|조건|방법|안에|정도|우리|저희|제가|혹시)/;

function terms(q: string): string[] {
  return q.toLowerCase().split(/[^0-9a-z가-힣]+/).filter((w) => w.length >= 2 && !FILLER.test(w));
}

/** 제목에 있으면 3, 본문에 있으면 1. 조사 때문에 통째로 없으면 앞 두 글자로 한 번 더 본다. */
function score(entry: KBEntry, words: string[]): number {
  const head = entry.question.toLowerCase();
  const body = entry.answer.toLowerCase();
  let total = 0;
  for (const w of words) {
    const stem = w.slice(0, 2);
    if (head.includes(w)) total += 4;
    else if (head.includes(stem)) total += 3;
    else if (body.includes(w)) total += 2;
    else if (body.includes(stem)) total += 1;
  }
  return total;
}

export function tryAnswer(text: string, question: string): TryResult {
  const doc = toNfc(text).trim();
  const q = toNfc(question).trim();
  if (!doc || !q) return { found: false };
  const { candidates } = ingestDocument(doc, { title: '안내문', category: '체험', maxChars: 400 });
  const words = terms(q);
  let best: KBEntry | null = null;
  let top = 0;
  for (const c of candidates) {
    const n = score(c, words);
    if (n > top) { top = n; best = c; }
  }
  if (!best) return { found: false };
  const c = buildCitation(best, q);
  return {
    found: true,
    answer: bodyOf(best.answer, best.question),
    source: c.source,
    excerpt: (c as { excerpt?: string }).excerpt ?? '',
  };
}
