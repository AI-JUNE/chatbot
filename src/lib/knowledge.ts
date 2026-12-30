// 지식베이스(FAQ). 키워드 스코어링 매칭 — LLM 없이 동작(폴백 전 단계).
// 추후 관리 콘솔에서 편집 가능하도록 순수 데이터 + 순수 함수로 유지.
// 매칭은 src/lib/normalize 의 동의어 확장·자모 오타 보정을 거친다(정확 일치 가중치가 가장 높다).
import { ellipsize } from '@/lib/limits';
import {
  MATCH_WEIGHT,
  compact,
  includesTerm,
  keywordHit,
  overlapsTerm,
  prepare,
  toNfc,
  variantsOf,
  type PreparedText,
  type MatchKind,
} from '@/lib/normalize';
import { splitSentences } from '@/lib/prose';

export interface KBEntry {
  id: string;
  category: string;
  question: string;
  keywords: string[]; // 소문자 키워드(부분 일치)
  answer: string;
  /** 출처 표시용(문서 업로드로 생성된 항목 등). 없으면 대표 질문을 출처로 쓴다. */
  source?: string;
}

export const KB: KBEntry[] = [
  {
    id: 'service_intro',
    category: '서비스',
    question: '어떤 서비스인가요?',
    keywords: ['어떤 서비스', '뭐하는', '뭐 하는', '무슨 서비스', '소개', '챗봇이 뭐'],
    answer:
      '홈페이지에 붙이는 상담 챗봇이에요. 등록한 자료로 1차 응대를 하고, 답을 찾지 못한 문의는 상담원 연결로 접수합니다.',
  },
  {
    id: 'onboarding',
    category: '도입',
    question: '도입 절차와 기간은 어떻게 되나요?',
    keywords: ['도입', '절차', '기간', '얼마나 걸', '시작하려면', '신청'],
    answer:
      '도입은 자료 전달 → 구축 → 시험 주소에서 확인 → 수정 → 홈페이지 설치 순서로 진행돼요. 구축 기간은 자료를 받은 날부터 구성에 따라 2~3주예요.',
  },
  {
    id: 'channels',
    category: '채널',
    question: '어떤 채널을 지원하나요?',
    keywords: ['채널', '웹사이트', '홈페이지에', '멀티채널', '어디서 쓸'],
    answer:
      '지금은 웹사이트 챗 위젯으로 응대해요. 카카오톡 채널 연동은 준비 중이고(채널 승인 후 사용), 전화 콜봇 연계는 설계 단계예요.',
  },
  {
    id: 'kakao',
    category: '채널',
    question: '카카오톡 연동이 되나요?',
    keywords: ['카카오', '카톡', '플러스친구', '채널톡'],
    answer:
      '네, 카카오톡 채널과 연동해 같은 챗봇이 카톡에서도 응대하도록 준비 중이에요. 자세한 일정은 상담원을 통해 안내드릴게요.',
  },
  {
    id: 'callbot',
    category: '채널',
    question: '전화(콜봇)도 되나요?',
    keywords: ['콜봇', '전화', '음성', 'ars', '통화'],
    answer:
      '이 챗봇은 전화를 받지 않아요. 콜봇과 자료를 함께 쓰는 연계는 설계 단계예요. 전화 응대가 필요하면 "상담원"이라고 입력해 도입 상담을 신청해 주세요.',
  },
  {
    id: 'escalation',
    category: '상담',
    question: '상담원 연결은 어떻게 되나요?',
    keywords: ['상담원 연결', '사람이랑', '직원이랑', '에스컬레이션'],
    answer:
      '챗봇이 해결하지 못하는 문의는 상담원 연결을 제안해요. 요청하면 접수번호가 만들어지고, 담당자가 운영시간(평일 09:00~18:00)에 확인해 회신합니다.',
  },
  {
    id: 'security',
    category: '보안',
    question: '대화 내용과 개인정보는 안전한가요?',
    keywords: ['보안', '개인정보', '안전', '데이터', '유출'],
    answer:
      '대화 기록에는 전화번호와 이메일을 가려서 남겨요. 회신용으로 남긴 연락처는 상담이 끝나면 파기합니다. 자세한 내용은 개인정보처리방침에서 확인할 수 있어요.',
  },
  {
    id: 'trial',
    category: '요금',
    question: '무료 체험이 있나요?',
    keywords: ['체험', '데모', '무료', '테스트해', '써볼'],
    answer:
      '네, 지금 이 챗봇이 데모예요. 자사 시나리오로 시험 운영을 원하시면 "상담원"이라고 입력해 도입 상담을 신청해 주세요.',
  },
  {
    id: 'billing',
    category: '요금',
    question: '결제는 어떻게 하나요?',
    keywords: ['결제', '청구', '카드', '세금계산서', '인보이스'],
    answer:
      '결제 방법, 청구 시점, 세금계산서 발행은 견적과 계약서에서 정해요. "상담원"이라고 입력하시면 담당자가 안내해 드려요.',
  },
  {
    id: 'cancel',
    category: '요금',
    question: '해지는 어떻게 하나요?',
    keywords: ['해지', '취소', '탈퇴'],
    answer:
      '해지 조건은 계약서에 따라 달라요. "상담원"이라고 입력하시면 담당자가 계약 내용을 확인해 안내해 드려요.',
  },
  {
    id: 'support',
    category: '지원',
    question: '장애나 기술 문의는 어디로 하나요?',
    keywords: ['장애', '오류', '안돼요', '안 돼요', '기술지원', '먹통'],
    answer:
      '불편을 드려 죄송해요. 발생 화면과 시각을 알려주시면 담당자가 확인합니다. 급한 장애는 상담원 연결을 이용해 주세요.',
  },
  {
    id: 'custom',
    category: '도입',
    question: '우리 회사 업무에 맞게 바꿀 수 있나요?',
    keywords: ['커스터마이징', '맞춤', '시나리오', '우리 업무', '업종'],
    answer:
      '네, 업종별 시나리오와 FAQ를 함께 설계해 드려요. 쓰고 있는 안내문은 웹페이지, PDF, 엑셀에서 가져와 답변 자료로 등록할 수 있습니다.',
  },
];

