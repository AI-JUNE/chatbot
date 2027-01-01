// 약관·방침 공용 레이아웃 — 랜딩과 같은 상단바·카드 규격·푸터(DS 4-4). 정적 컴포넌트(상태·저장 없음).
// 색은 globals.css 토큰만 쓴다(하드코딩 hex 0건 — tests/unit.test.mjs 가 고정). 이모지 아이콘은 쓰지 않는다.
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import BrandMark from '@/components/BrandMark';
import PublicFooter from '@/components/PublicFooter';

/** 본문의 `<h2>` 를 순서대로 찾아 id 를 붙이고 목차 항목을 만든다(페이지 쪽은 제목만 쓰면 된다). */
function indexSections(children: ReactNode): { nodes: ReactNode; toc: { id: string; label: string }[] } {
  const toc: { id: string; label: string }[] = [];
  const nodes = Children.map(children, (child) => {
    if (!isValidElement(child) || child.type !== 'h2') return child;
    const el = child as ReactElement<{ id?: string; children?: ReactNode }>;
    const label = typeof el.props.children === 'string' ? el.props.children : '';
    if (!label) return child;
    const id = el.props.id ?? `sec-${toc.length + 1}`;
    toc.push({ id, label });
    return cloneElement(el, { id });
  });
  return { nodes, toc };
}

const AlertIcon = () => (
  <svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0, marginTop: 2 }}>
    <path d="M8 2.6 1.9 13.2h12.2zM8 6.6v3.2M8 11.6v.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export default function LegalLayout({
  title,
  updated,
  draft = false,
  meta,
  children,
}: {
  title: string;
  updated: string;
  draft?: boolean;
  /** 서비스·운영주체 등 상단 표기(선택). */
  meta?: string;
  children: ReactNode;
}) {
  const { nodes, toc } = indexSections(children);
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* 목차 링크가 여러 개라 키보드 사용자는 본문까지 Tab 을 여러 번 눌러야 한다. */}
      <a href="#main" className="skip-link">본문 바로가기</a>

      {/* 상단바 — 랜딩과 같은 규격 */}
      <header className="lg-top">
        <div className="lg-wrap lg-topin">
          <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 15, letterSpacing: '-.02em' }}>
            <BrandMark size={28} />
            GOWON Chat
          </Link>
          {/* 랜딩 상단바 CTA 와 같은 .lp-btn 규격(48px) — 두 공개 화면의 상단바가 갈라지지 않게 한 곳에서 본다. */}
          <Link href="/" className="lp-btn">홈으로</Link>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="lg-wrap lg-main">
        {/* 목차의 이름은 **보이는 제목 하나**를 가리킨다 — `aria-label="목차"` 를 따로 적으면
          * 들어갈 때 이름으로 한 번, 읽어 내려가며 제목으로 한 번, 같은 말을 두 번 듣는다. */}
        {toc.length > 0 && (
          <nav aria-labelledby="lg-toc-title" className="lg-toc">
            <div className="lg-toc-title" id="lg-toc-title">목차</div>
            <ol className="lg-toc-list">
              {toc.map((s) => (
                <li key={s.id}><a href={`#${s.id}`}>{s.label}</a></li>
              ))}
            </ol>
          </nav>
        )}

        <article aria-labelledby="legal-title" className="lg-card">
          <span className="lg-eyebrow">법적 고지</span>
          <h1 id="legal-title" className="lg-title">{title}</h1>
          <div className="lg-meta" role="list">
            <span role="listitem" className="lg-pill">시행(예정)일 {updated}</span>
            {meta && <span role="listitem" className="lg-pill">{meta}</span>}
            {draft && <span role="listitem" className="lg-pill" data-tone="warn">초안 — 법률 검토 전</span>}
          </div>
          {draft && (
            <p className="legal-notice">
              <AlertIcon />
              {/* 저장소 안의 개발 표기(「[승인 필요]」)를 공개 페이지에 그대로 싣지 않는다 — 뜻은 문장으로(DS 5-7). */}
              <span>
                본 문서는 상용화 준비용 <strong>검토 초안</strong>입니다. 정식 게시 전 법무 검토를 거치며,
                본문에 <span className="todo">[미확정]</span>으로 표시된 항목은 실제 운영정책, 사업자등록
                정보에 맞춰 확정한 뒤 게시합니다.
              </span>
            </p>
          )}
          <div className="legal-body">{nodes}</div>
        </article>
      </main>

      {/* 랜딩과 **같은 한 벌**이다 — 규격만 같은 것이 아니라 마크업까지 한 곳에서 온다
        * (종전에는 양쪽이 각자 들고 있어 한쪽을 고치면 두 공개 화면의 푸터가 갈라졌다). */}
      <PublicFooter />
    </div>
  );
}
