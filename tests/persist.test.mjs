/**
 * 영구 저장(CHAT_DATA_DIR) 테스트 — 재시작 뒤 유지, 동시 쓰기, 손상 복구, 인증 차단, 이관 왕복.
 *
 * 「재시작」은 자식 프로세스로 흉내 낸다. 같은 프로세스에서 모듈을 다시 불러오면 저장소 모듈이
 * 캐시에 남아 진짜 재시작이 아니다. 자식 프로세스는 컴파일된 lib 를 새로 읽어 들인다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileLibs, importLib, tscPath } from './_compile.mjs';

const CAN_COMPILE = tscPath() !== null;
const opts = CAN_COMPILE ? {} : { skip: 'typescript 미설치 — npm ci 후 실행' };

const GROUP = ['adminStore', 'partners', 'storage', 'adminGate', 'webhookAuth', 'logger', 'monitoring', 'knowledge', 'normalize'];
let LIB = null;
function lib() {
  if (!LIB) LIB = compileLibs(GROUP);
  return LIB;
}
const modUrl = (name) => pathToFileURL(path.join(lib(), `${name}.mjs`)).href;

/** 자식 프로세스 환경 — 테스트 프로세스의 저장 관련 값은 물려주지 않는다. */
function childEnv(extra) {
  const env = { ...process.env, LOG_SILENT: 'true' };
  for (const k of ['ADMIN_PERSIST', 'ADMIN_PERSIST_FILE', 'STORAGE_DIR', 'STORAGE_DRIVER', 'CHAT_DATA_DIR', 'PERSIST_PII']) delete env[k];
  return { ...env, ...extra };
}

/** 자식 프로세스에서 ESM 코드를 돌리고 마지막 줄을 JSON 으로 읽는다. */
function runChild(code, env) {
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], { env: childEnv(env), encoding: 'utf8' });
  const lines = out.trim().split(/\r?\n/);
  return JSON.parse(lines[lines.length - 1]);
}

function runChildAsync(code, env) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, ['--input-type=module', '-e', code], { env: childEnv(env), encoding: 'utf8' }, (err, out) =>
      err ? reject(err) : resolve(out),
    );
  });
}

const tmp = (p) => mkdtempSync(path.join(tmpdir(), p));

/* ══════════ 재시작 뒤 유지 ══════════ */

test('재시작 뒤에도 답변 지식, 시나리오, 기본 규칙 수정이 남는다(CHAT_DATA_DIR)', opts, () => {
  const dir = tmp('cb-data-');
  const decoy = tmp('cb-decoy-');
  const env = { CHAT_DATA_DIR: dir, STORAGE_DIR: decoy };
  const wrote = runChild(
    `const s = await import(${JSON.stringify(modUrl('adminStore'))});
     const a = s.upsertKB({ id: 'persist-1', category: '운영', question: '영구 저장 확인 질문', keywords: ['영구저장'], answer: '영구 저장 확인 답변' });
     const r = s.upsertCustomRule({ label: '영구 규칙', keywords: ['영구규칙'], reply: '영구 규칙 답변' });
     s.setRuleOverride('hours', { reply: '재시작 뒤에도 남는 답변' });
     const saved = s.saveAdminNow();
     console.log(JSON.stringify({ a: a.ok, r: r.ok && r.rule.intent, saved }));`,
    env,
  );
  assert.equal(wrote.a, true);
  assert.deepEqual(wrote.saved, { persisted: true });
  assert.ok(existsSync(path.join(dir, 'admin.json')), 'CHAT_DATA_DIR 에 저장되어야 한다');
  assert.equal(existsSync(path.join(decoy, 'admin.json')), false, 'CHAT_DATA_DIR 가 STORAGE_DIR 보다 우선해야 한다');

  const read = runChild(
    `const s = await import(${JSON.stringify(modUrl('adminStore'))});
     const kb = s.listKB().find((e) => e.id === 'persist-1');
     const rule = s.listCustomRules().find((r) => r.label === '영구 규칙');
     console.log(JSON.stringify({ kb, rule, ov: s.getRuleOverride('hours') }));`,
    env,
  );
  assert.equal(read.kb?.answer, '영구 저장 확인 답변');
  assert.equal(read.rule?.intent, wrote.r);
  assert.equal(read.ov?.reply, '재시작 뒤에도 남는 답변');
});

