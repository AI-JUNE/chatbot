import BrandMark from '@/components/BrandMark';
import ChatWidget from '@/components/ChatWidget';
import PublicFooter from '@/components/PublicFooter';
import TryIt from '@/components/TryIt';
import { fallbackStarters } from '@/lib/tenantKB';
import { CONTACT_MAILTO } from '@/lib/site';

/**
 * 랜딩 — AICC Portal 과 같은 디자인 시스템(globals.css 토큰)만 쓴다.
 *
 * 벤치마킹(9/10): 채널톡 알프·Intercom Fin 의 상용 랜딩 구조를 참고했다.
 * - 히어로에서 **바로 체험**시킨다(설명보다 먼저 써 보게 한다)
 * - "무엇을 근거로 답하는가"를 전면에 둔다(근거 표시·모르면 단정하지 않음·상담원 전환)
 * - 채널·도입 절차·운영 콘솔·FAQ 순으로 의사결정에 필요한 정보를 채운다
 *
 * 원칙(§13)
 * - 근거 없는 성과 수치·타사 로고·고객사 후기를 쓰지 않는다. 측정값이 없으면 「측정 중」이라고 쓴다.
 * - 설치 스니펫·관리 콘솔 같은 **운영자용 정보는 랜딩에 노출하지 않는다**(관리 콘솔 「설치」 탭에 있다).
 */
export const metadata = { title: 'GOWON Chat | 등록한 자료를 근거로 답하는 상담 챗봇' };

const NAV = [
  ['#trust', '동작 방식'],
  ['#features', '기능'],
  ['#steps', '도입'],
  ['#price', '요금'],
  ['/guide', '사용법'],
  ['#faq', '자주 묻는 질문'],
] as const;

/** 화면 아이콘 — 16px 뷰박스 선 아이콘. 이모지를 쓰지 않는다(제품 화면과 결을 맞춘다). */
const ICONS = {
  cite: 'M9.5 2.5H5a1.5 1.5 0 0 0-1.5 1.5v8A1.5 1.5 0 0 0 5 13.5h6a1.5 1.5 0 0 0 1.5-1.5V5.5zM9.5 2.5v3h3M6 8.5h4M6 10.8h2.6',
  guard: 'M8 2.2 3.5 3.8v3.4c0 2.7 1.8 4.6 4.5 5.4 2.7-.8 4.5-2.7 4.5-5.4V3.8zM6 7.9l1.4 1.4 2.6-2.8',
  handoff: 'M2 11h5.5M7.5 11 5.8 9.3M7.5 11l-1.7 1.7M11.4 6.6a1.9 1.9 0 1 0 0-3.8 1.9 1.9 0 0 0 0 3.8M8.6 13c0-1.8 1.3-2.8 2.8-2.8s2.8 1 2.8 2.8',
  library: 'M2.5 4h4.2c.5 0 .9.2 1.3.5.4-.3.8-.5 1.3-.5h4.2v8H9.3c-.5 0-.9.2-1.3.5-.4-.3-.8-.5-1.3-.5H2.5zM8 4.5v8',
  checklist: 'M2.5 5h1.8l1 1 2-2.2M9.5 5h4M2.5 11h1.8l1 1 2-2.2M9.5 11h4',
  form: 'M6 2.5h4v1.6H6zM4.5 3.3H3.4v10.2h9.2V3.3h-1.1M5.8 7.5h4.4M5.8 10.3h3',
  swap: 'M2.5 6h9.2L9.4 3.7M13.5 10H4.3l2.3 2.3',
  rating: 'M5.5 13.8V7.2l2.9-4.7a1.6 1.6 0 0 1 1.5 1.6v2.2h3a1.2 1.2 0 0 1 1.2 1.5l-.9 4.2a1.3 1.3 0 0 1-1.3 1.1zM5.5 7.4H2.8v6.4h2.7',
  lock: 'M4.8 7.2V5.4a3.2 3.2 0 0 1 6.4 0v1.8M3.5 7.2h9v6.3h-9z',
  chat: 'M2.5 3.5h11v7.2H7.6l-3.3 2.7v-2.7H2.5z',
  kakao: 'M8 2.8c-3.1 0-5.6 2-5.6 4.4 0 1.6 1.1 3 2.7 3.8l-.7 2.4 2.7-1.5c.3 0 .6.1.9.1 3.1 0 5.6-2 5.6-4.8S11.1 2.8 8 2.8z',
  call: 'M5.2 2.8 7 5.1 5.6 6.5a7.5 7.5 0 0 0 3.9 3.9L11 9l2.2 1.8v1.7a1.3 1.3 0 0 1-1.4 1.3C7.2 13.4 2.6 8.8 2.2 4.2A1.3 1.3 0 0 1 3.5 2.8z',
  spark: 'M8 2.4l1.2 3.1 3.1 1.2-3.1 1.2L8 11l-1.2-3.1L3.7 6.7l3.1-1.2zM12.6 10.2l.5 1.3 1.3.5-1.3.5-.5 1.3-.5-1.3-1.3-.5 1.3-.5z',
  arrow: 'M4.5 4.5 11.5 11.5M11.5 6.6v4.9H6.6',
} as const;

