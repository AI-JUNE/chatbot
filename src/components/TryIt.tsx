'use client';
/**
 * 첫 화면 체험 — 질문을 누르면 그 자리에서 근거 달린 답이 온다.
 * `own` 이 아니면 업종 예시 안내문으로, `own` 이면 방문자가 붙여 넣은 안내문으로 답한다(`/api/try`, 저장 없음).
 */
import { useEffect, useRef, useState } from 'react';
import { TRY_SAMPLES } from '@/lib/trySamples';

type Msg =
  | { who: 'me'; text: string }
  | { who: 'bot'; text: string; source?: string; excerpt?: string };

// 못 찾았을 때 다음에 할 일을 함께 적는다(B9 뒤 핵심 낱말이 없으면 못 찾음으로 가는 일이 늘었다).
const NOT_FOUND = '안내문에서 근거를 찾지 못했습니다. 실제 챗봇은 이런 질문에 답을 지어내지 않고 상담사 연결로 접수합니다. 아래 예시 질문을 눌러 보세요.';
const NOT_FOUND_OWN = '안내문에서 근거를 찾지 못했습니다. 실제 챗봇은 이런 질문에 답을 지어내지 않고 상담사 연결로 접수합니다. 안내문에 그 내용을 적거나, 「주차」, 「가격」처럼 안내문에 있는 낱말을 넣어 다시 물어보세요.';
const FAILED = '지금은 답을 가져오지 못했습니다. 잠시 뒤 다시 눌러 주세요.';
const TEXT_MAX = 5000;

export default function TryIt({ own = false }: { own?: boolean }) {
  const [sampleId, setSampleId] = useState<string>(TRY_SAMPLES[0].id);
  const [text, setText] = useState('');
  const [question, setQuestion] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const log = useRef<HTMLDivElement>(null);
  const sample = TRY_SAMPLES.find((s) => s.id === sampleId) ?? TRY_SAMPLES[0];

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [msgs, busy]);

  const ask = async (raw: string) => {
    const q = raw.trim();
    if (busy || !q) return;
    const doc = own ? text.trim() : sample.text;
    if (!doc) { setError('먼저 안내문을 붙여 주세요. 아래 「예시 안내문 채우기」를 눌러도 됩니다.'); return; }
    setError('');
    setQuestion('');
    setMsgs((m) => [...m, { who: 'me', text: q }]);
    setBusy(true);
    try {
      const res = await fetch('/api/try', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: doc, question: q }),
      });
      const d = await res.json().catch(() => null);
      const r = d?.result;
      setMsgs((m) => [...m, !res.ok || !r
        ? { who: 'bot', text: typeof d?.message === 'string' ? d.message : FAILED }
        : r.found ? { who: 'bot', text: r.answer, source: r.source, excerpt: r.excerpt } : { who: 'bot', text: own ? NOT_FOUND_OWN : NOT_FOUND }]);
    } catch {
      setMsgs((m) => [...m, { who: 'bot', text: FAILED }]);
    } finally {
      setBusy(false);
    }
  };

  const pick = (id: string) => { setSampleId(id); setMsgs([]); setError(''); };

  const chat = (
    <div className="lp-try" data-own={own || undefined}>
      <div className="lp-try-head">
        <span aria-hidden="true" className="lp-try-av">{own ? 'G' : sample.name.slice(0, 1)}</span>
        <span>
          <b>{own ? '내 안내문 챗봇' : `${sample.name} 상담`}</b>
          <small>AI가 안내문을 근거로 답합니다</small>
        </span>
      </div>
      {!own && (
        <div className="lp-try-tabs" role="group" aria-label="업종 예시">
          {TRY_SAMPLES.map((s) => (
            <button key={s.id} type="button" aria-pressed={s.id === sampleId} onClick={() => pick(s.id)}>{s.label}</button>
          ))}
        </div>
      )}
      <div className="lp-try-log" ref={log} role="log" aria-live="polite">
        {msgs.length === 0 && (
          <div className="lp-try-bot">{own ? '왼쪽에 안내문을 붙이고 고객이 물어볼 말을 넣으면 여기에 답이 나옵니다.' : '안녕하세요. 궁금한 내용을 눌러 보세요.'}</div>
        )}
        {msgs.map((m, i) => m.who === 'me'
          ? <div key={i} className="lp-try-me">{m.text}</div>
          : (
            <div key={i} className="lp-try-bot">
              {m.text}
              {m.source && (
                <span className="lp-try-cite">
                  <b>근거</b> {m.source}
                  {m.excerpt && <q>{m.excerpt}</q>}
                </span>
              )}
            </div>
          ))}
        {busy && <div className="lp-try-bot" role="status" aria-label="답변을 찾는 중">…</div>}
      </div>
      {!own && (
        <div className="lp-try-chips">
          {sample.questions.map((q) => (
            <button key={q} type="button" onClick={() => ask(q)}>{q}</button>
          ))}
        </div>
      )}
      <form className="lp-try-input" onSubmit={(e) => { e.preventDefault(); ask(question); }}>
        <input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={200} aria-label="체험 질문 입력" placeholder="직접 물어보기" />
        <button type="submit" aria-disabled={busy}>보내기</button>
      </form>
    </div>
  );

  if (!own) return chat;
  return (
    <div className="lp-tryown">
      <div className="lp-tryown-doc">
        <label htmlFor="lp-try-text">안내문</label>
        <textarea id="lp-try-text" value={text} maxLength={TEXT_MAX} onChange={(e) => { setText(e.target.value); setError(''); }} placeholder={'홈페이지 안내문, FAQ, 문자 답변 무엇이든 붙여 주세요.\n\n예)\n# 영업시간\n평일 10시부터 19시까지 운영합니다.'} />
        <div className="lp-tryown-foot">
          <button type="button" onClick={() => { setText(sample.text); setError(''); }}>예시 안내문 채우기</button>
          <span>{text.length.toLocaleString('ko-KR')} / 5,000자. 입력한 글은 저장하지 않습니다.</span>
        </div>
        {error && <p role="alert" className="lp-tryown-err">{error}</p>}
      </div>
      {chat}
    </div>
  );
}
