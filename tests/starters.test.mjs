// 추천 질문 편집 (채널톡 벤치마킹 6순위): 고객사별 저장, 연락처 차단, 없으면 종전 동작, 화면과 연결.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importLib } from './_compile.mjs';

const lib = () => importLib('starters', ['storage', 'logger', 'monitoring', 'pii', 'limits', 'tenants', 'normalize']);

test('추천 질문 저장: 고객사별로 따로 두고, 비우면 종전 동작으로 돌아간다', async () => {
  process.env.STORAGE_DRIVER = 'memory';
  const m = await lib();
  m.resetStarters();
  assert.equal(m.starterOverride(null), null);
  const a = m.saveStarters('', ['  요금이   얼마인가요? ', '운영시간 안내']);
  assert.equal(a.ok, true);
  assert.deepEqual(a.starters, ['요금이 얼마인가요?', '운영시간 안내']);
  const b = m.saveStarters('eum', ['활동 시간']);
  assert.equal(b.ok, true);
  assert.deepEqual(m.starterOverride('eum'), ['활동 시간']);
  assert.deepEqual(m.starterOverride(null), ['요금이 얼마인가요?', '운영시간 안내']);
  assert.equal(m.saveStarters('', []).ok, true);
  assert.equal(m.starterOverride(null), null);
  assert.deepEqual(m.starterOverride('eum'), ['활동 시간']);
});

test('추천 질문 저장: 어긋난 줄이 있으면 아무것도 바꾸지 않는다', async () => {
  const m = await lib();
  m.resetStarters();
  m.saveStarters('', ['처음 질문']);
  assert.equal(m.saveStarters('', ['']).ok, false);
  assert.equal(m.saveStarters('', ['같은 질문', '같은 질문']).ok, false);
  assert.equal(m.saveStarters('', ['가'.repeat(m.STARTER_LEN + 1)]).ok, false);
  assert.equal(m.saveStarters('', Array.from({ length: m.MAX_STARTERS + 1 }, (_, i) => `질문 ${i}`)).ok, false);
  assert.equal(m.saveStarters('', '목록 아님').ok, false);
  assert.equal(m.saveStarters('BAD TENANT!', ['질문']).ok, false);
  assert.deepEqual(m.getStarters(null), ['처음 질문']);
});

test('추천 질문 저장: 전화번호나 이메일이 든 문장은 받지 않는다', async () => {
  const m = await lib();
  m.resetStarters();
  const phone = m.saveStarters('', ['010-1234-5678 로 연락']);
  assert.equal(phone.ok, false);
  assert.match(phone.error, /전화번호나 이메일/);
  assert.equal(m.saveStarters('', ['a.b@example.com 문의']).ok, false);
  assert.equal(m.isUsableStarter('010-1234-5678'), false);
  assert.equal(m.isUsableStarter('요금 안내'), true);
});

test('추천 질문: 위젯 설정과 관리 화면에 연결돼 있다', () => {
  const kb = readFileSync(new URL('../src/lib/tenantKB.ts', import.meta.url), 'utf8');
  assert.match(kb, /starterOverride\(preset\.id\) \?\? topQuestions/);
  assert.match(kb, /starterOverride\(null\) \?\? topQuestions/);
  const route = readFileSync(new URL('../src/app/api/admin/starters/route.ts', import.meta.url), 'utf8');
  assert.equal((route.match(/requireAdmin\(req\)/g) || []).length, 2, '두 메서드 모두 관리자 확인');
  assert.doesNotMatch(route, /^export (?!async function (GET|PUT)|const dynamic)/m);
  const page = readFileSync(new URL('../src/app/admin/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /<StartersPanel call=\{testcasesCall\}/);
  const panel = readFileSync(new URL('../src/components/admin/StartersPanel.tsx', import.meta.url), 'utf8');
  for (const label of ['추천 질문', '질문 추가', '자주 온 질문', '저장']) assert.ok(panel.includes(label), label);
  assert.doesNotMatch(panel, /data\/admin-store|401/);
});
