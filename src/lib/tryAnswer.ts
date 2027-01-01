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
import { ingestDocument, labelHeadingAt, parseQa, qaQuestionCount } from '@/lib/ingest';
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
const FILLER = /^(알려|주세요|되나|있나|있어|없나|인가|뭔가|뭐예|뭐야|무엇|어떻게|어떤|어때|얼마|언제|며칠|어디|하나요|해요|해야|해도|걸려|가능|문의|조건|방법|안에|정도|제가|혹시|궁금|되요|돼요|할까|누가|누구)/;
/** 다른 말 앞에 붙어 이름이 되기도 하는 말(「우리카드」, 「보통예금」) — 조사만 붙었을 때만 뜻 없는 말로 본다. */
// B25: 「수건 요금 따로 있나요」의 「따로·별도」는 묻는 말을 꾸밀 뿐이라 안내문에 없어도 된다.
const FILLER_WORD = /^(우리|저희|여기|거기|이거|그거|보통|요즘|따로|별도)(은|는|이|가|도|를|을|에|의|요|에서|에는|도요)?$/;

/** 낱말 끝의 조사와 어미 — 길이가 긴 것부터 떼어 본다. */
const SUFFIXES = ['이에요', '인가요', '인데요', '하나요', '하려면', '까지는', '예요', '이요', '까지', '부터', '에서', '에는', '에도', '으로', '이랑', '하면', '해야', '하고', '이면', '돼요', '되나요', '해요', '인데', '은', '는', '이', '가', '을', '를', '에', '도', '만', '로', '의', '요', '랑', '와', '과', '면'];

/** 동사·형용사로 끝나는 말 — 안내문에 없으면 핵심 낱말로 치지 않는다(「와요」, 「데려가도」, 「열어요」). */
const PREDICATE = /(요|까|니|죠|줘|돼|해|나|[가아어여해써와봐려러]도|[가아어여해와봐]서|[하되]면|[하되]고|[하되]지)$/;

/** 체험에서만 쓰는 같은 뜻 말 — 손님 가게 안내문에 흔한 말이다. 등록 자료 검색에는 쓰지 않는다. */
const TRY_SYNONYMS: string[][] = [
  ['반품', '환불', '교환', '반송'],
  ['체크인', '입실'],
  ['체크아웃', '퇴실'],
  ['강아지', '반려견', '반려동물', '애견', '소형견'],
  ['휴무', '휴진', '휴일', '휴업', '쉬는날'],
  // B24: 「전화: 02-…」 안내문에 「전화번호 알려주세요」가 못 찾음이었다
  ['전화번호', '전화', '연락처'],
  // 안내문은 반 이름으로, 묻는 사람은 학년으로 말한다
  ['초등학생', '초등반', '초등부'],
  ['중학생', '중등반', '중등부'],
  ['고등학생', '고등반', '고등부'],
];

/** 값을 묻는 말 — 대목에 금액이 적혀 있으면 그 말이 있는 것으로 본다(「커트 2만 원」에 「커트 가격」). */
const PRICE_WORDS = new Set(variantsOf('요금'));
// 한글 금액은 십·백·천·만이 든 말로 시작할 때만(「삼만 원」, 「오천원」) — 「사원증」, 「일원동」은 금액이 아니다.
const PRICE_VALUE = /\d[\d,]*\s*(만|천)?\s*원|(?:^|[^가-힣])[일이삼사오육칠팔구]*[십백천만][일이삼사오육칠팔구십백천만]*\s*원/;
/** B25: 「1시간 무료」, 「수건은 무료입니다」도 값을 묻는 말의 답이다(「주차 요금 얼마예요」가 못 찾음이었다). */
const FREE_VALUE = /무료|유료|공짜|추가\s*요금\s*없/;
/**
 * B25: 「주차비」, 「포장비」, 「주차료」처럼 「비·료·값」이 붙은 말 — 안내문에는 「주차 1시간 무료」, 「포장 용기 500원」처럼
 * 앞말과 값만 적는 일이 흔해 못 찾음이었다. 앞말(두 글자 이상)이 있고 같은 줄에 금액이나 「무료」가 있을 때만 맞게 본다
 * (「배송 주문 다음 날 출발」처럼 값이 없는 줄은 「배송비」의 답이 아니다).
 */