export interface KBMatch {
  entry: KBEntry;
  score: number;
  /** 매칭에 기여한 키워드와 매칭 종류(근거 표시·품질 분석용). 운영자가 적은 차례 그대로. */
  matched: { keyword: string; kind: MatchKind }[];
  /**
   * 질의에서 **실제로 설명한 글자 수** (DS 77-1) — 점수가 같을 때 무엇이 답할지 가리는 자다.
   * 겹치는 키워드를 거른 뒤의 값이라 「같은 글자를 여러 번 센 수」가 아니다(DS 77-3).
   */
  coverage: number;
  /** B58: 걸린 표기가 질의에서 가장 뒤에 놓인 자리(없으면 -1) — 올린 대목끼리 동점일 때 「안경 수리」의 중심말 「수리」를 가리는 데만 쓴다. */
  lastPos?: number;
}

/**
 * 키워드 1건의 기여 점수. 2자 이상은 2점, 1자는 1점을 매칭 종류 가중치로 감산한다.
 *
 * 길이는 **매칭이 보는 글자 수**로 잰다(`compact`) — 여기에 자기 정규화를 따로 적어 두면
 * 분해형 한글 「환불」(코드 6개)이 긴 키워드로 둔갑해 점수 기준이 매칭과 어긋난다(DS 42-1).
 */
function keywordScore(keyword: string, kind: MatchKind): number {
  const base = compact(keyword).length >= 2 ? 2 : 1;
  return base * MATCH_WEIGHT[kind];
}

interface Hit {
  keyword: string;
  kind: MatchKind;
  /** 실제로 걸린 표기(압축형) — 겹침은 **키워드가 아니라 이 글자**로 잰다. */
  term: string;
  points: number;
  /** 운영자가 적은 차례 — 화면에 돌려줄 때 이 순서를 지킨다. */
  order: number;
  /** 대표 질문이 걸린 것인가 — 근거 라벨로 돌려주지 않는다(키워드가 아니다). */
  fromQuestion?: boolean;
}

/**
 * 겹치는 키워드는 **한 번만 센다** (DS 77-3).
 *
 * 콘솔의 키워드 칸은 쉼표로 구분한 자유 글이고 문서 등록(`lib/ingest`)은 제목·소제목에서
 * 표현을 자동으로 만든다 — 그래서 `환불, 환불 규정, 규정` 처럼 **같은 글자를 품은 표현**이
 * 흔하다. 종전에는 그 셋이 모두 더해져 「환불 규정」 질의 하나에 6점이 나왔고, 같은 질문에
 * 똑같이 들어맞는 다른 자료(2점)를 세 배로 눌렀다 — 표현을 많이 적은 자료가 이기는 셈이라
 * 점수가 「얼마나 들어맞는가」가 아니라 「운영자가 몇 번 적었는가」를 재고 있었다.
 *
 * 겹치는 것끼리는 **기여가 가장 큰 하나**만 센다(길이가 아니라 기여로 고르는 까닭: 정확 일치가
 * 오타 보정에 밀리면 `MATCH_WEIGHT` 가 세운 선이 무너진다 — 「환불」 정확 일치 2점이
 * 「환불 규정」 오타 보정 1점에 자리를 내주면 확신도까지 함께 떨어진다).
 *
 * 겹침을 재는 자는 `lib/normalize.overlapsTerm` 한 곳이다 (DS 78-1) — 뽑는 쪽(`lib/ingest`)이
 * 같은 겹침을 또 재야 해서, 이 파일 안에만 있던 판정을 「같은 말인가」를 묻는 자리로 옮겼다.
 */
function pickHits(hits: Hit[]): Hit[] {
  const ranked = [...hits].sort(
    (a, b) => b.points - a.points || b.term.length - a.term.length || a.order - b.order,
  );
  const kept: Hit[] = [];
  for (const h of ranked) {
    if (kept.some((k) => overlapsTerm(k.term, h.term))) continue;
    kept.push(h);
  }
  return kept.sort((a, b) => a.order - b.order);
}

/**
 * 대표 질문이 질의와 겹치는 자리를 **표현 하나로** 본다 (DS 77-2).
 *
 * 종전에는 이것이 점수 밖의 가산 2점이었다(`q.includes(질의) || 질의.includes(q)` → `+2`).
 * 그래서 ① 대표 질문이 「정산」처럼 짧으면 그 글자를 품은 **아무 질의에나** 2점이 붙고,
 * ② 그 자료가 같은 글자를 키워드로도 적어 두었으면 **같은 글자를 두 번** 받았다. 둘이 겹쳐,
 * 「위약금 정산 어떻게 되나요」를 물으면 실제로 답하는 자료(「위약금 정산 기준」)가 2번으로
 * 밀렸다 — 고객이 번호로 고르는 줄의 1번이 가장 엉뚱한 자료였다.
 *
 * 이제는 **겹친 글자가 곧 표현**이고, 키워드와 같은 저울(`keywordScore`)·같은 겹침 거르기
 * (`pickHits`)를 지난다. 「환불되나요」 ↔ 「환불 되나요?」처럼 표기만 다른 자리는 그대로
 * 지켜진다(DS 42-1) — 그때 겹친 글자는 질문 전체이므로 가장 무거운 표현이 된다.
 *
 * 겹치는지 보는 자는 키워드 쪽과 같다(`includesTerm` · DS 78-4) — 수의 꼬리가 더 큰 수 안에서
 * 걸리면 「1월 휴무」 자료가 「11월 휴무」를 물은 고객의 연관 질문 1번이 된다.
 */
