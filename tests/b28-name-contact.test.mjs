// B28 — 접수의 이름 칸이 「저는 홍길동입니다」, 「취소할게요」, 「왜요?」를 그대로 이름으로 받고,
// 연락처 칸이 「+82 10-1234-5678」, 「(02)1234-5678」, 「031) 123-4567」을 못 받고,
// 「010_1234_5678」, 「010/1234/5678」, 「010~1234~5678」이 기록에서 가려지지 않던 것.
// 기대값은 결과를 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const slots = () => importLib('slots', ['normalize', 'handoff', 'kst', 'refusal', 'pii', 'text', 'choice']);
const pii = () => importLib('pii', []);
const NOW = new Date('2026-12-29T10:00:00+09:00');
const NAME = { key: 'name', label: '예약자 성함', kind: 'text', prompt: '예약자 성함을 입력해 주세요.', hint: '예: 홍길동' };
const CONTACT = { key: 'contact', label: '연락처', kind: 'contact', pii: true, prompt: '', hint: '예: 010-1234-5678' };

test('B28: 이름 칸은 앞뒤 말을 떼고 이름만 적는다', async () => {
  const S = await slots();
  for (const [input, want] of [
    ['저는 홍길동입니다', '홍길동'],
    ['제 이름은 김철수예요', '김철수'],
    ['성함은 이영희입니다', '이영희'],
    ['홍길동이요', '홍길동'],
    ['김민수요', '김민수'],
    ['네, 홍길동입니다', '홍길동'],
    ['홍길동이라고 합니다', '홍길동'],
    ['김민수라고 해요', '김민수'],
    ['예약자는 박지성이에요.', '박지성'],
    // 그대로 두는 것
    ['홍길동', '홍길동'],
    ['John Smith', 'John Smith'],
    ['응우옌 반 안', '응우옌 반 안'],
    ['박지이요', '박지이요'],
    ['김이요', '김이요'],
    ['남궁민', '남궁민'],
  ]) {
    assert.deepEqual(S.validateSlot(NAME, input, NOW), { ok: true, value: want }, input);
  }
});

test('B28: 그만두기와 물음은 이름으로 저장하지 않는다', async () => {
  const S = await slots();
  for (const input of ['왜요?', '얼마예요?', '얼마예요', '이거 뭐예요', '예약 가능한가요', '언제 열어요', '예약 취소할래요']) {
    const r = S.validateSlot(NAME, input, NOW);
    assert.equal(r.ok, false, input);
    assert.match(r.message, /성함/, input);
  }
  const form = S.FORMS.find((f) => f.id === 'reservation');
  const state = { formId: 'reservation', asked: 'name', values: {}, retries: 0, startedAt: '' };
  for (const input of ['취소할게요', '취소할래요', '그만둘게요', '취소합니다']) {
    assert.equal(S.applyInput(form, state, input, NOW).kind, 'cancelled', input);
  }
  // 이름은 다음 항목으로 넘어간다
  const ok = S.applyInput(form, state, '저는 홍길동입니다', NOW);
  assert.equal(ok.kind, 'progress');
  assert.equal(ok.state.values.name, '홍길동');
});

test('B28: 국가번호와 괄호 지역번호를 연락처로 받는다', async () => {
  const S = await slots();
  for (const [input, want] of [
    ['+82 10-1234-5678', '010-1234-5678'],
    ['+82-10-1234-5678', '010-1234-5678'],
    ['+8210-1234-5678', '010-1234-5678'],
    ['+82 (0)10 1234 5678', '01012345678'],
    ['(02)1234-5678', '02-1234-5678'],
    ['(02) 1234-5678', '02-1234-5678'],
    ['031) 123-4567', '031-123-4567'],
    // 그대로 받던 것
    ['010-1234-5678', '010-1234-5678'],
    ['hong@example.com', 'hong@example.com'],
  ]) {
    assert.deepEqual(S.validateSlot(CONTACT, input, NOW), { ok: true, value: want }, input);
  }
  // 자리 수가 틀린 번호는 그대로 거절한다
  assert.equal(S.validateSlot(CONTACT, '+82 10-123-4567', NOW).ok, false);
});

test('B28: 밑줄, 빗금, 물결로 띄운 번호와 국가번호 꼴도 기록에서 가린다', async () => {
  const P = await pii();
  for (const [input, want] of [
    ['010_1234_5678', '010-****-5678'],
    ['010/1234/5678', '010-****-5678'],
    ['010~1234~5678', '010-****-5678'],
    ['연락처 +82 10-1234-5678 입니다', '연락처 010-****-5678 입니다'],
    ['(02)1234-5678로 주세요', '02-****-5678로 주세요'],
    ['031) 123-4567', '031-****-4567'],
  ]) {
    const r = P.maskPii(input);
    assert.equal(r.text, want, input);
    assert.deepEqual(r.hits, ['phone'], input);
  }
  // 가리지 않던 것은 그대로
  assert.equal(P.maskPii('2026/12/29 오후 2시').text, '2026/12/29 오후 2시');
  assert.equal(P.maskPii('1~2시 사이').text, '1~2시 사이');
  assert.equal(P.maskPii('(주)고원 02)').text, '(주)고원 02)');
  // 카드·주민등록번호 처리는 그대로
  assert.deepEqual(P.maskPii('1234-5678-9012-3456').hits, ['card']);
  assert.deepEqual(P.maskPii('900101-1234567').hits, ['rrn']);
});
