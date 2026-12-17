/** 사용법 한 화면 — 3단계, 실제 화면 캡처, 자주 묻는 질문 5개. 처음 온 사람이 이 한 장으로 첫 답변까지 간다. */
import Link from 'next/link';
import BrandMark from '@/components/BrandMark';
import PublicFooter from '@/components/PublicFooter';
import { CONTACT_MAILTO } from '@/lib/site';

export const metadata = { title: '사용법 | GOWON Chat', alternates: { canonical: '/guide' } };

const STEPS = [
  {
    title: '안내문을 등록합니다',
    img: '/img/landing/screen-kb.webp',
    alt: '관리 화면의 자료 등록 화면',
    how: ['관리 화면에서 「답변 지식」을 엽니다.', '안내문을 붙여 넣거나 웹페이지 주소, PDF, 엑셀을 고릅니다.', '나뉜 문항을 읽어 보고 「등록」을 누릅니다.'],
    done: '다음 질문부터 이 안내문으로 답합니다.',
  },
  {
    title: '열기 전에 시험합니다',
    img: '/img/landing/screen-test.webp',
    alt: '관리 화면의 질문 일괄 시험 화면',
    how: ['「응답 테스트」를 엽니다.', '고객에게 자주 받는 질문을 저장합니다.', '「모두 실행」을 누르고 질문마다 답과 근거를 봅니다.'],
    done: '틀린 답이 있으면 안내문을 고치고 다시 돌립니다.',
  },
  {
    title: '홈페이지에 붙입니다',
    img: '/img/landing/screen-install.webp',
    alt: '관리 화면의 설치 코드 화면',
    how: ['「설치」를 엽니다.', '설치 코드 한 줄을 복사합니다.', '홈페이지의 </body> 바로 앞에 붙이고 저장합니다.'],
    done: '홈페이지 오른쪽 아래에 상담창이 뜹니다.',
  },
] as const;

const FAQ = [
  { q: '안내문이 정리되어 있지 않은데 되나요?', a: '됩니다. 문자로 보내던 답변이나 블로그 글을 그대로 붙여 넣고, 등록 전에 나뉜 문항만 확인하면 됩니다.' },
  { q: '틀린 답이 나오면 어떻게 하나요?', a: '답변 아래 근거를 눌러 어느 안내문을 보고 답했는지 확인하고 그 문항을 고칩니다. 고친 내용은 다음 답변부터 반영됩니다.' },
  { q: '안내문에 없는 질문은요?', a: '답을 지어내지 않고 상담사 연결로 접수합니다. 답하지 못한 질문은 월간 보고서에 모이므로 다음에 등록할 자료를 알 수 있습니다.' },
  { q: '홈페이지를 직접 고칠 줄 몰라요', a: '구축 범위에 설치가 들어 있습니다. 홈페이지 관리 권한만 알려 주시면 저희가 붙입니다.' },
  { q: '막히면 어디로 문의하나요?', a: '아래 「문의 보내기」로 화면 사진과 함께 보내 주세요.' },
] as const;

export default function GuidePage() {
  return (
    <div style={{ minHeight: '100vh' }}>
      <a href="#main" className="skip-link">본문 바로가기</a>
      <header className="lg-top">
        <div className="lg-wrap lg-topin">
          <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 9, fontWeight: 800, fontSize: 16, letterSpacing: '-.02em' }}>
            <BrandMark size={28} />
            GOWON Chat
          </Link>
          <Link href="/" className="lp-btn">홈으로</Link>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <section className="lp-sec lp-guide" data-face="white" aria-labelledby="guide-h">
          <div className="lp-wrap">
            <div className="lp-sech">
              <span className="lp-kicker">사용법</span>
              <h1 id="guide-h">세 단계면 상담창이 답합니다</h1>
              <p>먼저 써 보고 싶다면 등록 없이 <Link href="/#demo">내 안내문으로 해 보기</Link>에서 30초 안에 답을 볼 수 있습니다.</p>
            </div>
            <ol className="lp-guide-steps">
              {STEPS.map((s, i) => (
                <li key={s.title} className="lp-panel lp-guide-step">
                  <div>
                    <span className="lp-guide-n" aria-hidden="true">{i + 1}</span>
                    <h2>{s.title}</h2>
                    <ul>{s.how.map((h) => <li key={h}>{h}</li>)}</ul>
                    <p>{s.done}</p>
                  </div>
                  <img src={s.img} alt={s.alt} width={720} height={480} loading={i ? 'lazy' : 'eager'} decoding="async" />
                </li>
              ))}
            </ol>
          </div>
        </section>
        <section className="lp-sec" aria-labelledby="guide-faq-h">
          <div className="lp-wrap">
            <div className="lp-sech">
              <h2 id="guide-faq-h">자주 묻는 질문</h2>
            </div>
            <div className="lp-faqlist">
              {FAQ.map((f) => (
                <details key={f.q} className="lp-faq lp-panel">
                  <summary>{f.q}</summary>
                  <p className="lp-guide-a">{f.a}</p>
                </details>
              ))}
            </div>
            <p className="lp-guide-contact"><a href={CONTACT_MAILTO} className="lp-btn lp-btn-main">문의 보내기</a></p>
          </div>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