test('문서 업로드 일괄 등록도 재시작 뒤 남는다', opts, () => {
  const dir = tmp('cb-data-');
  runChild(
    `const s = await import(${JSON.stringify(modUrl('adminStore'))});
     const r = s.bulkUpsertKB([1,2,3].map((i) => ({ id: 'doc_00' + i, question: '문서 조각 ' + i, keywords: ['문서' + i], answer: '조각 답변 ' + i, source: '요금 안내' })));
     s.saveAdminNow();
     console.log(JSON.stringify({ created: r.created.length }));`,
    { CHAT_DATA_DIR: dir },
  );
  const read = runChild(
    `const s = await import(${JSON.stringify(modUrl('adminStore'))});
     console.log(JSON.stringify(s.listKB().filter((e) => e.source === '요금 안내').map((e) => e.id)));`,
    { CHAT_DATA_DIR: dir },
  );
  assert.deepEqual(read.sort(), ['doc_001', 'doc_002', 'doc_003']);
});

test('동시 수정 거절 버전값(baseRev)은 재시작 뒤에도 같은 값으로 계산된다', opts, () => {
  const dir = tmp('cb-data-');
  const a = runChild(
    `const s = await import(${JSON.stringify(modUrl('adminStore'))});
     s.upsertKB({ id: 'rev-1', question: '버전 확인', keywords: ['버전'], answer: '처음 답변' });
     s.saveAdminNow();
     console.log(JSON.stringify(s.kbRev(s.listKB().find((e) => e.id === 'rev-1'))));`,
    { CHAT_DATA_DIR: dir },
  );
  const b = runChild(
    `const s = await import(${JSON.stringify(modUrl('adminStore'))});
     const stale = s.upsertKB({ id: 'rev-1', answer: '다른 답변', baseRev: 'old-rev' });
     const fresh = s.upsertKB({ id: 'rev-1', answer: '고친 답변', baseRev: ${JSON.stringify(a)} });
     console.log(JSON.stringify({ stale: stale.ok ? 'ok' : stale.conflict, fresh: fresh.ok }));`,
    { CHAT_DATA_DIR: dir },
  );
  assert.equal(b.stale, 'changed', '낡은 버전값은 거절되어야 한다');
  assert.equal(b.fresh, true, '재시작 전에 받은 버전값으로 저장할 수 있어야 한다');
});

/* ══════════ 동시 쓰기 ══════════ */

test('한 프로세스 안의 동시 쓰기 50건이 하나도 빠지지 않는다', opts, () => {
  const dir = tmp('cb-data-');
  const wrote = runChild(
    `const s = await import(${JSON.stringify(modUrl('adminStore'))});
     const jobs = Array.from({ length: 50 }, (_, i) => new Promise((res) => setTimeout(() => {
       res(s.upsertKB({ question: '동시 질문 ' + i, keywords: ['동시' + i], answer: '동시 답변 ' + i }).ok);
     }, Math.random() * 20)));
     const oks = await Promise.all(jobs);
     const saved = s.saveAdminNow();
     console.log(JSON.stringify({ oks: oks.filter(Boolean).length, saved }));`,
    { CHAT_DATA_DIR: dir },
  );
  assert.equal(wrote.oks, 50);
  assert.equal(wrote.saved.persisted, true);
  const n = runChild(
    `const s = await import(${JSON.stringify(modUrl('adminStore'))});
     console.log(JSON.stringify(s.listKB().filter((e) => e.question.startsWith('동시 질문 ')).length));`,
    { CHAT_DATA_DIR: dir },
  );
  assert.equal(n, 50);
});