// B25 다시 봄: 「캠핑장비」, 「주방설비」, 「음료」처럼 「비·료」로 끝나도 값이 아닌 말은 뺀다(「캠핑장비 빌려주나요」가 「캠핑장 이용료 2만 원」으로 답하던 것).
// 「포장비」는 「포장 + 비」라 값을 묻는 말 그대로 둔다.
const FEE_WORD = /^(?!.*(?:(?<!포)장비|설비|준비|예비|음료|재료|자료|사료|원료|연료|종료|완료|진료|치료)$)(.{2,}?)(요금|비용|비|료|값)$/;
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

/**
 * B64(12-30): 손님이 말하듯 묻는 꼬리(「받고 싶어요」, 「옮기는 거」, 「받을 수」, 「이사한 지 한 달 됐는데」, 「사면」)는
 * 뜻을 싣지 않아 지운다. 이 말들이 핵심 낱말로 남으면 안내문에 있는 답을 못 찾음으로 냈다.
 * 몇 가지 동사만 지운다. 「청소하는 거」, 「사고 싶어요」처럼 다른 일을 묻는 말은 남겨 못 찾음이 되게 한다.
 */
const SMALL_TALK: [RegExp, string][] = [
  [/(^|\s)(?:받|알|보|듣|묻)고\s*싶[가-힣]*/g, '$1'],
  [/(^|\s)(?:옮기|가져가|맡기)는\s*(?:거|것)(?:은|는|요)?(?=\s|[?.!,]|$)/g, '$1'],
  [/([가-힣]{2,})한\s*지\s+(?:\S+\s*)?(?:일|주|주일|달|개월|년)(?:이|은|도)?\s*(?:됐|되었|지났)[가-힣]*/g, '$1'],
  // 「얼마 이상 사면」의 「사면」만. 「에어컨 사면」은 사는 값을 묻는 말이라 남긴다
  [/(이상\s*)사면(?=\s)/g, '$1'],
];
/** 「택배로 받을 수 있어요」의 「받을 수」. 때를 묻는 말(「몇 시에 받을 수」)에서는 지우지 않는다 — 다른 시각 줄로 답하게 된다. */
const ABLE = /(^|\s)(?:받을|할|살|볼|쓸|탈|올|갈)\s*수(?:는|도)?\s*(?=있|없)/g;
const ASK_WHEN = /몇\s*(?:시|일)|언제|며칠/;
/** 「오늘 주문하면 오늘 나가요」의 「오늘」만 지운다. 「내일 취소하면」처럼 날짜에 따라 답이 갈리는 물음은 그대로 둔다. */
const TODAY_ORDER = /(^|\s)오늘(?:은|도)?(?=\s)/g;

/** 「마음에 안 들면」은 안내문의 「변심」과 같은 뜻이다. 「변심」이 없는 안내문에서는 없는 말로 친다. */
const CHANGED_MIND = /마음에\s*(?:안\s*[드들]|들지\s*않)[가-힣]*/g;

