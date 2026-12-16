// 월간 운영 보고서 (채널톡 벤치마킹 5순위): 건수는 문장 없이 따로 세고, 기록이 없는 달은 그렇다고 말한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const lib = () => importLib('opsReport', ['storage', 'logger', 'monitoring']);
const kst = (s) => new Date(`${s}+09:00`);
const retention = { limit: 500, kept: 0, knownFrom: new Date().toISOString(), dropped: false };
const now = kst('2026-12-16T12:00:00');
const build = (m, over = {}) => m.buildMonthlyReport({ month: '2026-12', tenant: 'all', turns: [], retention, now, ...over });

test('월간 보고: 문의 수, 자료로 답한 비율, 연결 사유를 달과 고객사로 센다', async () => {
  process.env.STORAGE_DRIVER = 'memory';
  const m = await lib();
  m.resetOps();
  const d = kst('2026-12-10T10:00:00');
  m.recordTurn(null, 'kb', d);
  m.recordTurn(null, 'rule', d);
  m.recordTurn(null, 'fallback', d);
  m.recordTurn('eum', 'kb', d);
  m.recordTurn(null, 'empty', d); // 세지 않는다
  m.recordTicket(null, 'customer_request', d);
  m.recordTicket('eum', 'low_confidence', d);
  m.recordTurn(null, 'kb', kst('2026-11-30T23:59:00')); // 지난 달
  const all = build(m);
  assert.equal(all.turns, 4);
  assert.equal(all.answered, 3);
  assert.equal(all.unanswered, 1);
  assert.equal(all.answeredRate, 0.75);
  assert.equal(all.tickets, 2);
  assert.equal(build(m, { tenant: 'eum' }).turns, 1);
  assert.equal(build(m, { tenant: '' }).turns, 3);
  assert.deepEqual(build(m, { tenant: 'eum' }).byReason, [{ code: 'low_confidence', label: '인식 신뢰도 부족', count: 1 }]);
  assert.equal(build(m, { month: '2026-11' }).turns, 1);
});

test('월간 보고: 날짜는 한국 시간으로 가른다', async () => {
  const m = await lib();
  m.resetOps();
  m.recordTurn(null, 'kb', new Date('2026-11-30T15:30:00Z')); // KST 12-01 00:30
  assert.deepEqual(build(m).daily, [{ date: '2026-12-01', turns: 1, tickets: 0 }]);
});

test('월간 보고: 문의가 없으면 비율을 만들지 않고, 집계 전의 달은 기록 없음이라고 말한다', async () => {
  const m = await lib();
  m.resetOps();
  assert.equal(build(m).answeredRate, null);
  assert.match(build(m).notes[0], /아직 집계된 문의가 없습니다/);
  m.recordTurn(null, 'kb', kst('2026-12-16T10:00:00'));
  assert.match(build(m, { month: '2026-10' }).notes[0], /기록 없음/);
  assert.match(build(m).notes[0], /2026-12-16에 시작/);
});

test('월간 보고: 답하지 못한 질문은 그 달, 그 고객사의 것만 묶는다', async () => {
  const m = await lib();
  m.resetOps();
  const t = (message, at, tenant = null, source = 'fallback') => ({ message, at, tenant, source });
  const turns = [
    t('주차 되나요?', '2026-12-10T01:00:00.000Z'),
    t('주차되나요', '2026-12-11T01:00:00.000Z'),
    t('할인 있나요', '2026-12-12T01:00:00.000Z'),
    t('지난달 질문', '2026-11-12T01:00:00.000Z'),
    t('답한 질문', '2026-12-12T01:00:00.000Z', null, 'kb'),
    t('다른 고객사 질문', '2026-12-12T01:00:00.000Z', 'eum'),
  ];
  const r = build(m, { tenant: '', turns });
  assert.deepEqual(r.questions.map((q) => [q.question, q.count]), [['주차되나요', 2], ['할인 있나요', 1]]);
  assert.equal(m.faqAdvice(2), 'FAQ 추가 권장');
});

test('월간 보고: 저장분에는 문장이 없고, 어긋난 칸은 복원하지 않는다', async () => {
  const m = await lib();
  m.resetOps();
  assert.equal(m.importOps({ days: {
    '2026-12-05': { '': { sources: { kb: 3, evil: 9, rule: -1 }, tickets: { policy: 2, nope: 5 }, message: '원문' } },
    '2026-02-31': { '': { sources: { kb: 100 } } },
  } }), true);
  const r = build(m);
  assert.equal(r.turns, 3);
  assert.equal(r.tickets, 2);
  assert.equal(r.since, '2026-12-05');
  assert.equal(m.importOps(null), false);
});

test('월간 보고 CSV: 요약과 질문이 담기고 수식으로 시작하는 질문은 막는다', async () => {
  const m = await lib();
  m.resetOps();
  m.recordTurn(null, 'fallback', kst('2026-12-10T10:00:00'));
  const r = build(m, { turns: [{ message: '=cmd()', at: '2026-12-10T01:00:00.000Z', tenant: null, source: 'fallback' }] });
  const csv = m.reportToCsv(r, '전체');
  assert.match(csv, /문의 수,1/);
  assert.match(csv, /자료로 답한 비율,0%/);
  assert.match(csv, /'=cmd\(\)/);
});