test('두 프로세스가 같은 파일에 번갈아 써도 파일이 깨지지 않고 임시 파일이 남지 않는다', opts, async () => {
  const dir = tmp('cb-data-');
  const code = (who) =>
    `const st = await import(${JSON.stringify(modUrl('storage'))});
     let fails = 0;
     for (let i = 0; i < 40; i++) {
       const r = st.saveJson('audit', { version: 1, who: '${who}', i, pad: 'x'.repeat(4000) });
       if (!r.ok) fails++;
     }
     console.log(JSON.stringify({ fails }));`;
  const outs = await Promise.all([runChildAsync(code('A'), { CHAT_DATA_DIR: dir }), runChildAsync(code('B'), { CHAT_DATA_DIR: dir })]);
  for (const o of outs) assert.equal(JSON.parse(o.trim().split(/\r?\n/).pop()).fails, 0, '쓰기가 실패하면 안 된다');
  const data = JSON.parse(readFileSync(path.join(dir, 'audit.json'), 'utf8'));
  assert.equal(data.i, 39, '마지막으로 쓴 값이 온전히 남아야 한다');
  assert.ok(['A', 'B'].includes(data.who));
  assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith('.tmp')), [], '임시 파일이 남으면 안 된다');
});

/* ══════════ 손상 복구 ══════════ */

async function freshStorage(dir) {
  const st = await importLib('storage', GROUP.filter((n) => n !== 'storage'));
  for (const k of ['ADMIN_PERSIST', 'ADMIN_PERSIST_FILE', 'STORAGE_DIR', 'STORAGE_DRIVER', 'PERSIST_PII']) delete process.env[k];
  process.env.LOG_SILENT = 'true';
  process.env.CHAT_DATA_DIR = dir;
  st.resetStorageState();
  st.setDriver('file');
  return st;
}

test('본 파일이 손상되면 직전 저장본(.bak)으로 되살리고 손상 파일은 옆에 남긴다', opts, async () => {
  const dir = tmp('cb-data-');
  const st = await freshStorage(dir);
  assert.equal(st.saveJson('admin', { v: 1 }).ok, true);
  assert.equal(st.saveJson('admin', { v: 2 }).ok, true);
  assert.ok(existsSync(path.join(dir, 'admin.json.bak')), '직전 저장본이 있어야 한다');

  writeFileSync(path.join(dir, 'admin.json'), '{ 깨진', 'utf8');
  const r = st.loadJson('admin');
  assert.equal(r.ok, true, '사본으로 되살려야 한다');
  assert.deepEqual(r.data, { v: 1 });
  const ns = st.storageStatus().namespaces.find((n) => n.ns === 'admin');
  assert.equal(ns.health, 'ok');
  assert.match(ns.recoveredAt, /^\d{4}-\d{2}-\d{2}T/);
  const corrupt = readdirSync(dir).filter((f) => f.startsWith('admin.json.corrupt-'));
  assert.equal(corrupt.length, 1, '손상 파일을 지우지 않고 남겨야 한다');
  assert.equal(readFileSync(path.join(dir, corrupt[0]), 'utf8'), '{ 깨진');

  // 되살린 뒤 다음 저장이 정상으로 이어진다
  assert.equal(st.saveJson('admin', { v: 3 }).ok, true);
  assert.deepEqual(st.loadJson('admin').data, { v: 3 });
  delete process.env.CHAT_DATA_DIR;
});

test('본 파일이 없고 사본만 있으면(쓰다 멈춤) 사본으로 되살린다', opts, async () => {
  const dir = tmp('cb-data-');
  const st = await freshStorage(dir);
  writeFileSync(path.join(dir, 'admin.json.bak'), JSON.stringify({ v: 'bak' }), 'utf8');
  const r = st.loadJson('admin');
  assert.equal(r.ok, true);
  assert.deepEqual(r.data, { v: 'bak' });
  delete process.env.CHAT_DATA_DIR;
});