/** B64 남은 것: 안내문과 다른 낱말로 묻는 말. 「차 가져가도」는 주차를 묻는 말이다(「차 타고 몇 분」은 아니라 「타고」는 뺀다). */
const BY_CAR = /(^|\s)차(?:를|량을)?\s*(?:가져|가지고|갖고|끌고)[가-힣]*/g;
/** 「다른 상품이 왔어요」는 안내문의 「오배송」이다. */
const WRONG_ITEM = /(?:다른|잘못된|엉뚱한)\s*(?:상품|물건|제품|색상|사이즈)(?:이|가)?\s*(?:왔|와서|배송\s*(?:왔|됐|되었))[가-힣]*/g;
/** 「돈 드나요」는 값을 묻는 말이다. 무엇의 값인지 없으면 아무 값이나 대지 않는다. 「돈 돌려받아요」는 아니다. */
const ASK_PAY = /(^|\s)돈(?:이|은|도)?\s*(?:드(?:나|는|냐|니|네)|들(?:어|까|죠|지)|내야|내나)[가-힣]*/g;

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
  /** 「주차비」의 「주차」 — 같은 줄에 금액이나 「무료」가 있으면 맞는다(B25) */
  feeBase?: string[];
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
  const changedMind = q.search(CHANGED_MIND) >= 0;
  const wrongItem = q.search(WRONG_ITEM) >= 0;
  const asksPay = q.search(ASK_PAY) >= 0;
  const plain = q.replace(CHANGED_MIND, ' ').replace(WRONG_ITEM, ' ').replace(BY_CAR, '$1 주차 ').replace(ASK_PAY, '$1 비용 ');
  let said = SMALL_TALK.reduce((t, [from, to]) => t.replace(from, to), plain);
  if (!ASK_WHEN.test(q)) said = said.replace(ABLE, '$1');
  if (/오늘\S*\s*주문/.test(q)) said = said.replace(TODAY_ORDER, '$1');
  const raw = said.replace(ASK_HOURS, ' ').replace(ASK_CLOCK, ' ').replace(ASK_REST, ` ${REST_WORD} `).toLowerCase().split(/[^0-9a-z가-힣]+/).filter((w) => w.length >= 2 && !FILLER.test(w) && !FILLER_WORD.test(w));
  const words: Word[] = [];
  for (const w of raw) {
    const forms = formsOf(compact(w));
    if (!forms.length) continue;
    const variants = new Set<string>();
    for (const f of forms) {
      for (const v of variantsOf(f)) variants.add(v);
      for (const g of TRY_SYNONYMS) if (g.map(compact).includes(f)) for (const t of g) variants.add(compact(t));
    }
    const price = forms.some((f) => PRICE_WORDS.has(f));
    const feeBase = price ? [] : [...new Set(forms.map((f) => FEE_WORD.exec(f)?.[1] ?? '').filter((b) => b.length >= 2))];
    words.push({
      forms,
      variants: [...variants],
      ...(feeBase.length ? { feeBase } : {}),
      predicate: PREDICATE.test(w),
      price,
      time: forms.some((f) => TIME_WORDS.has(f)),
      rest: forms.includes(REST_WORD),
    });
  }
  // 「돈 드나요」만 물으면 무엇의 값인지 몰라 답하지 않는다. 앞말(「주차하면」, 「방문하면」)은 안내문에 있어야 한다.
  if (asksPay) {
    if (words.every((w) => w.price)) return [];
    for (const w of words) w.predicate = false;
  }
  if (changedMind) words.push({ forms: ['변심'], variants: ['변심'], predicate: false, optional: true, price: false, time: false });
  if (wrongItem) words.push({ forms: ['오배송'], variants: ['오배송'], predicate: false, optional: true, price: false, time: false });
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
  // 앞말과 값은 **같은 줄**에 있어야 한다 — 두 줄 묶음에서 「배송」 줄과 옆 「주차 … 무료」 줄이 「배송비」의 답이 되던 것.
  if (word.feeBase && raw.split('\n').some((line) => word.feeBase!.some((b) => includesTerm(compact(line), b)) && (PRICE_VALUE.test(line) || FREE_VALUE.test(line)))) return 2;
  if (word.price && (PRICE_VALUE.test(raw) || FREE_VALUE.test(raw))) return 1;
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
  /** 괄호·기호 제목 아래 글 전체 — 질문이 제목에만 맞으면 이 글로 답한다(B24) */
  section?: string;
  /** 질문 줄(head)에 낱말이 하나도 안 맞으면 쓰지 않는다 — 표시 없는 물음표 질문 쌍(B23 다시 봄) */
  needHead?: boolean;
}

/**
 * B24(12-29): 「[주차 안내]」, 「■ 주차」, 「▶ 오시는 길」, 「【가격】」처럼 괄호나 기호로 단 제목 줄 — 그 줄이 낱말에 가장 잘
 * 맞아 제목 줄만(「[주차 안내]」) 답으로 나갔다. 제목 줄은 답 줄로 두지 않고 아래 줄들의 제목으로 붙인다.
 * 숫자가 든 줄(「● 커트 2만 원」)과, 다음 글 줄도 같은 꼴인 줄(「● 주차 가능 / ● 포장 가능」 목록)은 제목이 아니다.
 */
// 제목 줄 판정(`labelOf`)은 자료 가져오기(`ingest.ts`)와 한 벌이다.

interface Unit { text: string; head: string; section: string }

