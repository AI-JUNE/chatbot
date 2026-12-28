// B8 도입 문의 양식: 가짜 응답으로만 시험한다(실제 접수 서버로는 보내지 않는다).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importLib } from './_compile.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const inq = () => importLib('inquiry', []);

const base = { name: '홍길동', shop: '고원', tel: '010-1111-2222', mail: '', plan: '기본', msg: '문의', consent: true, website: '', page: 'https://chat.gowon.co.kr/' };
const ok = (body) => async () => ({ ok: true, json: async () => body });

test('B8 정상: ok:true 일 때만 접수, 본문 값은 명세대로', async () => {
  const { submitInquiry } = await inq();
  let sent;
  const r = await submitInquiry(base, async (url, init) => {
    sent = { url, init };
    return { ok: true, json: async () => ({ ok: true }) };
  });
  assert.deepEqual(r, { status: 'ok' });
  assert.equal(sent.url, 'https://www.gowon.co.kr/api/lead');
  assert.equal(sent.init.method, 'POST');
  const body = JSON.parse(sent.init.body);
  assert.equal(body.service, 'chatbot');
  assert.equal(body.src, 'chat.gowon.co.kr');
  assert.equal(body.consent, true);
  assert.equal(body.website, '');
  assert.equal(body.name, '홍길동');
});

test('B8 실패 경로: ok:false, 본문 이상, 서버 오류, 끊김, 8초 초과는 모두 fail', async () => {
  const { submitInquiry } = await inq();
  assert.deepEqual(await submitInquiry(base, ok({ ok: false })), { status: 'fail' });
  assert.deepEqual(await submitInquiry(base, ok(null)), { status: 'fail' });
  assert.deepEqual(await submitInquiry(base, ok({ ok: 'true' })), { status: 'fail' }, '문자열 true 는 접수가 아니다');
  assert.deepEqual(await submitInquiry(base, async () => ({ ok: false, json: async () => ({ ok: true }) })), { status: 'fail' });
  assert.deepEqual(await submitInquiry(base, async () => { throw new Error('network'); }), { status: 'fail' });
  // 응답이 끝내 오지 않는 서버(취소 신호도 무시) — 제한 시간에 끊는다.
  const t0 = Date.now();
  const r = await submitInquiry(base, () => new Promise(() => {}), 50);
  assert.deepEqual(r, { status: 'fail' });
  assert.ok(Date.now() - t0 < 2000);
});

test('B8 보내기 전 확인: 이름, 연락처나 이메일 중 하나, 이메일 형식, 동의', async () => {
  const { submitInquiry, validateInquiry } = await inq();
  let called = 0;
  const f = async () => { called++; return { ok: true, json: async () => ({ ok: true }) }; };
  for (const bad of [
    { ...base, name: ' ' },
    { ...base, tel: '', mail: '' },
    { ...base, tel: '', mail: 'abc' },
    { ...base, consent: false },
  ]) {
    const r = await submitInquiry(bad, f);
    assert.equal(r.status, 'invalid');
    assert.ok(r.reason.length > 0);
  }
  assert.equal(called, 0, '확인에서 걸리면 서버로 보내지 않는다');
  assert.equal(validateInquiry({ ...base, tel: '', mail: 'a@b.co' }), null, '이메일만 있어도 된다');
});

test('B8 화면: 양식, 동의 칸과 처리방침 링크, 메일과 대표 전화 보조, 꼬리말 사업자 정보', () => {
  const form = read('src/components/InquiryForm.tsx');
  assert.match(form, /name="consent"/);
  assert.match(form, /name="website"/, '숨은 칸');
  assert.match(form, /PRIVACY_URL/);
  assert.match(form, /busy\.current/, '두 번 누르기 방지');
  const lib = read('src/lib/inquiry.ts');
  assert.match(lib, /https:\/\/www\.gowon\.co\.kr\/privacy\//);
  const site = read('src/lib/site.ts');
  assert.match(site, /231-87-03617/);
  assert.match(site, /0507-1419-0185/);
  const foot = read('src/components/PublicFooter.tsx');
  assert.match(foot, /COMPANY_BIZ_NO/);
  assert.match(foot, /CONTACT_PHONE/);
  const page = read('src/app/page.tsx');
  assert.match(page, /<InquiryForm \/>/);
  assert.equal(/href=\{CONTACT_MAILTO\}[^>]*lp-btn/.test(page), false, '도입 문의 단추가 메일 앱만 여는 방식으로 돌아가지 않는다');
});

test('B8 손님 화면에 /admin 으로 가는 링크가 없다', () => {
  for (const f of ['src/app/page.tsx', 'src/app/guide/page.tsx', 'src/components/PublicFooter.tsx', 'src/components/InquiryForm.tsx', 'src/app/not-found.tsx', 'src/app/error.tsx', 'src/components/SystemPage.tsx']) {
    const shown = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.equal(/href=["'{`]+\/admin/.test(shown), false, `${f} 에 /admin 링크`);
  }
});