function questionHit(questionCompact: string, queryCompact: string, order: number): Hit | null {
  if (!questionCompact || !queryCompact) return null;
  const short = questionCompact.length <= queryCompact.length ? questionCompact : queryCompact;
  const long = short === questionCompact ? queryCompact : questionCompact;
  if (!includesTerm(long, short)) return null;
  return {
    keyword: short,
    kind: 'exact',
    term: short,
    points: keywordScore(short, 'exact'),
    order,
    fromQuestion: true,
  };
}

/**
 * 항목 1건을 준비된 질의에 대해 채점한다.
 * @param withQuestion 대표 질문의 겹침까지 표현으로 볼 것인가(연관 질문 목록 쪽 · DS 77-2)
 */
/** B58: 무엇이든 묻는 말(값, 무료 여부, 가능 여부)은 중심말 자리를 가리는 데 쓰지 않는다. */
const GENERIC_LAST = /^(물건|상품|제품|비용|가격|요금|금액|값|돈|무료|유료|가능|불가|시간|여부|안내|문의|정보)$/;
function scoreEntry(pre: PreparedText, entry: KBEntry, allowFuzzy: boolean, withQuestion = false): KBMatch {
  const hits: Hit[] = [];
  entry.keywords.forEach((kw, order) => {
    if (!kw) return;
    const hit = keywordHit(pre.compact, pre.jamo, kw, allowFuzzy);
    if (hit.kind === 'none') return;
    hits.push({ keyword: kw, kind: hit.kind, term: hit.term, points: keywordScore(kw, hit.kind), order });
  });
  if (withQuestion) {
    const qh = questionHit(compact(entry.question), pre.compact, entry.keywords.length);
    if (qh) hits.push(qh);
  }
  const kept = pickHits(hits);
  return {
    entry,
    score: kept.reduce((acc, h) => acc + h.points, 0),
    matched: kept.filter((h) => !h.fromQuestion).map((h) => ({ keyword: h.keyword, kind: h.kind })),
    coverage: kept.reduce((acc, h) => acc + h.term.length, 0),
    lastPos: kept.reduce((acc, h) => (h.fromQuestion || GENERIC_LAST.test(h.term) ? acc : Math.max(acc, pre.compact.lastIndexOf(h.term))), -1),
  };
}

/**
 * **무엇이 답하는가**를 가리는 자 — 한 벌이다 (DS 77-1·77-2).
 *
 * 종전에는 두 벌이었다. 확신 매칭(`matchKnowledge`)은 `score > best.score` 라 **동점이면
 * 먼저 등록한 자료**가 답했고(코드 기본값 12건이 목록 앞에 있으니, 운영자가 더 또렷한 자료를
 * 새로 넣어도 옛 자료가 계속 답한다), 연관 질문(`searchKnowledge`)은 **키워드 길이를 보지
 * 않는 다른 점수**로 줄을 세웠다 — 고객이 번호로 고르는 목록의 차례와 실제로 답하는 자료가
 * 서로 다른 자로 정해졌다.
 *
 * 동점을 가리는 차례
 *  1) 점수 — 정확 일치·동의어·오타 보정의 가중치가 들어간 수
 *  2) **질의를 더 많이 설명한 쪽**(`coverage`) — 「요금」 한 마디로 걸린 자료보다
 *     「환불 수수료」로 걸린 자료가 그 질문을 더 많이 설명한다
 *  3) 걸린 표현이 더 많은 쪽
 *  4) **나중에 등록한 쪽** — 여기까지 같으면 가릴 근거가 없다. 운영자가 자료를 새로 넣는
 *     까닭은 대개 「지금 나가는 답이 아쉬워서」이므로, 근거가 없을 때는 새로 적은 쪽을 따른다
 *     (어느 쪽이든 **순서가 아니라 규칙**으로 정해져, 목록 차례가 바뀌어도 답이 흔들리지 않는다).
 */
function better(a: KBMatch & { index: number }, b: KBMatch & { index: number }): boolean {
  if (a.score !== b.score) return a.score > b.score;
  if (a.coverage !== b.coverage) return a.coverage > b.coverage;
  if (a.matched.length !== b.matched.length) return a.matched.length > b.matched.length;
  // B58: 올린 대목끼리 여기까지 같으면 말의 중심말(한국어는 뒤쪽)에 걸린 대목이 답한다. 「안경 수리 무료예요?」는
  // 「안경」(가게 이름 같은 말)으로 걸린 「안경 맞춤」보다 「수리」로 걸린 AS 대목이다. 내장 자료는 종전 차례 그대로.
  if (a.entry.id.startsWith('doc_') && b.entry.id.startsWith('doc_') && (a.lastPos ?? -1) !== (b.lastPos ?? -1)) return (a.lastPos ?? -1) > (b.lastPos ?? -1);
  return a.index > b.index;
}

/**
 * 키워드 부분일치 스코어링(띄어쓰기 무시 + 동의어 + 자모 오타 보정).
 * minScore 미만이면 null(폴백으로 넘어감).
 */