type IconKey = keyof typeof ICONS;

function Icon({ name, size = 16 }: { name: IconKey; size?: number }) {
  return (
    <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
      <path d={ICONS[name]} stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* 브랜드 마크는 `@/components/BrandMark` 한 곳에서 온다 — 종전에는 이 파일과 콘솔이 각자
 * 같은 경로 데이터의 **사본**을 들고 있었다(공용 컴포넌트가 이미 있는데도). 마크를 고치면
 * 고칠 자리가 셋이었고, 테스트는 셋이 같은지 **대조**만 했다(단일 출처가 아니라 사본 대조다). */

const TRUST = [
  {
    icon: 'cite' as IconKey,
    title: '답변 근거 표시',
    body: '답변마다 출처가 된 안내 자료 항목과 원문 문장을 함께 표시합니다. 고객은 답변의 출처를 화면에서 바로 확인합니다.',
  },
  {
    icon: 'guard' as IconKey,
    title: '등록 범위 밖 질문 처리',
    body: '등록된 자료에 근거가 없는 질문에는 추측성 답변 대신 확인이 필요하다고 안내하고 담당자 연결로 전환합니다.',
  },
  {
    icon: 'handoff' as IconKey,
    title: '상담사 이관',
    body: '상담사 연결 요청, 불만, 긴급 문의는 이전 대화 요약과 함께 상담사에게 이관합니다. 고객이 같은 내용을 다시 설명하지 않아도 됩니다.',
  },
] as const;

const SCENES = [
  { src: '/img/landing/screen-kb.webp', alt: '관리 화면에서 안내 자료를 등록하는 화면', title: '자료 등록', body: '안내문을 붙여 넣거나 웹페이지, PDF, 엑셀에서 가져옵니다. 등록하면 다음 답변부터 반영됩니다.' },
  { src: '/img/landing/screen-test.webp', alt: '관리 화면에서 질문 여러 개를 한 번에 시험한 결과 화면', title: '오픈 전 시험', body: '자주 받는 질문을 저장해 두고 한 번에 돌립니다. 맞는 자료로 답했는지 질문마다 표시됩니다.' },
  { src: '/img/landing/screen-report.webp', alt: '관리 화면의 월간 운영 보고서 화면', title: '월간 보고서', body: '문의 수, 자료로 답한 비율, 답하지 못한 질문을 달마다 봅니다. 다음에 보완할 자료가 보입니다.' },
] as const;

const FEATURES = [
  { icon: 'library' as IconKey, title: '지식 등록', body: '기존 FAQ와 안내문을 등록하면 해당 자료를 근거로 응답합니다. 문항별 시나리오를 따로 설계하지 않습니다.' },
  { icon: 'checklist' as IconKey, title: '고정 응답 규칙', body: '영업시간, 환불 기준처럼 답이 정해진 문의는 규칙으로 고정해 동일한 문구로 응답합니다.' },
  { icon: 'form' as IconKey, title: '대화형 접수', body: '예약, 장애 신고처럼 입력 항목이 많은 문의는 진행 단계를 표시하며 항목을 순서대로 받습니다.' },
  { icon: 'swap' as IconKey, title: '이관 접수와 대기 순번', body: '상담사 이관 시 접수번호와 대기 순번을 안내합니다. 산출 근거가 없는 예상 대기시간은 표시하지 않습니다.' },
  { icon: 'rating' as IconKey, title: '응답 평가', body: '고객이 남긴 「도움됐어요」, 「아쉬워요」 평가를 집계해 보완이 필요한 자료를 표시합니다.' },
  { icon: 'lock' as IconKey, title: '개인정보 마스킹', body: '연락처와 대화 내용은 로그와 오류 기록에서 마스킹합니다. 관리 기능은 권한 확인 후에 열립니다.' },
] as const;

/* `tone` 은 콘솔 상태 배지(`.ac-badge[data-tone]`)와 **같은 짝**이다 — 기준 원본 랜딩도
 * 기능 카드의 상태를 `.st.on`(제공 중) · `.st.wait`(승인 후 개통) 두 색으로 가른다.
 * 종전에는 세 상태가 전부 같은 브랜드 틴트 하나여서, **지금 쓸 수 있는 채널과 아직 못 쓰는
 * 채널이 화면에서 구분되지 않았다**. 뜻은 글자가 말하고(색을 못 보는 사람에게도 같다) 색은 거든다. */
const CHANNELS = [
  { icon: 'chat' as IconKey, title: '웹 채팅', body: '홈페이지 오른쪽 아래에 상담창을 표시하며, 모바일에서는 전체 화면으로 열립니다.', state: '운영 중', tone: 'on' },
  { icon: 'kakao' as IconKey, title: '카카오톡 채널', body: '카카오톡 안에서 챗봇이 답하는 기능은 준비 중입니다.', state: '연동 준비 중. 채널 승인 후 사용', tone: 'wait' },
  { icon: 'call' as IconKey, title: '콜봇 연계', body: '전화 문의를 같은 안내 자료로 받는 연계는 준비 중입니다.', state: '준비 중', tone: 'plan' },
] as const;

const STEPS = [
  { n: '1', title: '안내 자료 등록', body: '기존 FAQ와 안내문을 관리 콘솔에 등록합니다. 항목마다 근거 라벨이 자동으로 부여됩니다.' },
  { n: '2', title: '응답 규칙과 이관 기준 설정', body: '고정 응답과 상담사 이관 조건을 설정하고, 응답 테스트로 실제 답변을 사전 검증합니다.' },
  { n: '3', title: '설치 및 오픈', body: '관리 콘솔에서 발급한 설치 코드를 홈페이지에 삽입하면 서비스가 시작됩니다. 별도 개발 작업은 필요하지 않습니다.' },
] as const;

/** 금액 표 공개 여부. 대표 결정(공개 여부) 전까지 숨기고 「상담 후 안내」만 보인다. 켜면 아래 표가 나온다. */
const SHOW_PRICES = false;

/** 요금 — 대표 확정가(2026-12-15). 부가세 별도, 운영비는 최소 6개월이며 첫 달이 구축비에 포함된다. */
const PLANS = [
  { name: '기본', price: '99만 원', unit: '구축 1회', items: ['안내 자료 기반 답변과 근거 표시', '홈페이지 설치', '상담사 연결 요청 접수', '자료를 직접 고치는 관리 화면', '수정 2회'] },
  { name: '표준', price: '190만 원', unit: '구축 1회', items: ['기본 구성 전부', '카카오톡 채널 상담 버튼', '견적 문의 접수 흐름', '수정 3회와 사용 교육'] },
  { name: '운영', price: '15만 원', unit: '월', items: ['바뀐 자료 반영 월 2회', '월간 문의 기록 보고', '평일 주간 장애 확인과 복구', '첫 달은 구축비에 포함', '최소 이용 6개월'] },
] as const;

const FAQ = [
  {
    q: '학습(파인튜닝)이 필요한가요?',
    a: '필요하지 않습니다. 등록한 안내 자료에서 답을 검색해 근거와 함께 제시하는 방식으로, 자료를 수정하면 응답에 바로 반영됩니다.',
  },
  {
    q: '잘못된 답변은 어떻게 확인하나요?',
    a: '답변마다 근거 자료가 표시되어 출처를 바로 확인할 수 있습니다. 고객의 「아쉬워요」 평가는 관리 콘솔에서 보완 대상 자료로 집계됩니다.',
  },
  {
    q: '상담사 연결은 어떻게 되나요?',
    a: '고객이 요청하거나 불만, 긴급 문의로 분류되면 접수번호를 발급하고 대화 요약과 함께 관리 화면의 상담사 전환 요청에 쌓입니다.',
  },
  {
    q: '개인정보는 어떻게 다루나요?',
    a: '연락처는 접수에 필요한 경우에만 수집하며, 로그와 오류 기록에서는 마스킹합니다. 대화 본문의 영구 저장은 고객사 승인 후에만 활성화합니다.',
  },
  {
    q: '카카오톡에서도 쓸 수 있나요?',
    a: '지금은 홈페이지 상담창으로 운영합니다. 카카오톡 채널 응대는 준비 중이며, 운영 중인 채널이 있으면 상담창 안에 채널로 가는 버튼을 둘 수 있습니다.',
  },
  {
    q: '도입 효과는 어떻게 확인하나요?',
    a: '월간 보고서에 문의 수, 자료로 답한 비율, 상담사 연결 건수, 답하지 못한 질문이 나옵니다. 우리가 정한 효과 수치를 약속하지 않고, 고객사의 실제 문의로 판단합니다.',
  },
] as const;

/* 카드·버튼·섹션 띠·제목 블록의 바탕·테두리·그림자·높이·글자 규격은 `globals.css` 한 벌에서 온다
 * (`.lp-sec`·`.lp-wrap`·`.lp-sech`·`.lp-card`·`.lp-panel`·`.lp-btn`). 여기에 인라인으로 적으면
 * 어떤 클래스 규칙으로도 이길 수 없어 손 올림 반응도, 좁은 화면 규칙도, **인쇄 규칙도** 붙지
 * 않는다(DS 13-2·16-2·81-1 이 상단바·푸터·버튼에서 이미 겪은 자리다). 이 파일에는 여백만 남긴다.
 *
 * 섹션은 **띠 + 본문 폭** 두 겹이다(기준 원본 `.sec` > `.wrap`) — `data-face` 가 그 띠의 면을
 * 고르고(hero·white·없음=바탕 면·ink), 흰 면과 바탕 면이 번갈아 와 섹션 경계가 보인다.
 * 섹션마다 `aria-labelledby` 로 **제목을 이름으로 붙인다** — 이름이 없는 section 요소는
 * 스크린리더에서 region 랜드마크가 되지 않아, 랜드마크 목록에 본문이 한 덩어리로만 보인다. */

export default function Home() {
  return (
    <div style={{ minHeight: '100vh' }}>
      {/* 키보드 사용자가 상단바(로고·메뉴 6개·CTA)를 매번 Tab 으로 통과하지 않게 한다. */}
      <a href="#main" className="skip-link">본문 바로가기</a>

      {/* ── 상단바 ── */}
      <header className="lp-top">
        {/* 폭·높이·정렬을 전부 클래스로 옮겼다(`wrap` 인라인을 쓰지 않는다) — 좁은 화면에서는
          * 메뉴가 둘째 줄로 접혀 높이와 세로 여백이 달라지는데, 인라인으로 적은 값은
          * 미디어 쿼리가 이기지 못한다(`padding:'0 22px'` 하나가 세로 여백을 통째로 막는다). */}
        <div className="lp-topin">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9, fontWeight: 800, fontSize: 16, letterSpacing: '-.02em' }}>
            <BrandMark size={28} />
            GOWON Chat
          </span>
          {/* 좁은 화면에서 숨기지 않는다 — 약관 페이지 목차(DS 4-4)와 같은 가로 스크롤 칩으로 접는다.
            * 칩은 전부 링크라 Tab 으로 차례차례 닿으므로 스크롤 영역에 tabindex 를 따로 두지 않는다. */}
          <nav aria-label="주요 섹션" className="lp-nav">
            {NAV.map(([href, label]) => (
              <a key={href} href={href}>{label}</a>
            ))}
          </nav>
          <div className="lp-topcta">
            <a href="/admin" className="lp-btn">로그인</a>
            <a href="#contact" className="lp-btn lp-btn-main">도입 문의</a>
          </div>
        </div>
      </header>

      {/* 본문 랜드마크 — 상단바·푸터·위젯은 밖에 둔다(main 이 페이지 전체를 삼키면
        * 스크린리더의 랜드마크 이동이 아무 데도 데려다주지 못한다). */}
      <main id="main" tabIndex={-1}>
      {/* ── 히어로 ── */}
      <section className="lp-sec" data-face="hero" aria-labelledby="hero-h">
        <div className="lp-hero lp-wrap">
          <div>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 700, color: 'var(--brand-600)', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 999, padding: '7px 14px' }}>
              <Icon name="spark" size={14} /> 인공지능(AI)이 응대합니다
            </span>
            <h1 id="hero-h" style={{ fontSize: 'clamp(32px,5vw,54px)', fontWeight: 800, letterSpacing: '-.035em', lineHeight: 1.14, margin: '18px 0 16px' }}>
              등록한 자료를 <span style={{ color: 'var(--brand)' }}>근거로</span> 답하는<br />상담 챗봇
            </h1>
            <p className="lp-lead">
              쓰던 안내문을 등록하면 홈페이지에서 챗봇이 먼저 답합니다. 답변마다 어느 안내문을 보고 답했는지 함께 보여 주고,
              안내문에 없는 질문은 지어내지 않고 상담사 연결로 접수합니다.
            </p>
            <div className="lp-cta">
              {/* 적힌 대로 체험 절로 간다. 완성된 상담창은 아래 안내 줄의 링크가 연다(DS 12-3). */}
              <a href="#demo" className="lp-btn lp-btn-main lp-btn-lg">
                내 안내문으로 해 보기
              </a>
              <a href="#contact" className="lp-btn lp-btn-lg">
                도입 상담 요청
              </a>
            </div>
            <p className="lp-note">
              설치 코드 한 줄로 쓰던 홈페이지에 붙습니다. <a href="#demo" data-gowon-open className="lp-inline">완성된 상담창 열어 보기</a>
            </p>
          </div>

          {/* 그림이 아니라 실제로 답한다 — 처음 온 사람이 설명 없이 첫 결과를 본다. */}
          <TryIt />
        </div>
      </section>

      {/* ── 동작 방식(신뢰) ──
        * 앵커(`id`)는 **제목 블록**에 붙는다 — 띠에 붙이면 위쪽 여백 96px 이 착지점(78px)에 더해져
        * 제목이 화면 174px 아래로 내려간다. `scroll-margin` 은 쓰지 않는다(DS 10-2·13-2 단일 출처). */}
      <section className="lp-sec" data-face="white" aria-labelledby="trust-h">
        <div className="lp-wrap">
          <div id="trust" className="lp-sech">
            <span className="lp-kicker">동작 방식</span>
            <h2 id="trust-h">자료 기반 응답</h2>
            <p>챗봇은 등록된 자료에서 해당 항목을 검색한 뒤 응답합니다. 근거를 찾지 못한 문의는 임의로 답하지 않고 담당자에게 이관합니다.</p>
          </div>
          <div className="lp-grid">
            {TRUST.map((t) => (
              <div key={t.title} className="lp-card" style={{ padding: '22px 20px' }}>
                <span style={{ display: 'inline-flex', width: 36, height: 36, borderRadius: 11, background: 'var(--brand-50)', color: 'var(--brand-600)', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={t.icon} size={18} />
                </span>
                <h3 style={{ fontSize: 16, fontWeight: 800, margin: '12px 0 8px', letterSpacing: '-.015em' }}>{t.title}</h3>
                <p style={{ fontSize: 13.5, color: 'var(--sub)', lineHeight: 1.7, margin: 0 }}>{t.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── 내 안내문으로 체험 ── */}
      <section className="lp-sec" aria-labelledby="demo-h">
        <div className="lp-wrap">
          <div id="demo" className="lp-panel lp-demo">
            <div className="lp-sech" data-size="sm">
              <span className="lp-kicker">30초 체험</span>
              <h2 id="demo-h">내 안내문으로 해 보기</h2>
              <p>가입 없이, 쓰고 있는 안내문을 붙이고 고객이 물어볼 말을 입력해 보세요. 어느 대목을 보고 답했는지까지 나옵니다.</p>
            </div>
            <TryIt own />
            <p className="lp-note">
              완성된 상담창은 이 페이지 오른쪽 아래에 있습니다.{' '}
              <button type="button" data-gowon-open className="lp-btn">상담창 열기</button>
            </p>
          </div>
        </div>
      </section>

      {/* ── 기능 ── */}
      <section className="lp-sec" data-face="white" aria-labelledby="features-h">
        <div className="lp-wrap">
          <div id="features" className="lp-sech">
            <span className="lp-kicker">기능</span>
            <h2 id="features-h">주요 기능</h2>
          </div>
          <div className="lp-grid">
            {FEATURES.map((f) => (
              <div key={f.title} className="lp-card" style={{ padding: '20px 20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ width: 34, height: 34, borderRadius: 10, background: 'var(--brand-50)', color: 'var(--brand-600)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={f.icon} size={17} />
                  </span>
                  <h3 style={{ fontSize: 15, fontWeight: 800, letterSpacing: '-.015em' }}>{f.title}</h3>
                </div>
                <p style={{ fontSize: 13.5, color: 'var(--sub)', lineHeight: 1.7, margin: '11px 0 0' }}>{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── 관리 화면 ── */}
      <section className="lp-sec" aria-labelledby="scenes-h">
        <div className="lp-wrap">
          <div id="scenes" className="lp-sech">
            <span className="lp-kicker">관리 화면</span>
            <h2 id="scenes-h">등록하고, 시험하고, 결과를 봅니다</h2>
          </div>
          <div className="lp-grid">
            {SCENES.map((s) => (
              <div key={s.title} className="lp-card lp-photo lp-shot">
                <img src={s.src} alt={s.alt} width={720} height={480} loading="lazy" decoding="async" />
                <div>
                  <h3 style={{ fontSize: 16, fontWeight: 800, margin: '0 0 8px', letterSpacing: '-.015em' }}>{s.title}</h3>
                  <p style={{ fontSize: 13.5, color: 'var(--sub)', lineHeight: 1.7, margin: 0 }}>{s.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── 채널 ── */}
      <section className="lp-sec" data-face="white" aria-labelledby="channels-h">
        <div className="lp-wrap">
          <div id="channels" className="lp-sech">
            <span className="lp-kicker">채널</span>
            <h2 id="channels-h">지원 채널</h2>
          </div>
          <div className="lp-grid">
            {CHANNELS.map((c) => (
              <div key={c.title} className="lp-card" style={{ padding: '22px 20px' }}>
                <span style={{ display: 'inline-flex', width: 36, height: 36, borderRadius: 11, background: 'var(--brand-50)', color: 'var(--brand-600)', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={c.icon} size={18} />
                </span>
                <h3 style={{ fontSize: 16, fontWeight: 800, margin: '12px 0 8px' }}>{c.title}</h3>
                <p style={{ fontSize: 13.5, color: 'var(--sub)', lineHeight: 1.7, margin: '0 0 12px' }}>{c.body}</p>
                <span className="lp-st" data-tone={c.tone}>{c.state}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── 도입 단계 ── */}
      <section className="lp-sec" aria-labelledby="steps-h">
        <div className="lp-wrap">
          <div id="steps" className="lp-sech">
            <span className="lp-kicker">도입</span>
            <h2 id="steps-h">도입 절차</h2>
            <p>자료를 받은 날부터 기본 구성은 2주, 표준 구성은 3주 걸립니다. 화면별 쓰는 법은 <a href="/guide">사용법</a>에 있습니다.</p>
          </div>
          <div className="lp-grid">
            {STEPS.map((s) => (
              <div key={s.n} className="lp-card" style={{ padding: '22px 20px' }}>
                <span aria-hidden="true" style={{ display: 'inline-flex', width: 30, height: 30, borderRadius: '50%', background: 'var(--brand)', color: '#fff', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 14 }}>{s.n}</span>
                <h3 style={{ fontSize: 16, fontWeight: 800, margin: '13px 0 8px' }}>{s.title}</h3>
                <p style={{ fontSize: 13.5, color: 'var(--sub)', lineHeight: 1.7, margin: 0 }}>{s.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── 요금 ── */}
      <section className="lp-sec" data-face="white" aria-labelledby="price-h">
        <div className="lp-wrap">
          <div id="price" className="lp-sech">
            <span className="lp-kicker">요금</span>
            <h2 id="price-h">{SHOW_PRICES ? '구축 1회와 월 운영비' : '구성과 요금은 상담 후 안내'}</h2>
            <p>{SHOW_PRICES ? '모든 금액은 부가세 별도입니다. 서버는 고객사 명의로 준비하며 서버 비용은 실비입니다.' : '안내문 분량과 연결할 채널에 따라 구성이 달라집니다. 안내문을 알려 주시면 구성과 요금을 정리해 보내 드립니다.'}</p>
          </div>
          {SHOW_PRICES ? (
            <div className="lp-grid lp-price">
              {PLANS.map((p) => (
                <div key={p.name} className="lp-panel lp-plan">
                  <h3>{p.name}</h3>
                  <p className="lp-plan-price"><small>{p.unit}</small> <b>{p.price}</b></p>
                  <ul>{p.items.map((i) => <li key={i}>{i}</li>)}</ul>
                </div>
              ))}
            </div>
          ) : (
            <p><a className="lp-inline" href="#contact">구성과 요금 문의하기</a></p>
          )}
        </div>
      </section>

      {/* ── FAQ ── */}
      <section className="lp-sec" aria-labelledby="faq-h">
        <div className="lp-wrap">
          <div id="faq" className="lp-sech">
            <span className="lp-kicker">자주 묻는 질문</span>
            <h2 id="faq-h">도입 관련 문의</h2>
          </div>
          <div className="lp-faqlist">
            {FAQ.map((f) => (
              <details key={f.q} className="lp-faq lp-panel">
                <summary>{f.q}</summary>
                <p style={{ fontSize: 13.5, color: 'var(--sub)', lineHeight: 1.75, margin: '10px 0 0' }}>{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ── 최종 CTA — 기준 원본 `.band` 와 같이 화면을 가로지르는 어두운 띠다(둥근 카드가 아니다).
        * 글자색은 CSS 한 벌에서 온다 — 인라인으로 적으면 인쇄 규칙이 흰 글자를 되돌릴 수 없어
        * 종이에서는 이 섹션이 통째로 빈 칸으로 찍힌다. */}
      <section className="lp-sec" data-face="brand" aria-labelledby="contact-h">
        <div className="lp-wrap">
          <div id="contact" className="lp-sech">
            <h2 id="contact-h">도입 문의</h2>
            <p>업종과 자주 받는 문의를 알려 주시면, 그 안내문으로 답하는 시험 주소를 먼저 보여 드립니다.</p>
          </div>
          {/* 주소·제목은 `lib/site` 한 곳에서 온다 — 푸터도 같은 값을 본다(사본이 없으면 갈라지지 않는다). */}
          <a href={CONTACT_MAILTO} className="lp-btn lp-btn-lg lp-btn-ondark">
            도입 문의 보내기
          </a>
        </div>
      </section>
      </main>

      {/* 푸터는 약관·방침과 **같은 한 벌**이다(`PublicFooter`) — 종전에는 두 화면이 각자
        * 마크업을 들고 있어 한쪽을 고치면 갈라졌고, 가운데 한 줄에 링크 두 개뿐이어서
        * 기준 원본 AICC Portal 랜딩의 4단 푸터와 다른 물건이었다. */}
      <PublicFooter />

      {/* 랜딩에서는 런처만 띄운다 — 위젯이 저절로 펼쳐지면 375px에서 제품 소개를 통째로 덮는다(DS 5-1). */}
      {/* 빠른 답장은 지식베이스 상위 질문에서 뽑는다(DS 19-1) — 정적 페이지라 배포 시점 기준, 콘솔에서
          지식을 고치면 다음 배포부터 반영된다(설치 탭 스니펫을 통해 들어오는 /widget 은 매 요청마다 새로 뽑는다). */}
      <ChatWidget defaultOpen={false} fallbackStarters={fallbackStarters()} />
    </div>
  );
}

/** 관리 화면에서 고친 추천 질문이 다시 빌드 없이 반영되게 1분마다 새로 그린다. */
export const revalidate = 60;
