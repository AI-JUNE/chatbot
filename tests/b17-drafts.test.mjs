// B17 남은 것 — 답변 설정, 추천 질문, 테스트 질문은 메뉴를 옮기면 화면이 내려가 쓰던 글이 묻지 않고 사라졌고,
// 창 닫기 경고(anyFormDirty)에도 빠져 있었으며, 추천 질문은 고객사를 바꾸면 쓰던 목록을 덮었다.
// 알리는 자(draftGuard.ts)는 react 를 흉내 낸 가짜로 실제로 돌리고, 콘솔과 세 화면의 배선은 소스로 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const require = createRequire(import.meta.url);

/** draftGuard.ts 를 옮겨 적고 react 의 useEffect 를 「바로 돌리고 치우기를 모아 두는」 가짜로 바꿔 불러온다. */
async function loadGuard() {
  const ts = require('typescript');
  const out = ts.transpileModule(read('src/components/admin/draftGuard.ts'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const stub = 'export const cleanups = []; export function useEffect(fn) { const c = fn(); if (typeof c === "function") cleanups.push(c); }';
  const react = `data:text/javascript,${encodeURIComponent(stub)}`;
  const code = out.replace(/from ['"]react['"]/, `from '${react}'`) + `\nexport { cleanups as __cleanups } from '${react}';`;
  return import(`data:text/javascript,${encodeURIComponent(code)}`);
}

test('B17 쓰던 글: 화면이 쓰던 글이 생기면 알리고, 내려가면 「없음」으로 되돌린다', async () => {
  const g = await loadGuard();
  const seen = [];
  const onDirty = (panel, dirty) => seen.push([panel, dirty]);
  g.useReportDirty('starters', true, onDirty);
  assert.deepEqual(seen, [['starters', true]]);
  // 화면이 내려가면(메뉴 이동 뒤) 남은 표시가 창 닫기 경고를 붙잡지 않는다
  for (const c of g.__cleanups.splice(0)) c();
  assert.deepEqual(seen.at(-1), ['starters', false]);
  // 알릴 곳이 없어도(옛 부르는 쪽) 깨지지 않는다
  g.useReportDirty('settings', true, undefined);
  for (const c of g.__cleanups.splice(0)) c();
  // 이름: 쓰던 화면만, 정해진 순서로, 없으면 빈 글
  assert.equal(g.dirtyPanelNames({}), '');
  assert.equal(g.dirtyPanelNames({ starters: false }), '');
  assert.equal(g.dirtyPanelNames({ testcases: true, settings: true }), '답변 설정, 테스트 질문');
});

test('B17 쓰던 글: 콘솔이 메뉴 이동·뒤로 가기·창 닫기에서 세 화면을 묻는다', () => {
  const src = read('src/app/admin/page.tsx');
  // 창 닫기 경고 판정에 세 화면이 든다
  const decl = src.slice(src.indexOf('const anyFormDirty ='));
  assert.ok(decl.slice(0, decl.indexOf(';')).includes('!!panelDraft'), '창 닫기 경고에 세 화면이 빠졌다');
  // 메뉴 이동은 같은 탭이 아니면 묻는 자를 지난다(묻는 자는 쓰던 글이 없으면 묻지 않는 confirmDiscard)
  const go = src.slice(src.indexOf('const goTab = useCallback'));
  const fn = go.slice(0, go.indexOf('\n  }, [setTab]);'));
  assert.match(fn, /const ok = next === tabRef\.current \? true : leaveGuard\.current\(\);\s*if \(ok === true\) apply\(\);\s*else if \(ok !== false\) void ok\.then\(\(yes\) => \{ if \(yes\) apply\(\); \}\);/, '메뉴 이동이 쓰던 글을 묻지 않는다');
  // 쓰던 글이 없으면 묻지 않고 바로(같은 박자에) 바꾼다 — 뜻 없는 확인을 띄우지 않는다
  assert.match(src, /leaveGuard\.current = \(\) => \(panelDraft \? confirmDiscard\(true, panelDraft\) : true\);/, '묻는 자가 confirmDiscard 가 아니다');
  // 뒤로 가기를 물리면 주소를 지금 화면으로 되돌린다
  assert.match(src, /else if \(!\(await leaveGuard\.current\(\)\)\) \{\s*\/\/[^\n]*\n\s*try \{ window\.history\.pushState\(null, '', `#\$\{tabRef\.current\}`\)/, '뒤로 가기가 쓰던 글을 묻지 않는다');
  // 세 화면에 알릴 곳을 넘긴다
  assert.match(src, /<StartersPanel [^\n]*onDirty=\{onPanelDirty\} confirmDiscard=\{confirmDiscard\}/);
  assert.match(src, /<BotSettingsPanel [^\n]*onDirty=\{onPanelDirty\}/);
  assert.match(src, /<TestCasesPanel [^\n]*onDirty=\{onPanelDirty\}/);
});

test('B17 쓰던 글: 세 화면이 제 이름으로 알리고, 추천 질문은 고객사를 바꾸기 전에 묻는다', () => {
  const st = read('src/components/admin/StartersPanel.tsx');
  const bs = read('src/components/admin/BotSettingsPanel.tsx');
  const tc = read('src/components/admin/TestCasesPanel.tsx');
  assert.match(st, /useReportDirty\('starters', dirty, onDirty\)/);
  assert.match(bs, /useReportDirty\('settings', dirty, onDirty\)/);
  assert.match(tc, /useReportDirty\('testcases', dirty, onDirty\)/);
  // 고객사 고르기는 묻는 자를 지나고, 물리면 그대로(제어되는 select 라 값이 안 바뀜)
  assert.match(st, /onChange=\{\(e\) => \{ void changeTenant\(e\.target\.value\); \}\}/);
  assert.match(st, /if \(confirmDiscard && !\(await confirmDiscard\(dirty, '추천 질문'\)\)\) return;\s*setTenant\(next\);/);
  assert.equal(/onChange=\{\(e\) => setTenant\(/.test(st), false, '고객사를 묻지 않고 바꾸는 길이 남았다');
  // 답변 설정은 불러온 값과 저장한 값이 기준이다(불러오기 전에는 쓰던 글이 아니다)
  assert.match(bs, /const dirty = loaded && \(/);
  assert.match(bs, /setForm\(loadedForm\);\s*setBase\(loadedForm\);/);
  assert.ok((bs.match(/setBase\(/g) || []).length >= 3, '저장한 뒤 기준을 옮기지 않는다');
});
