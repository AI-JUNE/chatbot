import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/app/admin/page.tsx', import.meta.url), 'utf8');

test('콘솔 단축키 안내: 단추, 영역, ? 키, Esc 닫기가 있다', () => {
  assert.match(src, /aria-controls="ac-keys"/);
  assert.match(src, /id="ac-keys"/);
  assert.match(src, /e\.code === 'Slash' && e\.shiftKey/);
  assert.match(src, /onHelpKey\?\.\(true\)/);
  assert.match(src, /\/ 또는 Ctrl\+K: 전체 검색 열기/);
});

test('단축키 안내는 덮개가 열린 동안과 입력 중에는 듣지 않는다', () => {
  const i = src.indexOf("e.code === 'Slash'");
  assert.ok(i > 0);
  assert.match(src.slice(i - 1200, i), /aria-modal="true"/);
  assert.match(src.slice(i, i + 80), /!editing/);
});