/**
 * 01-01: 기호 없이 적은 제목 줄(「포장과 배달」 다음 줄에 「모든 메뉴를 포장할 수 있습니다.」) — 홈페이지 글을 그대로 붙이면 흔한 꼴인데
 * 제목 줄이 낱말에 가장 잘 맞아 「포장 가능한가요」에 제목만 답으로 나갔다. 아래를 모두 지킬 때만 제목으로 본다.
 * - 짧고 숫자와 문장 부호가 없으며, 문장이나 「주차 가능」, 「배달 불가」 같은 답 꼴로 끝나지 않는다.
 * - 글의 처음이거나, 앞이 빈 줄이거나, 앞 줄이 문장으로 끝난다(이름만 늘어놓은 목록의 가운데 줄은 아니다).
 * - 다음 글 줄이 더 길고, 문장으로 끝나거나 숫자(시각, 금액, 대수)가 있다. 그래서 답은 늘 그 제목 아래에 실제로 적힌 글이다.
 * 기호 없는 제목은 어디까지가 그 아래 글인지 분명하지 않아, 글이 나온 뒤 빈 줄을 만나면 끝낸다.
 */
const PLAIN_HEAD = /^[가-힣a-z][가-힣a-z ,/&·]{1,17}$/i;
const PLAIN_HEAD_ANSWER = /(다|요|까|죠|음|함|됨|가능|불가|무료|유료|완비|금지|환영|휴무|휴진|무휴|제공|필수|별도|포함|제외|마감|품절)$/;
const SENTENCE_END = /(다|요|니다)[.!]?$|[.!]$/;
function plainHeadingAt(lines: string[], i: number): string | null {
  const t = lines[i].trim();
  if (!PLAIN_HEAD.test(t) || PLAIN_HEAD_ANSWER.test(t)) return null;
  const prev = i > 0 ? lines[i - 1].trim() : '';
  if (prev && !SENTENCE_END.test(prev)) return null;
  const next = lines.slice(i + 1).find((l) => l.trim())?.trim() ?? '';
  return next.length > t.length && (SENTENCE_END.test(next) || /\d/.test(next)) ? t : null;
}