export function matchKnowledge(message: string, minScore = 2, entries: KBEntry[] = KB): KBMatch | null {
  if (!message || !message.trim()) return null;
  const pre = prepare(message);
  if (!pre.compact) return null;
  let best: (KBMatch & { index: number }) | null = null;
  const scored: (KBMatch & { index: number })[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const m = { ...scoreEntry(pre, entries[index], true), index };
    if (m.score > 0) scored.push(m);
    if (m.score > 0 && (best === null || better(m, best))) best = m;
  }
  if (best === null || best.score < minScore) return null;
  /**
   * **낱말 하나만 겹쳤고 그 낱말로 똑같이 걸린 자료가 또 있으면 확답하지 않는다** (B3).
   *
   * 「남자도 수업 들을 수 있어요?」는 `수업` 한 낱말로 「수업 예약과 취소」와 「체험 수업」에
   * 똑같이 걸렸고, 동점을 가리는 마지막 차례(나중에 등록한 쪽)가 예약 안내를 답으로 내보냈다
   * — 묻지 않은 것을 답한 셈이다. 이때는 후보 목록(연관 질문)으로 넘겨 손님이 고르게 한다.
   */
  const sole = best.matched.length === 1 ? best.matched[0] : null;
  if (sole) {
    /**
     * 그 낱말이 **제목에 든 올린 대목**이 하나뿐이면 그 대목이 답한다 (B31).
     *
     * 「환불 규정」 대목과 본문에 환불이 나오는 「예약 취소」 대목을 함께 올리면 「환불 되나요」가
     * 동점이라 확답하지 않았고(위 B3), 「배송은 얼마예요」는 키워드 「배송」을 가진 「교환」 대목이
     * 「배송비」 대목을 이겼다. 제목은 운영자가 그 대목이 **무엇에 관한 것인지** 적은 자리다.
     * 올린 문서(`doc_`)끼리만 본다 — 내장 자료의 대표 질문은 제목이 아니다.
     */
    const titled = titledDoc(best, sole.keyword, entries);
    if (titled) return { entry: titled, score: best.score, matched: best.matched, coverage: best.coverage };
    // B63: 「배송비」처럼 값을 뜻하는 꼬리(비·료·금·값)가 붙은 낱말은 앞말(배송)이 제목인 대목이 하나뿐이고 그 대목 본문에도 그 낱말이
    // 적혀 있으면 그 대목이 답한다(「배송비 얼마예요?」가 「교환 및 반품」의 반품 배송비로 답하던 것).
    const stem = /^(.{2,})(?:비|료|금|값)$/.exec(compact(sole.keyword))?.[1];
    if (stem && best.entry.id.startsWith('doc_') && !docTitle(best.entry).includes(stem)) {
      const own = entries.filter((e) => docTitle(e).includes(stem) && compact(e.answer).includes(compact(sole.keyword)));
      if (own.length === 1) return { entry: own[0], score: best.score, matched: best.matched, coverage: best.coverage };
    }
    if (scored.some((m) => m !== best && m.score === best!.score && m.matched.length === 1 && m.matched[0].keyword === sole.keyword)) {
      return null;
    }
  }
  return { entry: best.entry, score: best.score, matched: best.matched, coverage: best.coverage };
}

/** 대목 제목(올린 문서의 대표 질문 「○○에 대해 알려주세요」의 ○○) — 없으면 빈 글. */
function docTitle(e: KBEntry): string {
  if (!e.id.startsWith('doc_')) return '';
  return compact(e.question.replace(/에\s*대해\s*알려\s*주세요\s*$/, ''));
}

/** 낱말 하나로 답이 갈렸을 때, 그 낱말이 제목에 든 올린 대목이 **하나뿐**이면 그 대목(B31). */
function titledDoc(best: KBMatch, keyword: string, entries: KBEntry[]): KBEntry | null {
  const term = compact(keyword);
  if (!term || !best.entry.id.startsWith('doc_')) return null;
  if (docTitle(best.entry).includes(term)) return null;
  const hits = entries.filter((e) => docTitle(e).includes(term));
  return hits.length === 1 ? hits[0] : null;
}

/** B37: 손님 말에서 뜻을 싣지 않는 말(묻는 말, 가리키는 말, 「자리」처럼 무엇이든 붙는 말). */
// B60: 때를 가리키는 말(「내일 와요?」의 「내일」)도 같다 — 문서에 없어도 다른 것을 묻는 말이 아니다.
const SHORT_FILLER = /^(몇|얼마|어디|언제|뭐|뭘|무슨|어떤|어떻게|혹시|좀|지금|오늘|내일|모레|글피|어제|내일모레|여기|거기|저기|저희|우리|제가|저|그|이|자리|곳|데|거|것|수|때|쯤|중|정도|문의)$/;
/** 동사·형용사로 끝나거나 「있·없·되」로 시작하는 말 — 핵심 낱말로 치지 않는다(「있어요」, 「되나요」, 「개예요」). */
const SHORT_PREDICATE = /(요|까|니|냐|죠|줘|돼|해|나|다)$|^(있|없|되|돼|됩|가능|알려|궁금)/;
const SHORT_PARTICLE = /(이에요|예요|이요|에는|에도|에서|까지|부터|으로|이랑|은|는|이|가|을|를|에|도|만|로|의|랑|와|과)$/;

function shortTokens(s: string): string[] {
  return toNfc(s).toLowerCase().split(/[^0-9a-z가-힣]+/).filter(Boolean);
}

function stripParticle(t: string): string {
  const m = SHORT_PARTICLE.exec(t);
  return m && t.length - m[0].length >= 1 ? t.slice(0, -m[0].length) : t;
}

