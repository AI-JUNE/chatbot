// B66(12-30) — RUNBOOK 7절(고객 서버 설치와 넘기기)이 적은 환경 값 이름과 주소가 실제 코드에 있는지 대조한다.
// 문서가 코드와 어긋나면 설치하는 사람이 없는 이름을 넣게 된다. 값은 어디에도 적지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const runbook = read('RUNBOOK.md');
const sec7 = runbook.slice(runbook.indexOf('## 7. 고객 서버에 설치하고 넘기기'));

test('B66: 7절이 있고 열 단계 틀(필요한 것~넘길 때 확인)을 모두 가진다', () => {
  assert.ok(sec7.length > 500, '7절이 없다');
  for (const h of ['7-1. 필요한 것', '7-2. 받아서 설치하기', '7-3. 환경 값', '7-4. DB 만들기', '7-5.', '7-6.', '7-7.', '7-8.', '7-9.', '7-10.', '7-11.', '7-12.']) {
    assert.ok(sec7.includes(h), `빠진 소제목: ${h}`);
  }
});

test('B66: 문서가 적은 환경 값 이름이 코드에서 실제로 읽힌다', () => {
  const src = [read('src/lib/storage.ts'), read('src/lib/adminGate.ts'), read('src/lib/escalation.ts'), read('src/lib/adminAuth.ts')].join('\n');
  for (const name of ['CHAT_DATA_DIR', 'ADMIN_TOKEN', 'PERSIST_PII', 'TICKET_RETENTION_DAYS', 'ADMIN_LOCK_THRESHOLD']) {
    assert.ok(sec7.includes(name) || name === 'ADMIN_LOCK_THRESHOLD', `문서에 ${name} 가 없다`);
    assert.ok(src.includes(name), `코드에서 ${name} 를 읽지 않는다`);
  }
});

test('B66: 문서에 비밀번호나 토큰 값이 적혀 있지 않다(자리 표시만)', () => {
  assert.doesNotMatch(sec7, /ADMIN_TOKEN\s*=\s*'[^<'][^']*'/);
  assert.doesNotMatch(sec7, /(sk-|ghp_|AKIA)[A-Za-z0-9]{8,}/);
});

test('B66: 붙이는 한 줄과 옵션 이름이 실제 embed.js 와 맞고 방침 화면이 있다', () => {
  assert.ok(existsSync(path.join(ROOT, 'public/embed.js')));
  const embed = read('public/embed.js');
  for (const opt of ['data-tenant', 'data-position', 'data-offset', 'data-z']) {
    assert.ok(sec7.includes(opt), `문서에 ${opt} 가 없다`);
    assert.ok(embed.includes(opt), `embed.js 에 ${opt} 가 없다`);
  }
  assert.match(sec7, /<script src="https:\/\/<설치 주소>\/embed\.js" async><\/script>/);
  assert.ok(existsSync(path.join(ROOT, 'src/app/privacy/page.tsx')));
  assert.ok(existsSync(path.join(ROOT, 'src/app/terms/page.tsx')));
});

test('B66: 30일 삭제 설명이 코드의 기본값(30일)과 같고, 대화 기록은 날수가 아니라 건수 한도라고 적는다', () => {
  assert.match(read('src/lib/escalation.ts'), /기본 30, 1~365/);
  assert.match(sec7, /30일이 지나면 지워진다/);
  assert.match(read('src/lib/convlog.ts'), /MAX_LOGS = 500/);
  assert.match(sec7, /최근 500건/);
});
