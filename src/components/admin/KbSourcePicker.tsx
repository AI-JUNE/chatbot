'use client';
// 문서 등록 폼 위의 「가져오기」: 웹페이지 주소 또는 PDF·XLSX 에서 본문을 뽑아 폼에 채운다. 등록은 폼의 미리보기를 거친다.
import { useRef, useState } from 'react';

const input = { flex: '1 1 220px', minWidth: 0, border: '1px solid var(--line-2)', borderRadius: 10, padding: '8px 10px', fontSize: 14, background: 'var(--surface)', color: 'var(--ink)', fontFamily: 'inherit' } as const;
const btn = { background: 'var(--brand-50)', color: 'var(--brand-600)', borderRadius: 'var(--r-sm)', padding: '8px 14px', fontSize: 14, fontWeight: 600, minHeight: 40, cursor: 'pointer' } as const;

export default function KbSourcePicker({ token, filled, onFill }: {
  token: Record<string, string>;
  /** 본문 칸에 이미 적은 글이 있는가 — 있으면 덮기 전에 묻는다. */
  filled: boolean;
  onFill: (title: string, text: string) => void;
}) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const run = async (body: string | FormData) => {
    if (busy) return;
    if (filled && !window.confirm('본문 칸에 적어 둔 내용을 가져온 글로 바꿉니다. 계속할까요?')) return;
    setBusy(true); setError(''); setNote('');
    try {
      const json = typeof body === 'string';
      const res = await fetch('/api/admin/kb/extract', {
        method: 'POST',
        headers: json ? { ...token, 'Content-Type': 'application/json' } : token,
        body,
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.ok) { setError(typeof d?.message === 'string' ? d.message : '가져오지 못했습니다. 로그인 상태와 연결을 확인해 주세요.'); return; }
      onFill(d.title, d.text);
      setNote(typeof d.note === 'string' && d.note ? d.note : d.truncated ?'내용이 길어 앞부분만 채웠습니다. 확인한 뒤 「미리보기」를 누르세요.' : '아래 본문 칸에 채웠습니다. 확인한 뒤 「미리보기」를 누르세요.');
    } catch {
      setError('가져오지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };
  const fromUrl = () => { if (url.trim()) run(JSON.stringify({ url })); else setError('가져올 주소를 입력해 주세요.'); };

  return (
    <div className="ac-field">
      <label htmlFor="kb-src-url">가져오기 <span style={{ color: 'var(--mut)', fontWeight: 500 }}>(웹페이지 1장, PDF, 엑셀 xlsx, CSV, 글 파일 txt, 지식 묶음 json)</span></label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input id="kb-src-url" style={input} type="url" placeholder="https://example.com/guide" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); fromUrl(); } }} />
        <button type="button" style={btn} aria-disabled={busy} onClick={fromUrl}>{busy ? '가져오는 중…' : '주소에서 가져오기'}</button>
        <button type="button" style={btn} aria-disabled={busy} onClick={() => fileRef.current?.click()}>파일 고르기</button>
        <input ref={fileRef} type="file" accept=".pdf,.xlsx,.csv,.tsv,.txt,.md,.json" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            const fd = new FormData();
            fd.append('file', f);
            run(fd);
          }} />
      </div>
      {error && <p role="alert" className="ac-err">{error}</p>}
      {note && <p role="status" style={{ fontSize: 12, color: 'var(--sub)', marginTop: 6 }}>{note}</p>}
    </div>
  );
}
