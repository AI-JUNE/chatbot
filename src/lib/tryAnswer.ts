/**
 * 첫 화면의 「그 자리에서 답하는 체험」 — 안내문 한 장을 나누고, 질문의 **핵심 낱말이 모두 들어 있는** 대목으로 답한다.
 * 저장, 대화 기록, 집계, 생성 모델 호출이 없다. 요청이 끝나면 아무것도 남지 않는다.
 *
 * B9(12-28): 낱말 하나만 겹쳐도 가장 점수가 높은 대목으로 답하던 것을 고쳤다 — 「임플란트 비용」에 스케일링
 * 값이 나갔다. 이제 핵심 낱말(뜻을 싣는 말) 가운데 하나라도 안내문의 그 대목에 없으면 「못 찾음」이다.
 * 같은 뜻 말은 `normalize.ts` 의 묶음을 쓰고, 체험에서만 쓰는 묶음(반품, 체크인 등)은 이 파일에만 둔다 —
 * 등록 자료의 답(`knowledge.ts`)은 바뀌지 않는다.
 * 제목(`#`)이 있는 대목은 문서 등록과 같은 방식으로 나눠 대목째 답하고, 제목 없는 글은 줄과 문장으로 나눠
 * **물은 줄만** 답한다. 「단,」「다만」처럼 앞 문장의 조건과 예외를 잇는 문장은 앞 문장과 함께 둔다.
 * 「Q. / A.」 꼴의 질문 답변 글은 질문과 답을 한 쌍으로 보고 답만 낸다(B21, `qaSplit`).
 */
import { ingestDocument } from '@/lib/ingest';
import { buildCitation, type KBEntry } from '@/lib/knowledge';
import { compact, includesTerm, toNfc, variantsOf } from '@/lib/normalize';

export const TRY_TEXT_MAX = 5000;
export const TRY_QUESTION_MAX = 200;

export type TryResult =
  | { found: true; answer: string; source: string; excerpt: string }
  | { found: false };

const SOURCE = '안내문';

