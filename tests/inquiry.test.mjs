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

test('B8 실패 경로: ok:false, 본문 이상, 서버 오류, 끊김은 fail(접수 안 됨)', async () => {
  const { submitInquiry } = await inq();
  const fail = { status: 'fail', reason: 'server' };
  assert.deepEqual(await submitInquiry(base, ok({ ok: false })), fail);
  assert.deepEqual(await submitInquiry(base, ok(null)), fail);
  assert.deepEqual(await submitInquiry(base, ok({ ok: 'true' })), fail, '문자열 true 는 접수가 아니다');
  assert.deepEqual(await submitInquiry(base, async () => ({ ok: false, json: async () => ({ ok: true }) })), fail);
  assert.deepEqual(await submitInquiry(base, async () => ({ ok: true, json: async () => { throw new Error('html'); } })), fail, '본문이 JSON 이 아님');
  assert.deepEqual(await submitInquiry(base, async () => { throw new Error('network'); }), fail);
});

test('B8 다시 봄: 시간 초과는 「접수 안 됨」이 아니라 「확인 못 함」(unknown)', async () => {
  const { submitInquiry } = await inq();
  // 응답이 끝내 오지 않는 서버(취소 신호도 무시) — 제한 시간에 끊는다.
  const t0 = Date.now();
  assert.deepEqual(await submitInquiry(base, () => new Promise(() => {}), 50), { status: 'unknown' });
  assert.ok(Date.now() - t0 < 2000);
  // 취소 신호를 따르는 서버 — 끊긴 뒤 던지는 오류도 unknown 으로 남는다.
  const abortable = (_u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted'))));
  assert.deepEqual(await submitInquiry(base, abortable, 30), { status: 'unknown' });
});

test('B8 다시 봄: 서버가 알려 준 까닭(tel, mail, rate)마다 다른 안내, 모르는 값은 server', async () => {
  const { submitInquiry, FAIL_MESSAGES, failReasonOf } = await inq();
  for (const reason of ['tel', 'mail', 'rate']) {
    const r = await submitInquiry(base, async () => ({ ok: false, json: async () => ({ ok: false, error: reason }) }));
    assert.deepEqual(r, { status: 'fail', reason });
    assert.ok(FAIL_MESSAGES[reason].length > 0);
  }
  assert.equal(failReasonOf({ ok: false, reason: 'rate' }), 'rate');
  assert.equal(failReasonOf({ ok: false, error: '<script>' }), 'server');
  assert.equal(failReasonOf('rate'), 'server');
  assert.equal(new Set(Object.values(FAIL_MESSAGES)).size, 4, '까닭마다 문구가 다르다');
});

test('B8 다시 봄: 연락처 형식(B10 부터 0으로 시작하는 9~11자리), 큰 값은 잘라서 보냄', async () => {
  const { validateInquiry, buildLeadBody } = await inq();
  for (const bad of ['1234', '010-abcd-5678', '1'.repeat(16)]) {
    assert.ok(validateInquiry({ ...base, tel: bad }), `${bad} 는 거절`);
  }
  for (const good of ['010-1234-5678', '02 123 4567', '+82 10-1234-5678', '(02)123-4567']) {
    assert.equal(validateInquiry({ ...base, tel: good }), null, `${good} 는 통과`);
  }
  // B10: 상한은 접수 서버(home.js MAX)와 같다 — 이름 30, 글 1,000.
  const body = buildLeadBody({ ...base, name: '가'.repeat(500), msg: '나'.repeat(9000) });
  assert.equal(body.name.length, 30);
  assert.equal(body.msg.length, 1000);
});

test('B10 문의 글: 1,000자는 보내고, 넘으면 자르지 않고 보내기 전에 줄여 달라고 한다', async () => {
  const { submitInquiry, validateInquiry, LEAD_MAX } = await inq();
  assert.equal(LEAD_MAX.msg, 1000);
  assert.equal(validateInquiry({ ...base, msg: '가'.repeat(1000) }), null);
  assert.equal(validateInquiry({ ...base, msg: `  ${'가'.repeat(1000)}  ` }), null, '앞뒤 빈칸은 세지 않음(서버도 trim)');
  assert.equal(validateInquiry({ ...base, msg: '' }), null, '빈 글도 된다');
  let called = 0;
  const r = await submitInquiry({ ...base, msg: '가'.repeat(1001) }, async () => { called++; return { ok: true, json: async () => ({ ok: true }) }; });
  assert.equal(r.status, 'invalid');
  assert.match(r.reason, /1,000자/);
  assert.match(r.reason, /1,001자/);
  assert.equal(called, 0, '잘린 채 「접수됨」이 뜨지 않게 서버로 보내지 않는다');
  assert.match(validateInquiry({ ...base, name: '가'.repeat(31) }), /30자/);
});

test('B10 번호: 서버가 받는 0으로 시작하는 9~11자리만, +82 는 국내 번호로, 안심번호·대표번호는 까닭과 함께', async () => {
  const { validateInquiry, buildLeadBody, normalizeTel } = await inq();
  assert.equal(normalizeTel('+82 10-1234-5678'), '01012345678');
  assert.equal(normalizeTel('+82-2-123-4567'), '021234567');
  assert.equal(normalizeTel('82 010 1234 5678'), '01012345678');
  assert.equal(normalizeTel('010-1234-5678'), '01012345678');
  assert.equal(buildLeadBody({ ...base, tel: '+82 10-1234-5678' }).tel, '01012345678');
  for (const good of ['010-1234-5678', '02-123-4567', '031-123-4567', '+82 10 1234 5678', '0101234567']) {
    assert.equal(validateInquiry({ ...base, tel: good }), null, good);
  }
  assert.match(validateInquiry({ ...base, tel: '0507-1419-0185' }), /안심번호/);
  assert.match(validateInquiry({ ...base, tel: '1588-1234' }), /대표번호/);
  assert.match(validateInquiry({ ...base, tel: '1588-1234', mail: 'a@b.co' }), /대표번호/, '메일이 있어도 번호가 말없이 사라지지 않게 알린다');
  assert.match(validateInquiry({ ...base, tel: '12345678' }), /0으로 시작/);
  assert.match(validateInquiry({ ...base, tel: '010-1234-56789' }), /0으로 시작/, '12자리');
  assert.match(validateInquiry({ ...base, tel: '', mail: `${'a'.repeat(95)}@b.com` }), /이메일/, '서버 상한 100자 넘는 메일');
});

test('B10 다시 봄: 보내기 전 확인을 통과한 값은 접수 서버 규칙(0. 홈피 worker/home.js parseLead)에서 하나도 버려지지 않는다', async () => {
  const { validateInquiry, buildLeadBody } = await inq();
  // 서버 규칙을 그대로 옮김(다른 저장소라 가져오지 않고 같은 식으로 적음, 12-28 밤 대조)
  const SERVER_MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const SERVER_MAX = { name: 30, shop: 60, plan: 40, msg: 1000, mail: 100 };
  const inputs = [
    { tel: '+82 10 1234 5678', mail: '' },
    { tel: '', mail: 'owner@shop.co.kr' },
    { tel: '02-123-4567', mail: 'owner@shop.co.kr' },
    { tel: '(031) 123-4567', mail: '', msg: '가'.repeat(1000), name: '가'.repeat(30), shop: '나'.repeat(60) },
  ];
  for (const x of inputs) {
    const input = { ...base, ...x };
    assert.equal(validateInquiry(input), null, JSON.stringify(x).slice(0, 80));
    const b = buildLeadBody(input);
    if (x.tel) assert.match(b.tel.replace(/[^0-9]/g, ''), /^0[0-9]{8,10}$/, '번호가 서버에서 버려짐');
    if (x.mail) assert.ok(b.mail.length <= SERVER_MAX.mail && SERVER_MAIL.test(b.mail), '메일이 서버에서 버려짐');
    for (const k of ['name', 'shop', 'plan', 'msg']) assert.equal(b[k], String(input[k]).trim(), `${k} 가 잘림`);
  }
  // 번호는 맞아도 메일이 틀리면 막는다(서버는 메일만 말없이 버리고 「접수됨」으로 답한다)
  assert.match(validateInquiry({ ...base, mail: 'owner@shop' }), /이메일/);
  // 기호만 적은 연락처, 30자 넘는 이름
  assert.match(validateInquiry({ ...base, tel: '---', mail: '' }), /0으로 시작/);
  assert.match(validateInquiry({ ...base, name: '가'.repeat(31) }), /30자/);
});

test('B10 화면: 입력칸 상한이 서버와 같고, 글자 수를 보이며, 글 칸은 붙여 넣은 글을 자르지 않는다', () => {
  const form = read('src/components/InquiryForm.tsx');
  assert.doesNotMatch(form, /maxLength=\{2000\}/);
  assert.match(form, /maxLength=\{LEAD_MAX\.name\}/);
  assert.match(form, /LEAD_MAX\.msg\.toLocaleString/);
  assert.match(form, /0507 안심번호, 1588 대표번호는 받지 않습니다/);
  const m = form.match(/<textarea name="msg"[\s\S]*?maxLength=\{(\d+)\}/);
  assert.ok(m && Number(m[1]) > 1000, '글 칸이 1,000자에서 잘리면 손님이 쓴 글이 사라진다');
});

test('B8 다시 봄: 스크립트가 안 돌아도 주소줄에 값이 안 붙고, 실패해도 쓴 내용이 남고, 동의 내용이 구체적', () => {
  const form = read('src/components/InquiryForm.tsx');
  assert.match(form, /<form[^>]*method="post"/, 'GET 이면 이름·연락처가 주소에 붙는다');
  // 양식을 비우는 곳은 접수 성공 한 곳뿐.
  assert.equal((form.match(/setForm\(EMPTY\)/g) || []).length, 1);
  assert.match(form, /status === 'ok'\) \{\s*setState\('ok'\);\s*setForm\(EMPTY\)/);
  for (const w of ['수집 항목', '목적', '보관 기간: 접수 후 6개월', '동의하지 않을 수 있으며']) {
    assert.ok(form.includes(w), `동의 안내에 「${w}」`);
  }
  assert.match(form, /접수 여부를 확인하지 못했습니다/);
  assert.doesNotMatch(form, /접수되지 않았습니다/);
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
