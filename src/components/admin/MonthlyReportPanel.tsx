'use client';
// 관리 콘솔 「월간 보고서」 탭. 수는 서버(`/api/admin/report`)가 세고, 이 화면은 그리기와 인쇄만 한다.
import { useEffect, useRef, useState } from 'react';
import { kstMinute, kstMonth } from '@/lib/kst';
import { tenantLabel } from '@/lib/tenants';
import type { MonthlyReport } from '@/lib/opsReport';

const card = { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--r)', marginBottom: 16 } as const;
const h2 = { fontSize: 15, fontWeight: 800, letterSpacing: '-.01em' } as const;
const btn = { background: 'var(--brand)', color: '#fff', borderRadius: 'var(--r-sm)', padding: '8px 12px', fontSize: 14 } as const;
const btnGhost = { background: 'var(--brand-50)', color: 'var(--brand-600)', borderRadius: 'var(--r-sm)', padding: '8px 12px', fontSize: 14 } as const;
const num = { textAlign: 'right', fontVariantNumeric: 'tabular-nums' } as const;
const empty = { padding: '20px 16px', fontSize: 13, color: 'var(--mut)' } as const;

const count = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

function Kpi({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="ac-kpicard">
      <div className="ac-kpilabel">{label}</div>
      <div className="ac-kpivalue">{value}</div>
      <div className="ac-kpinote">{note}</div>
    </div>
  );
}

