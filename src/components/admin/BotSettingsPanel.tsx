'use client';
// 관리 콘솔 「시나리오」 아래의 답변 설정: 최대 답변 길이, 되묻기 문구, 공감 한 줄.
import { useEffect, useRef, useState } from 'react';
import { unsavedNote } from '@/components/admin/savedNote';
import { useReportDirty, type DraftGuardProps } from '@/components/admin/draftGuard';

const card = { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--r)', padding: 20, marginTop: 16, marginBottom: 16, display: 'grid', gap: 14 } as const;
const input = { width: '100%', border: '1px solid var(--line-2)', borderRadius: 10, padding: '8px 10px', fontSize: 14, background: 'var(--surface)', color: 'var(--ink)', fontFamily: 'inherit' } as const;
const label = { display: 'grid', gap: 6, fontSize: 13, fontWeight: 700 } as const;
const hint = { fontSize: 12, color: 'var(--mut)', fontWeight: 400 } as const;
const btn = { background: 'var(--brand)', color: '#fff', borderRadius: 'var(--r-sm)', padding: '8px 14px', fontSize: 14, justifySelf: 'start' } as const;

interface Form { maxLength: string; clarify: string; empathy: string }
const EMPTY: Form = { maxLength: '', clarify: '', empathy: '' };

export default function BotSettingsPanel({ call, onDirty }: {
  /** 관리 토큰을 붙인 요청. 로그인이 풀렸으면 부르는 쪽이 처리하고 null 을 돌려준다. */
  call: (url: string, init?: { method: string; body?: string }) => Promise<Response | null>;
} & Pick<DraftGuardProps, 'onDirty'>) {
  const [form, setForm] = useState<Form>(EMPTY);
  // 마지막으로 불러오거나 저장한 값 — 화면과 다르면 저장하지 않은 글이다(B17).
  const [base, setBase] = useState<Form>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const callRef = useRef(call);
  callRef.current = call;

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await callRef.current('/api/admin/settings');
        if (!res || !live) return;
        const d = await res.json().catch(() => null);
        if (!live) return;
        if (!res.ok || !d?.settings) { setError(typeof d?.message === 'string' ? d.message : '답변 설정을 불러오지 못했습니다.'); return; }
        const s = d.settings;
        const loadedForm = { maxLength: s.maxLength ? String(s.maxLength) : '', clarify: s.clarify, empathy: s.empathy };
        setForm(loadedForm);
        setBase(loadedForm);
        setLoaded(true);
      } catch {
        if (live) setError('답변 설정을 불러오지 못했습니다. 연결을 확인해 주세요.');
      }
    })();
    return () => { live = false; };
  }, []);

  const dirty = loaded && (form.maxLength !== base.maxLength || form.clarify !== base.clarify || form.empathy !== base.empathy);
  useReportDirty('settings', dirty, onDirty);
  const set = (patch: Partial<Form>) => { setForm((f) => ({ ...f, ...patch })); setNote(''); };
  const save = async () => {
    if (!loaded || busy) return;
    setBusy(true); setError(''); setNote('');
    const sent = form;
    try {
      const res = await callRef.current('/api/admin/settings', { method: 'PUT', body: JSON.stringify(sent) });
      if (!res) return;
      const d = await res.json().catch(() => null);
      if (!res.ok) { setError(typeof d?.message === 'string' ? d.message : '저장하지 못했습니다.'); return; }
      // 서버가 다듬은 값을 돌려주면 그 값이 기준이다(화면도 그 값으로 맞춘다).
      const s = d?.settings;
      if (s && typeof s === 'object') {
        const kept = { maxLength: s.maxLength ? String(s.maxLength) : '', clarify: String(s.clarify ?? ''), empathy: String(s.empathy ?? '') };
        setForm((f) => (f === sent ? kept : f));
        setBase(kept);
      } else setBase(sent);
      setNote('저장했습니다. 다음 답변부터 적용됩니다.');
      // B17: 서버 보관에 실패했으면 「저장했습니다」만 남기지 않는다.
      const warn = unsavedNote(d?.saved);
      if (warn) setError(warn);
    } catch {
      setError('저장하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={card} aria-labelledby="bot-settings-h">
      <h2 id="bot-settings-h" style={{ fontSize: 16, fontWeight: 800 }}>답변 설정</h2>
      <label style={label}>최대 답변 길이 <span style={hint}>글자 수. 문장이 끝나는 곳에서 줄입니다. 비우면 제한이 없습니다.</span>
        <input style={{ ...input, maxWidth: 160 }} inputMode="numeric" value={form.maxLength} placeholder="예: 400" onChange={(e) => set({ maxLength: e.target.value })} />
      </label>
      <label style={label}>되묻기 문구 <span style={hint}>낱말 하나만 와서 답을 못 찾았을 때 보여 줍니다. 비우면 기본 안내를 씁니다.</span>
        <input style={input} value={form.clarify} maxLength={200} placeholder='예: 어떤 점이 궁금하신가요? 문장으로 적어 주시거나 "상담사"라고 입력해 주세요.' onChange={(e) => set({ clarify: e.target.value })} />
      </label>
      <label style={label}>공감 한 줄 <span style={hint}>장애, 환불, 해지, 배송, 예약 변경 문의의 답 앞에 붙입니다. 비우면 붙이지 않습니다.</span>
        <input style={input} value={form.empathy} maxLength={200} placeholder="예: 불편을 드려 죄송합니다." onChange={(e) => set({ empathy: e.target.value })} />
      </label>
      {error && <p role="alert" style={{ fontSize: 13, color: 'var(--danger)', fontWeight: 600 }}>{error}</p>}
      {note && <p role="status" style={{ fontSize: 13, color: 'var(--sub)' }}>{note}</p>}
      <button type="button" style={{ ...btn, opacity: !loaded || busy ? 0.5 : 1 }} aria-disabled={!loaded || busy} onClick={save}>{busy ? '저장하는 중…' : '답변 설정 저장'}</button>
    </section>
  );
}
