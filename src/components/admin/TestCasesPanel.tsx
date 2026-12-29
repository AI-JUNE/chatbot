'use client';
// 관리 콘솔 「응답 테스트」 아래의 테스트 케이스 일괄 확인. 판정은 서버(`/api/admin/testcases`)가 하고, 이 화면은 편집과 표시만 한다.
import { useEffect, useRef, useState } from 'react';
import { tenantLabel } from '@/lib/tenants';
import { unsavedNote } from '@/components/admin/savedNote';
import { useReportDirty, type DraftGuardProps } from '@/components/admin/draftGuard';

type Status = 'pass' | 'fail' | 'no_basis';
interface Row { question: string; expect: string; tenant: string }
interface Outcome { id: string; question: string; expect: string; status: Status; actual: string; source: string; reply: string }
interface Summary { total: number; pass: number; fail: number; noBasis: number }
interface KbOption { id: string; question: string }

const STATUS_LABEL: Record<Status, string> = { pass: '통과', fail: '실패', no_basis: '근거 없음' };
const STATUS_STYLE: Record<Status, { color: string; background: string }> = {
  pass: { color: 'var(--ok, #166534)', background: 'var(--ok-50, #F0FDF4)' },
  fail: { color: 'var(--danger)', background: 'var(--danger-50)' },
  no_basis: { color: 'var(--warn, #92400E)', background: 'var(--warn-50, #FFFBEB)' },
};

const card = { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--r)', marginBottom: 16 } as const;
const h2 = { fontSize: 16, fontWeight: 800, letterSpacing: '-.01em' } as const;
const btn = { background: 'var(--brand)', color: '#fff', borderRadius: 'var(--r-sm)', padding: '8px 14px', fontSize: 14 } as const;
const btnGhost = { background: 'var(--brand-50)', color: 'var(--brand-600)', borderRadius: 'var(--r-sm)', padding: '8px 14px', fontSize: 14 } as const;
const input = { border: '1px solid var(--line-2)', borderRadius: 10, padding: '7px 10px', fontSize: 13, background: 'var(--surface)', color: 'var(--ink)', fontFamily: 'inherit', minWidth: 0 } as const;

const sameRows = (a: Row[], b: Row[]) => a.length === b.length && a.every((r, i) => r.question === b[i].question && r.expect === b[i].expect && r.tenant === b[i].tenant);