test('사본도 없거나 깨졌으면 명확한 오류를 남기고 손상 파일을 덮지 않는다', opts, async () => {
  const dir = tmp('cb-data-');
  const st = await freshStorage(dir);
  writeFileSync(path.join(dir, 'admin.json'), '{ 본 파일 깨짐', 'utf8');
  writeFileSync(path.join(dir, 'admin.json.bak'), '{ 사본도 깨짐', 'utf8');
  const r = st.loadJson('admin');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'error');
  assert.match(r.error, /손상/);
  const ns = st.storageStatus().namespaces.find((n) => n.ns === 'admin');
  assert.equal(ns.health, 'error');
  assert.match(ns.lastError, /손상/);
  assert.equal(/[A-Za-z]:\\|\/tmp\//.test(ns.lastError), false, '오류 요약에 전체 경로가 남으면 안 된다');

  // 이후 저장이 손상 원본을 지우지 않는다
  assert.equal(st.saveJson('admin', { v: 'new' }).ok, true);
  const corrupt = readdirSync(dir).filter((f) => f.startsWith('admin.json.corrupt-'));
  assert.equal(corrupt.length, 1);
  assert.equal(readFileSync(path.join(dir, corrupt[0]), 'utf8'), '{ 본 파일 깨짐');
  delete process.env.CHAT_DATA_DIR;
});

test('손상된 관리 자료로 재시작해도 서버는 뜨고 원본은 보존된다', opts, () => {
  const dir = tmp('cb-data-');
  writeFileSync(path.join(dir, 'admin.json'), 'not json', 'utf8');
  const out = runChild(
    `const s = await import(${JSON.stringify(modUrl('adminStore'))});
     const st = await import(${JSON.stringify(modUrl('storage'))});
     const ns = st.storageStatus().namespaces.find((n) => n.ns === 'admin');
     console.log(JSON.stringify({ kb: s.listKB().length, health: ns.health }));`,
    { CHAT_DATA_DIR: dir },
  );
  assert.ok(out.kb > 0, '코드 기본 자료로 떠야 한다');
  assert.equal(out.health, 'error');
  assert.ok(readdirSync(dir).some((f) => f.startsWith('admin.json.corrupt-')));
});

/* ══════════ 인증 차단 ══════════ */

test('운영 서버(production + CHAT_DATA_DIR)는 ADMIN_TOKEN 이 없으면 관리 API 를 막는다', opts, async () => {
  const g = await importLib('adminGate', GROUP.filter((n) => n !== 'adminGate'));
  const prod = { NODE_ENV: 'production', CHAT_DATA_DIR: 'C:/data' };
  assert.equal(g.adminAuthRequired(prod), true);
  assert.equal(g.adminAccess(null, prod), 'unconfigured');
  assert.equal(g.adminAccess('아무거나', prod), 'unconfigured');

  // 체험 사이트(데이터 폴더 미지정)는 종전대로 개방
  assert.equal(g.adminAccess(null, { NODE_ENV: 'production' }), 'open');
  // 개발 모드는 데이터 폴더가 있어도 개방(로컬 시험)
  assert.equal(g.adminAccess(null, { NODE_ENV: 'development', CHAT_DATA_DIR: 'C:/data' }), 'open');
  // 명시 스위치는 그대로 동작
  assert.equal(g.adminAccess(null, { ADMIN_AUTH_REQUIRED: 'true' }), 'unconfigured');

  // 토큰이 있으면 일치할 때만 통과
  const withTok = { ...prod, ADMIN_TOKEN: 'test-admin-token-value' };
  assert.equal(g.adminAccess('test-admin-token-value', withTok), 'authed');
  assert.equal(g.adminAccess('test-admin-token-valuX', withTok), 'bad_token');
  assert.equal(g.adminAccess('', withTok), 'bad_token');
  assert.equal(g.adminAccess(null, withTok), 'bad_token');
});

