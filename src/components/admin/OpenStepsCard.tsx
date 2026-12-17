'use client';
// 관리 콘솔 첫 화면 맨 위의 「오픈 준비 3단계」. 처음 들어온 사람에게 다음에 누를 곳 하나를 말한다. 닫으면 이 브라우저에서 다시 뜨지 않는다.
import { useEffect, useRef, useState } from 'react';

const HIDE_KEY = 'gowon.admin.openSteps.hidden';

type Target = 'kb' | 'test' | 'install';

export default function OpenStepsCard({ call, go }: {
  call: (url: string) => Promise<Response | null>;
  go: (tab: Target) => void;
}) {
  const [hidden, setHidden] = useState(true);
  const [kb, setKb] = useState<number | null>(null);
  const [cases, setCases] = useState<number | null>(null);
  const callRef = useRef(call);
  callRef.current = call;

  useEffect(() => {
    try { if (window.localStorage.getItem(HIDE_KEY)) return; } catch { /* 저장소가 막혀 있으면 그냥 보여 준다 */ }
    setHidden(false);
    let live = true;
    const count = async (url: string, key: string, set: (n: number) => void) => {
      try {
        const res = await callRef.current(url);
        const d = res?.ok ? await res.json() : null;
        if (live && Array.isArray(d?.[key])) set(d[key].length);
      } catch { /* 개수를 못 읽으면 단계만 보여 준다 */ }
    };
    count('/api/admin/kb', 'entries', setKb);
    count('/api/admin/testcases', 'cases', setCases);
    return () => { live = false; };
  }, []);

  if (hidden) return null;

  const steps: { tab: Target; title: string; state: string; done: boolean; action: string }[] = [
    { tab: 'kb', title: '안내문 등록', state: kb ? `답변 지식 ${kb.toLocaleString('ko-KR')}개` : '안내문을 붙여 넣으면 시작됩니다', done: Boolean(kb), action: kb ? '자료 보기' : '등록하기' },
    { tab: 'test', title: '답변 시험', state: cases ? `저장한 질문 ${cases.toLocaleString('ko-KR')}개` : '자주 받는 질문을 한 번에 돌려 봅니다', done: Boolean(cases), action: cases ? '다시 돌리기' : '시험하기' },
    { tab: 'install', title: '홈페이지에 붙이기', state: '설치 코드 한 줄을 복사합니다', done: false, action: '코드 보기' },
  ];

  const close = () => {
    try { window.localStorage.setItem(HIDE_KEY, '1'); } catch { /* 이번 화면에서만 닫는다 */ }
    setHidden(true);
  };

  return (
    <section className="ac-open" aria-labelledby="ac-open-h">
      <div className="ac-open-top">
        <h2 id="ac-open-h">오픈 준비 3단계</h2>
        <a href="/guide" target="_blank" rel="noopener">사용법 보기</a>
        <button type="button" onClick={close}>이 안내 닫기</button>
      </div>
      <ol>
        {steps.map((s, i) => (
          <li key={s.tab} data-done={s.done || undefined}>
            <span className="ac-open-n" aria-hidden="true">{s.done ? '✓' : i + 1}</span>
            <span className="ac-open-txt">
              <b>{s.title}{s.done && <span className="ac-srhide"> 완료</span>}</b>
              <small>{s.state}</small>
            </span>
            <button type="button" onClick={() => go(s.tab)}>{s.action}</button>
          </li>
        ))}
      </ol>
    </section>
  );
}
