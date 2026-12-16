// 운영시간 설정과 시간 외 안내 (채널톡 벤치마킹 2순위): 설정이 없으면 변화 없음, 한국 시간 기준, 시간 외에도 접수는 유지.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importLib } from './_compile.mjs';

const CFG = JSON.stringify({ days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', holidays: ['2026-12-25'] });
const ENV = { BUSINESS_HOURS: CFG };
// KST 기준으로 적은 시각을 UTC 로 옮긴다(+09:00).
const kst = (s) => new Date(`${s}+09:00`);

test('운영시간: 설정이 없거나 형식이 틀리면 null 이고 안내 문구도 없다', async () => {
  const h = await importLib('hours', ['kst']);
  assert.equal(h.parseBusinessHours(undefined), null);
  assert.equal(h.parseBusinessHours('{깨진'), null);
  assert.equal(h.parseBusinessHours('{"days":[],"start":"09:00","end":"18:00"}'), null);
  assert.equal(h.parseBusinessHours('{"days":[1],"start":"18:00","end":"09:00"}'), null);
  assert.equal(h.parseBusinessHours('{"days":[1],"start":"9시","end":"18:00"}'), null);
  assert.equal(h.afterHoursLine(null, kst('2026-12-19T03:00:00'), {}), '');
  assert.equal(h.hoursStatus('eum', kst('2026-12-19T03:00:00'), {}), null);
});

test('운영시간: 한국 시간 기준으로 안과 밖을 가른다(시작 포함, 끝 미포함)', async () => {
  const h = await importLib('hours', ['kst']);
  const hours = h.parseBusinessHours(CFG);
  assert.equal(h.isOpenNow(hours, kst('2026-12-16T09:00:00')), true); // 수요일 시작 시각
  assert.equal(h.isOpenNow(hours, kst('2026-12-16T17:59:00')), true);
  assert.equal(h.isOpenNow(hours, kst('2026-12-16T18:00:00')), false); // 끝 시각
  assert.equal(h.isOpenNow(hours, kst('2026-12-16T08:59:00')), false);
  assert.equal(h.isOpenNow(hours, kst('2026-12-19T10:00:00')), false); // 토요일
  assert.equal(h.isOpenNow(hours, kst('2026-12-25T10:00:00')), false); // 공휴일
  // KST 자정 직후(UTC 로는 전날)도 한국 날짜로 판정한다.
  assert.equal(h.isOpenNow(hours, kst('2026-12-17T00:30:00')), false);
});

test('운영시간: 다음 운영 시작은 주말과 공휴일을 건너뛴다', async () => {
  const h = await importLib('hours', ['kst']);
  const hours = h.parseBusinessHours(CFG);
  assert.equal(h.nextOpening(hours, kst('2026-12-16T10:00:00')), null); // 운영 중
  assert.deepEqual(h.nextOpening(hours, kst('2026-12-16T20:00:00')), { date: '2026-12-17', time: '09:00', weekday: '목' });
  assert.deepEqual(h.nextOpening(hours, kst('2026-12-16T07:00:00')), { date: '2026-12-16', time: '09:00', weekday: '수' }); // 같은 날 아침
  assert.deepEqual(h.nextOpening(hours, kst('2026-12-24T19:00:00')), { date: '2026-12-28', time: '09:00', weekday: '월' }); // 금 공휴일 + 주말
});

test('운영시간: 시간 외 안내는 접수 저장과 다음 운영시간을 말하고, 운영 중이면 비어 있다', async () => {
  const h = await importLib('hours', ['kst']);
  const off = h.afterHoursLine(null, kst('2026-12-19T10:00:00'), ENV);
  assert.match(off, /운영시간이 아닙니다/);
  assert.match(off, /접수는 저장/);
  assert.match(off, /2026-12-21 월요일 09:00/);
  assert.equal(h.afterHoursLine(null, kst('2026-12-16T10:00:00'), ENV), '');
  assert.deepEqual(h.hoursStatus(null, kst('2026-12-16T10:00:00'), ENV), { open: true });
});

test('운영시간: 고객사별 설정이 공통 설정보다 앞선다', async () => {
  const h = await importLib('hours', ['kst']);
  const env = { ...ENV, BUSINESS_HOURS_EUM: JSON.stringify({ days: [6], start: '10:00', end: '14:00' }) };
  assert.equal(h.resolveBusinessHours('eum', env).days.join(','), '6');
  assert.equal(h.resolveBusinessHours('other', env).days.join(','), '1,2,3,4,5');
  // 고객사 값이 깨졌으면 공통 값으로 돌아간다.
  const broken = { ...ENV, BUSINESS_HOURS_EUM: '깨짐' };
  assert.equal(h.resolveBusinessHours('eum', broken).days.join(','), '1,2,3,4,5');
});

test('운영시간: 접수 경로가 시간 외 안내를 붙이고 접수는 막지 않는다', () => {
  const chat = readFileSync(new URL('../src/lib/chat.ts', import.meta.url), 'utf8');
  assert.match(chat, /afterHoursLine\(tenantOf\(sessionId\)\)/);
  const route = readFileSync(new URL('../src/app/api/escalation/route.ts', import.meta.url), 'utf8');
  assert.match(route, /hoursStatus\(tenant\)/);
  // createTicket 호출이 운영시간 판정보다 먼저다(막지 않는다).
  assert.ok(route.indexOf('createTicket({') < route.indexOf('hoursStatus(tenant)'));
});