test('관리 API 게이트는 adminGate 판정을 쓰고 토큰은 시간 일정 비교로 견준다', () => {
  const http = readFileSync(new URL('../src/lib/http.ts', import.meta.url), 'utf8');
  const gate = readFileSync(new URL('../src/lib/adminGate.ts', import.meta.url), 'utf8');
  const auth = readFileSync(new URL('../src/lib/webhookAuth.ts', import.meta.url), 'utf8');
  const body = http.split('export function requireAdmin(')[1].split(/\r?\n\}\r?\n/)[0];
  assert.match(body, /adminAccess\(/, 'requireAdmin 이 adminGate 를 거쳐야 한다');
  assert.equal(/===\s*token|token\s*===/.test(body), false, '토큰을 === 로 견주면 안 된다');
  assert.match(gate, /safeEqual\(/);
  assert.match(auth, /timingSafeEqual/);
  assert.match(http, /adminAuthRequired:\s*isAdminAuthRequired\(\)/, '파트너 포털 판정도 같은 규칙을 써야 한다');
});

/* ══════════ 내보내기, 가져오기 왕복 ══════════ */

test('내보낸 파일을 다른 서버(다른 데이터 폴더)에 가져오면 재시작 뒤에도 같다', opts, () => {
  const src = tmp('cb-src-');
  const dst = tmp('cb-dst-');
  const snap = runChild(
    `const s = await import(${JSON.stringify(modUrl('adminStore'))});
     s.upsertKB({ id: 'move-1', category: '이관', question: '이관 질문', keywords: ['이관'], answer: '이관 답변' });
     s.upsertCustomRule({ label: '이관 규칙', keywords: ['이관규칙'], reply: '이관 규칙 답변' });
     s.setRuleOverride('hours', { enabled: false });
     s.saveAdminNow();
     console.log(JSON.stringify(s.exportSnapshot()));`,
    { CHAT_DATA_DIR: src },
  );
  const file = path.join(tmp('cb-file-'), 'export.json');
  writeFileSync(file, JSON.stringify(snap), 'utf8');

  const imported = runChild(
    `const { readFileSync } = await import('node:fs');
     const s = await import(${JSON.stringify(modUrl('adminStore'))});
     const r = s.importSnapshot(JSON.parse(readFileSync(${JSON.stringify(file)}, 'utf8')));
     console.log(JSON.stringify(r));`,
    { CHAT_DATA_DIR: dst },
  );
  assert.equal(imported.ok, true);
  assert.deepEqual(imported.saved, { persisted: true });

  const after = runChild(
    `const s = await import(${JSON.stringify(modUrl('adminStore'))});
     const x = s.exportSnapshot();
     console.log(JSON.stringify({ kb: x.kb, customRules: x.customRules, ruleOverrides: x.ruleOverrides }));`,
    { CHAT_DATA_DIR: dst },
  );
  assert.deepEqual(after.kb, snap.kb);
  assert.deepEqual(after.customRules, snap.customRules);
  assert.deepEqual(after.ruleOverrides, snap.ruleOverrides);
});

test('이관 파일(scope=content)에는 파트너 정산 정보와 변경 이력이 들어가지 않는다', () => {
  const route = readFileSync(new URL('../src/app/api/admin/backup/route.ts', import.meta.url), 'utf8');
  const branch = route.split("searchParams.get('scope') === 'content'")[1].split(/\r?\n  \}\r?\n/)[0];
  assert.match(branch, /JSON\.stringify\(snapshot,/);
  const code = branch
    .split(/\r?\n/)
    .filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l))
    .join('\n')
    .replace(/logAudit|'backup\.export'/g, '');
  assert.equal(/partners|exportAudit|audit\b/.test(code), false, '이관 파일에 파트너, 변경 이력이 섞이면 안 된다');
  const status = route.split('export async function GET')[1].split(/\r?\n\}\r?\n/)[0];
  assert.match(status, /requireAdmin\(req/, '내보내기는 관리자만');
  assert.match(route.split('export async function POST')[1], /requireAdmin\(req/, '가져오기는 관리자만');
});
