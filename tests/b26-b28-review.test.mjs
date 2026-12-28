// B26·B28 다시 봄(12-29) — 처음 보는 사람 눈으로 경계를 돌려 본다. 기대값은 결과를 보기 전에 적었다
// (작업자가 붙인 정답이며 사람 검수 전). 기준 시각 2026-12-29(화) 10:00 KST.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const lib = () => importLib('slots', ['normalize', 'handoff', 'kst', 'refusal', 'pii', 'text', 'choice']);
const NOW = new Date('2026-12-29T10:00:00+09:00');
const DT = { key: 'datetime', label: '희망 일시', kind: 'datetime', hint: '예: 내일 오후 2시', required: true };
const NAME = { key: 'name', label: '예약자 성함', kind: 'text', prompt: '', hint: '예: 홍길동' };

test('B26 다시 봄: 날짜 없이 시각만, 분이 붙은 시각, 해를 넘는 밤', async () => {
  const S = await lib();
  // 시각만 말하면 반나절을 먼저 묻고, 그다음 날짜를 묻는다.
  const a = S.validateSlot(DT, '3시', NOW);
  assert.equal(a.ok, false);
  assert.match(a.message, /오전인지 오후인지/);
  const b = S.validateSlot(DT, '오후요', NOW, a.parts);
  assert.equal(b.ok, false);
  assert.match(b.message, /며칠/);
  assert.deepEqual(S.validateSlot(DT, '내일', NOW, b.parts), { ok: true, value: '2026-12-30 15:00' });
  // 분이 붙어도 반나절을 붙인다.
  const c = S.validateSlot(DT, '내일 3시 30분', NOW);
  assert.deepEqual(S.validateSlot(DT, '오후', NOW, c.parts), { ok: true, value: '2026-12-30 15:30' });
  // 반나절 대신 새 시각을 말하면 새 시각을 쓴다.
  assert.deepEqual(S.validateSlot(DT, '오후 4시로 할게요', NOW, c.parts), { ok: true, value: '2026-12-30 16:00' });
  // 12월 31일 밤 12시는 다음 해 1월 1일 0시다.
  assert.deepEqual(S.validateSlot(DT, '12월 31일 밤 12시', NOW), { ok: true, value: '2027-01-01 00:00' });
  // 빈 값
  assert.equal(S.validateSlot(DT, '   ', NOW).ok, false);
});

test('B28 다시 봄: 띄어 쓴 꼬리말, 빈 값, 한 글자', async () => {
  const S = await lib();
  for (const [input, want] of [
    ['홍길동 이요', '홍길동'],
    ['홍길동 입니다', '홍길동'],
    ['김민수 요', '김민수'],
    ['저는 김민수 입니다.', '김민수'],
  ]) {
    assert.deepEqual(S.validateSlot(NAME, input, NOW), { ok: true, value: want }, input);
  }
  assert.equal(S.validateSlot(NAME, '', NOW).ok, false);
  assert.equal(S.validateSlot(NAME, '김', NOW).ok, false);
  // 「저는」만 보낸 것은 이름이 아니다.
  assert.equal(S.validateSlot(NAME, '저는', NOW).ok, false);
});
