// B17 — 답변 설정, 추천 질문, 테스트 질문 저장이 서버 보관에 실패해도 화면이 「저장했습니다」만 보이던 것.
// 라우트는 next/server 가 필요해 직접 못 돌린다 — 라우트가 부르는 lib 의 저장 결과(saved)를 실패하는 저장소로 돌리고,
// 라우트와 화면이 그 값을 싣고 읽는지는 소스로 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importLib } from './_compile.mjs';

const DEPS = ['storage', 'logger', 'monitoring', 'normalize', 'prose', 'pii', 'limits', 'tenants', 'botSettings', 'starters', 'testCases', 'num', 'text'];
const lib = (name) => importLib(name, DEPS.filter((d) => d !== name));
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

async function saveAll() {
  const bs = await lib('botSettings');
  const st = await lib('starters');
  const tc = await lib('testCases');
  return [
    bs.saveSettings({ maxLength: 300, clarify: '', empathy: '' }),
    st.saveStarters('', ['요금이 얼마인가요?']),
    tc.saveTestCases([{ question: '요금 알려주세요', expect: '', tenant: '' }]),
  ];
}

test('B17: 쓰기가 실패하면 세 저장 결과의 saved.persisted 가 false, 사유는 코드로', async () => {
  delete process.env.ADMIN_PERSIST;
  const storage = await lib('storage');
  storage.setDriver({ name: 'file', read: () => null, write: () => { throw new Error('EIO 디스크 오류'); }, remove: () => {} });
  try {
    for (const r of await saveAll()) {
      assert.equal(r.ok, true, '입력은 받아들인다(메모리 반영)');
      assert.equal(r.saved.persisted, false);
      assert.equal(r.saved.reason, 'error');
    }
    // 메모리 자료는 남는다
    assert.equal((await lib('botSettings')).getSettings().maxLength, 300);
  } finally {
    storage.setDriver('memory');
    storage.resetStorageState();
  }
});

test('B17: 쓰기가 되면 saved.persisted 가 true', async () => {
  delete process.env.ADMIN_PERSIST;
  const storage = await lib('storage');
  const writes = [];
  storage.setDriver({ name: 'file', read: () => null, write: (ns) => { writes.push(ns); }, remove: () => {} });
  try {
    for (const r of await saveAll()) assert.equal(r.saved.persisted, true);
    for (const ns of ['botsettings', 'starters', 'testcases']) assert.ok(writes.includes(ns), `${ns} 를 응답 전에 썼다`);
  } finally {
    storage.setDriver('memory');
    storage.resetStorageState();
  }
});

test('B17: 라우트가 saved 를 싣고, 세 화면이 읽어 「보관되지 않았습니다」를 보인다', () => {
  assert.match(read('src/app/api/admin/settings/route.ts'), /saved: r\.saved/);
  assert.match(read('src/app/api/admin/starters/route.ts'), /saved: result\.saved/);
  assert.match(read('src/app/api/admin/testcases/route.ts'), /saved: result\.saved/);
  for (const p of ['BotSettingsPanel', 'StartersPanel', 'TestCasesPanel']) {
    const s = read(`src/components/admin/${p}.tsx`);
    assert.match(s, /import \{ unsavedNote \} from '@\/components\/admin\/savedNote';/, p);
    assert.match(s, /unsavedNote\(d\??\.saved\)/, p);
  }
  const note = read('src/components/admin/savedNote.ts');
  assert.match(note, /서버에 보관되지 않았습니다/);
  assert.match(note, /s\.persisted !== false\) return null/, '옛 응답(칸 없음)에는 아무 말도 하지 않는다');
  // 라우트에는 메서드·설정 외 export 가 없다
  for (const p of ['settings', 'starters', 'testcases']) {
    const s = read(`src/app/api/admin/${p}/route.ts`);
    for (const m of s.matchAll(/^export\s+(?:async\s+)?(?:function|const)\s+(\w+)/gm)) {
      assert.ok(['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'dynamic', 'revalidate', 'runtime'].includes(m[1]), `${p}: ${m[1]}`);
    }
  }
});