/** 조각의 첫 줄이 제목과 같으면 말풍선에서는 뺀다 — 제목은 근거 칸이 이미 말한다. */
function bodyOf(answer: string, question: string): string {
  const lines = answer.split('\n');
  const head = lines[0]?.replace(/^#+\s*/, '').trim();
  return lines.length > 1 && head === question.trim() ? lines.slice(1).join('\n').trim() : answer.trim();
}

/** 질문에서 뜻을 싣지 않는 말. 이것만 겹쳐서는 근거가 되지 않는다. */
const FILLER = /^(알려|주세요|되나|있나|있어|없나|인가|뭔가|뭐예|뭐야|무엇|어떻게|어떤|어때|얼마|언제|며칠|어디|하나요|해요|해야|해도|걸려|가능|문의|조건|방법|안에|정도|제가|혹시|궁금|되요|돼요|할까)/;
/** 다른 말 앞에 붙어 이름이 되기도 하는 말(「우리카드」, 「보통예금」) — 조사만 붙었을 때만 뜻 없는 말로 본다. */
const FILLER_WORD = /^(우리|저희|여기|거기|이거|그거|보통|요즘)(은|는|이|가|도|를|을|에|의|요|에서|에는|도요)?$/;

/** 낱말 끝의 조사와 어미 — 길이가 긴 것부터 떼어 본다. */
const SUFFIXES = ['이에요', '인가요', '인데요', '하나요', '하려면', '까지는', '예요', '이요', '까지', '부터', '에서', '에는', '에도', '으로', '이랑', '하면', '해야', '하고', '이면', '은', '는', '이', '가', '을', '를', '에', '도', '만', '로', '의', '요', '랑', '와', '과', '면'];

/** 동사·형용사로 끝나는 말 — 안내문에 없으면 핵심 낱말로 치지 않는다(「와요」, 「데려가도」, 「열어요」). */
const PREDICATE = /(요|까|니|죠|줘|돼|해|나|[가아어여해써와봐려러]도|[가아어여해와봐]서|[하되]면|[하되]고|[하되]지)$/;

/** 체험에서만 쓰는 같은 뜻 말 — 손님 가게 안내문에 흔한 말이다. 등록 자료 검색에는 쓰지 않는다. */
const TRY_SYNONYMS: string[][] = [
  ['반품', '환불', '교환', '반송'],
  ['체크인', '입실'],
  ['체크아웃', '퇴실'],
  ['강아지', '반려견', '반려동물', '애견', '소형견'],
  ['휴무', '휴진', '휴일', '휴업', '쉬는날'],
];

/** 값을 묻는 말 — 대목에 금액이 적혀 있으면 그 말이 있는 것으로 본다(「커트 2만 원」에 「커트 가격」). */
const PRICE_WORDS = new Set(variantsOf('요금'));
// 한글 금액은 십·백·천·만이 든 말로 시작할 때만(「삼만 원」, 「오천원」) — 「사원증」, 「일원동」은 금액이 아니다.
const PRICE_VALUE = /\d[\d,]*\s*(만|천)?\s*원|(?:^|[^가-힣])[일이삼사오육칠팔구]*[십백천만][일이삼사오육칠팔구십백천만]*\s*원/;
/** 시각을 묻는 말 — 대목에 「오후 3시」처럼 시각이 있으면 있는 것으로 본다. */
const TIME_WORDS = new Set(['시간', '몇시', '시각'].map(compact));
const TIME_VALUE = /\d+\s*시|\d{1,2}:\d{2}/;
/**
 * B13: 「몇 시에」·「몇 시까지」는 시각을 묻는 말이다 — 「시에」가 핵심 낱말로 남아 어느 대목에도 없어 「못 찾음」이던 것을
 * 시각이 적힌 대목(「오후 3시」, 「10:00」)만 맞게 본다. 「몇 시간」(걸리는 시간)은 따로 본다.
 * 다시 봄(12-29): 「시간」이라는 글자로 찾으면 「10:00」처럼 적은 안내문에서 「소요 시간 1시간」 줄로 답해, 글자가 아닌 시각 값으로 찾는다.
 */
const ASK_CLOCK = /몇\s*시(?!간)(?:에는|에|부터|까지|쯤)?/g;
const CLOCK_VALUE = /\d+\s*시(?!간)|\d{1,2}:\d{2}/;
/** 「몇 시간」은 걸리는 시간을 묻는 말 — 「2시간」, 「30분」처럼 길이가 적힌 대목만 맞다(「오전 10시」는 아님). */
const ASK_HOURS = /몇\s*시간/g;
const HOURS_VALUE = /\d+\s*(시간|분)/;
/**
 * B14: 쉬는 날을 묻는 말 — 「쉬어요」는 동사라 낱말이 남지 않고, 「휴무일」은 「월요일은 쉽니다」와 이어지지 않아 못 찾음이었다.
 * 묻는 말을 한 낱말로 모으고, 안내문에 쉬는 날이 적힌 대목(「쉽니다」, 「휴무」, 「휴진」)만 맞게 본다.
 */
// 다시 봄(12-29): 「공휴일」 안의 「휴일」은 지우지 않는다 — 「공휴일에 쉬나요」의 「공휴일」이 핵심 낱말로 남아야 한다.
const ASK_REST = /(정기\s*휴무일?|휴무일?|(?<!공)휴일|휴진일?|휴업일?|쉬는\s*날(?:이|은|에는|에)?|쉬어요|쉬나요|쉬세요|쉬죠|쉽니까|쉬어|쉬나)/g;
const REST_WORD = '쉬는날';
// 「하면 쉽니다」처럼 「쉽다(어렵지 않다)」는 뺀다. 「연중무휴」, 「쉬는 날 없이」도 쉬는 날 안내다.
const REST_VALUE = /((?<!면\s?)쉽니다|쉬어요|쉬고|쉬는\s*날|휴무|무휴|휴진|휴업|정기\s*휴)/;
/** 「휴일」만 있고 영업한다는 줄(「공휴일도 정상 영업합니다」)은 약하게 친다 — 「언제 쉬어요」에 쉬는 날 줄이 먼저 나가게. */
const REST_OPEN = /(정상|영업|운영|진료|엽니다|열어)/;
function restHit(raw: string): number {
  if (REST_VALUE.test(raw)) return 2;
  if (/휴일/.test(raw)) return REST_OPEN.test(raw) ? 1 : 2;
  return 0;
}
/** 「언제 (문) 열어요·닫아요」도 시각을 묻는 말이다(「택배 언제 와요」는 아님). 시각이 있으면 더 맞는 대목으로 본다. */
const ASK_OPEN = /언제\s*(?:문\s*)?(?:열|닫|오픈|마감|영업)/;

/** 앞 문장에 이어지는 조건·예외 문장의 첫머리. */
const CONTINUES = /^(단[,\s]|단$|다만|하지만|그러나|그 외|그외|이 경우|이때|이 때|※|\*|\(|제외|또는|및)/;

interface Word {
  /** 원래 낱말에서 조사·어미를 뗀 꼴들(압축형, 2자 이상) */
  forms: string[];
  /** 같은 뜻 말까지 넓힌 꼴들 */
  variants: string[];
  predicate: boolean;
  /** 대목에 있으면 맞는 낱말로 치고, 없어도 「못 찾음」으로 만들지 않는다(「언제 열어요」의 시각) */
  optional?: boolean;
  /** 「몇 시간」 — 길이가 적힌 대목에만 맞는다 */
  hours?: boolean;
  /** 쉬는 날을 묻는 말 — 쉬는 날이 적힌 대목에만 맞는다 */
  rest?: boolean;
  /** 시각을 묻는 말(「몇 시에」, 「언제 열어요」) — 시각 값이 적힌 대목에만 맞는다 */
  clock?: boolean;
  price: boolean;
  time: boolean;
}

function formsOf(w: string): string[] {
  const out = new Set<string>();
  const queue = [w];
  while (queue.length) {
    const cur = queue.shift() as string;
    if (cur.length < 2 || out.has(cur)) continue;
    out.add(cur);
    for (const s of SUFFIXES) if (cur.endsWith(s) && cur.length - s.length >= 2) queue.push(cur.slice(0, -s.length));
  }
  return [...out];
}

function wordsOf(q: string): Word[] {
  const asksHours = /몇\s*시간/.test(q);
  const asksClock = /몇\s*시(?!간)/.test(q);
  const raw = q.replace(ASK_HOURS, ' ').replace(ASK_CLOCK, ' ').replace(ASK_REST, ` ${REST_WORD} `).toLowerCase().split(/[^0-9a-z가-힣]+/).filter((w) => w.length >= 2 && !FILLER.test(w) && !FILLER_WORD.test(w));
  const words: Word[] = [];
  for (const w of raw) {
    const forms = formsOf(compact(w));
    if (!forms.length) continue;
    const variants = new Set<string>();
    for (const f of forms) {
      for (const v of variantsOf(f)) variants.add(v);
      for (const g of TRY_SYNONYMS) if (g.map(compact).includes(f)) for (const t of g) variants.add(compact(t));
    }
    words.push({
      forms,
      variants: [...variants],
      predicate: PREDICATE.test(w),
      price: forms.some((f) => PRICE_WORDS.has(f)),
      time: forms.some((f) => TIME_WORDS.has(f)),
      rest: forms.includes(REST_WORD),
    });
  }
  if (asksHours) words.push({ forms: [], variants: [], predicate: false, hours: true, price: false, time: false });
  if (asksClock) {
    words.push({ forms: [], variants: [], predicate: false, clock: true, price: false, time: true });
    // 「영업 시간」 제목이 있으면 더 쳐 준다(없어도 된다) — 시각이 든 대목이 여럿일 때 영업시간 대목이 먼저.
    words.push({ forms: ['시간'], variants: ['시간'], predicate: false, optional: true, price: false, time: false });
  } else if (ASK_OPEN.test(q) && !words.some((w) => w.time)) {
    words.push({ forms: [], variants: [], predicate: false, optional: true, clock: true, price: false, time: true });
  }
  return words;
}

/** 낱말이 글에 있으면 점수(원래 꼴 2, 같은 뜻 말이나 값 1), 없으면 0. 숫자는 더 큰 수 안에서 걸리지 않는다. */
function hit(word: Word, textCompact: string, raw: string): number {
  if (word.hours) return HOURS_VALUE.test(raw) ? 2 : 0;
  if (word.rest) return restHit(raw);
  if (word.clock) return CLOCK_VALUE.test(raw) ? 2 : 0;
  if (word.forms.some((f) => includesTerm(textCompact, f))) return 2;
  if (word.variants.some((v) => includesTerm(textCompact, v))) return 1;
  if (word.price && PRICE_VALUE.test(raw)) return 1;
  if (word.time && TIME_VALUE.test(raw)) return 1;
  return 0;
}

interface Piece {
  head: string;
  body: string;
  /** 말풍선에 낼 글 */
  answer: string;
  source: string;
  entry: KBEntry;
}

/** 제목 없는 글을 줄과 문장으로 나눈다. 조건·예외 문장과 「:」 뒤 목록은 앞 덩이에 붙인다. */
function unitsOf(block: string): string[] {
  const units: string[] = [];
  for (const line of block.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    const sentences = t.split(/(?<=[.!?。])\s+/).map((s) => s.trim()).filter(Boolean);
    sentences.forEach((s, i) => {
      const prev = units[units.length - 1];
      const joinsPrev = prev !== undefined && (CONTINUES.test(s) || (i === 0 && /:$/.test(prev)));
      if (joinsPrev) units[units.length - 1] = `${prev}${i === 0 ? '\n' : ' '}${s}`;
      else units.push(s);
    });
  }
  return units;
}

function unitEntry(text: string, i: number): KBEntry {
  return { id: `try_line_${i}`, category: '체험', question: text, keywords: [], answer: text, source: SOURCE } as KBEntry;
}

/** 첫 제목(`#`) 앞의 글 — 제목 없는 안내문이면 글 전체다. */
function leadBlock(doc: string): { lead: string; hasHeading: boolean } {
  const lines = doc.split('\n');
  const at = lines.findIndex((l) => /^#{1,6}\s+\S/.test(l.trim()));
  if (at < 0) return { lead: doc, hasHeading: false };
  return { lead: lines.slice(0, at).join('\n'), hasHeading: true };
}

/**
 * B21(12-29): 「Q. 주차 되나요?」 다음 「A. 건물 지하…」 꼴의 질문 답변 글에 질문 줄(「주차 되나요?」)로 답하던 것.
 * 질문 표시(Q. Q: Q1. 질문: 문))가 있는 글은 질문과 답을 한 쌍으로 묶고, 답은 다음 질문이나 제목 앞까지 한 덩이로 둔다.
 * 쌍은 질문 글을 제목처럼(점수 두 배) 보고 답 글만 말풍선에 낸다. 답이 없는 질문은 쌍을 만들지 않아 못 찾음이다.
 * 「문의:」, 「답례품」처럼 「문」·「답」으로 시작하는 말은 표시가 아니다.
 */
const QA_Q = /^(?:[Qq]\s*\d*\s*[.:)：]|질문\s*\d*\s*[:：)]|문\s*\d*\s*[).:：])\s*/;
const QA_A = /^(?:[Aa]\s*\d*\s*[.:)：]|답변\s*\d*\s*[:：)]|답\s*\d*\s*[).:：])\s*/;
/** 질문 줄 안에 이어 적은 답(「Q. 콘센트 있나요? A. 창가 자리마다…」) */
const QA_A_INLINE = /\s(?:[Aa]\s*\d*\s*[.:)：]|답변\s*\d*\s*[:：)]|답\s*\d*\s*[):：])\s*/;
const HEADING = /^#{1,6}\s+\S/;

