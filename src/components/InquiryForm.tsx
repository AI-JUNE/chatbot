'use client';
/**
 * 도입 문의 양식 — 메일 앱이 없는 손님도 화면 안에서 바로 접수한다.
 * 전송과 확인 규칙은 `lib/inquiry`(시험 대상) 한 곳에서 온다.
 * 접수 서버가 `ok: true` 로 답했을 때만 「접수됐습니다」를 보이고, 그 밖에는 메일과 대표 전화를 보인다.
 */
import { useRef, useState } from 'react';
import { submitInquiry, FAIL_MESSAGES, LEAD_MAX, PRIVACY_URL, type InquiryInput, type LeadFailReason } from '@/lib/inquiry';
import { CONTACT_EMAIL, CONTACT_MAILTO, CONTACT_PHONE, CONTACT_PHONE_TEL } from '@/lib/site';

const EMPTY: InquiryInput = { name: '', shop: '', tel: '', mail: '', plan: '', msg: '', consent: false, website: '', page: '' };
const PLANS = ['', '기본', '표준', '운영', '아직 모름'] as const;

export default function InquiryForm() {
  const [form, setForm] = useState<InquiryInput>(EMPTY);
  const [state, setState] = useState<'idle' | 'sending' | 'ok' | 'fail' | 'unknown'>('idle');
  const [failReason, setFailReason] = useState<LeadFailReason>('server');
  const [error, setError] = useState('');
  const busy = useRef(false);

  const set = <K extends keyof InquiryInput>(k: K, v: InquiryInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy.current) return; // 두 번 누르기 방지
    busy.current = true;
    setError('');
    setState('sending');
    try {
      const r = await submitInquiry({ ...form, page: typeof window === 'undefined' ? '' : window.location.href });
      if (r.status === 'ok') {
        setState('ok');
        setForm(EMPTY);
      } else if (r.status === 'invalid') {
        setError(r.reason);
        setState('idle');
      } else if (r.status === 'unknown') {
        // 쓴 내용은 그대로 둔다(다시 보내거나 옮겨 적을 수 있게).
        setState('unknown');
      } else {
        setFailReason(r.reason);
        setState('fail');
      }
    } finally {
      busy.current = false;
    }
  }

  if (state === 'ok') {
    return (
      <div className="lp-inq lp-inq-done" role="status">
        <b>문의가 접수되었습니다.</b>
        <p>남겨 주신 연락처로 영업일 기준 1~2일 안에 회신드립니다.</p>
      </div>
    );
  }

  return (
    // method="post": 스크립트가 돌지 않아도 이름과 연락처가 주소줄(검색 기록, 서버 기록)에 붙지 않게 한다.
    <form className="lp-inq" method="post" onSubmit={onSubmit} noValidate aria-describedby={error ? 'inq-err' : undefined}>
      <div className="lp-inq-grid">
        <label>
          <span>이름 <em>(필수)</em></span>
          <input name="name" autoComplete="name" required value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={LEAD_MAX.name} />
        </label>
        <label>
          <span>회사명</span>
          <input name="shop" autoComplete="organization" value={form.shop} onChange={(e) => set('shop', e.target.value)} maxLength={LEAD_MAX.shop} />
        </label>
        <label>
          <span>연락처</span>
          <input name="tel" type="tel" autoComplete="tel" inputMode="tel" value={form.tel} onChange={(e) => set('tel', e.target.value)} maxLength={40} />
        </label>
        <label>
          <span>이메일</span>
          <input name="mail" type="email" autoComplete="email" value={form.mail} onChange={(e) => set('mail', e.target.value)} maxLength={LEAD_MAX.mail} />
        </label>
        <label className="lp-inq-wide">
          <span>관심 요금제</span>
          <select name="plan" value={form.plan} onChange={(e) => set('plan', e.target.value)}>
            {PLANS.map((p) => (
              <option key={p} value={p}>{p || '선택 안 함'}</option>
            ))}
          </select>
        </label>
        <label className="lp-inq-wide">
          {/* 접수 서버는 1,000자까지 받는다(B10). 입력칸은 더 받아 두고(붙여 넣은 글이 잘리지 않게) 보내기 전에 줄여 달라고 한다. */}
          <span>문의 내용 ({LEAD_MAX.msg.toLocaleString('ko-KR')}자 이내, 지금 {form.msg.trim().length.toLocaleString('ko-KR')}자)</span>
          <textarea name="msg" rows={4} value={form.msg} onChange={(e) => set('msg', e.target.value)} maxLength={5000} />
        </label>
        {/* 사람은 비워 두는 칸 — 자동 입력 프로그램을 걸러낸다. */}
        <label className="lp-inq-hp" aria-hidden="true">
          <span>웹사이트</span>
          <input name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => set('website', e.target.value)} />
        </label>
      </div>
      <p className="lp-inq-note">연락처와 이메일 중 하나는 입력해 주세요. 연락처는 휴대폰이나 지역번호가 붙은 번호로 적어 주세요(0507 안심번호, 1588 대표번호는 받지 않습니다).</p>
      <label className="lp-inq-consent">
        <input type="checkbox" name="consent" checked={form.consent} onChange={(e) => set('consent', e.target.checked)} />
        <span>
          개인정보 수집 및 이용에 동의합니다. (필수){' '}
          <a className="lp-privacy-link" href={PRIVACY_URL} target="_blank" rel="noopener noreferrer">개인정보처리방침 보기</a>
        </span>
      </label>
      <p className="lp-inq-note" data-testid="inq-consent-detail">
        수집 항목: 이름, 회사명, 연락처, 이메일, 관심 요금제, 문의 내용. 목적: 도입 문의 회신. 보관 기간: 접수 후 6개월.
        동의하지 않을 수 있으며, 이 경우 양식 접수는 되지 않고 메일이나 대표 전화로 문의할 수 있습니다.
      </p>
      {error && <p id="inq-err" className="lp-inq-err" role="alert">{error}</p>}
      {state === 'fail' && (
        <p className="lp-inq-err" role="alert">
          {FAIL_MESSAGES[failReason]} 메일 <a href={CONTACT_MAILTO}>{CONTACT_EMAIL}</a> 또는 대표 전화{' '}
          <a href={`tel:${CONTACT_PHONE_TEL}`}>{CONTACT_PHONE}</a> 로도 문의할 수 있습니다.
        </p>
      )}
      {state === 'unknown' && (
        <p className="lp-inq-err" role="alert">
          응답이 늦어 접수 여부를 확인하지 못했습니다. 다시 보내기 전에 메일 <a href={CONTACT_MAILTO}>{CONTACT_EMAIL}</a> 또는 대표 전화{' '}
          <a href={`tel:${CONTACT_PHONE_TEL}`}>{CONTACT_PHONE}</a> 로 접수 여부를 확인해 주세요.
        </p>
      )}
      <button type="submit" className="lp-btn lp-btn-main lp-btn-lg" disabled={state === 'sending'}>
        {state === 'sending' ? '보내는 중' : '도입 문의 보내기'}
      </button>
    </form>
  );
}
