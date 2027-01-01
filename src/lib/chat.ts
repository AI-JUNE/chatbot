// 대화 엔진. 우선순위: 세션 문맥(연락처 수집·번호 선택) → 인텐트 룰 → 지식베이스(FAQ) → LLM(스텁) → 폴백.
// LLM 실키는 CHAT_LLM_LIVE=true 승인 후에만 사용. [승인 필요] 전까지 스텁 유지.
// 멀티턴: 세션 문맥(src/lib/session.ts)으로 폴백 제안 번호 선택("1"/"2번")과
// 에스컬레이션 접수 후 연락처 수집을 지원한다(웹·카카오 공통, 서버 측 처리).
// 표기 흔들림(동의어·띄어쓰기·오타)은 src/lib/normalize 에서 흡수한다 — 룰은 원문과 압축형 양쪽에 시도.
// 상담원 전환은 (1) 고객 요청 (2) 정책 키워드(불만·긴급) (3) 신뢰도 임계 미만 연속 발생 세 경로로 일어나며,
// 이관 시 규칙 기반 대화 요약(src/lib/handoff)을 티켓에 붙인다 — 사유 코드는 AICC-Core 어휘를 따른다.
import { applyAnswerStyle } from '@/lib/botSettings';
import { fullerDocEntry, isSoleKeywordTie, matchDocShortWord, matchKnowledge, searchKnowledge, soleWordMissesCore, buildCitation, type Citation, type KBEntry } from '@/lib/knowledge';
import { resolveTenant } from '@/lib/tenantKB';
import { resolveCTA, tenantLabel, type TenantPreset } from '@/lib/tenants';
import { RULES, type Rule } from '@/lib/rules';
import { compact, isSoftSynonym, keywordHit, prepare, toNfc, variantsOf } from '@/lib/normalize';
import { listKB, getRuleOverride, listCustomRules, matchCustomRule } from '@/lib/adminStore';
import { intentLabelMap } from '@/lib/intents';
import { CONTACT_SHAPE_MESSAGE, josa, phoneShapeMessage } from '@/lib/refusal';
import { appendTurn, getSession, setSlot, updateSession } from '@/lib/session';
import { createTicket, queuePosition } from '@/lib/escalation';
import { afterHoursLine } from '@/lib/hours';
import { mixedHandoff } from '@/lib/mixedHandoff';
import { bookingDemoEnabled, endBookingFlow, handleBookingTurn } from '@/lib/bookingDemo';
import { resolveKakaoChannel, shouldOfferKakao } from '@/lib/kakaoChannel';
import { buildHandoffSummary, maskPii, type HandoffReason } from '@/lib/handoff';
import { findContact, takeContact, takeContactOnly, type ContactTake } from '@/lib/pii';
import { clamp, envNumber } from '@/lib/num';
import { oneLine } from '@/lib/text';
import { isSkip, pickNumber } from '@/lib/choice';
import { generateGroundedAnswer, type CompleteOptions, type GroundingDoc, type LLMFailureReason, type LLMMessage } from '@/lib/llm';
import {
  AGENT_REQUEST_RE,
  applyInput,
  collectedSlots,
  formForIntent,
  getForm,
  MAX_SLOT_VALUE_LEN,
  promptFor,
  renderCollected,
  startForm,
  stepInfo,
  type FormSpec,
  type SlotSpec,
} from '@/lib/slots';

export const LLM_LIVE = process.env.CHAT_LLM_LIVE === 'true';

/** 실행 시점에 게이트를 다시 읽는다(모듈 로드 후 환경이 바뀌는 테스트·재구성 대응). [승인 필요] */
function llmEnabled(): boolean {
  return process.env.CHAT_LLM_LIVE === 'true';
}

export type ReplySource = 'rule' | 'kb' | 'llm' | 'fallback' | 'empty' | 'context';

/** 폴백 시 사용자에게 제안하는 연관 FAQ 후보. */
export interface ChatSuggestion {
  id: string; // KB 항목 id
  question: string; // 그대로 재전송하면 KB가 답하는 질문 문구
}

/** 진행 중인 슬롯 수집 단계 — 위젯 진행 표시용(성능 지표가 아니라 화면 상태값이다). */
export interface FormProgress {
  id: string;
  title: string;
  step: number;
  total: number;
  /** 지금 묻고 있는 항목 라벨 */
  label: string;
  /** 이 항목을 "건너뛰기"로 넘길 수 있는지 */
  canSkip: boolean;
}

export interface ChatReply {
  reply: string;
  intent: string;
  escalate: boolean; // 상담원 연결 제안 여부
  source: ReplySource;
  kbId?: string; // 지식베이스 매칭 시 항목 id(로그·품질 분석용)
  suggestions?: ChatSuggestion[]; // 폴백 시 연관 FAQ 제안(최대 3)
  ticketId?: string; // 이 턴에서 접수(또는 재사용)된 에스컬레이션 티켓 id
  citation?: Citation; // KB 답변의 근거(출처 항목 + 원문 문장) — 생성 요약이 아니라 원문 인용
  /**
   * 엔진 내부 신뢰도(0~1). 상담원 자동 전환 판정에만 쓰는 정책값이며,
   * 측정된 정확도·성능 지표가 아니다(화면에 성능 수치로 표기하지 않는다).
   */
  confidence: number;
  /** 접수 대기 상태 — 접수순 표시용(예상 대기시간을 계산하지 않는다). */
  queue?: { position: number; waiting: number };
  /** 이관 사유 코드(AICC-Core Handoff 어휘). 에스컬레이션이 일어난 턴에만 채워진다. */
  handoffReason?: HandoffReason;
  /** LLM 경로가 실패해 결정적 폴백으로 되돌아간 사유(로그·모니터링용, 고객에게 노출하지 않는다). */
  llmFailure?: LLMFailureReason;
  /** 멀티턴 슬롯 수집이 진행 중일 때의 단계 정보(완료·취소 턴에는 없다). */
  form?: FormProgress;
  /** 테넌트 CTA(예: 이음 참여 신청) — 위젯이 버튼으로 렌더한다. 테넌트 대화에만 채워진다. */
  cta?: { label: string; url: string; hint: string };
  /** 카카오톡 채널 상담 버튼 — 주소가 설정돼 있을 때, 답을 못 찾았거나 상담원 연결을 안내하는 턴에만 채워진다. */
  kakao?: { label: string; url: string };
}

/** 테넌트 대화 문맥 — 프리셋(문구·CTA)과 그 테넌트 전용 지식. */
export interface TenantContext {
  preset: TenantPreset;
  kb: KBEntry[];
}

/** tenantId 문자열을 문맥으로 바꾼다. 알 수 없는 값이면 null(기본 고원 동작). */
export function tenantContext(tenantId?: string | null): TenantContext | null {
  return tenantId ? resolveTenant(tenantId) : null;
}

// ---- 신뢰도·자동 전환 정책 ----
// 값은 운영 정책 상수다. 측정된 품질 지표가 아니며 화면에 성능 수치로 노출하지 않는다.
// 환경변수로 테넌트별 조정이 가능하도록 열어 둔다.

/**
 * 설정값을 수로 읽는 자는 `lib/num` 하나다 (DS 65-3) — 종전에는 네 파일에 같은 함수가
 * 손으로 네 벌 있었고, 모두 `Number('')` 이 **0** 이라는 사실에 걸려 있었다.
 * `CHAT_CONFIDENCE_THRESHOLD=`(빈 값)은 임계값을 0 으로 내려 **자신 없는 답이 하나도 없는
 * 것**으로 만든다 — 자동 상담원 전환이 조용히 꺼지는 자리다.
 * 범위 밖을 당기는 것(clamp)은 종전 그대로다: 정책 상수라 가장 가까운 허용값이 안전하다.
 */
function envPolicy(name: string, fallback: number, min: number, max: number): number {
  const v = envNumber(name);
  return clamp(v === null ? fallback : v, min, max);
}

/** 이 값 미만이면 '자신 없는 응답'으로 본다. */
export const CONFIDENCE_THRESHOLD = envPolicy('CHAT_CONFIDENCE_THRESHOLD', 0.4, 0, 1);
/** 자신 없는 응답이 이만큼 연속되면 상담원으로 자동 전환한다. */
export const LOW_CONFIDENCE_STREAK_LIMIT = Math.round(envPolicy('CHAT_LOW_CONFIDENCE_STREAK', 2, 1, 10));

/** 응답 경로별 기본 신뢰도(정책 상수). */
const SOURCE_CONFIDENCE: Record<ReplySource, number> = {
  context: 0.9,
  rule: 0.85,
  kb: 0.7,
  llm: 0.3,
  fallback: 0.15,
  empty: 1,
};

/**
 * 제안 목록까지 내민 폴백의 확신도 — **임계 아래**다(질문에 답한 턴이 아니다).
 *
 * 목록에 없는 번호를 고른 턴도 같은 수를 쓴다 (DS 69-1). 그 턴에 우리가 한 일은 「몇 번까지
 * 있다」를 말한 것뿐이고 고객의 질문에는 아직 답하지 못했다 — `context`(0.9)로 적으면 자신
 * 없는 응답이 쌓여 상담원으로 넘어가는 사다리(`maybeAutoEscalate`)가 **초기화된다.** 고르기를
 * 못 찾아 헤매는 고객은 사람에게 닿아야 한다.
 */
const SUGGESTED_FALLBACK_CONFIDENCE = 0.25;

/** 정책상 상담원이 처리해야 하는 인텐트(고객 '요청'이 아니라 회사 정책으로 넘기는 경우). */
const POLICY_INTENTS = new Set(['complaint', 'urgent']);

/** KB 매칭 점수·매칭 종류로 신뢰도를 보정한다. 오타 보정만으로 걸린 답은 낮게 본다. */
function kbConfidence(score: number, matched: { kind: string }[]): number {
  const base = Math.min(0.45 + score * 0.1, 0.95);
  const fuzzyOnly = matched.length > 0 && matched.every((m) => m.kind === 'fuzzy');
  return Math.round((fuzzyOnly ? base * 0.7 : base) * 100) / 100;
}

/** 이 대화가 참조할 지식 — 테넌트 대화는 해당 테넌트 FAQ만 본다(다른 고객사 답변 유출 방지). */
function entriesFor(tenant: TenantContext | null): KBEntry[] {
  return tenant ? tenant.kb : listKB();
}

/** KB 항목으로 응답을 만들 때 근거 인용을 함께 붙인다. */
/**
 * 운영시간·위치 규칙이 잡은 질문을 올린 문서의 그 주제 대목으로 돌린다 (B27).
 * 「몇 시까지 해요?」, 「어디에 있어요?」는 문서의 「영업시간」, 「위치」 대목과 겹치는 낱말이 없어
 * 고원 기본 안내(평일 09:00~18:00, 방문 상담 안내)가 나갔다. 앞의 낱말일수록 먼저 보고, 대목의 질문과 검색어만 본다.
 */
const TOPIC_TERMS: Record<string, string[]> = {
  // B53(12-29 밤): 동물병원·치과처럼 「진료시간」으로 적은 안내도 시각 물음의 주제 대목이다(「몇 시에 문 열어요?」가 못 찾았다).
  hours: ['영업시간', '영업 시간', '운영시간', '운영 시간', '여는 시간', '오픈 시간', '이용시간', '이용 시간', '진료시간', '진료 시간'],
  location: ['주소', '위치', '오시는 길', '오시는길', '찾아오시는', '약도'],
  parking: ['주차'],
  // B29: 「연락처가 어떻게 되나요?」가 올린 전화번호 대신 기본 안내로 답하던 것. 메일을 물으면 메일 대목만 본다.
  contact: ['전화', '연락처', '대표번호'],
  email: ['이메일', '메일'],
  // B35: 가게 안내에 「메뉴: 파스타 15,000원」을 올려도 「가격이 얼마예요?」에 고원 요금 안내(이용 규모, 견적)가 나갔다.
  pricing: ['가격', '요금', '메뉴', '이용료', '비용', '금액'],
};
/** B34: 문을 여는지 묻는 말 — 「오늘 영업해요?」, 「문 열었어요?」, 「내일 오픈해요?」, 「주말에도 하나요?」. 「영업팀」, 「영업 담당자」는 아니다. */
const OPEN_ASK_RE: RegExp[] = [
  /(영업|오픈)\s*(을\s*)?(해|하|했|중|합|안\s*해|안\s*하)/,
  // 다시 봄(12-29): 「주문 여러 개」, 「질문 여쭤봐도」, 「창문 열어도」, 「방문 열심히」의 「문」은 문을 여는 물음이 아니다.
  /(?:^|[^가-힣]|가게|매장|상점)문\s*(?:을\s*)?(?:열|여(?!쭤|쭙))/,
  // B49(12-29): 「일요일에도 해요?」, 「토요일도 하나요?」, 「일욜에도 해요?」처럼 요일로 묻는 말도 같다.
  // B49 다시 봄(12-29 밤): 「일요일엔 해요?」, 「일요일에는 해요?」, 「토요일날도 해요?」가 조사 칸에 없어 「이해하지 못했습니다」로 갔다.
  /^\s*(오늘|지금|내일|모레|주말|이번\s*주말|평일|공휴일|명절|(?:이번\s*주\s*)?[월화수목금토일]요일|[토일]욜|빨간\s*날|연휴)\s*(?:날\s*)?(에는|에도|에|엔|은|는|도)?\s*(해요|하나요|하세요|하죠|합니까|해)\s*[?？.!~ㅠㅜㅎㅋ]*\s*$/,
];
/** B36: 사람 수를 묻는 말 — 「몇 명」, 「10명」, 「인원」, 「정원」. 「몇 분 걸려요」(시간), 「몇 인분」(음식 양)은 아니다. */
const HEADCOUNT_ASK_RE = /몇\s*명|몇\s*인(?!분|치)|\d+\s*명|인원|정원/;
/** 다시 봄(12-29): 「정원 있어요?」, 「정원도 있나요?」는 뜰(정원)이 있는지 묻는 말이다 — 사람 수 물음에서 뺀다. */
const GARDEN_ASK_RE = /정원\s*(?:이|은|도)?\s*(?:있|없)/g;
/** 대목 본문에 사람 수가 적혀 있다 — 「20명」, 「4인석」, 「최대 8인」. 「1인분」, 「1인당 15,000원」(값), 「55인치」는 아니다. */
const HEADCOUNT_IN_RE = /\d+\s*(?:명|인(?!분|당|치))/;
const HEADCOUNT_TITLE_RE = /인원|정원|단체|수용|규모/;
/** B38: 몇 층인지 묻는 말 — 「몇 층이에요?」, 「매장 몇 층에 있어요?」. 대목 본문의 「3층」, 「지하 1층」으로 답한다. */
const FLOOR_ASK_RE = /몇\s*층|어느\s*층|층수/;
/** 다시 봄(12-29): 주소에 흔한 「12 2F」, 「B1」도 층으로 읽는다. 「B2B」, 「A1」, 「1F1」 같은 낱말 속 글자는 아니다. */
const FLOOR_IN_RE = /\d+\s*층|(?<![A-Za-z0-9])(?:B\d{1,2}|\d{1,3}F)(?![A-Za-z0-9])/;
const FLOOR_TITLE_RE = /위치|주소|오시는|찾아오|매장|건물/;
/**
 * B39: 찾아가는 길을 묻는 말 — 「역에서 얼마나 걸려요?」, 「지하철역에서 가까워요?」, 「몇 번 출구예요?」, 「버스 타고 가요」.
 * 가게 안내를 올려도 문서와 겹치는 낱말이 없어 「이해하지 못했습니다」나 고원 기본 자료(도입 기간 「2~3주」)로 갔다.
 * 「지역에서」, 「역할」, 「영역」, 「무역」의 「역」은 아니다.
 */
