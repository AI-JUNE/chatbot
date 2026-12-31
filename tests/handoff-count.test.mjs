// 12-31 — 상담사에게 넘긴 말은 「자동 응대 완료」로 세지 않는다. 관리 화면에 대기 1건이 있는데 완료율이 100% 로 보이던 것.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importLib } from './_compile.mjs';

process.env.STORAGE_DRIVER = 'memory';
const cl = await importLib('convlog', DEPS());
function DEPS() {
  const m = /const CONVLOG_DEPS = (\[[\s\S]*?\]);/.exec(readFileSync(new URL('./runtime.test.mjs', import.meta.url), 'utf8'));
  return Function(`return ${m[1]}`)();
}
const turn = (x) => cl.logTurn({ sessionId: 's1', channel: 'web', message: '주차 되나요', reply: '됩니다', intent: 'kb:안내', source: 'kb', escalate: false, confidence: 0.9, latencyMs: 1, tenant: null, ...x });

test('상담사 전환을 접수한 말은 자동 응대 완료와 채널 응답에서 빠진다', () => {
  cl.resetLogs();
  turn({});
  turn({ message: '상담사 연결해 주세요', reply: '접수합니다', intent: 'rule:human', source: 'rule', escalate: true });
  const st = cl.convStats();
  assert.equal(st.totalTurns, 2);
  assert.equal(st.autoHandled, 1);
  assert.equal(st.escalatedTurns, 1);
  const web = st.channels?.find((c) => c.channel === 'web') ?? Object.values(st).flat().find((c) => c && c.channel === 'web' && 'answered' in c);
  assert.equal(web.answered, 1);
  assert.equal(web.escalated, 1);
});

test('관리 화면 문구의 조사가 맞다', () => {
  const src = readFileSync(new URL('../src/app/admin/page.tsx', import.meta.url), 'utf8');
  assert.match(src, /note="상담사가 응대하고 있는 요청"/);
});
