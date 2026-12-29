'use client';
// 관리 콘솔 「답변 지식」 아래의 추천 질문 편집. 검증과 저장은 서버(`/api/admin/starters`)가 하고, 이 화면은 편집과 표시만 한다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { tenantLabel } from '@/lib/tenants';
import { unsavedNote } from '@/components/admin/savedNote';
import { useReportDirty, type DraftGuardProps } from '@/components/admin/draftGuard';

interface Suggestion { question: string; count: number }

const card = { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--r)', marginTop: 16 } as const;
const h2 = { fontSize: 16, fontWeight: 800, letterSpacing: '-.01em' } as const;
const btn = { background: 'var(--brand)', color: '#fff', borderRadius: 'var(--r-sm)', padding: '8px 14px', fontSize: 14 } as const;
const btnGhost = { background: 'var(--brand-50)', color: 'var(--brand-600)', borderRadius: 'var(--r-sm)', padding: '8px 14px', fontSize: 14 } as const;
const input = { border: '1px solid var(--line-2)', borderRadius: 10, padding: '7px 10px', fontSize: 13, background: 'var(--surface)', color: 'var(--ink)', fontFamily: 'inherit', minWidth: 0 } as const;

export default function StartersPanel({ call, tenantIds, onDirty, confirmDiscard }: {
  /** 관리 토큰을 붙인 요청. 로그인이 풀렸을 때의 처리는 부르는 쪽이 하고 그때는 null 을 돌려준다. */
  call: (url: string, init?: { method: string; body?: string }) => Promise<Response | null>;
  tenantIds: string[];
} & DraftGuardProps) {
  const [tenant, setTenant] = useState('');
  const [rows, setRows] = useState<string[]>([]);
  const [saved, setSaved] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [max, setMax] = useState(4);
  const [maxLen, setMaxLen] = useState(40);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'' | 'load' | 'save'>('load');
  const callRef = useRef(call);
  callRef.current = call;

  const dirty = rows.length !== saved.length || rows.some((r, i) => r !== saved[i]);
  // B17: 쓰던 목록을 메뉴 이동·창 닫기 때 지킨다(콘솔이 묻는다).
  useReportDirty('starters', dirty, onDirty);
  // B17: 고객사를 바꾸면 그 고객사 목록을 불러와 쓰던 목록을 덮으므로, 쓰던 것이 있으면 먼저 묻는다.
  const changeTenant = async (next: string) => {
    if (next === tenant) return;
    if (confirmDiscard && !(await confirmDiscard(dirty, '추천 질문'))) return;
    setTenant(next);
  };

  const load = useCallback(async (scope: string) => {
    setBusy('load'); setError(''); setNote('');
    try {
      const res = await callRef.current(`/api/admin/starters?tenant=${encodeURIComponent(scope || 'default')}`);
      if (!res) return;
      const d = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(d?.starters)) { setError(typeof d?.message === 'string' ? d.message : '추천 질문을 불러오지 못했습니다.'); return; }
      setRows(d.starters); setSaved(d.starters);
      setSuggestions(Array.isArray(d.suggestions) ? d.suggestions : []);
      if (typeof d.max === 'number') setMax(d.max);
      if (typeof d.maxLen === 'number') setMaxLen(d.maxLen);
    } catch {
      setError('추천 질문을 불러오지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');
    } finally {
      setBusy('');
    }
  }, []);

  useEffect(() => { void load(tenant); }, [tenant, load]);

  const save = async () => {
    setBusy('save'); setError(''); setNote('');
    try {
      const res = await callRef.current('/api/admin/starters', { method: 'PUT', body: JSON.stringify({ tenant: tenant || 'default', starters: rows }) });
      if (!res) return;
      const d = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(d?.starters)) { setError(typeof d?.message === 'string' ? d.message : '저장하지 못했습니다.'); return; }
      setRows(d.starters); setSaved(d.starters);
      setSuggestions((s) => s.filter((x) => !d.starters.includes(x.question)));
      setNote(d.starters.length ? `${d.starters.length}건을 저장했습니다.` : '저장된 추천 질문이 없어 등록된 안내 자료의 앞 질문을 보여 줍니다.');
      // B17: 서버 보관에 실패했으면 「저장했습니다」만 남기지 않는다.
      const warn = unsavedNote(d.saved);
      if (warn) setError(warn);
    } catch {
      setError('저장하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');
    } finally {
      setBusy('');
    }
  };

  const add = (q: string) => { setRows((r) => (r.length >= max || r.includes(q) ? r : [...r, q])); setNote(''); };

  return (
    <section style={card} aria-labelledby="st-h" data-testid="starters-panel">
      <div className="ac-toolbar">
        <h2 id="st-h" style={h2}>추천 질문</h2>
        {tenantIds.length > 0 && (
          <>
            <label htmlFor="st-t" className="ac-srhide">고객사 기준</label>
            <select id="st-t" className="ac-select" value={tenant} disabled={busy !== ''} onChange={(e) => { void changeTenant(e.target.value); }}>
              <option value="">{tenantLabel(null)}</option>
              {tenantIds.map((id) => <option key={id} value={id}>{tenantLabel(id)}</option>)}
            </select>
          </>
        )}
        <span role="status" aria-live="polite" style={{ fontSize: 12, color: 'var(--mut)', marginLeft: 'auto' }}>
          {busy === 'load' ? '불러오는 중…' : busy === 'save' ? '저장 중…' : note}
        </span>
      </div>
      <p style={{ padding: '0 16px 8px', fontSize: 13, color: 'var(--sub)' }}>
        상담창 첫 화면에 버튼으로 보이는 질문입니다. 최대 {max}건, 한 건은 {maxLen}자 이내입니다. 저장하지 않으면 등록된 안내 자료의 앞 질문을 보여 줍니다.
      </p>

      {error && <div role="alert" style={{ margin: '0 16px 12px', padding: '10px 12px', fontSize: 13, fontWeight: 600, color: 'var(--danger)', background: 'var(--danger-50)', border: '1px solid var(--danger-200)', borderRadius: 'var(--r-sm)' }}>{error}</div>}

      <div style={{ padding: '0 16px 12px', display: 'grid', gap: 8 }}>
        {rows.length === 0 && busy !== 'load' && <p style={{ fontSize: 13, color: 'var(--mut)' }}>저장된 추천 질문이 없습니다.</p>}
        {rows.map((r, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <label htmlFor={`st-q-${i}`} className="ac-srhide">{i + 1}번 추천 질문</label>
            <input id={`st-q-${i}`} style={{ ...input, flex: '1 1 240px' }} maxLength={maxLen} placeholder="예: 요금이 얼마인가요?" value={r} onChange={(e) => { const v = e.target.value; setRows((x) => x.map((y, j) => (j === i ? v : y))); setNote(''); }} />
            <span style={{ display: 'inline-flex', gap: 8 }}>
            <button type="button" className="ac-linkbtn" aria-label={`${i + 1}번 추천 질문을 위로`} disabled={i === 0} onClick={() => setRows((x) => { const y = [...x]; [y[i - 1], y[i]] = [y[i], y[i - 1]]; return y; })}>위로</button>
            <button type="button" className="ac-linkbtn" data-tone="danger" aria-label={`${i + 1}번 추천 질문 삭제`} onClick={() => { setRows((x) => x.filter((_, j) => j !== i)); setNote(''); }}>삭제</button>
            </span>
          </div>
        ))}
      </div>

      <div className="ac-toolbar" style={{ borderTop: '1px solid var(--line)' }}>
        <button type="button" style={btnGhost} disabled={rows.length >= max || busy !== ''} onClick={() => { setRows((x) => [...x, '']); setNote(''); }}>질문 추가</button>
        <span style={{ fontSize: 12, color: 'var(--mut)' }}>{rows.length} / {max}건{dirty ? ' · 저장하지 않은 변경이 있습니다' : ''}</span>
        <button type="button" style={{ ...btn, marginLeft: 'auto', opacity: dirty && busy === '' ? 1 : 0.5 }} disabled={!dirty || busy !== ''} onClick={() => { void save(); }}>저장</button>
      </div>

      <div style={{ borderTop: '1px solid var(--line)', padding: '12px 16px 16px' }}>
        <h3 style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>자주 온 질문</h3>
        {suggestions.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--mut)' }}>자료나 규칙으로 답한 대화 기록이 아직 없습니다.</p>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
            {suggestions.map((s) => (
              <li key={s.question} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ flex: '1 1 200px', fontSize: 13 }}>{s.question}</span>
                <span style={{ fontSize: 12, color: 'var(--mut)' }}>{s.count}회</span>
                <button type="button" className="ac-linkbtn" aria-label={`${s.question} 추천 질문에 추가`} disabled={rows.length >= max || rows.includes(s.question) || busy !== ''} onClick={() => add(s.question)}>추가</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