const ROUTE_ASK_RE = /지하철|전철|출구|(?<![지영무구경권해수직공번])역\s*(?:에서|까지|근처|이랑|하고)|버스\s*(?:정류장|타고|로|노선)|가는\s*길|찾아가/;
/** B41: 대목에 값이 적혀 있다 — 「70,000원」, 「1만 원」. 「무료」만 적힌 대목은 가격표로 보지 않는다. */
const PRICE_IN_RE = /\d[\d,]*\s*(?:만\s*)?원/;
/**
 * B41: 가격 물음에서 값이 적힌 대목의 **제목**(「펌」, 「커트」)이나 그 다른 말(「파마」, 「머리 자르」)이 손님 말에 든 대목.
 * 한 글자 제목은 검색어에서 빠져 「파마 가격」이 「펌: 70,000원」을 못 찾았다. 딱 한 대목일 때만 돌려준다(여럿이면 지어내지 않고 넘긴다).
 */
function priceByTitle(text: string, docs: KBEntry[]): KBEntry | null {
  const said = compact(text);
  const low = text.toLowerCase();
  // 다시 봄(12-29): 한 글자 말(「차」, 「룸」)은 다른 낱말 속에 든 것(「세차 비용」, 「파티룸 대관」)으로 그 값을 답했다.
  // 한 글자 말은 낱말 처음(앞에 한글이 없을 때)에 올 때만 친다. 두 글자 이상은 종전대로(「투블럭커트」의 「커트」).
  const saidHas = (v: string) => (v.length === 1 ? new RegExp(`(?<![가-힣])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(low) : said.includes(v));
  const priced = docs.filter((e) => PRICE_IN_RE.test(e.answer));
  const headOf = (e: KBEntry) => compact(e.question.replace(/에 대해 알려주세요$/, ''));
  const hits = priced.filter((e) => {
    const head = headOf(e);
    return head.length > 0 && head.length <= 10 && variantsOf(head).some((v) => v && saidHas(v));
  });
  if (hits.length) return hits.length === 1 ? hits[0] : null;
  // B43: 제목이 「치아미백」인데 손님은 「미백 비용이 얼마인가요?」로 묻는다. 제목 전체로 못 찾았을 때만, 한글 제목의
  // **뒷부분**(두 글자 이상)이 손님 말의 낱말 처음에 오는 대목을 친다. 「기본요금」의 「요금」처럼 값을 묻는 흔한 말은 뺀다.
  const tailHits = priced.filter((e) => {
    const head = headOf(e);
    if (head.length < 3 || head.length > 10 || !/^[가-힣]+$/.test(head)) return false;
    for (let k = 2; k < head.length; k++) {
      const tail = head.slice(-k);
      if (PRICE_WORD_RE.test(tail)) continue;
      const at = new RegExp(`(?<![가-힣])${tail}`).exec(low);
      if (!at) continue;
      // 다시 봄(12-29 네일숍): 「발 네일 얼마예요?」가 「젤네일」의 「네일」로 젤네일 값을 답했다. 뒷부분 바로 앞에 손님이 다른 말을
      // 붙였고(「발」, 「수입」) 그 말이 이 대목에 없으면 다른 것을 묻는 말이라 치지 않는다(지어내지 않고 넘긴다).
      const lead = /([가-힣]+)\s*$/.exec(low.slice(0, at.index));
      // B52(12-29 밤): 「한 명 추가하면 얼마예요?」의 「명」처럼 수를 세는 말은 다른 것을 가리키지 않는다(「인원 추가」 대목).
      if (lead && !TAIL_LEAD_OK_RE.test(lead[1]) && !COUNT_LEAD_RE.test(lead[1]) && !compact(`${head} ${e.answer}`).includes(lead[1])) continue;
      return true;
    }
    return false;
  });
  return tailHits.length === 1 ? tailHits[0] : null;
}
/** B43: 제목 뒷부분으로 치지 않는 값 말 — 「기본요금」, 「배달비용」, 「입장료」의 뒷부분만으로는 어느 값인지 모른다. */
const PRICE_WORD_RE = /^(?:요금|가격|비용|금액|이용료|입장료|사용료|대여료|수수료|할인|메뉴|가격표|요금표)$/;
/**
 * B47: 가게 손님이 결제 수단을 묻는 말 — 「카드 돼요?」, 「현금 결제」, 「할부 돼요?」, 「카카오페이 돼요?」.
 * 다시 봄(12-29 20시 반): 「결제 어떻게 해요?」, 「결제 방법 알려주세요」도 가게 문서가 있으면 고원 결제 안내(견적과 계약서)를 냈다.
 */
const PAY_ASK_RE = /카드|현금|계좌\s*이체|할부|페이(?!지)|지역\s*화폐|상품권|온누리|결제/;
/**
 * 제목 뒷부분 앞에 와도 다른 것을 가리키지 않는 말(「혹시 미백 비용」, 「그 맥주」, 「기본 미백」).
 * 다시 봄(12-29 20시 반): 「그럼 미백 비용이 얼마인가요?」, 「저기요 미백 가격」처럼 말머리가 붙으면 못 찾았다.
 */
const TAIL_LEAD_OK_RE = /^(?:그|이|저|혹시|좀|지금|오늘|보통|기본|일반|제일|가장|그냥|요즘|혹은|또|그리고|근데|저기|여기|그럼|그러면|그런데|그럼요|저기요|혹시요|아|어|네|음|여기서|거기|거기서|여기는|거기는|그거|이거|저거|제가|저는|저도|저희|우리|아까|다시|대략|대충)$/;
/** B52: 제목 뒷부분 앞의 수 세는 말 — 「명」, 「한 명」의 「명」, 「두명」, 「1인」의 「인」, 「한 사람」. */
const COUNT_LEAD_RE = /^(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)?(?:명|인|분|사람)$/;
/**
 * B54(12-29 밤): 오늘 받을 수 있는지 묻는 말 — 「오늘 받을 수 있어요?」, 「몇 시까지 주문해야 오늘 와요?」, 「당일 배송 되나요?」.
 * 꽃집 안내의 「당일 주문: 오후 3시까지 주문하면 당일 배달」과 겹치는 낱말이 없어 못 찾거나, 운영시간 규칙이 영업시간 대목을 답했다.
 * 「오늘 영업해요?」, 「오늘 와도 돼요?」(찾아가는 말), 「오늘 예약 돼요?」는 아니다.
 */
// B60: 「오늘 꽃 받을 수 있나요」처럼 받을 것 이름이 끼어도 같다(예약, 상담, 진료처럼 받는 일이 다른 말은 뺀다).
const SAME_DAY_ASK_RE = /(?:오늘|당일|금일)\s*(?:안에|중에|중으로|내로|내에|안으로)?\s*(?:바로\s*)?(?:받|와요|와\s*[?？]|오나|올까|와야|오는지|도착|배달|배송|발송|출고|수령|픽업)|(?:오늘|당일|금일)\s*(?!예약|주문|상담|접수|진료|방문|신청|결제|문의|수업|시술|치료|검사|서비스|안내|답변|연락|환불|교환)[가-힣]{1,4}\s*받을\s*수/;
/** 대목에 당일 받기가 적혀 있다 — 「당일 배달」, 「오늘 발송」, 「당일 주문」. 「추석 당일 휴무」는 아니다. */
const SAME_DAY_IN_RE = /(?:당일|오늘|금일)\s*(?:주문|배달|배송|발송|출고|수령|픽업|도착|퀵)/;
/** 이미 주문한 것이 안 왔다는 말 — 「오늘 받기로 했는데 아직 안 왔어요」는 묻는 말이 아니라 배송 문제라 종전 길(접수)로 둔다. */
// 다시 봄(12-30): 「오늘 받은 물건 반품돼요?」, 「오늘 도착한 상품이 깨졌어요」처럼 이미 받은 것을 말하면 배송 안내가 아니다.
const SAME_DAY_DENY_RE = /안\s*(?:왔|와|오|옵)|못\s*받|아직|왜|늦|기로|했는데|분실|파손|취소|받은|받았|도착한|도착했|왔어|왔는데|배송된|배달된|반품|교환|환불|깨|고장|불량|하자/;
/** B55: 주문한 것이 안 왔거나 늦거나 상했다는 말. 「안 와도 돼요?」 같은 물음은 드물어 따로 가르지 않는다. */
const DELIVERY_PROBLEM_RE = /안\s*(?:왔|와요|와서|와\s*[?？.]|오네|오고|옵니다|오는데)|못\s*받|아직\s*(?:안|못|도\s*안)|분실|늦어|늦게|지연|파손|깨져|깨졌|부서졌|찢어졌|상했/;
function sameDayDoc(text: string, docs: KBEntry[]): KBEntry | null {
  if (!SAME_DAY_ASK_RE.test(text) || SAME_DAY_DENY_RE.test(text)) return null;
  const hits = docs.filter((e) => SAME_DAY_IN_RE.test(`${e.question} ${e.answer}`));
  const titled = hits.filter((e) => /당일|오늘/.test(e.question));
  // 맞는 대목이 여럿이면 어느 것인지 몰라 지어내지 않고 넘긴다(제목에 당일이 든 대목이 하나면 그 대목).
  if (titled.length === 1) return titled[0];
  return hits.length === 1 ? hits[0] : null;
}
/** 대목에 길 안내가 적혀 있다 — 「망원역 2번 출구」, 「도보 5분」, 「버스 정류장」. 주소만 있는 대목은 아니다. */
const ROUTE_IN_RE = /(?<![지영무구경권해수직공번])역(?=$|[\s\d,.()]|에서|까지|과|와|이랑|근처)|출구|도보|걸어서|지하철|전철|버스|정류장/;

/**
 * 다시 봄(12-29, B35): 제목이 **부대 요금**(「주차 요금」, 「배달 요금」, 「포장 요금」, 「추가 요금」)이면
 * 손님이 그 말을 했을 때만 맞는 대목이다. 「가격이 얼마예요?」에 「주차 요금 30분 1,000원」이 메뉴보다 먼저 나갔다.
 * 「수강권 가격」, 「메뉴 및 가격」처럼 가게가 파는 것의 값은 그대로 맞는 대목이다(이름만으로는 상품과 부대 요금을 가를 수 없어 낱말 목록으로 본다).
 */
const SIDE_CHARGE_RE = /주차|배달|배송|택배|포장|추가|야간|심야|휴일|취소|위약|환불|연체|수수료|보증|예약금|대관|사물함|락커|콜키지|샤워|출장/g;
function isOtherPrice(entry: KBEntry, text: string): boolean {
  if (!TOPIC_TERMS.pricing.some((t) => entry.question.includes(t))) return false;
  const side = entry.question.match(SIDE_CHARGE_RE) ?? [];
  return side.some((w) => !text.includes(w));
}

/**
 * 다시 봄(12-29): **제목(대표 질문)을 먼저** 본다. 검색어까지 한 번에 보면 「휴무 안내」 대목 본문의
 * 「영업시간 외에는…」, 「공지」의 「매장 위치 이전…」이 제목이 「영업시간」, 「주소」인 대목보다 먼저 걸렸다.
 */
function docByTopic(intent: string, text: string, docs: KBEntry[], titleOnly = false): { entry: KBEntry; term: string } | null {
  const key =
    intent === 'location' && /주차/.test(text) ? 'parking' : intent === 'contact' && /메일/.test(text) ? 'email' : intent;
  const terms = TOPIC_TERMS[key] ?? [];
  // 요금은 부대 요금 대목으로 답하면 틀린 값이 되므로 그 대목을 건너뛴다(B35 다시 봄).
  const skip = (e: KBEntry) => key === 'pricing' && isOtherPrice(e, text);
  for (const term of terms) {
    const entry = docs.find((e) => e.question.includes(term) && !skip(e));
    if (entry) return { entry, term };
  }
  if (titleOnly) return null;
  for (const term of terms) {
    const entry = docs.find((e) => (e.keywords ?? []).join(' ').includes(term) && !skip(e));
    if (entry) return { entry, term };
  }
  return null;
}

/**
 * 문서 찾기가 **낱말 하나로** 고른 대목의 제목이 그 주제가 아닌데, 제목이 그 주제인 대목이 따로 있으면
 * 그쪽으로 돌린다 (B27 다시 봄) — 「주소가 어디예요?」가 「이메일 주소는…」 대목으로 답하던 자리.
 */
function topicOverride(intent: string, text: string, hit: { entry: KBEntry; matched: unknown[] }, docs: KBEntry[]): { entry: KBEntry; term: string } | null {
  if (!TOPIC_TERMS[intent] || hit.matched.length !== 1) return null;
  // B56(12-30): 맞은 낱말이 주제 낱말(「주소」)일 때만 바꾼다. 「수리 비용 있어요?」는 「수리」로 AS 대목(무상 수리)을 바로 찾았는데
  // 제목에 「가격」이 든 렌즈 가격 대목으로 바뀌어 틀린 값을 냈다.
  const kw = compact(String((hit.matched[0] as { keyword?: unknown })?.keyword ?? ''));
  const ofTopic = (TOPIC_TERMS[intent] ?? []).some((t) => {
    const c = compact(t);
    return !!kw && (kw.includes(c) || c.includes(kw));
  });
  if (!ofTopic) return null;
  const titled = docByTopic(intent, text, docs, true);
  if (!titled || titled.entry.id === hit.entry.id) return null;
  const own = docByTopic(intent, text, [hit.entry], true);
  return own ? null : titled;
}

function kbReply(entry: KBEntry, query: string, matched: { keyword: string; kind: string }[] = [], score = 3): ChatReply {
  return {
    reply: entry.answer,
    intent: `kb:${entry.category}`,
    escalate: false,
    source: 'kb',
    kbId: entry.id,
    citation: buildCitation(entry, query, matched),
    confidence: kbConfidence(score, matched),
  };
}

/**
 * 룰 매칭 — 원문과 압축형(공백·구두점 제거) 양쪽에 시도해 "상 담원" 같은 표기도 잡는다.
 * deny 패턴이 걸리면 매칭하지 않는다(예: '환불 얼마'가 요금 인텐트로 새는 것 방지).
 */
export function matchRule(rule: Rule, text: string, compactText: string): boolean {
  if (rule.deny && (rule.deny.test(text) || rule.deny.test(compactText))) return false;
  return rule.test.test(text) || rule.test.test(compactText);
}

/** 「이 표현은 먼저 걸리는 규칙이 있어 쓰이지 않는다」 (DS 44-3). */
export interface RuleShadow {
  /** 먼저 답하는 쪽 — 기본 규칙인가, 먼저 만든 내 규칙인가 */
  kind: 'builtin' | 'custom';
  intent: string;
  label: string;
  /** 가려지는 표현(운영자가 적은 그대로) */
  keyword: string;
}

/**
 * 커스텀 규칙이 **영원히 걸리지 않는** 상태인지 가린다 (DS 44-3).
 *
 * 이 엔진의 순서는 「기본 규칙 → 내가 만든 규칙(만든 순서) → 안내 자료」다. 그래서 운영자가
 * 「배송」·「요금」처럼 기본 규칙이 이미 쓰는 표현으로 규칙을 만들면 그 규칙은 **한 번도
 * 쓰이지 않는다**. 종전에는 그 사실을 어디서도 말하지 않았다 — 콘솔은 저장에 성공했다고 하고,
 * 규칙 미리보기는 「이 규칙이 적용됩니다」라고 적었다. 돌려서 확인했다: 「배송」 규칙을 만들어도
 * 「배송 언제 와요」에는 기본 규칙 「배송 조회」의 문구가 나간다.
 *
 * 재는 자는 엔진과 **같은 것**을 쓴다 — 기본 규칙은 `matchRule`(deny·압축형 포함), 내 규칙은
 * `keywordHit`(동의어·자모 오타 보정). 여기에 따로 비교식을 적으면 경고가 실제와 어긋난다
 * (DS 42-2 「같은 말을 재는 자는 한 벌」).
 *
 * 표현 하나를 **고객이 보낸 문장**처럼 넣어 본다: 기본 규칙 패턴은 부분 일치라 그 표현이 든
 * 문장은 대개 같은 판정을 받는다.
 *
 * @param selfIntent 지금 저장하려는 규칙의 식별자. 목록에서 **자기 자리까지만** 본다 —
 *   뒤에 있는 규칙은 이 규칙을 가리지 못한다(아직 없는 규칙이면 끝까지 본다).
 */
export function shadowOfRule(keywords: readonly string[], selfIntent = ''): RuleShadow | null {
  for (const raw of keywords) {
    const text = String(raw ?? '').trim();
    if (!text) continue;
    const pre = prepare(text);
    if (!pre.compact) continue;
    for (const r of RULES) {
      const ov = getRuleOverride(r.intent);
      if (ov && ov.enabled === false) continue; // 끈 기본 규칙은 가리지 않는다 — 그것이 운영자의 길이다
      if (matchRule(r, text, pre.compact)) return { kind: 'builtin', intent: r.intent, label: r.label, keyword: text };
    }
    for (const c of listCustomRules()) {
      if (c.intent === selfIntent) break;
      if (!c.enabled) continue;
      if (c.keywords.some((k) => keywordHit(pre.compact, pre.jamo, k).kind !== 'none')) {
        return { kind: 'custom', intent: c.intent, label: c.label, keyword: text };
      }
    }
  }
  return null;
}

/** 「이 대표 표현은 제 룰이 아닌 다른 룰이 먼저 답한다」 (DS 80-2). */
export interface RuleExampleMiss {
  /** 답해야 하는 룰 */
  intent: string;
  /** 그 룰이 적어 둔 대표 표현(`rules.examples`) */
  example: string;
  /** 실제로 먼저 답하는 룰 — 아무 룰도 답하지 않으면 빈 글자다 */
  answeredBy: string;
}

/**
 * 기본 룰끼리 서로 가리는 자리를 가려낸다 (DS 80-2).
 *
 * 운영자가 만든 규칙이 가려지는 것은 44차에 알려 주게 됐다(`shadowOfRule`). 그런데 **우리 규칙이
 * 서로 가리는 것**은 어디서도 보지 않았다 — 순서가 곧 우선순위이고(`RULES` 는 위에서부터 돈다)
 * 패턴은 부분 일치라, 넓은 룰이 위에 있으면 아래의 구체적인 룰은 한 번도 답하지 못한다.
 * 돌려서 받아 냈다: 「안녕히 계세요」는 인사(`안녕`), 「이메일 주소 바꿔주세요」는 오시는 길
 * (`주소`), 「택배 몇 시에 와요」는 운영시간(`몇 시`)이 가져갔다.
 *
 * 재는 자는 엔진과 **같은 것**이다(`matchRule` · deny·압축형 포함). 다만 **콘솔 오버라이드는 보지
 * 않는다** — 이것은 코드가 들고 있는 성질이고, 운영자가 룰 하나를 끄는 것은 그의 길이다.
 */
export function builtinRuleMisses(): RuleExampleMiss[] {
  const out: RuleExampleMiss[] = [];
  for (const r of RULES) {
    for (const example of r.examples) {
      const pre = prepare(example);
      const first = RULES.find((c) => matchRule(c, example, pre.compact));
      if (!first || first.intent !== r.intent) {
        out.push({ intent: r.intent, example, answeredBy: first ? first.intent : '' });
      }
    }
  }
  return out;
}

// ---- 연락처 수집(에스컬레이션 후속 턴) ----

/**
 * 「건너뛰기」를 가리는 자는 `lib/choice` 한 곳이다 (DS 69-3).
 *
 * 종전 식(`/(건너뛰|괜찮|없어요|없습니다|아니요|아니오|나중에|스킵|skip)/i`)은 **문장 어디서든**
 * 걸렸다. 그래서 연락처를 묻는 턴에서 고객이 하는 보통 질문이 건너뛰기로 읽혔다 — 「환불 규정
 * 없어요?」·「괜찮은 요금제 있나요?」·「배송 안내 없습니다만?」이 전부 그 길로 갔고, 답 대신
 * 「네, 알겠습니다. 접수는 그대로 남아 있어요」가 돌아왔다(고객의 질문은 어디에도 남지 않는다).
 * 폼 쪽 판정(`slots.interpretControl`)은 같은 일을 하면서 **말 목록이 달랐다** — 그쪽은
 * 「생략」을 알고 「아니요」를 몰랐다.
 */

/**
 * 메시지에서 전화번호/이메일 추출. 없으면 null.
 *
 * **고르는 자는 가리는 쪽에 한 벌로 있다**(`pii.findContact` · DS 53-1). 49차(DS 52-1)는
 * 패턴 **속**만 끌어와(`new RegExp(PHONE_PATTERN)`) 가리는 쪽이 쓰는 경계(`\b`)와 관문
 * (`@` 가 뒤에 붙으면 전화번호가 아니다)을 빠뜨렸다 — 그래서 두 쪽이 같은 글을 다르게 읽었다:
 * 고객이 남긴 `0212345678@example.com` 을 이쪽은 「전화번호 0212345678」로 받아 적고,
 * 가리는 쪽은 「이메일」로 읽었다. 저장된 것은 **고객이 준 적 없는 번호**이고, 이 경로의 답변은
 * 저장한 값을 되읽지 않아 고칠 기회조차 없었다(상담원은 그 번호로 전화한다 · DS 35-3·§13).
 *
 * **접수에 적는 값은 여기서 끝나지 않는다** (DS 70-2) — 이 함수는 「이 글에 연락처 모양이
 * 있는가」만 답한다(가리는 쪽과 같은 폭이어야 하는 질문이다). 「그 모양을 접수에 적어도
 * 되는가」는 자리 수·앞가지를 세는 `pii.takeContact` 가 답하고, 엔진의 두 길(연락처 수집 턴·
 * 연락처만 보낸 턴)과 접수 폼·접수 API 가 모두 그 자를 지난다.
 */
export function extractContact(text: string): string | null {
  return findContact(text)?.value ?? null;
}

/**
 * 이 메시지가 **연락처 하나뿐**인가 (DS 37-1 · DS 70-3).
 *
 * 서버가 먼저 묻지 않았는데 연락처를 받아 적는 자리는 여기 하나다. 그래서 「문장에 번호가
 * 섞여 있다」가 아니라 **「보낸 것이 번호뿐이다」**를 조건으로 둔다 — 「매장 번호 02-123-4567로
 * 전화했는데 안 받아요」가 고객의 연락처로 저장되던 자리(DS 35-3)를 다시 열지 않기 위해서다.
 * 조금이라도 다른 말이 섞이면 받지 않는다: 틀리게 받아 적는 것보다 못 알아듣는 쪽이 낫다
 * (못 알아들으면 고객이 다시 말하지만, 틀리게 적으면 아무도 모른 채 다른 사람에게 전화한다).
 *
 * 가리는 자는 `pii.takeContactOnly` 한 곳이다 (DS 70-3) — 종전에는 이 자리에서 **보낸 글과
 * 번호가 한 글자도 다르지 않을 때만** 연락처로 보았다. 그래서 바로 그 줄에서 「전화번호나
 * 이메일만 보내 주세요」라고 안내해 놓고 「010-1234-5678이요」·「010-1234-5678.」·
 * 「hong@example.com 입니다」를 못 알아들었고, 그 글은 지식베이스 질문이 되어 폴백이 돌아왔다.
 * 조사·종결·문장부호는 **꼬리**로 보고, 앞에 붙은 글은 종전처럼 받지 않는다.
 */
export function isOnlyContact(text: string): boolean {
  return takeContactOnly(text).kind !== null;
}

/**
 * 연락처를 받지 못한 턴의 말풍선 — 폼·접수 API 와 **같은 말**을 쓴다 (DS 70-2).
 *
 * 「형식을 알아보지 못했어요」와 「자리 수가 맞지 않아요」는 다른 사실이다. 자리 하나가 빠진
 * 번호에 앞 문장을 쓰면 고객은 같은 번호를 다시 적는다 — 모양은 맞았고 자리 수가 틀렸으므로
 * 무엇이 틀렸는지 말해 주어야 고칠 수 있다(29차의 「거절은 무엇이 틀렸는지 밝힌다」).
 */
function contactRefusal(got: ContactTake): string {
  return got.ok
    ? ''
    : got.kind === 'phone'
      ? phoneShapeMessage(got.issue, got.head, got.plan, got.length)
      : CONTACT_SHAPE_MESSAGE;
}

/**
 * 접수 안내 뒤에 붙는 연락처 문구 — **이 접수에 회신할 곳이 남아 있는가**로 가른다 (DS 37-1).
 *
 * 종전에는 접수 안내를 할 때마다 조건 없이 연락처를 물었다(`awaitingContact: true`). 그런데
 * 세션당 열린 접수는 재사용되므로(`createTicket`), 이미 연락처를 남긴 사람이 뒤에 다시
 * 「상담원」이라고 말하면 **서버가 아는 번호를 서버가 다시 묻는** 자리가 됐다. 그 물음은 한 턴을
 * 삼킨다 — 다음에 하는 보통 질문이 연락처 수집 턴으로 먼저 해석되어, 「…없어요?」는 건너뛰기로
 * 읽히고 문장에 섞인 남의 번호는 **고객이 남긴 번호를 덮어쓴다**(DS 35-3 과 같은 종류의 해).
 *
 * 판정값은 티켓의 연락처다 — 위젯 접수 완료 카드가 쓰는 `contactOnFile`(DS 34-2)과 같은 사실이고,
 * 세션 슬롯이 아니라 **접수에 실제로 붙어 있는 값**이다(완료 후 파기된 접수는 다시 물어야 한다).
 * 번호 자체는 마스킹해서 보여 준다 — 같은 문장이 대화 기록·운영자 화면에 그대로 남는다.
 */
function contactTail(ticket: { contact?: string }, ask: string): string {
  if (!ticket.contact) return ask;
  return (
    ` 등록된 연락처(${maskPii(ticket.contact).text})로 순서대로 연락합니다.` +
    ' 연락처를 변경하려면 전화번호나 이메일만 입력하세요.'
  );
}

/**
 * **올 수 없는 답을 기다리게 하지 않는다** (DS 45-1).
 *
 * 연락처를 남기지 않은 고객에게 종전 문구는 「접수는 유지되니 **이 창을 열어두시면** 상담원이
 * 순서대로 응대해 드릴게요」였고, 위젯 접수 카드는 「연락처를 남기지 않으셔서, **이 대화창으로**
 * 안내드립니다」였다. 둘 다 **상담원이 이 창에 말을 걸 수 있다**고 말하는데, 이 제품에는 그 길이
 * 없다 — 상담원이 고객 쪽으로 글을 보내는 창구가 없고(접수 알림 연동도 [승인 필요]), 위젯은
 * 자기가 보낸 요청의 답만 받는다(`/api/chat`·`/api/feedback`·`/api/escalation` 셋뿐이다).
 * 그래서 연락처 없이 접수한 사람은 창을 지키고 앉아 **영영 오지 않는 답**을 기다린다
 * (QUALITY_BAR §1 「핵심 흐름이 처음부터 끝까지 끊기지 않는다」·§13 「하지 못하는 일을
 * 할 수 있다고 말하지 않는다」).
 *
 * 그래서 사실과 **다음에 할 일**을 함께 적는다: 지금은 먼저 연락드릴 수 없다는 사실 + 번호만
 * 보내면 이 접수에 붙는다는 길(실제로 열려 있는 길이다 — `computeReply` 0-a2, DS 37-1).
 */
export function noContactLine(): string {
  return (
    ' 연락처가 등록되지 않아 먼저 연락할 수 없습니다.' +
    ' 전화번호나 이메일을 입력하면 이 접수에 등록하고 순서대로 연락합니다.'
  );
}

/**
 * **번호가 바뀐 것을 말한다** (DS 50-2).
 *
 * 세션당 열린 접수는 재사용되지만(`createTicket`), 운영자가 완료·취소로 닫은 뒤에 같은 대화가
 * 다시 접수하면 번호는 **새로 발급된다**(`created === true`). 종전에는 그 자리마다 `created` 를
 * 버리거나 잘못 읽어, 고객이 들고 있는 번호와 다른 번호를 **같은 번호인 척** 말했다:
 *  - 연락처만 보낸 사람에게 「접수번호 ESC-0003 **그대로** 상담원이 연락드릴게요」
 *    (고객이 받아 적은 번호는 ESC-0002 이고, 「그대로」는 사실이 아니다)
 *  - 연락처 수집 대기에서 번호를 남긴 사람에게 「연락처가 접수번호 ESC-0005에 등록됐어요」
 *    (바뀐 사실을 말하지 않아, 고객은 앞 번호가 그 접수인 줄 안다)
 * 접수번호는 고객이 받아 적어 전화로 읽어 주는 **단 하나의 값**이다 — 그것이 조용히 갈리면
 * 상담원은 없는 번호를 찾고, 고객은 자기 접수가 사라졌다고 듣는다(QUALITY_BAR §13).
 *
 * **까닭은 말하지 않는다**: `created` 가 참이라는 사실만으로는 앞 접수가 완료된 것인지 취소된
 * 것인지(또는 운영자가 저장분을 되돌린 것인지) 알 수 없다. 어느 쪽이든 고객에게 참인 것은
 * 「그 번호로는 더 진행되지 않는다」 하나다.
 *
 * 새 번호는 **부르는 쪽이 이미 적는다** — 여기서 한 번 더 적으면 한 문장에 같은 번호가 두 번
 * 나온다. 이 문장이 보태는 사실은 「앞 번호는 끝났다」 하나다.
 *
 * @param prevId 이 대화에 **앞서 알려 준** 접수번호(`session.ticketId`). 없으면 알린 적이 없다.
 * @param nextId 이번에 쓰는 접수번호 — 앞 번호와 같으면 알릴 것이 없다.
 */
function renumberedLine(prevId: string | undefined, nextId: string, created: boolean): string {
  if (!created || !prevId || prevId === nextId) return '';
  // 조사는 **번호를 읽는 소리**에 맞춘다 (DS 61-2) — 「ESC-0001은」·「ESC-0002는」.
  return ` 이전 접수번호 ${josa(prevId, '은', '는')} 더 진행되지 않아 새로 접수했습니다.`;
}

/**
 * 이 대화가 어느 고객사(테넌트)의 위젯에서 왔는가 — 세션이 들고 있다(DS 36-2).
 * 엔진 안에서 접수를 만드는 자리가 다섯 곳이라, 그 값을 읽는 곳도 한 곳으로 모은다.
 */
function tenantOf(sessionId: string): string | null {
  return getSession(sessionId).tenantId ?? null;
}

/**
 * 「이 대화는 어느 고객사의 위젯에서 왔다」를 세션에 적어 둔다 (DS 36-1·36-2).
 *
 * 접수·요약을 만드는 자리는 테넌트를 인자로 받지 않는다(채널과 같다 — 엔진 안쪽은 모른 채 돈다).
 * 그래서 **답을 만들기 전에** 세션에 적는다 — 이 턴에서 바로 접수가 생길 수 있기 때문이다.
 * 등록된 프리셋으로 해석된 값만 적는다. 알 수 없는 값이면 엔진은 기본 자료로 답하므로,
 * 그 턴을 그 고객사의 것이라고 적으면 **기록이 답한 근거와 어긋난다**.
 *
 * 기본 구성으로 답한 턴에서는 **적어 둔 값을 거둔다.** 실제 위젯 한 대의 세션은 고객사가 바뀌지
 * 않지만, 관리 콘솔 「응답 테스트」는 같은 세션으로 기준을 바꿔 가며 시험한다(DS 36-3) — 거두지
 * 않으면 기본 구성으로 시험해 생긴 접수가 앞서 고른 고객사의 것으로 기록된다.
 */
function rememberTenant(sessionId: string, tenant: TenantContext | null): void {
  const next = tenant ? tenant.preset.id : undefined;
  if (getSession(sessionId).tenantId === next) return;
  updateSession(sessionId, { tenantId: next });
}

/** 세션 문맥 + 현재 티켓 상태로 규칙 기반 이관 요약을 만든다(마스킹 완료 평문). */
function summaryFor(
  sessionId: string,
  reason: HandoffReason,
  opts: { ticketId?: string; pendingSlots?: string[]; slotLabels?: Record<string, string> } = {},
): string {
  const ctx = getSession(sessionId);
  const pending = opts.pendingSlots ?? (ctx.slots?.contact ? [] : ['contact']);
  return buildHandoffSummary({
    sessionId,
    // 어디로 회신해야 하는지는 세션이 알고 있다 — 엔진은 채널을 모른 채 같은 함수로 돈다.
    channel: ctx.channel ?? 'web',
    // 어느 회사 손님인가 — 요약은 상담원이 전화를 걸기 전에 읽는 평문이다(DS 36-2).
    ...(ctx.tenantId ? { tenantLabel: tenantLabel(ctx.tenantId) } : {}),
    reason,
    turns: ctx.turns ?? [],
    // 「주고받은 메시지」는 **세어 둔 수**다 — 들고 있는 턴 수(최대 12)가 아니다 (DS 71-2).
    ...(ctx.turnTotal ? { totalTurns: ctx.turnTotal } : {}),
    slots: ctx.slots ?? {},
    pendingSlots: pending,
    // 운영자가 만든 규칙으로 답한 대화면 그 규칙 이름을 요약의 「직전 주제」에 쓴다(코드 `cr_…` 대신).
    intentLabels: intentLabelMap(listCustomRules()),
    ...(opts.slotLabels ? { slotLabels: opts.slotLabels } : {}),
    ...(opts.ticketId ? { ticketId: opts.ticketId } : {}),
  }).text;
}

/** 슬롯 수집 기능 게이트. 기본 ON, `CHAT_SLOT_FORMS=false`로 끌 수 있다(운영 중 즉시 회피용). */
function slotFormsEnabled(): boolean {
  return process.env.CHAT_SLOT_FORMS !== 'false';
}

/**
 * 내장 안내가 **다음 답을 받겠다고 말하는** 규칙 (B29).
 *
 * 「예약자 성함과 기존 예약 일시를 입력해 주시면」, 「주문번호를 남겨 주시면」이라고 해 놓고 손님이
 * 적으면 종전에는 「질문을 정확히 이해하지 못했습니다」를 받았고 접수도 남지 않았다. 이 규칙들은
 * 안내 다음 턴의 답을 받아 접수 한 건을 만든다(새 예약·장애 신고는 접수 폼이 따로 받는다).
 */
const DETAIL_INTENTS = new Set(['reservation_change', 'delivery', 'refund', 'cancel', 'pricing']);

/** 물음이나 다른 부탁으로 읽히는 말 — 받은 답이 아니라 새 질문으로 처리한다. */
const DETAIL_QUESTION_RE =
  /([?？]|얼마|어떻게|어디|언제|왜|뭐|무엇|무슨|몇\s*(시|일|개|분|번|명)?\s*(인가|예요|이에요|에요|나요|까요|지)|(알려|가르쳐|안내해|보여|연결해)\s*(주|줘)|(나요|까요|가요|는지|니까|습니까|죠|ㄴ가)\s*[.!~]*\s*$)/;

/** 날짜·번호·시각처럼 접수에 쓸 값이 들어 있는가. 그런 값 없는 맞장구(「네」, 「알겠어요」)는 답으로 보지 않는다. */
const DETAIL_VALUE_RE =
  /([0-9０-９]|오늘|내일|모레|글피|이번\s*주|다음\s*주|[월화수목금토일]요일|말일|월말|(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|열한|열두)\s*시)/;

/** 주문(계약) 번호를 남기라고 한 안내와, 번호 하나만 보낸 답(전화번호 꼴은 아님). */
const ORDER_NO_INTENTS = new Set(['delivery', 'refund']);
const BARE_ORDER_NO_RE = /^\s*(?!01[016-9])\d[\d-]{5,}\d\s*(이요|요|입니다|이에요|예요)?\s*[.!]?\s*$/;

/**
 * 「상담원 3명 규모예요」처럼 **사람 수로 규모를 말한 답** — 요금 안내가 「이용 규모」를 물었으므로 사람을 부르는 말이 아니다.
 * 연결·통화·바꿔 같은 부탁 말이 함께 있으면 그대로 사람을 부르는 말로 본다.
 */
const STAFF_SCALE_RE = /(상담원|상담사|직원|사람)\s*\d+\s*(명|인)/;
const PERSON_ASK_RE = /(연결|바꿔|바꾸|통화|불러|원해|원합니다)/;
function isStaffScale(intent: string, text: string): boolean {
  return intent === 'pricing' && STAFF_SCALE_RE.test(text) && !PERSON_ASK_RE.test(text);
}

/** 안내 다음 턴의 말이 그 안내가 받겠다고 한 답인가. */
function isDetailAnswer(text: string, scale = false): boolean {
  const t = text.trim();
  if (!t || t.length > MAX_SLOT_VALUE_LEN) return false;
  if ((!scale && AGENT_REQUEST_RE.test(t)) || DETAIL_QUESTION_RE.test(t)) return false;
  return DETAIL_VALUE_RE.test(t);
}

/** 폼 정의의 라벨을 이관 요약에 그대로 쓰기 위한 맵. */
function labelsOf(form: FormSpec): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of form.slots) out[s.key] = s.label;
  return out;
}

function progressOf(form: FormSpec, slot: SlotSpec): FormProgress {
  const { step, total } = stepInfo(form, slot.key);
  return { id: form.id, title: form.title, step, total, label: slot.label, canSkip: slot.required === false };
}

function computeReply(message: string, sessionId = 'anon', tenant: TenantContext | null = null): ChatReply {
  // B43~B45 다시 봄(12-29): 분해형 한글(맥 파일 이름에서 복사한 글 등)로 온 「미백 비용이 얼마인가요?」는 규칙의 정규식과
  // 낱말 경계(`[가-힣]`)가 완성형만 보아 「이해하지 못했습니다」로 갔다. 비교 전에 완성형으로 모은다(보관 글자는 그대로).
  const text = toNfc(message || '').trim();
  if (!text) return { reply: '메시지를 입력해 주세요.', intent: 'empty', escalate: false, source: 'empty', confidence: 1 };

  const ctx = getSession(sessionId);

  // 0-a) 예약 조회·변경·취소 시연 흐름(B5) — 스위치(CHAT_BOOKING_DEMO)가 켜졌을 때 기본 대화에서만.
  //      사람을 찾는 말은 흐름을 끝내고 일반 흐름(상담원 규칙)으로 넘긴다.
  if (!tenant && bookingDemoEnabled()) {
    if (AGENT_REQUEST_RE.test(text)) endBookingFlow(sessionId);
    else {
      const turn = handleBookingTurn(sessionId, text);
      if (turn && turn.handoff) {
        const reasonCode: HandoffReason = turn.handoff === 'verify_failed' ? 'max_retry' : 'error';
        const { ticket, created } = createTicket({
          sessionId,
          tenant: tenantOf(sessionId),
          reason: `rule:booking_${turn.handoff}`,
          message: text,
          summary: summaryFor(sessionId, reasonCode),
        });
        updateSession(sessionId, {
          awaitingContact: !ticket.contact,
          ticketId: ticket.id,
          pendingSuggestions: undefined,
          handoffReason: reasonCode,
          lowConfidenceStreak: 0,
        });
        const head = created ? `\n접수번호는 ${ticket.id}입니다.` : `\n기존 접수(${ticket.id})에 이어서 처리합니다.`;
        return {
          reply: `${turn.reply}${head}${contactTail(ticket, ' 연락받을 전화번호나 이메일을 입력하면 순서대로 연락합니다. 입력하지 않으려면 "건너뛰기"를 입력하세요.')}`,
          intent: turn.intent,
          escalate: true,
          source: 'context',
          ticketId: ticket.id,
          confidence: SOURCE_CONFIDENCE.context,
          handoffReason: reasonCode,
        };
      }
      if (turn) {
        updateSession(sessionId, { pendingSuggestions: undefined });
        return { reply: turn.reply, intent: turn.intent, escalate: false, source: 'context', confidence: SOURCE_CONFIDENCE.context };
      }
    }
  }

  // 0-0) 멀티턴 슬롯 수집 진행 중 — 이번 턴을 해당 항목의 답변으로 우선 해석한다.
  //      (번호 선택·연락처 수집보다 앞선다. 폼 안에서 번호·연락처를 물어보는 단계가 있기 때문이다.)
  if (ctx.form && slotFormsEnabled()) {
    const form = getForm(ctx.form.formId);
    if (!form) {
      // 코드에서 폼 정의가 사라진 경우(배포 중 변경) — 상태를 정리하고 일반 흐름으로 계속한다.
      updateSession(sessionId, { form: undefined });
    } else if (AGENT_REQUEST_RE.test(text)) {
      // 고객이 사람을 원하면 수집을 즉시 중단하고 일반 흐름(상담원 룰)으로 넘긴다.
      updateSession(sessionId, { form: undefined });
    } else {
      const res = applyInput(form, ctx.form, text);

      if (res.kind === 'cancelled') {
        updateSession(sessionId, { form: undefined, pendingSuggestions: undefined });
        return {
          /**
           * **지키지 못할 약속을 하지 않는다** (DS 45-2).
           *
           * 종전 문구는 「입력하신 내용은 저장하지 않았습니다」였다. 접수(티켓)를 만들지 않는
           * 것은 사실이지만, 수집 중에 고객이 친 말은 **턴마다** 대화 기록에 적힌다
           * (`/api/chat` → `logTurn`) — 그 글은 관리 콘솔의 최근 대화·전역 검색·「답하지 못한
           * 질문」·내려받기 CSV·백업 스냅샷으로 나가고, 뒤에 상담원을 부르면 이관 요약의
           * 「직전 대화」로 상담원에게도 간다. 「저장하지 않았다」는 말을 믿고 이름·연락처를
           * 적은 뒤 취소한 사람에게 그것은 사실이 아니다(§13).
           *
           * 그래서 **일어난 일 그대로** 적는다: 접수는 만들지 않았고, 대화는 남으며, 전화번호·
           * 이메일 같은 값은 가려서 보관한다(`lib/pii` — DS 39-1 이 세운 저장 관문).
           */
          reply:
            `${josa(form.title, '을', '를')} 중단했어요. 접수는 만들지 않았습니다.` +
            ' 지금까지 나눈 대화는 상담 기록에 남고, 전화번호, 이메일 같은 값은 가려서 보관합니다.' +
            ' 다시 필요하시면 언제든 말씀해 주세요.',
          intent: `form:${form.id}:cancelled`,
          escalate: false,
          source: 'context',
          confidence: SOURCE_CONFIDENCE.context,
        };
      }

      if (res.kind === 'invalid') {
        updateSession(sessionId, { form: res.state });
        return {
          reply: promptFor(form, res.slot, { retryMessage: res.message }),
          intent: `form:${form.id}:${res.slot.key}:retry`,
          escalate: false,
          source: 'context',
          confidence: SOURCE_CONFIDENCE.context,
          form: progressOf(form, res.slot),
        };
      }

      if (res.kind === 'max_retry') {
        // 같은 항목에서 계속 못 알아들으면 고객을 붙잡아 두지 않고 상담원에게 넘긴다.
        for (const [k, v] of Object.entries(res.state.values)) setSlot(sessionId, k, v);
        const pending = form.slots.filter((sl) => !(sl.key in res.state.values)).map((sl) => sl.key);
        const { ticket, created } = createTicket({
          sessionId,
          tenant: tenantOf(sessionId),
          reason: 'max_retry',
          reasonCode: 'max_retry',
          message: text,
          summary: summaryFor(sessionId, 'max_retry', { pendingSlots: pending, slotLabels: labelsOf(form) }),
        });
        // 접수에 이미 붙어 있는 연락처도 함께 본다 (DS 37-1) — 열린 접수는 세션당 재사용된다.
        const hasContact = Boolean(ticket.contact || res.state.values.contact || getSession(sessionId).slots?.contact);
        updateSession(sessionId, {
          form: undefined,
          ticketId: ticket.id,
          handoffReason: 'max_retry',
          awaitingContact: !hasContact,
          lowConfidenceStreak: 0,
        });
        const q = queuePosition(ticket.id);
        return {
          reply:
            `${josa(res.slot.label, '을', '를')} 계속 인식하지 못해 상담사 전환으로 접수했습니다. 접수번호는 ${ticket.id}입니다.` +
            // 앞서 알려 준 번호가 있었다면 바뀐 사실을 함께 적는다 (DS 50-2).
            renumberedLine(ctx.ticketId, ticket.id, created) +
            (q ? ` 현재 접수 순번은 ${q.position}번입니다.` : '') +
            afterHoursLine(tenantOf(sessionId)) +
            ' 지금까지 입력한 내용은 상담사에게 함께 전달됩니다.' +
            contactTail(ticket, hasContact ? '' : ' 연락받을 전화번호나 이메일을 입력하면 순서대로 연락합니다. 입력하지 않으려면 "건너뛰기"를 입력하세요.'),
          intent: `form:${form.id}:max_retry`,
          escalate: true,
          source: 'context',
          ticketId: ticket.id,
          handoffReason: 'max_retry',
          confidence: SOURCE_CONFIDENCE.context,
          ...(q ? { queue: q } : {}),
        };
      }

      if (res.kind === 'progress') {
        updateSession(sessionId, { form: res.state });
        const lead = res.back ? '앞 항목으로 돌아갈게요.' : res.skipped ? '이 항목은 건너뛸게요.' : '';
        return {
          reply: promptFor(form, res.slot, lead ? { retryMessage: lead } : {}),
          intent: `form:${form.id}:${res.slot.key}`,
          escalate: false,
          source: 'context',
          confidence: SOURCE_CONFIDENCE.context,
          form: progressOf(form, res.slot),
        };
      }

      // 수집 완료 — 접수 티켓을 만들고 수집 내용을 요약에 싣는다(연락처는 마스킹되어 표시).
      const values = collectedSlots(form, res.values);
      for (const [k, v] of Object.entries(values)) setSlot(sessionId, k, v);
      const pending = form.slots.filter((sl) => !(sl.key in values)).map((sl) => sl.key);
      const { ticket, created } = createTicket({
        sessionId,
        tenant: tenantOf(sessionId),
        reason: `form:${form.id}`,
        reasonCode: form.handoffReason,
        message: text,
        ...(values.contact ? { contact: values.contact } : {}),
        summary: summaryFor(sessionId, form.handoffReason, { pendingSlots: pending, slotLabels: labelsOf(form) }),
      });
      updateSession(sessionId, {
        form: undefined,
        ticketId: ticket.id,
        handoffReason: form.handoffReason,
        awaitingContact: false,
        pendingSuggestions: undefined,
        lowConfidenceStreak: 0,
      });
      const q = queuePosition(ticket.id);
      return {
        reply:
          `${form.doneLead} 접수번호는 ${ticket.id}입니다.` +
          // 앞서 알려 준 번호가 있었다면 바뀐 사실을 함께 적는다 (DS 50-2).
          renumberedLine(ctx.ticketId, ticket.id, created) +
          (q ? ` 현재 접수 순번은 ${q.position}번입니다.` : '') +
            afterHoursLine(tenantOf(sessionId)) +
          `\n${renderCollected(form, values)}\n` +
          (created ? '' : '기존 접수에 이어서 기록했습니다. ') +
          // 연락처를 건너뛴 접수(장애 신고의 연락처는 선택 항목이다)에 「연락드릴게요」라고
          // 적으면 그 약속을 지킬 길이 없다 — 접수에 붙어 있는 값으로 가른다 (DS 45-1).
          (ticket.contact ? '상담사가 확인 후 순서대로 연락합니다.' : `상담사 확인 대상으로 접수했습니다.${noContactLine()}`) +
          ' 내용을 수정하려면 "상담사"를 입력하세요.',
        intent: `form:${form.id}:complete`,
        escalate: false,
        source: 'context',
        ticketId: ticket.id,
        handoffReason: form.handoffReason,
        confidence: SOURCE_CONFIDENCE.context,
        ...(q ? { queue: q } : {}),
      };
    }
  }

  // 0-a) 연락처 수집 대기 중이면 이번 턴을 연락처/건너뛰기로 우선 해석
  if (ctx.awaitingContact) {
    const got = takeContact(text);
    const contact = got.ok ? got.value : null;
    if (contact) {
      // 열린 티켓에 연락처 첨부(세션당 열린 티켓 재사용) — 영구 저장은 [승인 필요]
      setSlot(sessionId, 'contact', contact);
      const reasonCode = ctx.handoffReason ?? 'customer_request';
      const { ticket, created } = createTicket({ sessionId, tenant: tenantOf(sessionId), contact, summary: summaryFor(sessionId, reasonCode) });
      updateSession(sessionId, { awaitingContact: false, ticketId: ticket.id });
      const q = queuePosition(ticket.id);
      return {
        reply:
          /**
           * **받아 적은 것을 되읽는다** (DS 53-1) — 0-a2(연락처만 보낸 길)가 이미 그렇게 적는
           * 문장이고, 이 길만 「연락처가」로 뭉뚱그려 **무엇을 저장했는지 말하지 않았다**.
           * 받아 적는 자가 틀릴 수 있는 자리라면(이메일을 전화번호로 읽던 자리다) 고객이
           * 그 자리에서 고칠 수 있어야 한다 — 다른 연락처로 받는 길은 바로 아래 0-a2 다.
           */
          // 조사는 **가린 번호를 읽는 소리**에 맞춘다 (DS 61-3) — 「…5673이」·「…5672가」.
          `연락처 ${josa(maskPii(contact).text, '이', '가')} 접수번호 ${ticket.id}에 등록되었습니다.` +
          // 앞 접수가 닫혀 번호가 새로 발급됐으면 그 사실을 먼저 말한다 (DS 50-2).
          renumberedLine(ctx.ticketId, ticket.id, created) +
          ' 상담사가 순서대로 연락합니다.' +
          (q ? ` 현재 접수 순번은 ${q.position}번입니다.` : '') +
            afterHoursLine(tenantOf(sessionId)) +
          ' 다른 문의는 이어서 입력할 수 있습니다.',
        intent: 'contact_captured',
        escalate: false,
        source: 'context',
        ticketId: ticket.id,
        confidence: SOURCE_CONFIDENCE.context,
        ...(q ? { queue: q } : {}),
      };
    }
    /**
     * **번호인 것은 알아들었는데 닿을 수 없는 모양**이면 그 사실을 말하고 다시 묻는다 (DS 70-2).
     *
     * 종전에는 모양만 보아 `010-123-4567`(열 자리)을 그대로 접수에 붙이고 「상담원이 순서대로
     * 연락드릴게요」까지 말했다 — 되읽는 문구는 가운데를 가리므로(`010-****-4567`) 고객은 자리
     * 하나가 빠진 것을 볼 수 없고, 상담원은 결번으로 전화를 건다. 묻는 상태(`awaitingContact`)는
     * **그대로 켜 둔다**: 바로 다음 턴에 고친 번호를 보내면 그것이 접수에 붙는다(보통 질문을
     * 보내면 아래 「연락처도 건너뛰기도 아니면」으로 떨어져 상태가 거둬진다 · DS 35-3).
     */
    if (got.kind === 'phone') {
      return {
        reply: `${contactRefusal(got)} 이메일로 입력할 수도 있습니다. (입력하지 않으려면 "건너뛰기")`,
        intent: 'contact_shape',
        escalate: false,
        source: 'context',
        confidence: SOURCE_CONFIDENCE.context,
        ...(ctx.ticketId ? { ticketId: ctx.ticketId } : {}),
      };
    }
    if (isSkip(text)) {
      updateSession(sessionId, { awaitingContact: false });
      return {
        // 접수는 남는다는 사실은 그대로 두고, **창을 지키면 답이 온다**는 말만 거둔다 (DS 45-1).
        reply: `연락처 없이 접수를 유지합니다.${noContactLine()} 다른 문의는 이어서 입력할 수 있습니다.`,
        intent: 'contact_skipped',
        escalate: false,
        source: 'context',
        confidence: SOURCE_CONFIDENCE.context,
        ...(ctx.ticketId ? { ticketId: ctx.ticketId } : {}),
      };
    }
    // 연락처도 건너뛰기도 아니면 일반 질문으로 간주하고 수집 상태 해제 후 계속 진행
    updateSession(sessionId, { awaitingContact: false });
  }

  // 0-a2) 접수한 뒤에 **연락처만** 보내면 그 접수의 연락처로 받는다 (DS 37-1).
  //       서버는 이미 받은 연락처를 다시 캐묻지 않는다(위 contactTail) — 그래서 마음이 바뀐
  //       사람이 번호만 보내는 길을 대신 열어 둔다. 조건은 「보낸 것이 연락처뿐」이다.
  const openTicketId = ctx.ticketId ?? '';
  const only = openTicketId ? takeContactOnly(text) : null;
  if (only && only.kind === 'phone' && !only.ok) {
    /**
     * 번호**만** 보냈는데 자리 수가 맞지 않으면 **그 사실을 말한다** (DS 70-2).
     *
     * 종전에는 이 길이 모양만 보아 열 자리 010 번호를 접수에 붙이고 「연락처를 …으로 바꿨어요」
     * 라고 답했다. 이제 거절하는데, 거절한 턴이 아무 말 없이 지식베이스로 넘어가면 고객은
     * 「잘 모르겠어요」를 받는다 — 바로 그 줄에서 「전화번호나 이메일만 보내 주세요」라고 안내한
     * 자리이므로(`contactTail`·`noContactLine`), 무엇이 틀렸는지 여기서 말한다.
     */
    return {
      reply: `${contactRefusal(only)} 접수번호 ${josa(openTicketId, '은', '는')} 그대로 유지됩니다.`,
      intent: 'contact_shape',
      escalate: false,
      source: 'context',
      ticketId: openTicketId,
      confidence: SOURCE_CONFIDENCE.context,
    };
  }
  if (only?.ok) {
    const contact = only.value;
    const before = ctx.slots?.contact;
    setSlot(sessionId, 'contact', contact);
    const reasonCode = ctx.handoffReason ?? 'customer_request';
    const { ticket, created } = createTicket({ sessionId, tenant: tenantOf(sessionId), contact, summary: summaryFor(sessionId, reasonCode) });
    updateSession(sessionId, { awaitingContact: false, ticketId: ticket.id });
    const masked = maskPii(contact).text;
    // 번호가 새로 발급됐으면 「그대로」가 아니다 (DS 50-2) — 그 자리에는 바뀐 사실을 적는다.
    const renumbered = renumberedLine(ctx.ticketId, ticket.id, created);
    return {
      reply:
        before && before !== contact
          ? renumbered
            // 번호가 갈렸으면 「그대로」를 쓸 수 없다 — 새 번호를 말하고 앞 번호가 끝났음을 밝힌다.
            ? `연락처를 ${josa(masked, '으로', '로')} 변경했습니다.${renumbered} 새 접수번호는 ${ticket.id}입니다. 상담사가 순서대로 연락합니다.`
            : `연락처를 ${josa(masked, '으로', '로')} 변경했습니다. 접수번호 ${ticket.id} 그대로 상담사가 순서대로 연락합니다.`
          : `연락처 ${josa(masked, '이', '가')} 접수번호 ${ticket.id}에 등록되었습니다.${renumbered} 상담사가 순서대로 연락합니다.`,
      intent: before && before !== contact ? 'contact_updated' : 'contact_captured',
      escalate: false,
      source: 'context',
      ticketId: ticket.id,
      confidence: SOURCE_CONFIDENCE.context,
    };
  }

  /**
   * 0-b) 직전 폴백 제안의 번호 선택 — 읽는 자는 `lib/choice` 한 곳이다 (DS 69-1).
   *
   * 종전에는 이 자리에 `^([1-9])\s*(번|\.)?$` 가 손으로 적혀 있었고 접수 폼의 선택지
   * (`slots.matchChoice`)에 같은 식이 한 벌 더 있었다. 둘 다 바로 윗줄에서 「번호(1~3)로
   * 답하셔도 돼요」라고 안내해 놓고 「2번이요」·「2)」·「②」·「두 번째」·「3번으로」를 못
   * 알아들어, 고객이 고른 번호가 **새 질문**으로 처리됐다(지식베이스에 「2번이요」라고 물은
   * 것이 되어 다시 폴백이 돌아온다).
   */
  const pending = ctx.pendingSuggestions ?? [];
  if (pending.length) {
    const pick = pickNumber(text, pending.length);
    if (pick.kind === 'picked') {
      const chosen = pending[pick.number - 1];
      const entry = entriesFor(tenant).find((e) => e.id === chosen.id);
      updateSession(sessionId, { pendingSuggestions: undefined });
      if (entry) return kbReply(entry, chosen.question);
      // 편집으로 항목이 사라진 경우 — 원래 질문 문구로 재처리
      return computeReply(chosen.question, sessionId, tenant);
    }
    /**
     * 알아들었는데 **그런 번호가 없다** — 고객을 새 질문 쪽으로 보내지 않는다 (DS 69-1).
     *
     * 목록이 셋인데 「5번」이라고 답하면 종전에는 그 글자가 지식베이스 질의가 되어 또 한 번
     * 폴백이 돌아왔다(고객이 보기에 고르기가 통째로 먹히지 않는다). 제안은 그대로 들고 있고,
     * 몇 번까지 있는지만 말한다.
     */
    if (pick.kind === 'out_of_range') {
      return {
        reply: `${pick.number}번은 목록에 없어요. 1~${pending.length} 중에서 골라주시거나, 궁금한 점을 다시 적어 주세요.`,
        intent: 'suggestion_out_of_range',
        escalate: false,
        source: 'context',
        // 답한 턴이 아니다 — 폴백과 같은 수를 써서 상담원 사다리를 초기화하지 않는다.
        confidence: SUGGESTED_FALLBACK_CONFIDENCE,
        suggestions: pending,
      };
    }
  }

  // 에스컬레이션 룰은 서버에서 즉시 접수하고 연락처를 요청한다.
  // 웹 위젯뿐 아니라 카카오 등 버튼이 없는 채널에서도 접수가 완결되도록 엔진에서 처리.
  const escalateWith = (baseReply: string, intentName: string, reasonCode: HandoffReason = 'customer_request'): ChatReply => {
    const reason = intentName.startsWith('rule:') ? intentName : `rule:${intentName}`;
    const { ticket, created } = createTicket({
      sessionId,
      tenant: tenantOf(sessionId),
      reason,
      message: text,
      summary: summaryFor(sessionId, reasonCode),
    });
    updateSession(sessionId, {
      // 이미 회신할 곳이 붙어 있는 접수에는 다시 묻지 않는다 (DS 37-1) — 그 물음이 다음 턴을 삼킨다.
      awaitingContact: !ticket.contact,
      ticketId: ticket.id,
      pendingSuggestions: undefined,
      handoffReason: reasonCode,
      lowConfidenceStreak: 0,
    });
    const q = queuePosition(ticket.id);
    const wait = (q ? ` 현재 접수 순번은 ${q.position}번입니다.` : '') + afterHoursLine(tenantOf(sessionId));
    const tail = created
      // 앞서 알려 준 번호가 있었다면 바뀐 사실을 함께 적는다 (DS 50-2).
      ? `\n접수번호는 ${ticket.id}입니다.${renumberedLine(ctx.ticketId, ticket.id, created)}${wait}${contactTail(ticket, ' 연락받을 전화번호나 이메일을 입력하면 순서대로 연락합니다. 입력하지 않으려면 "건너뛰기"를 입력하세요.')}`
      // 「더 빠르게」는 **느린 길이 있다**는 말이다 — 연락처가 없으면 느린 길도 없다 (DS 45-1).
      : `\n기존 접수(${ticket.id})에 이어서 처리합니다.${wait}${contactTail(ticket, ' 연락받을 전화번호나 이메일을 입력하면 순서대로 연락합니다. 입력하지 않으려면 "건너뛰기"를 입력하세요.')}`;
    return {
      reply: baseReply + tail,
      intent: intentName,
      escalate: true,
      source: 'rule',
      ticketId: ticket.id,
      confidence: SOURCE_CONFIDENCE.rule,
      handoffReason: reasonCode,
      ...(q ? { queue: q } : {}),
    };
  };

  const pre = prepare(text);

  // 0-c) 안내가 받겠다고 한 답 (B29) — 성함·일시·주문번호·결제일·해지 희망일·이용 규모를 적으면 접수한다.
  //      물음이나 사람을 찾는 말, 값이 없는 말은 접수하지 않고 아래 일반 흐름으로 답한다.
  if (ctx.awaitingDetail) {
    const asked = ctx.awaitingDetail;
    updateSession(sessionId, { awaitingDetail: undefined });
    const scale = isStaffScale(asked.intent, text);
    const urgentRule = RULES.some((r) => r.escalate === true && !(scale && r.intent === 'agent') && matchRule(r, text, pre.compact));
    if (!urgentRule && isDetailAnswer(text, scale)) {
      const reasonCode: HandoffReason = 'customer_request';
      const got = takeContact(text);
      const contact = got.ok ? got.value : undefined;
      if (contact) setSlot(sessionId, 'contact', contact);
      // 주문번호를 물은 안내 뒤에 번호만 보내면(「20261229-0001」) 그 이름을 붙여 적는다 — 붙이지 않으면 계좌로 가려져 접수에 남지 않는다.
      const said =
        ORDER_NO_INTENTS.has(asked.intent) && BARE_ORDER_NO_RE.test(text) && !contact ? `주문번호 ${text.trim()}` : text;
      const { ticket, created } = createTicket({
        sessionId,
        tenant: tenantOf(sessionId),
        reason: `rule:${asked.intent}`,
        reasonCode,
        message: `[${asked.label}] ${said}`,
        ...(contact ? { contact } : {}),
        summary: summaryFor(sessionId, reasonCode),
      });
      updateSession(sessionId, {
        awaitingContact: !ticket.contact,
        ticketId: ticket.id,
        pendingSuggestions: undefined,
        handoffReason: reasonCode,
        lowConfidenceStreak: 0,
      });
      const q = queuePosition(ticket.id);
      return {
        reply:
          `${asked.label} 내용을 접수했습니다. 접수번호는 ${ticket.id}입니다.` +
          renumberedLine(ctx.ticketId, ticket.id, created) +
          (q ? ` 현재 접수 순번은 ${q.position}번입니다.` : '') +
          afterHoursLine(tenantOf(sessionId)) +
          `\n- 남기신 내용: ${maskPii(oneLine(said)).text}\n` +
          (created ? '' : '기존 접수에 이어서 기록했습니다. ') +
          (ticket.contact
            ? '상담사가 확인 후 순서대로 연락합니다.'
            : '상담사가 확인 후 연락할 수 있도록 전화번호나 이메일을 입력해 주세요. 입력하지 않으려면 "건너뛰기"를 입력하세요.'),
        intent: `rule:${asked.intent}:detail`,
        escalate: false,
        source: 'context',
        ticketId: ticket.id,
        handoffReason: reasonCode,
        confidence: SOURCE_CONFIDENCE.context,
        ...(q ? { queue: q } : {}),
      };
    }
  }

  // 1) 인텐트 룰(관리 콘솔 오버라이드 반영: 비활성화 스킵·응답문 교체)
  let docTie = false;
  /** B41: 이 물음은 올린 문서에서만 답과 후보를 찾는다(고원 기본 자료로 넓히지 않는다). */
  let docOnly = false;
  for (const r of RULES) {
    // 테넌트 대화에서는 허용된 인텐트(인사·상담원 전환 등)만 쓴다.
    // 나머지는 테넌트 FAQ가 답해야 한다 — 다른 브랜드의 안내 문구가 새어 나가지 않게.
    if (tenant && !tenant.preset.allowedRuleIntents.includes(r.intent)) continue;
    const ov = getRuleOverride(r.intent);
    if (ov && ov.enabled === false) continue;
    if (matchRule(r, text, pre.compact)) {
      // B11 — 앞 규칙(환불, 배송 등)이 먼저 걸려도 사람을 분명히 부르거나 강하게 불만을 말하면 접수로 잇는다.
      if (r.escalate !== true) {
        const want = mixedHandoff(text);
        const hr = want ? RULES.find((x) => x.intent === want) : undefined;
        const hov = hr ? getRuleOverride(hr.intent) : undefined;
        if (hr && !(hov && hov.enabled === false) && !(tenant && !tenant.preset.allowedRuleIntents.includes(hr.intent))) {
          const reply = tenant?.preset.ruleReplies?.[hr.intent] || hov?.reply || hr.reply;
          return escalateWith(reply, hr.intent, POLICY_INTENTS.has(hr.intent) ? 'policy' : 'customer_request');
        }
      }
      /**
       * 운영자가 올린 문서가 이 질문에 답하면 **내장 안내보다 문서가 먼저다** (B2).
       *
       * 내장 규칙(반품, 배송 등)의 문구는 고원 기본 안내라서, 처음 온 고객이 자기 가게 안내 문서를
       * 올려도 「반품은 며칠 안에 되나요」에 일반 문구가 나가고 올린 자료는 한 번도 쓰이지 않았다.
       * 상담사 연결·접수 규칙과 접수 폼이 붙은 규칙은 그대로 둔다(사람을 부르는 말은 늘 먼저 통한다).
       * 판정은 지식베이스 답변과 같은 문턱(`matchKnowledge`)이라, 문서가 못 맞히면 종전과 같다.
       */
      // B55(12-30): 「주문했는데 안 와요」, 「택배가 아직 안 왔어요」는 배송 안내를 묻는 말이 아니라 문제 신고다 — 올린 배송 대목으로
      // 덮지 않고 규칙 안내(주문번호를 받아 접수, B33)로 간다.
      const deliveryProblem = r.intent === 'delivery' && DELIVERY_PROBLEM_RE.test(text);
      if (!tenant && r.escalate !== true && !deliveryProblem && !AGENT_REQUEST_RE.test(text) && !(slotFormsEnabled() && formForIntent(r.intent))) {
        const docs = entriesFor(tenant).filter((e) => e.id.startsWith('doc_'));
        // B54: 「몇 시까지 주문해야 오늘 와요?」는 운영시간 규칙이 잡고 규칙 이름을 붙인 재검색이 영업시간 대목을 골랐다.
        // 오늘 받을 수 있는지 묻는 말이고 당일 주문·배달이 적힌 대목이 하나면 그 대목이 먼저다.
        const sameDay = docs.length ? sameDayDoc(text, docs) : null;
        if (sameDay) {
          updateSession(sessionId, { pendingSuggestions: undefined });
          return kbReply(sameDay, text, [{ keyword: '당일', kind: 'keyword' }], 2);
        }
        /**
         * 질문만으로 문서가 안 걸리면 **그 규칙이 무엇에 관한 것인지**(이름)를 붙여 한 번 더 찾는다 (B3).
         * 「평일 몇 시까지 해요?」는 운영시간 규칙이 잡지만 문서의 「운영 시간」 대목과 겹치는 낱말이
         * 없어, 올린 문서(평일 밤 10시) 대신 고원 기본 안내(평일 09:00~18:00)가 나갔다.
         */
        const plainHit = docs.length ? matchKnowledge(text, 2, docs) : null;
        // 다시 봄(12-30, B52): 「바베큐 가격」은 손님 말만으로는 「바비큐」 대목이 안 걸리고, 규칙 이름(요금)을 붙인 재검색이
        // 「객실 요금: 120,000원」을 골라 틀린 값을 냈다. 손님이 다른 말로 부른 가격 대목 제목이 하나 있으면 그 재검색보다 먼저다.
        const calledPrice = !plainHit && r.intent === 'pricing' && docs.length ? priceByTitle(text, docs) : null;
        if (calledPrice) {
          updateSession(sessionId, { pendingSuggestions: undefined });
          return kbReply(calledPrice, text, [{ keyword: calledPrice.question.replace(/에 대해 알려주세요$/, ''), kind: 'keyword' }], 2);
        }
        const foundRaw = docs.length ? plainHit ?? matchKnowledge(`${text} ${r.label}`, 2, docs) : null;
        // B45: 규칙이 잡은 말도 B44 와 같다 — 「초등학생 수강료 얼마예요?」가 「수강」 하나로 환불 대목(「수강 시작 전 전액」)에 답했다.
        const found = foundRaw && soleWordMissesCore(text, foundRaw, docs) ? null : foundRaw;        // B35 다시 봄: 가격을 물었는데 고른 대목이 다른 것의 요금(「배달 요금」)이면 그 값으로 답하지 않는다.
        const docHit = found && r.intent === 'pricing' && isOtherPrice(found.entry, text) ? null : found;
        if (docHit) {
          updateSession(sessionId, { pendingSuggestions: undefined });
          // B56: 고른 대목이 손님 말의 핵심 낱말(「원데이」)을 빠뜨렸고 그것까지 담은 대목이 하나면 그 대목이다.
          const fuller = fullerDocEntry(text, docHit.entry, docs);
          if (fuller) return kbReply(fuller, text, [{ keyword: fuller.question.replace(/에 대해 알려주세요$/, ''), kind: 'keyword' }], 2);
          // B52: 손님이 부른 제목(「한 명 추가」 → 「인원 추가」)이 고른 대목이면, 주제 낱말(「요금」)이 제목에 든 다른 대목(「객실 요금」)으로 바꾸지 않는다.
          const calledByTitle = r.intent === 'pricing' && priceByTitle(text, docs)?.id === docHit.entry.id;
          const better = calledByTitle ? null : topicOverride(r.intent, text, docHit, docs);
          if (better) return kbReply(better.entry, text, [{ keyword: better.term, kind: 'keyword' }], 2);
          return kbReply(docHit.entry, text, docHit.matched, docHit.score);
        }
        // B27: 그래도 못 찾으면 규칙의 주제 낱말(영업시간, 주소, 주차)이 제목·검색어에 든 대목으로 답한다.
        const topic = docs.length ? docByTopic(r.intent, text, docs) : null;
        if (topic) {
          updateSession(sessionId, { pendingSuggestions: undefined });
          return kbReply(topic.entry, text, [{ keyword: topic.term, kind: 'keyword' }], 2);
        }
        // B31: 올린 두 대목이 같은 낱말 하나로 똑같이 걸렸으면 기본 안내로 덮지 않고 그 대목들을 후보로 보인다.
        if (docs.length && isSoleKeywordTie(text, docs)) {
          docTie = true;
          break;
        }
        // B41: 미용실 안내(「펌: 70,000원부터」)를 올려도 「파마 가격 알려주세요」에 고원 요금 안내(「월 인입량… 견적」)가 나갔다.
        // 올린 문서에 값이 적힌 대목이 있으면 가격 물음을 고원 요금 안내로 답하지 않고, 문서에서만 찾고 후보도 문서에서만 고른다.
        if (r.intent === 'pricing' && docs.some((e) => PRICE_IN_RE.test(e.answer))) {
          // B60: 「중학생 한 달에 얼마예요?」는 안내의 「중등」과 같은 뜻 말(중학생) 하나로만 걸려 문턱(2점)에 못 미쳤다. 값을 묻는 말이고
          // 값이 적힌 대목에 같은 뜻 말이 걸렸으면(1.6점) 그 대목으로 답한다. 핵심 낱말이 문서에 없거나 다른 것의 값이면 그대로 못 찾음이다.
          const soft = matchKnowledge(text, 1.6, docs.filter((e) => PRICE_IN_RE.test(e.answer)));
          if (soft && !soleWordMissesCore(text, soft, docs) && !isOtherPrice(soft.entry, text)) {
            updateSession(sessionId, { pendingSuggestions: undefined });
            return kbReply(soft.entry, text, soft.matched, soft.score);
          }
          const priced = priceByTitle(text, docs);
          if (priced) {
            updateSession(sessionId, { pendingSuggestions: undefined });
            return kbReply(priced, text, [{ keyword: priced.question.replace(/에 대해 알려주세요$/, ''), kind: 'keyword' }], 2);
          }
          docOnly = true;
          break;
        }
        // B52(12-29 밤): 펜션 안내(「입실 15시, 퇴실 11시」)를 올려도 「체크인 몇 시예요?」에 고원 상담 운영시간(평일 09:00~18:00)이
        // 나갔다 — 손님 가게의 시각처럼 읽히는 틀린 값이다. 올린 문서가 있으면 시각 물음을 고원 상담시간으로 답하지 않고
        // 문서 후보나 「못 찾음」으로 간다(지어내지 않음). 문서가 없으면 종전대로 고원 상담시간이다.
        if (r.intent === 'hours' && docs.length) {
          docOnly = true;
          break;
        }
      }
      const baseReply = tenant?.preset.ruleReplies?.[r.intent] || ov?.reply || r.reply;
      if (r.escalate === true) return escalateWith(baseReply, r.intent, POLICY_INTENTS.has(r.intent) ? 'policy' : 'customer_request');

      // 이 인텐트에 접수 폼이 연결돼 있으면 안내에 이어 첫 항목을 물어본다(안내 → 접수로 이어지게).
      const form = slotFormsEnabled() ? formForIntent(r.intent) : null;
      if (form) {
        const started = startForm(form);
        updateSession(sessionId, { form: started.state, pendingSuggestions: undefined });
        return {
          reply: `${baseReply}\n\n${promptFor(form, started.slot)}`,
          intent: `form:${form.id}:start`,
          escalate: false,
          source: 'context',
          confidence: SOURCE_CONFIDENCE.context,
          form: progressOf(form, started.slot),
        };
      }

      // B29: 받겠다고 말한 내장 안내 그대로 나갈 때만 다음 답을 기다린다(운영자·고객사가 바꾼 문구는 그 약속을 하지 않을 수 있다).
      const awaitsDetail = DETAIL_INTENTS.has(r.intent) && baseReply === r.reply;
      updateSession(sessionId, {
        pendingSuggestions: undefined,
        awaitingDetail: awaitsDetail ? { intent: r.intent, label: r.label } : undefined,
      });
      return { reply: baseReply, intent: r.intent, escalate: false, source: 'rule', confidence: SOURCE_CONFIDENCE.rule };
    }
  }

  // 1-b) 커스텀 시나리오 룰(관리 콘솔에서 키워드로 추가한 룰) — 내장 룰 다음, KB 이전.
  //      테넌트 대화에는 적용하지 않는다(콘솔 룰은 기본 테넌트 소유).
  const cr = tenant ? null : matchCustomRule(text);
  // B31: 올린 대목 후보를 보여야 하는 질문(docTie)은 콘솔 규칙으로도 덮지 않는다.
  if (cr && !docTie && !docOnly) {
    if (cr.escalate) return escalateWith(cr.reply, cr.intent, 'policy');
    updateSession(sessionId, { pendingSuggestions: undefined });
    return { reply: cr.reply, intent: cr.intent, escalate: false, source: 'rule', confidence: SOURCE_CONFIDENCE.rule };
  }

  // 2) 지식베이스(FAQ) 매칭 — 관리 콘솔 편집분(런타임 스토어) 사용
  const entries = entriesFor(tenant);
  /**
   * 올린 문서(`doc_`)가 있으면 **문서만으로 먼저** 찾는다 (B19). 섞어 찾으면 문서에 결제 대목이 있어도 「카드 되나요」가
   * 고원 기본 자료와 동점이라 후보 목록으로 가고, 「결제 청구 카드」는 기본 자료가 이겼다. 문서가 못 맞히면 종전과 같다.
   * 고객사 대화는 고객사 자료만 보므로 그대로다.
   */
  const docEntries = tenant ? [] : entries.filter((e) => e.id.startsWith('doc_'));
  const docKbRaw = docEntries.length ? matchKnowledge(text, 2, docEntries) : null;
  // B44: 「교정 상담 받을 수 있어요?」가 「상담」 하나로 임플란트 대목에 답했다. 손님이 말한 핵심 낱말이 올린 문서에 없으면
  // 확답하지 않고 아래 후보로 보낸다 — 고원 기본 자료(상담 안내)로도 넓히지 않는다.
  const docKbMiss = !!docKbRaw && soleWordMissesCore(text, docKbRaw, docEntries);
  if (docKbMiss) docOnly = true;
  const docKb = docKbMiss ? null : docKbRaw;
  // B39: 올린 문서가 있는데 찾아가는 길을 물으면 고원 기본 자료로 넓히지 않는다. 위치 대목이 있으면 그 대목으로 답하고,
  // 없으면 아래 「못 찾음」 길로 간다(지어내지 않음).
  const routeAsk = !docKb && docEntries.length > 0 && ROUTE_ASK_RE.test(text);
  if (routeAsk) docOnly = true;
  if (routeAsk) {
    // 주소만 있는 위치 대목으로는 「역에서 몇 분」에 답하지 않는다 — 대목에 길 안내(역, 출구, 도보, 버스)가 있을 때만.
    const topic = docByTopic('location', text, docEntries.filter((e) => ROUTE_IN_RE.test(e.answer)));
    if (topic) {
      updateSession(sessionId, { pendingSuggestions: undefined });
      return kbReply(topic.entry, text, [{ keyword: topic.term, kind: 'keyword' }], 2);
    }
  }
  let kb = docKb ?? (docTie || docOnly ? null : matchKnowledge(text, 2, entries));
  // B47: 네일숍 안내를 올려도 「카드 돼요?」에 고원 자체 결제 안내(「견적과 계약서에서 정해요」)가 나갔다. 올린 문서가 있고
  // 손님이 결제 수단(카드, 현금, 할부, 페이)을 물으면 고원 결제 안내로 답하지 않고 문서 후보나 「못 찾음」으로 간다(지어내지 않음).
  if (kb && kb.entry.id === 'billing' && docEntries.length > 0 && PAY_ASK_RE.test(text)) {
    kb = null;
    docOnly = true;
  }
  if (kb) {
    updateSession(sessionId, { pendingSuggestions: undefined });
    // B56: 규칙에 걸리지 않은 말도 같다 — 고른 올린 대목이 핵심 낱말을 빠뜨렸고 다 담은 대목이 하나면 그 대목.
    const fuller = docEntries.length ? fullerDocEntry(text, kb.entry, docEntries) : null;
    if (fuller) return kbReply(fuller, text, [{ keyword: fuller.question.replace(/에 대해 알려주세요$/, ''), kind: 'keyword' }], 2);
    return kbReply(kb.entry, text, kb.matched, kb.score);
  }

  // B54: 「오늘 받을 수 있어요?」는 안내문의 「당일 주문」과 겹치는 낱말이 없어 못 찾았다(「오늘 ↔ 당일」을 다른 말로 묶으면
  // 「오늘 영업해요?」가 당일 주문 대목에 걸려 묶지 않는다). 받는 날을 묻는 말일 때만 당일 대목으로 답한다.
  const sameDay = docEntries.length ? sameDayDoc(text, docEntries) : null;
  if (sameDay) {
    updateSession(sessionId, { pendingSuggestions: undefined });
    return kbReply(sameDay, text, [{ keyword: '당일', kind: 'keyword' }], 2);
  }

  // B34: 「오늘 영업해요?」, 「지금 문 열었어요?」, 「내일 오픈해요?」는 어느 규칙에도 자료 낱말에도 걸리지 않아
  // 가게 안내를 올려도 「이해하지 못했습니다」로 갔다. 올린 문서에 영업시간 대목이 있을 때만 그 대목으로 답한다
  // (자료가 없으면 그대로 — 기본 운영시간 안내로 넓히지 않는다).
  if (docEntries.length && OPEN_ASK_RE.some((re) => re.test(text))) {
    const topic = docByTopic('hours', text, docEntries);
    if (topic) {
      updateSession(sessionId, { pendingSuggestions: undefined });
      return kbReply(topic.entry, text, [{ keyword: topic.term, kind: 'keyword' }], 2);
    }
  }

  // B36: 「몇 명까지 돼요?」, 「인원 제한 있어요?」, 「10명 가도 돼요?」, 「한 반에 몇 명이에요?」는 안내문의
  // 「단체: 20명까지」, 「정원 6명」과 겹치는 낱말이 없어 「이해하지 못했습니다」로 갔다. 올린 문서에 사람 수가 적힌
  // 대목이 있을 때만 그 대목으로 답한다(제목이 단체·인원·정원인 대목 먼저, 없으면 지어내지 않고 그대로).
  if (docEntries.length && HEADCOUNT_ASK_RE.test(text.replace(GARDEN_ASK_RE, ' '))) {
    const withCount = docEntries.filter((e) => HEADCOUNT_IN_RE.test(e.answer));
    const entry = withCount.find((e) => HEADCOUNT_TITLE_RE.test(e.question)) ?? withCount[0];
    if (entry) {
      updateSession(sessionId, { pendingSuggestions: undefined });
      return kbReply(entry, text, [{ keyword: '인원', kind: 'keyword' }], 2);
    }
  }

  // B61: 「몇 시에 들어갈 수 있어요?」(입실), 「신발도 빨아 주나요」(운동화), 「석 달 끊으면」(3개월)은 안내의 낱말과 같은 뜻 말 하나로만
  // 걸려(1.6점) 문턱(2점)에 못 미쳤다. 같은 뜻 말로 걸린 대목이 **하나뿐**이고 손님 말의 다른 핵심 낱말이 문서에서 빠지지 않을 때만
  // 그 대목으로 답한다. 걸린 대목이 둘 이상이면 그대로 못 찾음(엉뚱한 값을 대는 것보다 낫다).
  if (docEntries.length) {
    const soft = matchKnowledge(text, 1.6, docEntries);
    // 이번에 더한 묶음(`isSoftSynonym`)으로 걸린 것만 다룬다. 학년 낱말과 「요금·가격」 같은 일반 말, 후보를 먼저 묻기로 한 말(B30)은 그대로다.
    if (soft && soft.matched.length > 0 && soft.matched.every((m) => m.kind === 'synonym' && isSoftSynonym(m.keyword)) && !soleWordMissesCore(text, soft, docEntries)) {
      const rival = matchKnowledge(text, 1.6, docEntries.filter((e) => e.id !== soft.entry.id));
      if (!rival) {
        updateSession(sessionId, { pendingSuggestions: undefined });
        return kbReply(soft.entry, text, soft.matched, soft.score);
      }
    }
  }

  // B38: 「몇 층이에요?」는 위치 대목(「성미산로 12, 3층」)과 겹치는 낱말이 없어 못 찾았다. 층이 적힌 대목이 있을 때만
  // 그 대목으로 답한다(제목이 위치·주소·오시는 길인 대목 먼저, 없으면 그대로).
  if (docEntries.length && FLOOR_ASK_RE.test(text)) {
    const withFloor = docEntries.filter((e) => FLOOR_IN_RE.test(e.answer));
    const entry = withFloor.find((e) => FLOOR_TITLE_RE.test(e.question)) ?? withFloor[0];
    if (entry) {
      updateSession(sessionId, { pendingSuggestions: undefined });
      return kbReply(entry, text, [{ keyword: '층', kind: 'keyword' }], 2);
    }
  }

  // B37: 「테라스 있어요?」(검색어 「테라스석」), 「룸 있어요?」(한 글자라 검색어에 없음)처럼 손님 말이 검색어보다 짧으면
  // 못 찾았다. 핵심 낱말이 모두 한 올린 대목의 낱말과 맞을 때만 그 대목으로 답한다(맞는 대목이 여럿이거나 없으면 그대로).
  const short = docEntries.length ? matchDocShortWord(text, docEntries) : null;
  if (short) {
    updateSession(sessionId, { pendingSuggestions: undefined });
    return kbReply(short.entry, text, [{ keyword: short.word, kind: 'keyword' }], 2);
  }

  // 정답 확신은 없지만 근접한 FAQ가 있으면 후보로 제안(확신 매칭보다 낮은 문턱)
  // 다시 봄(12-29): 올린 문서에 후보가 있으면 후보도 문서에서만 — 문서 두 대목이 동점일 때 고원 기본 자료가 후보에 끼던 것.
  const docSuggest = docEntries.length ? searchKnowledge(text, 3, docEntries) : [];
  // B39·B41: 찾아가는 길, 가게 값 물음은 후보도 고원 기본 자료(도입 기간, 요금 안내)에서 고르지 않는다.
  const suggestions: ChatSuggestion[] = (docSuggest.length || docOnly ? docSuggest : searchKnowledge(text, 3, entries)).map((e) => ({ id: e.id, question: e.question }));
  updateSession(sessionId, { pendingSuggestions: suggestions.length ? suggestions : undefined });

  // 결정적 폴백 문구 — LLM이 없거나 실패해도 이 답변이 항상 남는다(빈 화면·무반응 금지).
  // B30 다시 봄: 후보가 하나뿐이면 「번호(1~1)」가 아니라 「1번」으로 적는다.
  const pick = suggestions.length === 1 ? '1번으로' : `번호(1~${suggestions.length})로`;
  const fallbackReply = tenant
    ? tenant.preset.unknownReply +
      (suggestions.length
        ? `\n\n혹시 아래 질문 중 찾으시는 내용이 있나요? ${pick} 답하셔도 돼요.`
        : '')
    : suggestions.length
    ? '정확한 답을 찾지 못했습니다. 아래 질문 중 해당하는 내용이 있으면 ' + pick + ' 답해 주세요. 없으면 "상담사"라고 입력해 주세요.'
    : '질문을 정확히 이해하지 못했습니다. 내용을 조금 더 구체적으로 입력하시거나, 상담사 전환이 필요하면 "상담사"라고 입력해 주세요.';
  const fallbackConfidence = suggestions.length ? SUGGESTED_FALLBACK_CONFIDENCE : SOURCE_CONFIDENCE.fallback;

  // 3) LLM 경로 — 실제 생성은 비동기 진입점(replyToAsync)에서 수행한다.
  //    여기서는 "LLM을 시도할 자리"임을 source로만 표시하고, reply에는 실패 시 그대로 쓸 결정적 폴백을 담는다.
  //    [승인 필요] CHAT_LLM_LIVE=true 전까지 이 분기는 실행되지 않는다.
  if (llmEnabled()) {
    return {
      reply: fallbackReply,
      intent: 'fallback',
      escalate: true,
      source: 'llm',
      confidence: fallbackConfidence,
      ...(suggestions.length ? { suggestions } : {}),
    };
  }

  // 4) 최종 폴백 + 연관질문 제안(번호로도 선택 가능) + 상담원 제안
  return {
    reply: fallbackReply,
    intent: 'fallback',
    escalate: true,
    source: 'fallback',
    confidence: fallbackConfidence,
    ...(suggestions.length ? { suggestions } : {}),
  };
}

/** AI 생성 답변임을 알리는 고지 — 화면·채널 공통으로 답변 끝에 붙인다. */
export const AI_ANSWER_NOTICE = '(AI가 등록된 자료를 근거로 만든 답변입니다. 정확한 확인이 필요하면 "상담사"라고 입력해 주세요.)';

/**
 * LLM 보강 — 근거 자료(KB 후보)가 있을 때만 생성하고, 실패하면 결정적 폴백을 그대로 유지한다.
 * 자료가 없으면 아예 호출하지 않는다(환각 방지). 실패 사유는 llmFailure로 남겨 라우트가 로그에 기록한다.
 */
async function augmentWithLLM(
  text: string,
  sessionId: string,
  base: ChatReply,
  opts: CompleteOptions,
  tenant: TenantContext | null = null,
): Promise<ChatReply> {
  const entries = entriesFor(tenant);
  const docs: GroundingDoc[] = (base.suggestions ?? [])
    .map((s) => entries.find((e) => e.id === s.id))
    .filter((e): e is KBEntry => Boolean(e))
    .map((e) => ({ id: e.id, question: e.question, answer: e.answer }));

  if (!docs.length) return { ...base, source: 'fallback', llmFailure: 'not_configured' };

  // 직전 대화 문맥(현재 질문 턴은 이미 버퍼에 들어가 있으므로 제외)
  const turns = (getSession(sessionId).turns ?? []).slice(0, -1).slice(-6);
  const history: LLMMessage[] = turns
    .filter((t) => Boolean(t.text))
    .map((t) => ({ role: t.speaker === 'customer' ? ('user' as const) : ('assistant' as const), content: t.text }));

  const res = await generateGroundedAnswer({ question: text, docs, history }, opts);
  if ('failed' in res) return { ...base, source: 'fallback', llmFailure: res.failed };

  return {
    ...base,
    reply: `${res.text}\n\n${AI_ANSWER_NOTICE}`,
    intent: 'llm',
    source: 'llm',
    escalate: false,
    confidence: 0.55,
  };
}


/**
 * 대화 1턴 처리 — 문맥 버퍼 적재 → 응답 계산 → 신뢰도 임계 기반 상담원 자동 전환 판정.
 *
 * 자동 전환은 "답을 못 찾은 상태로 고객을 계속 붙잡아 두지 않는다"는 §9.3 취지를 챗봇에 적용한 것이다.
 * 임계·연속 횟수는 정책 상수(CONFIDENCE_THRESHOLD·LOW_CONFIDENCE_STREAK_LIMIT)이며 측정 지표가 아니다.
 */
/**
 * B63: 「스탠드는요?」, 「제주도는요?」처럼 바로 앞 질문의 묻는 값(얼마, 언제, 며칠, 어디)을 이어받는 말.
 * 바로 앞 손님 말이 값을 묻는 말일 때만 「스탠드 얼마예요」로 바꿔 돌려주고, 아니면 null. 앞의 앞 질문은 보지 않는다(다른 주제로 넘어간 뒤에는 이어받지 않음).
 */
const FOLLOW_UP_RE = /^(\S{1,12}?)\s?(?:은|는)\s?요\s*[?？]?$/;
const FOLLOW_ASKS: [RegExp, string][] = [
  [/얼마/, '얼마예요'],
  [/며칠|몇\s?일/, '며칠 걸려요'],
  [/언제/, '언제예요'],
  [/어디/, '어디예요'],
];
/** 이어 묻는 말(「제주도는요?」)이 가리키는 올린 대목 — 앞 질문이 답한 대목에 그 말이 적혀 있으면 그 대목, 아니면 그 말이 적힌 대목이 하나뿐일 때만. */
function followUpEntry(text: string, sessionId: string, tenant: TenantContext | null): { entry: KBEntry; word: string } | null {
  const m = FOLLOW_UP_RE.exec(text.trim());
  if (!m || tenant) return null;
  const turns = (getSession(sessionId).turns ?? []).filter((t) => t.speaker === 'customer');
  const prev = turns.length >= 2 ? turns[turns.length - 2].text : '';
  if (!FOLLOW_ASKS.some(([re]) => re.test(prev))) return null;
  const word = compact(m[1].replace(/(?:도|은|는|이|가|을|를)$/, ''));
  if (word.length < 2) return null;
  const docs = entriesFor(null).filter((e) => e.id.startsWith('doc_'));
  const has = docs.filter((e) => compact(e.answer).includes(word));
  if (!has.length) return null;
  const before = matchKnowledge(prev, 2, docs);
  const same = before ? has.find((e) => e.id === before.entry.id) : undefined;
  const entry = same ?? (has.length === 1 ? has[0] : null);
  return entry ? { entry, word } : null;
}

export function replyTo(message: string, sessionId = 'anon', tenantId?: string | null): ChatReply {
  const text = (message || '').trim();
  if (text) appendTurn(sessionId, { at: new Date().toISOString(), speaker: 'customer', text });
  const tenant = tenantContext(tenantId);
  rememberTenant(sessionId, tenant);
  // 이어 묻기는 올린 문서의 대목에 그 말이 적혀 있을 때만 쓴다(문서에 없으면 지금처럼 모른다고 함).
  const follow = followUpEntry(text, sessionId, tenant);
  const computed = follow ? kbReply(follow.entry, text, [{ keyword: follow.word, kind: 'keyword' }], 2) : computeReply(message, sessionId, tenant);
  return finalize(text, sessionId, computed, tenant);
}

let previewSeq = 0;

/**
 * 배포 전 확인용 답변 계산 — 대화 기록, 월간 집계, 상담원 접수, 카카오·CTA 부착 없이 **자료와 규칙만으로** 답을 만든다.
 * 질문마다 새 세션을 쓰므로 앞 질문의 문맥이 섞이지 않는다. LLM 은 부르지 않는다.
 */
export function previewReply(message: string, tenantId?: string | null): ChatReply {
  const sessionId = `tc-preview-${Date.now().toString(36)}-${++previewSeq}`;
  const tenant = tenantContext(tenantId);
  rememberTenant(sessionId, tenant);
  const computed = computeReply(message, sessionId, tenant);
  const result = tenant ? computed : applyAnswerStyle(message, computed);
  const { ticketId: _ticket, ...rest } = result;
  return rest;
}

/**
 * 비동기 진입점 — 룰·KB로 답이 나오지 않고 LLM 게이트가 켜져 있을 때만 생성 모델을 호출한다.
 * LLM이 꺼져 있거나 실패하면 replyTo와 완전히 동일한 결정적 답변을 돌려준다(라우트는 항상 이 함수를 쓴다).
 */
export async function replyToAsync(
  message: string,
  sessionId = 'anon',
  opts: CompleteOptions & { tenantId?: string | null } = {},
): Promise<ChatReply> {
  const text = (message || '').trim();
  if (text) appendTurn(sessionId, { at: new Date().toISOString(), speaker: 'customer', text });

  const tenant = tenantContext(opts.tenantId);
  rememberTenant(sessionId, tenant);
  let result = computeReply(message, sessionId, tenant);
  if (result.source === 'llm') result = await augmentWithLLM(text, sessionId, result, opts, tenant);
  return finalize(text, sessionId, result, tenant);
}

/** CTA를 본문 끝에 붙이는 응답 경로 — 안내성 답변에만 붙인다(접수 진행 중 턴에는 붙이지 않는다). */
const CTA_SOURCES = new Set<ReplySource>(['kb', 'rule', 'llm', 'fallback']);

/**
 * 테넌트 CTA 부착 — 위젯은 cta 객체로 버튼을, 버튼이 없는 채널(카카오 등)은 본문 끝 문구를 쓴다.
 * 접수가 일어난 턴(ticketId)에는 문구를 덧붙이지 않는다(접수 안내가 우선).
 */
function withTenantCTA(result: ChatReply, tenant: TenantContext | null): ChatReply {
  if (!tenant || result.source === 'empty') return result;
  const cta = resolveCTA(tenant.preset, process.env);
  const inline = CTA_SOURCES.has(result.source) && !result.ticketId;
  return { ...result, cta, ...(inline ? { reply: `${result.reply}\n\n${cta.hint}` } : {}) };
}

/** 공통 마무리 — 신뢰도 기반 자동 전환 판정 후 봇 턴을 문맥 버퍼에 적재한다. */
function finalize(text: string, sessionId: string, result: ChatReply, tenant: TenantContext | null = null): ChatReply {
  const escalated = maybeAutoEscalate(text, sessionId, tenant ? result : applyAnswerStyle(text, result));
  const kakao = shouldOfferKakao(escalated) ? resolveKakaoChannel(tenantOf(sessionId)) : null;
  const auto = withTenantCTA(kakao ? { ...escalated, kakao } : escalated, tenant);
  if (auto.source !== 'empty') {
    appendTurn(sessionId, { at: new Date().toISOString(), speaker: 'bot', text: auto.reply, intent: auto.intent });
  }
  return auto;
}

/** 신뢰도가 임계 미만인 응답이 연속되면 상담원 접수로 전환한다. 이미 접수 흐름이면 건드리지 않는다. */
function maybeAutoEscalate(text: string, sessionId: string, result: ChatReply): ChatReply {
  // escalate=true 는 "상담원 연결을 제안했다"는 뜻이지 접수가 끝났다는 뜻이 아니다.
  // 실제 접수(ticketId)가 생긴 턴만 판정에서 제외한다.
  if (result.source === 'empty' || result.ticketId) {
    if (result.source !== 'empty') updateSession(sessionId, { lowConfidenceStreak: 0 });
    return result;
  }

  const ctx = getSession(sessionId);
  if (result.confidence >= CONFIDENCE_THRESHOLD) {
    if (ctx.lowConfidenceStreak) updateSession(sessionId, { lowConfidenceStreak: 0 });
    return result;
  }

  const streak = (ctx.lowConfidenceStreak ?? 0) + 1;
  if (streak < LOW_CONFIDENCE_STREAK_LIMIT) {
    updateSession(sessionId, { lowConfidenceStreak: streak });
    return result;
  }

  // 임계 미만이 연속으로 한도에 도달 — 접수하고 연락처를 요청한다.
  const { ticket, created } = createTicket({
    sessionId,
    tenant: tenantOf(sessionId),
    reason: 'low_confidence',
    message: text,
    summary: summaryFor(sessionId, 'low_confidence'),
  });
  updateSession(sessionId, {
    // 접수에 회신할 곳이 이미 있으면 다시 묻지 않는다 (DS 37-1 — escalateWith 와 같은 규칙).
    awaitingContact: !ticket.contact,
    ticketId: ticket.id,
    handoffReason: 'low_confidence',
    lowConfidenceStreak: 0,
  });
  const q = queuePosition(ticket.id);
  const wait = (q ? ` 현재 접수 순번은 ${q.position}번입니다.` : '') + afterHoursLine(tenantOf(sessionId));
  const lead = created
    // 앞서 알려 준 번호가 있었다면 바뀐 사실을 함께 적는다 (DS 50-2 — escalateWith 와 같은 규칙).
    ? `정확한 답변을 계속 제공하지 못해 상담사 전환으로 접수했습니다. 접수번호는 ${ticket.id}입니다.${renumberedLine(ctx.ticketId, ticket.id, created)}${wait}`
    : `기존 접수(${ticket.id})로 상담사가 이어서 확인합니다.${wait}`;
  return {
    ...result,
    reply:
      `${result.reply}\n\n${lead} 지금까지의 대화는 상담사에게 함께 전달됩니다.` +
      contactTail(ticket, ' 연락받을 전화번호나 이메일을 입력하면 순서대로 연락합니다. 입력하지 않으려면 "건너뛰기"를 입력하세요.'),
    escalate: true,
    ticketId: ticket.id,
    handoffReason: 'low_confidence',
    ...(q ? { queue: q } : {}),
  };
}