function Table({ title, head, rows, none }: { title: string; head: string[]; rows: (string | number)[][]; none: string }) {
  return (
    <section style={card} aria-label={title}>
      <div className="ac-toolbar"><h2 style={h2}>{title}</h2></div>
      {rows.length === 0 ? <p style={empty}>{none}</p> : (
        <div className="ac-scrollx" style={{ overflowX: 'auto' }}>
          <table className="ac-table">
            <caption className="ac-srhide">{title}</caption>
            <thead>
              <tr>{head.map((h, i) => <th key={h} scope="col" style={i > 0 && typeof rows[0][i] === 'number' ? num : undefined}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>{r.map((v, i) => <td key={i} style={typeof v === 'number' ? num : undefined}>{typeof v === 'number' ? count(v) : v}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function MonthlyReportPanel({ get, download, downloading }: {
  /** 관리 토큰을 붙인 GET. 401 처리는 부르는 쪽이 한다(그때는 null). */
  get: (url: string) => Promise<Response | null>;
  download: (url: string, fallbackName: string) => void;
  downloading: boolean;
}) {
  const [month, setMonth] = useState(() => kstMonth());
  const [tenant, setTenant] = useState('all');
  const [tenantIds, setTenantIds] = useState<string[]>([]);
  const [report, setReport] = useState<MonthlyReport | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const getRef = useRef(get);
  getRef.current = get;

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await getRef.current('/api/admin/tenants');
        if (!res || !res.ok) return;
        const d = await res.json();
        if (live && Array.isArray(d?.ids)) setTenantIds(d.ids.filter((v: unknown) => typeof v === 'string'));
      } catch { /* 고객사 목록이 없어도 전체 보고서는 쓸 수 있다 */ }
    })();
    return () => { live = false; };
  }, []);

  useEffect(() => {
    // 늦게 온 앞 조건의 응답이 지금 조건의 보고서를 덮지 않는다.
    let live = true;
    setBusy(true);
    setError('');
    setReport(null);
    (async () => {
      try {
        const qs = new URLSearchParams({ month, tenant });
        const res = await getRef.current(`/api/admin/report?${qs.toString()}`);
        if (!res || !live) return;
        const d = await res.json().catch(() => null);
        if (!live) return;
        if (!res.ok || !d?.report) {
          setError(typeof d?.message === 'string' ? d.message : '보고서를 불러오지 못했습니다.');
          return;
        }
        setReport(d.report as MonthlyReport);
      } catch {
        if (live) setError('보고서를 불러오지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');
      } finally {
        if (live) setBusy(false);
      }
    })();
    return () => { live = false; };
  }, [month, tenant, tick]);

  const tenantName = tenant === 'all' ? '전체' : tenantLabel(tenant || null);
  const r = report;
  const monthLabel = /^\d{4}-\d{2}$/.test(month) ? `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월` : month;

  return (
    <>
      <section style={card} aria-labelledby="report-h">
        <div className="ac-toolbar">
          <h2 id="report-h" style={{ ...h2, marginRight: 4 }}>{monthLabel} 운영 보고서 ({tenantName})</h2>
          <label htmlFor="r-month" className="ac-srhide">보고서 월</label>
          <input id="r-month" type="month" className="ac-select ac-noprint" max={kstMonth()} value={month} onChange={(e) => { if (e.target.value) setMonth(e.target.value); }} />
          <label htmlFor="r-tenant" className="ac-srhide">고객사</label>
          <select id="r-tenant" className="ac-select ac-noprint" value={tenant} onChange={(e) => setTenant(e.target.value)}>
            <option value="all">전체</option>
            <option value="">{tenantLabel(null)}</option>
            {tenantIds.map((id) => <option key={id} value={id}>{tenantLabel(id)}</option>)}
          </select>
          <span role="status" aria-live="polite" style={{ fontSize: 13, color: 'var(--mut)', marginLeft: 'auto' }}>{busy ? '불러오는 중…' : ''}</span>
          <button type="button" className="ac-noprint" style={{ ...btnGhost, opacity: r ? 1 : 0.5 }} disabled={!r} onClick={() => window.print()}>인쇄</button>
          <button
            type="button"
            className="ac-noprint"
            style={{ ...btn, opacity: !r || downloading ? 0.5 : 1 }}
            disabled={!r || downloading}
            onClick={() => download(`/api/admin/report?${new URLSearchParams({ month, tenant, format: 'csv' }).toString()}`, `chatbot-report-${month}.csv`)}
          >
            {downloading ? '다운로드 중…' : 'CSV 다운로드'}
          </button>
        </div>
      </section>

      {error && (
        <div role="alert" style={{ ...card, borderColor: 'var(--danger-200)', background: 'var(--danger-50)', padding: '12px 16px', fontSize: 13, color: 'var(--danger)', fontWeight: 600 }}>
          {error}
          <button type="button" className="ac-linkbtn" style={{ marginLeft: 8 }} onClick={() => setTick((v) => v + 1)}>다시 시도</button>
        </div>
      )}

      {r && (
        <>
          <div className="ac-kpi" style={{ marginBottom: 16 }}>
            <Kpi label="문의 수" value={`${count(r.turns)}건`} note="고객이 챗봇에 보낸 메시지" />
            <Kpi label="자료로 답한 비율" value={r.answeredRate === null ? '해당 없음' : `${Math.round(r.answeredRate * 1000) / 10}%`} note={r.turns ? `${count(r.answered)}건 / ${count(r.turns)}건` : '문의가 없습니다'} />
            <Kpi label="답하지 못한 문의" value={`${count(r.unanswered)}건`} note="기본 안내로 끝난 문의" />
            <Kpi label="상담사 전환 접수" value={`${count(r.tickets)}건`} note="새로 만들어진 접수" />
          </div>
          <Table title="답하지 못한 질문과 FAQ 제안" head={['질문', '횟수', '마지막으로 받은 시각', '제안']}
            rows={r.questions.map((q) => [q.question, q.count, kstMinute(q.lastAt), q.count >= 2 ? 'FAQ 추가 권장' : '내용 확인 후 결정'])}
            none="이 달에 답하지 못한 질문 중 보관 중인 문장이 없습니다." />
          {r.questionGroups > r.questions.length && (
            <p style={{ fontSize: 13, color: 'var(--mut)', margin: '-8px 0 16px' }}>질문 {count(r.questionGroups)}종 중 자주 온 {count(r.questions.length)}종을 표시했습니다.</p>
          )}
          <Table title="상담사 전환 사유" head={['사유', '건수']} rows={r.byReason.map((x) => [x.label, x.count])} none="이 달에 새로 만들어진 상담사 전환 접수가 없습니다." />
          <Table title="답변 근거" head={['근거', '건수']} rows={r.bySource.map((x) => [x.label, x.count])} none="이 달에 집계된 문의가 없습니다." />
          <Table title="날짜별" head={['날짜', '문의 수', '상담사 전환 접수']} rows={r.daily.map((d) => [d.date, d.turns, d.tickets])} none="이 달에 집계된 날이 없습니다." />
          <section style={{ ...card, padding: '12px 16px' }} aria-label="집계 기준">
            <h2 style={{ ...h2, fontSize: 13, marginBottom: 6 }}>집계 기준</h2>
            <ul style={{ fontSize: 13, color: 'var(--sub)', paddingLeft: 16, display: 'grid', gap: 4 }}>
              {r.notes.map((n) => <li key={n}>{n}</li>)}
            </ul>
          </section>
        </>
      )}
    </>
  );
}