/** 제목 없는 글을 줄과 문장으로 나눈다. 조건·예외 문장과 「:」 뒤 목록은 앞 덩이에 붙인다. */
function unitsOf(block: string): Unit[] {
  const units: Unit[] = [];
  const lines = block.split('\n');
  let head = '';
  let sectionAt = 0;
  let plain = false;
  const closeSection = () => {
    const section = units.slice(sectionAt).map((u) => u.text).join('\n');
    for (const u of units.slice(sectionAt)) u.section = section;
    sectionAt = units.length;
  };
  lines.forEach((line, li) => {
    const t = line.trim();
    if (!t) {
      if (plain && units.length > sectionAt) { closeSection(); head = ''; plain = false; }
      return;
    }
    const marked = labelHeadingAt(lines, li);
    const label = marked ?? plainHeadingAt(lines, li);
    if (label) {
      closeSection();
      head = label;
      plain = !marked;
      return;
    }
    const sentences = t.split(/(?<=[.!?。])\s+/).map((s) => s.trim()).filter(Boolean);
    sentences.forEach((s, i) => {
      const prev = units[units.length - 1];
      const joinsPrev = prev !== undefined && units.length > sectionAt && (CONTINUES.test(s) || (i === 0 && /:$/.test(prev.text)));
      if (joinsPrev) prev.text = `${prev.text}${i === 0 ? '\n' : ' '}${s}`;
      else units.push({ text: s, head, section: '' });
    });
  });
  closeSection();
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
 * 표시(`QA_Q`, `QA_A`)는 자료 가져오기(`ingest.ts`, B22)와 같은 것을 쓴다.
 */
const HEADING = /^#{1,6}\s+\S/;

interface QaPair { q: string; a: string; heading: string; plain?: boolean }

/** 질문 답변 쌍을 떼어 내고, 남은 글(질문 표시가 없는 줄)을 돌려준다. 질문 표시가 하나도 없으면 글 그대로. */
function qaSplit(doc: string): { rest: string; qa: QaPair[] } {
  const lines = doc.split('\n');
  // 질문 표시(Q.)도, 답이 붙은 물음표 질문 줄(B23)도 없으면 글 그대로.
  if (!qaQuestionCount(doc)) return { rest: doc, qa: [] };
  const qa: QaPair[] = [];
  const rest: string[] = [];
  /** 바로 아래에 질문 답변만 있던 제목 줄(rest 안의 자리) — 제목만 남으면 지운다. */
  const qaHeads = new Set<number>();
  let heading = '';
  let headAt = -1;
  // 읽기는 자료 가져오기와 한 벌(`parseQa`) — 엑셀 한 행 꼴, 꼬리 글, 질문 안의 「A.」(B22 다시 봄).
  for (const s of parseQa(doc)) {
    if (s.kind === 'line') {
      const t = s.line.trim();
      if (HEADING.test(t)) {
        heading = t.replace(/^#+\s*/, '');
        headAt = rest.length;
      }
      rest.push(s.line);
      continue;
    }
    // 답 표시가 붙은 줄도, 표시 없이 질문 다음에 적은 줄도 답이다(다음 질문이나 제목 앞까지).
    const a = (s.kind === 'pair' ? s.a.join('\n') : s.a).trim();
    if (s.kind === 'record' && !(s.q && a)) {
      rest.push('', ...s.lines, '');
      continue;
    }
    if (headAt >= 0) qaHeads.add(headAt);
    if (a && s.q) qa.push({ q: s.q, a, heading, plain: s.kind === 'pair' && s.plain });
    // 표시 없는 물음표 질문(B23)의 답 줄은 한 줄씩도 남긴다 — 홍보 글의 「고민이신가요?」가 아래 줄을 다 가져가지 않게(B23 다시 봄).
    if (s.kind === 'pair' && s.plain) rest.push(...s.a);
  }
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
      needHead: p.plain,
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
  units.forEach((u, i) => singles.push({
    head: u.head,
    body: u.text,
    answer: u.text,
    source: u.head ? `${SOURCE} — ${u.head}` : SOURCE,
    entry: unitEntry(u.text, i),
    section: u.head ? u.section : undefined,
  }));
  // 묻는 말이 이웃한 두 줄에 나뉘어 있을 때(「진료 시간은…」 + 「일요일은 휴진」)만 두 줄을 함께 본다(같은 제목 아래에서만).
  for (let i = 0; i + 1 < units.length; i += 1) {
    if (units[i].head !== units[i + 1].head) continue;
    const both = `${units[i].text}\n${units[i + 1].text}`;
    pairs.push({ head: units[i].head, body: both, answer: both, source: units[i].head ? `${SOURCE} — ${units[i].head}` : SOURCE, entry: unitEntry(both, 1000 + i) });
  }
  return { singles, pairs };
}

/** 핵심 낱말이 모두 들어 있으면 점수, 하나라도 없으면 -1. 동사로 끝나는 말은 없어도 된다. */
function scorePiece(p: Piece, words: Word[]): number {
  const head = compact(p.head);
  const body = compact(p.body);
  let total = 0;
  let core = 0;
  let inHead = false;
  for (const w of words) {
    const h = hit(w, head, p.head);
    const b = hit(w, body, p.body);
    if (!h && !b) {
      if (w.predicate || w.optional) continue;
      return -1;
    }
    core += 1;
    if (h) inHead = true;
    total += h ? h * 2 : b;
  }
  if (p.needHead && !inHead) return -1;
  return core ? total : -1;
}

/**
 * B25: 두 줄 묶음에서 값을 묻는 말(요금, 비용, 이용료, 주차비)은 **그 값이 적힌 줄**에 다른 핵심 낱말도 있어야 한다.
 * 「수영장 이용료 있나요」가 「바비큐 이용료 2만 원」 줄과 「수영장은 여름에만」 줄을 이어 남의 값으로 답하던 것.
 */
function pairKeepsValue(p: Piece, words: Word[]): boolean {
  const isValue = (w: Word) => w.price || !!w.feeBase || w.forms.some((f) => FEE_WORD.test(f));
  const values = words.filter(isValue);
  const others = words.filter((w) => !isValue(w) && !w.predicate && !w.optional);
  if (!values.length || !others.length) return true;
  const lines = p.body.split('\n');
  return values.every((v) => lines.some((line) => {
    const c = compact(line);
    return hit(v, c, line) > 0 && others.some((o) => hit(o, c, line) > 0);
  }));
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
  let best = pick(singles, words) ?? pick(pairs.filter((p) => pairKeepsValue(p, words)), words);
  if (!best) return { found: false };
  // 질문이 제목(「[주차 안내]」)에만 맞고 줄 글에는 안 맞으면 그 제목 아래 글 전체로 답한다(B24).
  if (best.section && best.section !== best.body) {
    const b = best;
    const inBody = words.some((w) => !w.predicate && !w.optional && hit(w, compact(b.body), b.body) > 0);
    if (!inBody) best = { ...b, body: b.section as string, answer: b.section as string, entry: unitEntry(b.section as string, 2000) };
  }
  const c = buildCitation(best.entry, q);
  return {
    found: true,
    answer: best.answer,
    source: best.source,
    excerpt: c.snippet,
  };
}
