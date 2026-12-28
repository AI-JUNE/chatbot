'use client';
// 상담함 — 접수 목록, 대화, 답장을 한 화면에서. 표(접수 목록)는 그대로 두고 그 위에 놓는다.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';

interface Ticket {
  id: string;
  status: 'open' | 'in_progress' | 'resolved' | 'canceled';
  message: string;
  contact?: string;
  tenantLabel?: string;
  createdAt: string;
  thread?: { id: string; from: 'agent' | 'customer'; text: string; at: string }[];
  rev?: string;
}
interface Suggestion { question: string; answer: string; source: string }

const STATUS: Record<Ticket['status'], [string, string, string]> = {
  open: ['대기', '#FFD43B', '#3D2E00'],
  in_progress: ['상담 중', '#C2410C', '#fff'],
  resolved: ['완료', '#12874A', '#fff'],
  canceled: ['취소', '#6B7684', '#fff'],
};
const closed = (s: Ticket['status']) => s === 'resolved' || s === 'canceled';
const time = (iso: string) => new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const btn = (bg: string, color = '#fff'): CSSProperties => ({ background: bg, color, border: 0, borderRadius: 10, padding: '10px 16px', fontWeight: 600, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' });
const head: CSSProperties = { padding: '13px 16px', fontWeight: 600, fontSize: 16, borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, minHeight: 58 };

export default function InboxPanel({ headers, onChanged }: { headers: (json?: boolean) => Record<string, string>; onChanged: () => void }) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [days, setDays] = useState(30);
  const [sel, setSel] = useState('');
  const [draft, setDraft] = useState('');
  const [hint, setHint] = useState<Suggestion | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const headersRef = useRef(headers);
  headersRef.current = headers;
  const logRef = useRef<HTMLDivElement>(null);
  /** 같은 답장을 다시 보내도 두 번 쌓이지 않게 하는 열쇠. */
  const keyRef = useRef('');

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/escalations?tickets=200', { headers: headersRef.current(), signal: AbortSignal.timeout(15000) });
      const d = await res.json();
      if (!d.ok) return;
      setTickets(d.tickets ?? []);
      if (d.threadRetentionDays) setDays(d.threadRetentionDays);
    } catch { /* 다음 확인에서 받는다 */ }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  // 열린 접수를 오래 기다린 순으로, 끝난 접수는 뒤에.
  const sorted = [...tickets].sort((a, b) => Number(closed(a.status)) - Number(closed(b.status)) || a.createdAt.localeCompare(b.createdAt));
  const cur = tickets.find((t) => t.id === sel) ?? sorted[0];
  const curId = cur?.id ?? '';
  const count = cur?.thread?.length ?? 0;
  const waiting = tickets.filter((t) => t.status === 'open').length;

  useEffect(() => { setDraft(''); setNote(''); keyRef.current = ''; }, [curId]);

  useEffect(() => {
    setHint(null);
    if (!curId) return;
    let alive = true;
    fetch(`/api/admin/escalations?suggest=${encodeURIComponent(curId)}`, { headers: headersRef.current(), signal: AbortSignal.timeout(15000) })
      .then((r) => r.json())
      .then((d) => { if (alive && d.ok) setHint(d.suggestion); })
      .catch(() => {});
    return () => { alive = false; };
  }, [curId, count]);

  useEffect(() => { const el = logRef.current; if (el) el.scrollTop = el.scrollHeight; }, [curId, count]);

  async function call(url: string, method: string, body: unknown, done: string) {
    setBusy(true);
    setNote('');
    try {
      const res = await fetch(url, { method, headers: headersRef.current(true), body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
      const d = await res.json();
      if (!d.ok) { setNote(d.message || d.error || '처리하지 못했습니다.'); return false; }
      setNote(done);
      await load();
      onChanged();
      return true;
    } catch {
      setNote('연결이 원활하지 않습니다. 다시 시도해 주세요.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    const text = draft.trim();
    if (!cur || !text || busy) return;
    if (!keyRef.current) keyRef.current = `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    if (await call('/api/admin/escalations', 'POST', { id: cur.id, text, key: keyRef.current }, '보냈습니다.')) {
      setDraft('');
      keyRef.current = '';
    }
  }

  if (!cur) return null;
  // 자료로 저장할 짝: 마지막 상담원 답장과 그 바로 앞의 고객 말.
  const thread = cur.thread ?? [];
  const lastIdx = thread.map((m) => m.from).lastIndexOf('agent');
  const lastAgent = thread[lastIdx];
  const asked = lastAgent ? [...thread.slice(0, lastIdx)].reverse().find((m) => m.from === 'customer')?.text : undefined;

  function saveAsMaterial() {
    if (!asked || !lastAgent || !window.confirm(`답변 지식에 저장할까요?\n\n질문: ${asked}\n답: ${lastAgent.text}`)) return;
    call('/api/admin/kb', 'POST', { category: '상담', question: asked.slice(0, 100), keywords: asked.split(/\s+/).filter((w) => w.length > 1).slice(0, 6).join(', '), answer: lastAgent.text }, '답변 지식에 저장했습니다.');
  }

  return (
    <section className="ib-root" aria-label="상담함">
      <style>{`.ib-root{display:grid;grid-template-columns:270px minmax(0,1fr) 230px;height:640px;background:var(--surface);border:1px solid var(--line);border-radius:14px;overflow:hidden;margin-bottom:18px;word-break:keep-all}
.ib-list,.ib-mid,.ib-side{min-width:0;min-height:0}.ib-list{border-right:1px solid var(--line);overflow:auto}.ib-side{border-left:1px solid var(--line);overflow:auto}.ib-mid{display:flex;flex-direction:column}
.ib-item{display:block;width:100%;text-align:left;background:none;border:0;border-left:5px solid transparent;border-bottom:1px solid var(--line);padding:12px 14px;cursor:pointer;font:inherit;color:var(--ink);line-height:1.55}
.ib-item[aria-current="true"]{background:#FFF3EC;border-left-color:#FF5A1F}
@media (max-width:1100px){.ib-root{grid-template-columns:240px minmax(0,1fr)}.ib-side{display:none}}
@media (max-width:720px){.ib-root{grid-template-columns:1fr;height:auto}.ib-list{max-height:220px;border-right:0;border-bottom:1px solid var(--line)}.ib-mid{height:560px}}`}</style>
      <div className="ib-list">
        <div style={head}>상담함<span style={{ background: '#C2410C', color: '#fff', borderRadius: 999, padding: '2px 10px', fontSize: 13 }}>대기 {waiting}</span></div>
        {sorted.map((t) => (
          <button key={t.id} type="button" className="ib-item" aria-current={t.id === curId ? 'true' : undefined} onClick={() => setSel(t.id)}>
            <span style={{ fontSize: 12, fontWeight: 600, borderRadius: 6, padding: '2px 8px', marginRight: 6, background: STATUS[t.status][1], color: STATUS[t.status][2] }}>{STATUS[t.status][0]}</span>
            <b>{t.id}</b>
            <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.thread?.at(-1)?.text || t.message || '내용 없음'}</span>
            <span style={{ fontSize: 12.5, color: 'var(--mut)' }}>{time(t.createdAt)}</span>
          </button>
        ))}
      </div>

      <div className="ib-mid">
        <div style={head}>
          <span>{cur.id} 대화</span>
          {!closed(cur.status) && (
            <button type="button" style={btn('var(--brand-50)', 'var(--brand-600)')} disabled={busy} onClick={() => call('/api/admin/escalations', 'PATCH', { id: cur.id, status: 'resolved', baseRev: cur.rev }, '상담을 완료했습니다. 연락처는 파기됩니다.')}>상담 완료</button>
          )}
        </div>
        <div ref={logRef} style={{ flex: 1, minHeight: 0, overflow: 'auto', background: 'var(--bg)', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {cur.message && <Bubble text={cur.message} at={cur.createdAt} />}
          {(cur.thread ?? []).map((m) => <Bubble key={m.id} mine={m.from === 'agent'} text={m.text} at={m.at} />)}
        </div>
        {hint && !closed(cur.status) && (
          <div style={{ borderTop: '2px solid #FF5A1F', background: '#FFF3EC', padding: '11px 14px', display: 'flex', gap: 12, alignItems: 'center', fontSize: 14, lineHeight: 1.55, color: '#0B1B33' }}>
            <div style={{ flex: 1, minWidth: 0, maxHeight: 96, overflow: 'auto' }}>
              <b style={{ color: '#C2410C', fontWeight: 600 }}>자료에서 찾은 답 후보</b><br />{hint.answer}<br />
              <span style={{ color: '#5A6A85' }}>근거: {hint.source}</span>
            </div>
            <button type="button" style={btn('#C2410C')} onClick={() => setDraft(hint.answer.slice(0, 1000))}>답장에 넣기</button>
          </div>
        )}
        {closed(cur.status) ? (
          <p style={{ padding: 14, color: 'var(--mut)', borderTop: '1px solid var(--line)' }}>끝난 상담입니다. 대화는 {days}일 뒤 지워집니다.</p>
        ) : (
          <div style={{ display: 'flex', gap: 8, padding: 12, borderTop: '1px solid var(--line)' }}>
            <textarea aria-label="답장 입력" placeholder="답장을 입력하세요" value={draft} maxLength={1000} rows={2}
              onChange={(e) => { setDraft(e.target.value); keyRef.current = ''; }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
              style={{ flex: 1, minWidth: 0, resize: 'none', border: '1px solid var(--line-2)', borderRadius: 10, padding: '9px 12px', font: 'inherit', background: 'var(--surface)', color: 'var(--ink)' }} />
            <button type="button" style={{ ...btn('var(--brand)'), opacity: draft.trim() ? 1 : 0.55 }} disabled={busy || !draft.trim()} onClick={send}>보내기</button>
          </div>
        )}
        <div role="status" style={{ padding: note ? '0 14px 8px' : 0, fontSize: 13, color: 'var(--sub)' }}>{note}</div>
      </div>

      <aside className="ib-side">
        <div style={head}>고객 정보</div>
        {([['연락처', cur.contact || '남기지 않음'], ['고객사', cur.tenantLabel || '-'], ['접수 시각', time(cur.createdAt)], ['대화 보관', `상담 완료 후 ${days}일`]] as const).map(([k, v]) => (
          <div key={k} style={{ padding: '10px 16px', fontWeight: 600, overflowWrap: 'anywhere' }}><div style={{ fontSize: 12.5, fontWeight: 400, color: 'var(--mut)' }}>{k}</div>{v}</div>
        ))}
        {asked && (
          <div style={{ padding: '10px 16px' }}>
            <button type="button" style={btn('#C2410C')} disabled={busy} onClick={saveAsMaterial}>이 답을 자료로 저장</button>
          </div>
        )}
      </aside>
    </section>
  );
}

function Bubble({ text, at, mine }: { text: string; at: string; mine?: boolean }) {
  return (
    <div style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '82%' }}>
      <div style={{ background: mine ? 'var(--brand)' : 'var(--surface)', color: mine ? '#fff' : 'var(--ink)', border: mine ? 0 : '1px solid var(--line)', borderRadius: 14, padding: '10px 14px', lineHeight: 1.6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{text}</div>
      <div style={{ fontSize: 11.5, color: 'var(--mut)', marginTop: 3, textAlign: mine ? 'right' : 'left' }}>{time(at)}</div>
    </div>
  );
}
