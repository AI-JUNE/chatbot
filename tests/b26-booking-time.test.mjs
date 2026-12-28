// B26 — 예약 접수가 「내일 3시」를 새벽 3시로, 「오후 2-3시」를 2월 3일로, 「점심 1시」를 01시로,
// 「밤 1시」를 13시로, 「2시 말고 4시」를 2시로 접수하던 것. 기대값은 결과를 보기 전에 적었다
// (작업자가 붙인 정답이며 사람 검수 전). 기준 시각은 2026-12-29(화) 10:00 KST.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const lib = () => importLib('slots', ['normalize', 'handoff', 'kst', 'refusal', 'pii', 'text', 'choice']);
const NOW = new Date('2026-12-29T10:00:00+09:00');
const DT = { key: 'datetime', label: '희망 일시', kind: 'datetime', hint: '예: 내일 오후 2시', required: true };

test('B26: 오전·오후 없이 1~6시는 확정하지 않고 되묻고, 답한 반나절을 붙인다', async () => {
  const S = await lib();
  const ask = S.validateSlot(DT, '내일 3시', NOW);
  assert.equal(ask.ok, false, '새벽 3시로 접수됐다');
  assert.match(ask.message, /오전인지 오후인지/);
  assert.match(ask.message, /12월 30일/);
  assert.equal(ask.parts.noMeridiem, true);
  assert.deepEqual(S.validateSlot(DT, '오후요', NOW, ask.parts), { ok: true, value: '2026-12-30 15:00' });
  assert.deepEqual(S.validateSlot(DT, '오전이요', NOW, ask.parts), { ok: true, value: '2026-12-30 03:00' });
  assert.deepEqual(S.validateSlot(DT, 'pm', NOW, ask.parts), { ok: true, value: '2026-12-30 15:00' });

  // 「오늘 3시」는 지났다고 하지 않고 되묻는다(오후 3시는 아직 오지 않았다).
  const today = S.validateSlot(DT, '오늘 3시', NOW);
  assert.equal(today.ok, false);
  assert.match(today.message, /오전인지 오후인지/);
  assert.deepEqual(S.validateSlot(DT, '오후', NOW, today.parts), { ok: true, value: '2026-12-29 15:00' });

  // 반나절이 아닌 답은 계속 묻는다(실패 경로).
  const again = S.validateSlot(DT, '모르겠어요', NOW, ask.parts);
  assert.equal(again.ok, false);

  // 밤으로 답하면 그 날 밤이 넘어간 자리다.
  const night = S.validateSlot(DT, '내일 1시', NOW);
  assert.deepEqual(S.validateSlot(DT, '밤이요', NOW, night.parts), { ok: true, value: '2026-12-31 01:00' });

  // 콜론 꼴: 한 자리는 묻고, 두 자리(03:30)는 24시 표기로 받는다.
  assert.equal(S.validateSlot(DT, '내일 3:30', NOW).ok, false);
  assert.deepEqual(S.validateSlot(DT, '내일 03:30', NOW), { ok: true, value: '2026-12-30 03:30' });
});

test('B26: 오전·오후를 처음 되묻는 것은 못 알아들은 횟수로 세지 않는다', async () => {
  const S = await lib();
  const form = S.FORMS.find((f) => f.id === 'reservation');
  let state = { formId: 'reservation', asked: 'datetime', values: { name: '홍길동' }, retries: 0, startedAt: '' };
  let r = S.applyInput(form, state, '아무때나요', NOW);
  assert.equal(r.kind, 'invalid');
  assert.equal(r.state.retries, 1);
  r = S.applyInput(form, r.state, '내일 3시', NOW);
  assert.equal(r.kind, 'invalid', '상담원으로 넘어갔다');
  assert.equal(r.state.retries, 1);
  r = S.applyInput(form, r.state, '오후요', NOW);
  assert.equal(r.kind, 'progress');
  assert.equal(r.state.values.datetime, '2026-12-30 15:00');
  // 반나절을 끝내 말하지 않으면 그때부터 센다(무한히 묻지 않는다).
  state = { formId: 'reservation', asked: 'datetime', values: { name: '홍길동' }, retries: 0, startedAt: '' };
  r = S.applyInput(form, state, '내일 3시', NOW);
  r = S.applyInput(form, r.state, '글쎄요', NOW);
  r = S.applyInput(form, r.state, '음', NOW);
  r = S.applyInput(form, r.state, '몰라요', NOW);
  assert.equal(r.kind, 'max_retry');
});

test('B26: 시간 범위, 점심·밤, 「말고」 뒤의 시각을 읽는다', async () => {
  const S = await lib();
  for (const [input, want] of [
    ['내일 오후 2-3시', '2026-12-30 14:00'],
    ['내일 오후 2~3시요', '2026-12-30 14:00'],
    ['내일 점심 1시', '2026-12-30 13:00'],
    ['1월 3일 밤 1시', '2027-01-04 01:00'],
    ['내일 밤 1시요', '2026-12-31 01:00'],
    ['1월 5일 오후 2시 말고 4시', '2027-01-05 16:00'],
    ['내일 오전 10시 말고 오후 4시', '2026-12-30 16:00'],
  ]) {
    assert.deepEqual(S.validateSlot(DT, input, NOW), { ok: true, value: want }, input);
  }
});

test('B26: 요일, 「3일 뒤」, 「30일」, 「두 시」를 읽는다', async () => {
  const S = await lib();
  for (const [input, want] of [
    ['금요일 오후 2시', '2027-01-01 14:00'],
    ['다음 주 월요일 오전 10시', '2027-01-04 10:00'],
    ['3일 뒤 오후 2시', '2027-01-01 14:00'],
    ['이틀 후 오후 5시', '2026-12-31 17:00'],
    ['30일 오후 2시', '2026-12-30 14:00'],
    ['내일 오후 두 시', '2026-12-30 14:00'],
    ['내일 오후 세시 반', '2026-12-30 15:30'],
  ]) {
    assert.deepEqual(S.validateSlot(DT, input, NOW), { ok: true, value: want }, input);
  }
  // 낱말 속의 「두시」는 시각이 아니다.
  assert.equal(S.parseDateTimeParts('여기 가두시면 돼요', NOW).time, null);
  // 「2시간」은 시각이 아니다.
  assert.equal(S.parseDateTimeParts('2-3시간 걸려요', NOW).time, null);
});

test('B26: 종전에 맞던 말은 그대로 받는다', async () => {
  const S = await lib();
  for (const [input, want] of [
    ['내일 10시', '2026-12-30 10:00'],
    ['내일 오후 2시', '2026-12-30 14:00'],
    ['내일 말고 모레 오후 2시', '2026-12-31 14:00'],
    ['2027-02-10 14:30', '2027-02-10 14:30'],
    ['내일 7시', '2026-12-30 07:00'],
    ['내일 오전 12시', '2026-12-30 00:00'],
  ]) {
    assert.deepEqual(S.validateSlot(DT, input, NOW), { ok: true, value: want }, input);
  }
  // 거둔 날짜 뒤에 날짜가 없으면 앞 날짜를 쓰지 않는다.
  const noDate = S.validateSlot(DT, '오늘 말고 오후 2시', NOW);
  assert.equal(noDate.ok, false);
  // 달력에 없는 날은 그대로 되묻고, 들고 있는 시각의 되묻기 표시도 남긴다.
  const bad = S.validateSlot(DT, '2월 30일 3시', NOW);
  assert.equal(bad.ok, false);
  assert.match(bad.message, /달력에 없는 날/);
  assert.equal(bad.parts.noMeridiem, true);
});