export default function TestCasesPanel({ call, tenantIds, onDirty }: {
  /** 관리 토큰을 붙인 요청. 로그인이 풀렸을 때의 처리는 부르는 쪽이 하고 그때는 null 을 돌려준다. */
  call: (url: string, init?: { method: string; body?: string }) => Promise<Response | null>;
  tenantIds: string[];
} & Pick<DraftGuardProps, 'onDirty'>) {
  const [rows, setRows] = useState<Row[]>([]);
  const [saved, setSaved] = useState<Row[]>([]);
  const [max, setMax] = useState(50);
  const [kb, setKb] = useState<KbOption[]>([]);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'' | 'load' | 'save' | 'run'>('load');
  const callRef = useRef(call);
  callRef.current = call;

  const dirty = !sameRows(rows, saved);
  // B17: 쓰던 질문을 메뉴 이동·창 닫기 때 지킨다(콘솔이 묻는다).
  useReportDirty('testcases', dirty, onDirty);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [res, kbRes] = await Promise.all([callRef.current('/api/admin/testcases'), callRef.current('/api/admin/kb')]);
        if (!live) return;
        if (kbRes?.ok) {
          const d = await kbRes.json().catch(() => null);
          if (live && Array.isArray(d?.entries)) setKb(d.entries.map((e: { id: string; question: string }) => ({ id: String(e.id), question: String(e.question) })));
        }
        if (!res) return;
        const d = await res.json().catch(() => null);
        if (!live) return;
        if (!res.ok || !Array.isArray(d?.cases)) { setError(typeof d?.message === 'string' ? d.message : '테스트 케이스를 불러오지 못했습니다.'); return; }
        const list: Row[] = d.cases.map((c: Row) => ({ question: c.question, expect: c.expect, tenant: c.tenant }));
        setRows(list);
        setSaved(list);
        if (typeof d.max === 'number') setMax(d.max);
      } catch {
        if (live) setError('테스트 케이스를 불러오지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');
      } finally {
        if (live) setBusy('');
      }
    })();
    return () => { live = false; };
  }, []);

  const update = (i: number, patch: Partial<Row>) => { setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x))); setNote(''); };

  const save = async (): Promise<boolean> => {
    setBusy('save'); setError(''); setNote('');
    try {
      const res = await callRef.current('/api/admin/testcases', { method: 'PUT', body: JSON.stringify({ cases: rows }) });
      if (!res) return false;
      const d = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(d?.cases)) { setError(typeof d?.message === 'string' ? d.message : '저장하지 못했습니다.'); return false; }
      const list: Row[] = d.cases.map((c: Row) => ({ question: c.question, expect: c.expect, tenant: c.tenant }));
      setRows(list); setSaved(list); setNote(`${list.length}건을 저장했습니다.`);
      // B17: 서버 보관에 실패했으면 「저장했습니다」만 남기지 않는다.
      const warn = unsavedNote(d.saved);
      if (warn) setError(warn);
      return true;
    } catch {
      setError('저장하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');
      return false;
    } finally {
      setBusy('');
    }
  };

  const run = async () => {
    const justSaved = dirty;
    if (dirty && !(await save())) return;
    // 방금 저장하며 띄운 보관 실패 안내(B17)는 실행하면서 지우지 않는다.
    setBusy('run'); if (!justSaved) setError(''); setNote('');
    try {
      const res = await callRef.current('/api/admin/testcases', { method: 'POST', body: '{}' });
      if (!res) return;
      const d = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(d?.results)) { setError(typeof d?.message === 'string' ? d.message : '실행하지 못했습니다.'); return; }
      setOutcomes(d.results as Outcome[]);
      setSummary(d.summary as Summary);
    } catch {
      setError('실행하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');
    } finally {
      setBusy('');
    }
  };

  const kbName = (id: string) => kb.find((k) => k.id === id)?.question || id;

  return (
    <section style={{ ...card, marginTop: 16 }} aria-labelledby="tc-h" data-testid="testcases-panel">
      <div className="ac-toolbar">
        <h2 id="tc-h" style={h2}>테스트 케이스 일괄 확인</h2>
        <span role="status" aria-live="polite" style={{ fontSize: 12, color: 'var(--mut)', marginLeft: 'auto' }}>
          {busy === 'load' ? '불러오는 중…' : busy === 'run' ? '실행 중…' : busy === 'save' ? '저장 중…' : note}
        </span>
      </div>
      <p style={{ padding: '0 16px 8px', fontSize: 13, color: 'var(--sub)' }}>
        질문과 근거로 쓸 안내 자료를 적어 두고 한 번에 실행합니다. 실행은 대화 기록과 월간 집계에 남지 않고, 자료와 규칙만으로 답합니다.
      </p>

      {error && <div role="alert" style={{ margin: '0 16px 12px', padding: '10px 12px', fontSize: 13, fontWeight: 600, color: 'var(--danger)', background: 'var(--danger-50)', border: '1px solid var(--danger-200)', borderRadius: 'var(--r-sm)' }}>{error}</div>}

      <div style={{ padding: '0 16px 12px', display: 'grid', gap: 8 }}>
        {rows.length === 0 && busy !== 'load' && <p style={{ fontSize: 13, color: 'var(--mut)' }}>저장된 테스트 케이스가 없습니다. 질문 추가를 눌러 시작하세요.</p>}
        {rows.map((r, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <label htmlFor={`tc-q-${i}`} className="ac-srhide">{i + 1}번 질문</label>
            <input id={`tc-q-${i}`} style={{ ...input, flex: '2 1 240px' }} maxLength={200} placeholder="예: 요금이 얼마인가요?" value={r.question} onChange={(e) => update(i, { question: e.target.value })} />
            <label htmlFor={`tc-e-${i}`} className="ac-srhide">{i + 1}번 기대 자료</label>
            <select id={`tc-e-${i}`} className="ac-select" style={{ flex: '1 1 200px', maxWidth: '100%' }} value={r.expect} onChange={(e) => update(i, { expect: e.target.value })}>
              <option value="">자료나 규칙으로 답하면 통과</option>
              {r.expect && !kb.some((k) => k.id === r.expect) && <option value={r.expect}>{r.expect}</option>}
              {kb.map((k) => <option key={k.id} value={k.id}>{k.question.length > 40 ? `${k.question.slice(0, 40)}…` : k.question}</option>)}
            </select>
            {tenantIds.length > 0 && (
              <>
                <label htmlFor={`tc-t-${i}`} className="ac-srhide">{i + 1}번 고객사 기준</label>
                <select id={`tc-t-${i}`} className="ac-select" value={r.tenant} onChange={(e) => update(i, { tenant: e.target.value })}>
                  <option value="">{tenantLabel(null)}</option>
                  {tenantIds.map((id) => <option key={id} value={id}>{tenantLabel(id)}</option>)}
                </select>
              </>
            )}
            <button type="button" className="ac-linkbtn" data-tone="danger" aria-label={`${i + 1}번 질문 삭제`} onClick={() => { setRows((x) => x.filter((_, j) => j !== i)); setNote(''); }}>삭제</button>
          </div>
        ))}
      </div>

      <div className="ac-toolbar" style={{ borderTop: '1px solid var(--line)' }}>
        <button type="button" style={btnGhost} disabled={rows.length >= max || busy !== ''} onClick={() => { setRows((x) => [...x, { question: '', expect: '', tenant: '' }]); setNote(''); }}>질문 추가</button>
        <span style={{ fontSize: 12, color: 'var(--mut)' }}>{rows.length} / {max}건{dirty ? ' · 저장하지 않은 변경이 있습니다' : ''}</span>
        <button type="button" style={{ ...btnGhost, marginLeft: 'auto', opacity: dirty ? 1 : 0.5 }} disabled={!dirty || busy !== ''} onClick={() => { void save(); }}>저장</button>
        <button type="button" style={{ ...btn, opacity: rows.length === 0 || busy !== '' ? 0.5 : 1 }} disabled={rows.length === 0 || busy !== ''} onClick={() => { void run(); }}>
          {busy === 'run' ? '실행 중…' : '모두 실행'}
        </button>
      </div>

      {summary && outcomes && (
        <div style={{ borderTop: '1px solid var(--line)' }} data-testid="testcases-result">
          <p role="status" style={{ padding: '12px 16px 4px', fontSize: 14, fontWeight: 700 }}>
            {summary.total}건 중 통과 {summary.pass}건 · 실패 {summary.fail}건 · 근거 없음 {summary.noBasis}건
          </p>
          <div className="ac-scrollx" style={{ overflowX: 'auto' }}>
            <table className="ac-table">
              <caption className="ac-srhide">테스트 케이스 실행 결과</caption>
              <thead>
                <tr><th scope="col">결과</th><th scope="col">질문</th><th scope="col">기대 자료</th><th scope="col">쓰인 근거</th><th scope="col">답변</th></tr>
              </thead>
              <tbody>
                {outcomes.map((o) => (
                  <tr key={o.id}>
                    <td><span style={{ ...STATUS_STYLE[o.status], fontWeight: 700, fontSize: 12, padding: '3px 8px', borderRadius: 999, whiteSpace: 'nowrap' }}>{STATUS_LABEL[o.status]}</span></td>
                    <td>{o.question}</td>
                    <td>{o.expect ? kbName(o.expect) : '지정 없음'}</td>
                    <td>{o.actual ? kbName(o.actual) : o.status === 'no_basis' ? '없음' : '규칙'}</td>
                    <td style={{ color: 'var(--sub)', fontSize: 12.5 }}>{o.reply}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