/** B44: 동사 꼴로 끝나는 말(「예약하고」, 「받으면」, 「가려는데」) — 대목에 없어도 빠진 핵심 낱말로 치지 않는다. */
const SHORT_VERBISH = /(하고|하면|해서|하는|하려|하러|한데|는데|려고|으면|면|고|서|며|게|지|야|러|려)$/;
/** B44: 뜻을 더하지만 대목에 적히지 않는 어찌씨(「수건 따로 가져가야 해요?」의 「따로」). */
/** B52(12-29 밤): 수를 세는 말(「두명 추가 얼마예요?」의 「두명」, 「세분」, 「한사람」) — 문서에 없어도 빠진 핵심 낱말로 치지 않는다. */
const SHORT_COUNT = /^(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|\d+)(?:명|분|사람|마리|개)$/;
/** B55(12-30): 무엇이든 가리키는 말(「오늘 받은 물건 반품돼요?」의 「물건」) — 문서에 없어도 다른 것을 묻는 말로 치지 않는다. */
// B56(12-30): 값을 묻는 말(「수리 비용 있어요?」의 「비용」)도 같다 — AS 대목(「무상 수리」)을 버리고 렌즈 가격으로 답했다.
// B60: 어떤 물건에나 붙는 속성 말(「사이즈 교환돼요?」의 「사이즈」)도 같다 — 교환 조건은 사이즈가 달라도 같은 대목이 답한다.
const SHORT_GENERIC = /^(물건|상품|제품|주문품|구매품|산거|시킨거|비용|가격|요금|금액|값|돈|사이즈|치수|색상|색깔|컬러|옵션)$/;
/** B58: 앞에서 꾸미는 미래 꼴 풀이말(「보낼」, 「받을」, 「가져올」) — 값이나 이름이 아니라 하려는 일이다. */
const SHORT_ADNOMINAL = /(낼|갈|올|볼|쓸|할|될|받을|먹을|입을|사용할|이용할)$/;
/** B58: 「○는」 꼴에서 문서에 안 적혀도 흔히 쓰는 한 글자 풀이말(있는, 하는, 되는, 가는, 오는, 보는, 주는, 받는, 쓰는, 걸리는, 사는). */
const SHORT_COMMON_STEM = /^[있없하되가오보주받쓰걸사나]$/;
const SHORT_ADVERB =/^(따로|미리|같이|함께|그냥|꼭|많이|보통|주로|직접|바로|먼저|다시|계속|아직|이미|정말|너무|진짜|제일|가장|항상|자주|매번|혼자|처음|원래|요즘|보통|대충|최대|최소|전부|모두|다)$/;

/**
 * **낱말 하나로만 맞은 올린 대목이 손님이 물은 것과 다른가** (B44).
 *
 * 치과 안내의 「임플란트: 1개 120만 원부터, 상담 후 확정」이 「교정 상담 받을 수 있어요?」에 「상담」 하나로 답했다.
 * 손님 말의 핵심 낱말(「교정」)이 올린 문서 어디에도 없고, 맞은 낱말이 대목 제목도 아니면 확답하지 않는다(부르는 쪽이 후보로 돌린다).
 * 맞은 낱말이 둘 이상이거나 제목이면 그대로다. 올린 문서(`doc_`) 대목만 본다.
 */