interface QaPair { q: string; a: string; heading: string }

/** 질문 답변 쌍을 떼어 내고, 남은 글(질문 표시가 없는 줄)을 돌려준다. 질문 표시가 하나도 없으면 글 그대로. */
function qaSplit(doc: string): { rest: string; qa: QaPair[] } {
  const lines = doc.split('\n');
  if (!lines.some((l) => QA_Q.test(l.trim()))) return { rest: doc, qa: [] };
  const qa: QaPair[] = [];
  const rest: string[] = [];
  /** 바로 아래에 질문 답변만 있던 제목 줄(rest 안의 자리) — 제목만 남으면 지운다. */
  const qaHeads = new Set<number>();
  let heading = '';
  let headAt = -1;
  let cur: { q: string; a: string[]; heading: string } | null = null;
  const close = () => {
    if (cur) {
      const a = cur.a.join('\n').trim();
      if (a && cur.q) qa.push({ q: cur.q, a, heading: cur.heading });
    }
    cur = null;
  };
  for (const line of lines) {
    const t = line.trim();
    if (HEADING.test(t)) {
      close();
      heading = t.replace(/^#+\s*/, '');
      rest.push(line);
      headAt = rest.length - 1;
      continue;
    }
    if (QA_Q.test(t)) {
      close();
      const body = t.replace(QA_Q, '');
      const m = QA_A_INLINE.exec(body);
      const q = (m ? body.slice(0, m.index) : body).trim();
      cur = { q, a: m ? [body.slice(m.index + m[0].length).trim()] : [], heading };
      if (headAt >= 0) qaHeads.add(headAt);
      continue;
    }
    if (cur) {
      // 답 표시가 붙은 줄도, 표시 없이 질문 다음에 적은 줄도 답이다(다음 질문이나 제목 앞까지).
      if (t) (cur as { a: string[] }).a.push(t.replace(QA_A, ''));
      continue;
    }
    rest.push(line);
  }
  close();
  // 질문 답변만 담던 제목은 남은 글에서 뺀다 — 제목 글만으로 답하지 않게.
  const kept = rest.filter((l, i) => {
    if (!qaHeads.has(i)) return true;
    const next = rest.slice(i + 1).find((x) => x.trim());
    return next !== undefined && !HEADING.test(next.trim());
  });
  return { rest: kept.join('\n'), qa };
}

function piecesOf(text: string): { singles: Piece[]; pairs: Piece[] } {
  const singles: Piece[] = [];
  const pairs: Piece[] = [];
  const { rest: doc, qa } = qaSplit(text);
  qa.forEach((p, i) => {
    singles.push({
      head: p.q,
      body: p.a,
      answer: p.a,
      source: p.heading ? `${SOURCE} — ${p.heading}` : SOURCE,
      entry: { id: `try_qa_${i}`, category: '체험', question: p.q, keywords: [], answer: p.a, source: SOURCE } as KBEntry,
    });
  });
  if (!doc.trim()) return { singles, pairs };
  const { lead, hasHeading } = leadBlock(doc);
  if (hasHeading) {
    const { candidates } = ingestDocument(doc, { title: SOURCE, category: '체험', maxChars: 400 });
    // 제목이 없는 조각(첫 제목 앞 글)은 아래에서 줄 단위로 따로 다룬다.
    for (const c of candidates) {
      if (lead.trim() && !c.source.includes(' — ')) continue;
      const head = c.source.includes(' — ') ? c.source.split(' — ').slice(1).join(' ') : '';
      singles.push({ head, body: c.answer, answer: bodyOf(c.answer, c.question), source: c.source, entry: c as KBEntry });
    }
  }
  const units = lead.trim() ? unitsOf(lead) : [];
  units.forEach((u, i) => singles.push({ head: '', body: u, answer: u, source: SOURCE, entry: unitEntry(u, i) }));
  // 묻는 말이 이웃한 두 줄에 나뉘어 있을 때(「진료 시간은…」 + 「일요일은 휴진」)만 두 줄을 함께 본다.
  for (let i = 0; i + 1 < units.length; i += 1) {
    const both = `${units[i]}\n${units[i + 1]}`;
    pairs.push({ head: '', body: both, answer: both, source: SOURCE, entry: unitEntry(both, 1000 + i) });
  }
  return { singles, pairs };
}

/** 핵심 낱말이 모두 들어 있으면 점수, 하나라도 없으면 -1. 동사로 끝나는 말은 없어도 된다. */
function scorePiece(p: Piece, words: Word[]): number {
  const head = compact(p.head);
  const body = compact(p.body);
  let total = 0;
  let core = 0;
  for (const w of words) {
    const h = hit(w, head, p.head);
    const b = hit(w, body, p.body);
    if (!h && !b) {
      if (w.predicate || w.optional) continue;
      return -1;
    }
    core += 1;
    total += h ? h * 2 : b;
  }
  return core ? total : -1;
}

function pick(list: Piece[], words: Word[]): Piece | null {
  let best: Piece | null = null;
  let top = 0;
  for (const p of list) {
    const n = scorePiece(p, words);
    if (n > top) { top = n; best = p; }
  }
  return best;
}

export function tryAnswer(text: string, question: string): TryResult {
  const doc = toNfc(text).replace(/\r\n?/g, '\n').trim();
  const q = toNfc(question).trim();
  if (!doc || !q) return { found: false };
  const words = wordsOf(q);
  if (!words.length) return { found: false };
  const { singles, pairs } = piecesOf(doc);
  const best = pick(singles, words) ?? pick(pairs, words);
  if (!best) return { found: false };
  const c = buildCitation(best.entry, q);
  return {
    found: true,
    answer: best.answer,
    source: best.source,
    excerpt: c.snippet,
  };
}
