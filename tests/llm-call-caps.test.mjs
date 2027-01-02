/**
 * AI 하루, 한 달 호출 상한. 가짜 fetch 만 쓴다(밖으로 나가는 호출 없음).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { importLib, tscPath } from './_compile.mjs';

const opts = tscPath() !== null ? {} : { skip: 'typescript 미설치 — npm ci 후 실행' };

delete process.env.CHAT_DATA_DIR;

const cfg = (over = {}) => ({
  live: true,
  provider: 'anthropic',
  model: 'test-model',
  apiKey: 'sk-test',
  baseUrl: 'https://example.invalid',
  maxInputChars: 6000,
  maxOutputTokens: 200,
  timeoutMs: 500,
  retries: 0,
  maxCallsPerMinute: 60,
  maxCallsPerDay: 200,
  maxCallsPerMonth: 3000,
  ...over,
});

function fakeFetch(status = 200) {
  const calls = [];
  const f = async () => {
    calls.push(1);
    return { ok: status < 300, status, json: async () => ({ content: [{ type: 'text', text: '답' }] }) };
  };
  f.calls = calls;
  return f;
}

const load = () => importLib('llm', ['monitoring', 'storage', 'logger', 'kst']);
const ask = (llm, config, f, at) =>
  llm.complete(
    { system: 's', messages: [{ role: 'user', content: 'q' }] },
    { config, fetchImpl: f, sleep: async () => {}, now: () => Date.parse(at) },
  );

test('환경 값을 정하지 않으면 낮은 기본 상한이고, 0 은 부르지 않는다는 뜻이다', opts, async () => {
  const llm = await load();
  const d = llm.readConfig({});
  assert.equal(d.maxCallsPerDay, 200);
  assert.equal(d.maxCallsPerMonth, 3000);
  assert.equal(llm.readConfig({}).live, false);

  llm.resetLLMState();
  const f = fakeFetch();
  const r = await ask(llm, cfg({ maxCallsPerDay: 0 }), f, '2027-01-02T10:00:00+09:00');
  assert.equal(r.reason, 'daily_limit');
  assert.equal(f.calls.length, 0);
});

test('하루 상한을 넘으면 부르지 않고, 한국 시간 다음 날에 다시 센다', opts, async () => {
  const llm = await load();
  llm.resetLLMState();
  const f = fakeFetch();
  const c = cfg({ maxCallsPerDay: 2 });

  assert.equal((await ask(llm, c, f, '2027-01-02T23:50:00+09:00')).ok, true);
  assert.equal((await ask(llm, c, f, '2027-01-02T23:52:00+09:00')).ok, true);
  const third = await ask(llm, c, f, '2027-01-02T23:54:00+09:00');
  assert.equal(third.ok, false);
  assert.equal(third.reason, 'daily_limit');
  assert.equal(f.calls.length, 2, '상한 초과분은 호출 자체가 나가지 않아야 한다');

  assert.equal((await ask(llm, c, f, '2027-01-03T00:01:00+09:00')).ok, true);
  assert.equal(llm.llmState(Date.parse('2027-01-03T00:02:00+09:00')).callsToday, 1);
  assert.equal(llm.llmState(Date.parse('2027-01-03T00:02:00+09:00')).callsThisMonth, 3);
});

test('한 달 상한은 날이 바뀌어도 남고, 다음 달에 다시 센다. 재시도도 센다', opts, async () => {
  const llm = await load();
  llm.resetLLMState();
  const bad = fakeFetch(503);
  const first = await ask(llm, cfg({ maxCallsPerMonth: 2, retries: 3 }), bad, '2027-01-10T10:00:00+09:00');
  assert.equal(first.ok, false);
  assert.equal(bad.calls.length, 2, '재시도까지 합쳐 상한을 넘지 않는다');

  const f = fakeFetch();
  const next = await ask(llm, cfg({ maxCallsPerMonth: 2 }), f, '2027-01-11T10:00:00+09:00');
  assert.equal(next.reason, 'monthly_limit');
  assert.equal(f.calls.length, 0);
  assert.equal((await ask(llm, cfg({ maxCallsPerMonth: 2 }), f, '2027-02-01T00:00:10+09:00')).ok, true);
  llm.resetLLMState();
});

test('데이터 폴더를 정한 설치는 다시 켜도 이어 세고, 파일에는 건수와 날짜만 남는다', opts, async () => {
  const llm = await load();
  const dir = mkdtempSync(path.join(tmpdir(), 'cb-llmcap-'));
  process.env.CHAT_DATA_DIR = dir;
  try {
    llm.resetLLMState();
    const f = fakeFetch();
    const c = cfg({ maxCallsPerDay: 2 });
    await ask(llm, c, f, '2027-01-02T10:00:00+09:00');
    llm.resetLLMState(); // 다시 켠 것과 같다(메모리가 비었다)
    await ask(llm, c, f, '2027-01-02T10:01:00+09:00');
    llm.resetLLMState();
    assert.equal((await ask(llm, c, f, '2027-01-02T10:02:00+09:00')).reason, 'daily_limit');
    assert.equal(f.calls.length, 2);

    const saved = JSON.parse(readFileSync(path.join(dir, 'llmusage.json'), 'utf8'));
    assert.deepEqual(saved, { day: '2027-01-02', dayCalls: 2, month: '2027-01', monthCalls: 2 });
  } finally {
    delete process.env.CHAT_DATA_DIR;
    llm.resetLLMState();
    rmSync(dir, { recursive: true, force: true });
  }
});