export function soleWordMissesCore(message: string, m: { entry: KBEntry; matched: { keyword: string }[] }, docs: KBEntry[]): boolean {
  if (!m.entry.id.startsWith('doc_') || m.matched.length !== 1) return false;
  const key = compact(m.matched[0].keyword);
  if (!key) return false;
  const words = shortTokens(message)
    .filter((t) => !SHORT_PREDICATE.test(t))
    .map(stripParticle)
    // 다시 봄(12-29): 영어로 적은 주제(「invisalign 상담 돼요?」)도 핵심 낱말이다 — 세 글자 이상 영문은 함께 본다.
    .filter((w) => (/^[a-z]{3,}$/.test(w) || (w.length >= 2 && /^[가-힣]+$/.test(w))) && !SHORT_FILLER.test(w) && !SHORT_GENERIC.test(w) && !SHORT_ADVERB.test(w) && !SHORT_VERBISH.test(w) && !SHORT_COUNT.test(w));
  const own = compact(`${docTitle(m.entry)} ${m.entry.answer} ${(m.entry.keywords ?? []).join(' ')}`);
  // 맞은 낱말이 제목이면 그대로 둔다. 다만 손님이 말한 것이 그보다 긴 다른 낱말이면(「수업료」 ⊃ 「수업」, 제목은 「수업 시간」)
  // 제목이라는 까닭으로 넘기지 않는다(B45, 「초등부 수업료 알려주세요」가 수업 시간 대목으로 답했다).
  const partial = words.some((w) => {
    const c = compact(w);
    return c.length > key.length && c.includes(key) && !variantsOf(c).some((v) => v && own.includes(v));
  });
  // 올린 문서 **어디에도** 없는 낱말만 빠진 것으로 친다. 「당일 진료 돼요?」의 「진료」처럼 문서 다른 대목(진료시간)에 있는
  // 흔한 말은 그 가게의 일반 낱말이라 빼지 않는다(「교정」처럼 문서에 없는 주제만 막는다).
  const body = compact(docs.map((e) => `${docTitle(e)} ${e.answer} ${(e.keywords ?? []).join(' ')}`).join(' '));
  if (docTitle(m.entry).includes(key) && !partial) {
    // B51(12-29 밤): 식당 안내의 「대표 메뉴」 대목이 「비건 메뉴 있어요?」, 「어린이 메뉴 있어요?」에 「메뉴」 하나로 확답해
    // 그런 메뉴가 있는 것처럼 읽혔다. 제목 낱말이어도 **바로 앞에 붙인 핵심 낱말**이 문서 어디에도 없으면 다른 것을 묻는 말이다.
    // 앞말이 문서에 있으면(「대표 메뉴」) 그대로 답한다.
    const toks = shortTokens(message);
    const at = toks.findIndex((t) => compact(stripParticle(t)).startsWith(key) || compact(t).startsWith(key));
    // B58: 제목 낱말 바로 뒤에 한 글자 풀이말이 붙은 「안경 닦는 거 무료예요?」의 「닦는」 — 하려는 일이 문서 어디에도 없으면
    // 제목 낱말(「안경」) 하나로 맞은 대목(안경 맞춤)이 다른 일을 답하는 것이다. 흔한 풀이말(있는, 하는, 걸리는 ...)은 제외.
    if (at >= 0 && at + 1 < toks.length) {
      const nm = /^([가-힣])는$/.exec(toks[at + 1]);
      if (nm && !SHORT_COMMON_STEM.test(nm[1]) && !body.includes(nm[1])) return true;
    }
    if (at <= 0) return false;
    const prevRaw = toks[at - 1];
    if (SHORT_PREDICATE.test(prevRaw)) return false;
    // B58: 「장례식장에 보낼 화환 가격」의 「보낼」처럼 앞에서 꾸미는 풀이말(미래 꼴)은 핵심 낱말이 아니다.
    if (SHORT_ADNOMINAL.test(prevRaw)) return false;
    // 「어린이」의 「이」처럼 조사로 보이는 끝 글자가 낱말의 일부일 수 있어 원래 꼴과 뗀 꼴을 둘 다 본다(어느 쪽이든 문서에 있으면 그대로).
    const forms = [...new Set([compact(prevRaw), compact(stripParticle(prevRaw))])].filter(Boolean);
    const core = forms.filter((p) => /^[a-z]{3,}$/.test(p) || (p.length >= 2 && /^[가-힣]+$/.test(p)));
    if (!core.length || forms.some((p) => SHORT_FILLER.test(p) || SHORT_GENERIC.test(p) || SHORT_ADVERB.test(p) || SHORT_VERBISH.test(p) || SHORT_COUNT.test(p))) return false;
    // B52 다시 봄(12-29 밤): 「아기 의자 있어요?」(안내는 「아이 의자」)처럼 앞말과 맞은 낱말을 붙인 말의 다른 말이 문서에 있으면 그대로 답한다.
    if (forms.some((p) => variantsOf(`${p}${key}`).some((v) => v && body.includes(v)))) return false;
    return !forms.some((p) => variantsOf(p).some((v) => v && body.includes(v)));
  }
  return words.some((w) => {
    const c = compact(w);
    if (key.includes(c)) return false;
    if (c.includes(key)) {
      // 다시 봄(12-29): 붙여 쓴 「교정상담」은 「상담」을 품어 빠진 낱말이 없는 것으로 쳐서 임플란트 대목으로 답했다.
      // 맞은 낱말 **앞에** 붙은 두 글자 이상 한글(「교정」)이 문서 어디에도 없으면 빠진 것으로 친다. 뒤에 붙은 말(「상담받을」)과
      // 낱말 자체가 문서에 있는 것(「임플란트상담」, 「수업료」)은 그대로다.
      if (variantsOf(c).some((v) => v && body.includes(v))) return false;
      const head = c.slice(0, c.indexOf(key));
      if (head.length < 2 || !/^[가-힣]+$/.test(head) || SHORT_FILLER.test(head) || SHORT_ADVERB.test(head)) return false;
      return !variantsOf(head).some((v) => v && body.includes(v));
    }
    const vs = variantsOf(c).filter(Boolean);
    if (!vs.some((v) => body.includes(v))) return true;
    // B45: 손님 낱말(또는 그 다른 말)이 **다른 대목의 제목 그 자체**면(「초등학생」 = 「초등반」) 그 대목에 관한 물음이다 —
    // 그 낱말이 없는 이 대목(「수강」만 겹친 환불)으로 확답하지 않는다. 제목 일부만 같은 것(「진료」 ⊂ 「진료시간」)은 치지 않는다.
    if (vs.some((v) => own.includes(v))) return false;
    return docs.some((e) => e !== m.entry && e.id !== m.entry.id && vs.includes(docTitle(e)));
  });
}

/**
 * **고른 대목이 손님 말의 핵심 낱말을 빠뜨렸는데, 다른 올린 대목 하나가 핵심 낱말을 모두 담고 있으면 그 대목** (B56, 12-30).
 *
 * 안경점 안내의 「렌즈 가격: 단초점 50,000원부터…」가 「원데이 렌즈 가격」에 「렌즈」+「가격」 두 낱말로 이겨, 「원데이」가 적힌
 * 「콘택트렌즈: 원데이 30개 35,000원」 대신 틀린 값을 냈다(검색어는 「원데이」의 끝 「이」를 조사로 잘라 「원데」로 남는다).
 * 대목의 제목과 본문 글을 직접 본다. 핵심 낱말이 둘 이상이고, 그런 대목이 딱 하나일 때만 돌려준다(여럿이면 그대로 둔다).
 */
export function fullerDocEntry(message: string, hit: KBEntry, docs: KBEntry[]): KBEntry | null {
  if (!hit.id.startsWith('doc_')) return null;
  const words = [...new Set(shortTokens(message)
    .filter((t) => !SHORT_PREDICATE.test(t))
    .map(stripParticle)
    .filter((w) => (/^[a-z]{3,}$/.test(w) || (w.length >= 2 && /^[가-힣]+$/.test(w))) && !SHORT_FILLER.test(w) && !SHORT_GENERIC.test(w) && !SHORT_ADVERB.test(w) && !SHORT_VERBISH.test(w) && !SHORT_COUNT.test(w))
    .map((w) => compact(w)))];
  if (words.length < 2) return null;
  const textOf = (e: KBEntry) => compact(`${docTitle(e)} ${e.answer}`);
  const covers = (e: KBEntry) => {
    const t = textOf(e);
    return words.every((w) => variantsOf(w).some((v) => v && t.includes(v)));
  };
  if (covers(hit)) return null;
  const others = docs.filter((e) => e.id !== hit.id && e.id.startsWith('doc_') && covers(e));
  return others.length === 1 ? others[0] : null;
}

/**
 * 손님 낱말이 대목의 낱말 하나와 맞는가 (B37). 두 글자 이상은 대목 낱말의 앞부분이면 맞다(「테라스」 → 「테라스석」,
 * 「4인」 → 「4인석」, 남는 글자는 두 자까지). 한 글자는 낱말 전체가 같을 때만(「룸」 → 「룸 2개」, 「석」은 「4인석」이 아님).
 */
function shortWordHit(word: string, tokens: string[]): boolean {
  return tokens.some((raw) => {
    const t = stripParticle(raw);
    if (word.length === 1) return t === word || new RegExp(`^${word}\\d`).test(raw);
    return [t, raw].some((x) => x.startsWith(word) && x.length - word.length <= 2);
  });
}

/**
 * **손님 말이 검색어보다 짧을 때** 올린 대목을 찾는다 (B37).
 *
 * 가게 안내 「좌석: 4인석 6개, 룸 2개」, 「반려동물: 테라스석만 동반 가능」을 올려도 「테라스 있어요?」는 검색어가
 * 「테라스석」이라(검색어가 질문 안에 들어 있어야 맞는다), 「룸 있어요?」는 한 글자 「룸」이 검색어에 없어 못 찾았다.
 * 점수 규칙(`matchKnowledge`)은 그대로 두고, 그것이 못 맞힌 뒤에만 부른다. 핵심 낱말(1~3개)이 **모두** 한 대목의
 * 낱말과 맞을 때만 그 대목으로 답한다 — 맞는 대목이 둘 이상이면 제목에 든 대목이 하나일 때만, 아니면 null.
 * 올린 문서(`doc_`)끼리만 본다.
 */
export function matchDocShortWord(message: string, docs: KBEntry[]): { entry: KBEntry; word: string } | null {
  if (!message || !message.trim()) return null;
  const words = [...new Set(
    shortTokens(message)
      .filter((t) => !SHORT_PREDICATE.test(t))
      .map(stripParticle)
      .filter((w) => !SHORT_FILLER.test(w) && (w.length >= 2 || /[가-힣]/.test(w))),
  )];
  if (!words.length || words.length > 3) return null;
  const hits = docs.filter((e) => e.id.startsWith('doc_')).filter((e) => {
    const tokens = shortTokens(`${docTitle(e)} ${e.answer}`);
    return words.every((w) => shortWordHit(w, tokens));
  });
  if (!hits.length) return null;
  if (hits.length === 1) return { entry: hits[0], word: words[0] };
  const titled = hits.filter((e) => words.some((w) => shortWordHit(w, shortTokens(docTitle(e)))));
  return titled.length === 1 ? { entry: titled[0], word: words[0] } : null;
}

/**
 * 낱말 하나로 **둘 이상의 대목이 똑같이** 걸려 확답하지 않은 질문인가 (B31).
 * 부르는 쪽(내장 규칙의 문서 우선)이 이때 기본 안내 대신 후보 목록을 보이게 한다.
 */
export function isSoleKeywordTie(message: string, entries: KBEntry[], minScore = 2): boolean {
  if (!message || !message.trim() || !entries.length) return false;
  const pre = prepare(message);
  if (!pre.compact) return false;
  const scored = entries.map((e) => scoreEntry(pre, e, true)).filter((m) => m.score >= minScore && m.matched.length === 1);
  const top = Math.max(0, ...scored.map((m) => m.score));
  const byWord = new Map<string, number>();
  for (const m of scored) if (m.score === top) byWord.set(m.matched[0].keyword, (byWord.get(m.matched[0].keyword) ?? 0) + 1);
  return [...byWord.values()].some((n) => n >= 2) && matchKnowledge(message, minScore, entries) === null;
}

/**
 * 간단 검색(관리 콘솔·연관질문 노출용). 동의어·오타 보정 포함.
 *
 * 채점·줄 세우기는 확신 매칭과 **같은 자**를 쓴다 (DS 77-2) — 이 목록은 고객이 번호로 고르는
 * 줄이라(「번호(1~3)로 답하셔도 돼요」) 차례가 곧 추천이다. 다른 점은 하나뿐이다: 확신 매칭이
 * 보지 않는 **대표 질문의 겹침**까지 표현으로 센다(`withQuestion`) — 문턱(`minScore`)을 넘지
 * 못한 자료를 후보로 보여 주는 자리이므로, 키워드를 적어 두지 않은 자료도 걸려야 한다.
 *
 * 그리고 **같은 글을 두 번 내놓지 않는다** (DS 78-3). 이 목록은 고객이 번호로 고르는 줄이라
 * 1·2·3번이 서로 다른 선택지여야 뜻이 있다 — 글이 같으면 고객은 세 줄 가운데 무엇을 눌러야
 * 다른 답이 오는지 알 수 없다(돌려서 받아 냈다: 한 제목 밑 조각 여섯이 「환불 규정에 대해
 * 알려주세요」 하나를 나눠 써서 목록이 그 한 줄로 가득 찼다). 남길 하나는 `better` 가 고른다 —
 * 목록 차례를 정하는 자와 같은 자다. 뽑는 쪽(`lib/ingest`)이 조각마다 다른 질문을 적게 고쳤지만
 * 이 자리는 그것과 별개로 필요하다: 자료는 손으로도 들어오고, 같은 문서를 다른 이름으로 다시
 * 올릴 수도 있다.
 */
export function searchKnowledge(query: string, limit = 3, entries: KBEntry[] = KB): KBEntry[] {
  if (!query || !query.trim()) return [];
  const pre = prepare(query);
  if (!pre.compact) return [];
  const ranked = entries
    .map((entry, index) => ({ ...scoreEntry(pre, entry, true, true), index }))
    .filter((x) => x.score > 0)
    .sort((a, b) => (better(a, b) ? -1 : better(b, a) ? 1 : 0));
  const out: KBEntry[] = [];
  const seen = new Set<string>();
  for (const x of ranked) {
    if (out.length >= limit) break;
    const key = compact(x.entry.question);
    if (key && seen.has(key)) continue;
    seen.add(key);
    out.push(x.entry);
  }
  return out;
}

// ---- 근거 문장 인용 ----

export interface Citation {
  kbId: string;
  /** 출처 라벨 — 업로드 문서명 또는 대표 질문. */
  source: string;
  category: string;
  /** 답변 중 질의와 가장 관련 높은 문장(그대로 인용). */
  snippet: string;
  /** 근거로 삼은 키워드(최대 3개). */
  keywords: string[];
}

const MAX_SNIPPET = 140;

/**
 * 답변 텍스트를 문장 단위로 자른다(구두점·줄바꿈 기준).
 *
 * 판정은 `lib/prose` 한 곳이다 (DS 66-2) — 종전에는 이 자리에서 **마침표 하나를 문장 끝으로**
 * 읽었다. 그래서 「초과 사용분은 1.5배로 계산합니다」가 두 문장이 되고, 고객 말풍선의 「근거」
 * 줄에 **「초과 사용분은 1.」** 이 떴다(원문에 없는 수다 · §13). 주소가 든 답변은 「www.」·
 * 「gowon.」·「co.」 로 쪼개져 그 조각이 근거로 뽑히기도 했다. 끊을 자리를 찾는 카카오 말풍선
 * 나누기(`lib/kakao`)가 같은 판정을 **또 한 벌** 들고 있었고, 두 벌이라 한쪽만 고쳐졌다.
 */
export { splitSentences };

/**
 * 답변에서 질의와 가장 관련 있는 문장을 골라 인용 근거를 만든다.
 * LLM 생성 요약이 아니라 원문 문장을 그대로 쓰므로 사실 왜곡 위험이 없다.
 *
 * 고르는 기준은 **고객이 물은 것**이다 (DS 77-4). 종전에는 자료에 적힌 키워드 **전부**로
 * 문장을 채점했다 — 그래서 「요금과 환불」 두 가지를 적어 둔 자료에서 환불을 물으면
 * 「요금은 월 9만원입니다」가 근거로 떴다(두 문장이 각각 키워드 하나씩 걸려 동점이 되고,
 * 동점이면 **첫 문장**이 이겼다). 근거 줄은 고객이 「이 답의 출처」로 읽는 글이라, 묻지 않은
 * 금액이 거기 뜨는 것은 §13 이 금한 「없는 수」와 같은 종류의 거짓이다. 질의에 걸린 표현만
 * 보고, 길이로 무게를 둔다(짧은 한 글자가 긴 표현과 같은 값을 갖지 않게 · DS 77-3 과 같은 자).
 *
 * `matched` 는 **라벨에만** 쓴다 — 부르는 쪽이 넘기지 않아도 문장 선택이 흔들리지 않게,
 * 걸린 표현은 질의에서 다시 센다(연관 질문·테넌트 경로는 그 칸을 비워 부른다).
 */
export function buildCitation(entry: KBEntry, query: string, matched: { keyword: string }[] = []): Citation {
  const sentences = splitSentences(entry.answer);
  const pre = prepare(query);
  const asked = entry.keywords.filter((kw) => kw && keywordHit(pre.compact, pre.jamo, kw, true).kind !== 'none');
  // 질의에 걸린 표현이 하나도 없으면(출처 라벨만 필요한 자리) 종전처럼 자료의 표현 전부로 본다.
  const terms = asked.length ? asked : entry.keywords.filter(Boolean);
  let bestSentence = sentences[0] ?? entry.answer;
  let bestScore = -1;
  for (const sentence of sentences) {
    const sPre = prepare(sentence);
    let score = 0;
    for (const kw of terms) {
      if (keywordHit(sPre.compact, sPre.jamo, kw, false).kind !== 'none') score += Math.max(1, compact(kw).length);
    }
    // 질의 자체와 겹치는 부분이 있으면 가산
    if (pre.compact && sPre.compact.includes(pre.compact)) score += 2;
    if (score > bestScore) {
      bestScore = score;
      bestSentence = sentence;
    }
  }
  // 발췌는 **고객이 읽는 글**이다(말풍선의 「근거」 줄·카카오 말풍선). 자르는 자는 한 곳이다
  // (`lib/limits.ellipsize` · DS 62-2) — 운영자가 적은 답변에는 이모지가 들어온다.
  const snippet = ellipsize(bestSentence, MAX_SNIPPET);
  return {
    kbId: entry.id,
    source: entry.source?.trim() || entry.question,
    category: entry.category,
    snippet,
    keywords: matched.slice(0, 3).map((m) => m.keyword),
  };
}
