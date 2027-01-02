/**
 * 상담 접수(개인정보) 저장을 켠 설치의 처음부터 끝까지.
 * 접수, 상담원 답장, 고객 확인, 껐다 켜기, 30일 지난 것 지우기, 폴더 백업에서 되살리기.
 *
 * - 저장 스위치(`PERSIST_PII`, `PERSIST_TICKETS`)는 이 시험이 띄우는 자식 프로세스에만 준다.
 * - 저장 폴더는 임시 폴더, 자료는 모두 지어낸 값이다.
 * - 실제 라우트를 컴파일해 부른다. 서버를 끄는 것은 응답 직후 `process.exit` 로 흉내 낸다
 *   (미뤄 둔 저장은 돌 틈이 없다).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tscPath } from './_compile.mjs';

const REPO = fileURLToPath(new URL('../', import.meta.url));
const opts = tscPath() ? {} : { skip: 'typescript 미설치, npm ci 후 실행' };
const tmp = (p) => mkdtempSync(path.join(tmpdir(), p));

/* ── 라우트 두 개와 그것이 부르는 lib 를 임시 폴더에 컴파일한다 ── */

let OUT = null;
function compiled() {
  if (OUT) return OUT;
  const work = tmp('cb-route-');
  const out = path.join(work, 'out');
  const cfg = path.join(work, 'tsconfig.json');
  writeFileSync(
    cfg,
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022', lib: ['ES2022', 'DOM'], module: 'ESNext', moduleResolution: 'bundler', strict: false,
        skipLibCheck: true, esModuleInterop: true, outDir: out, rootDir: path.join(REPO, 'src'),
        baseUrl: REPO, paths: { '@/*': ['src/*'] }, types: [],
      },
      files: ['escalation', 'admin/escalations'].map((r) => path.join(REPO, 'src', 'app', 'api', r, 'route.ts')),
    }),
    'utf8',
  );
  try {
    execFileSync(process.execPath, [tscPath(), '-p', cfg], { stdio: 'pipe' });
  } catch {
    /* 타입 검사는 `npm run typecheck` 몫. 산출물만 본다 */
  }
  cpSync(path.join(REPO, 'data'), path.join(work, 'data'), { recursive: true });
  const nextServer = pathToFileURL(path.join(REPO, 'node_modules', 'next', 'server.js')).href;
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = path.join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith('.js')) {
        const rel = (target) => {
          const r = path.relative(path.dirname(p), path.join(out, target)).split(path.sep).join('/');
          return r.startsWith('.') ? r : `./${r}`;
        };
        const src = readFileSync(p, 'utf8')
          .replace(/(from\s+['"]|import\s*\(\s*['"])@\/lib\/([\w-]+)(['"])/g, (_m, a, n, b) => `${a}${rel(`lib/${n}.mjs`)}${b}`)
          .replace(/import\s*\{([^}]*)\}\s*from\s*['"]next\/server['"];?/g, (_m, names) => `import __next from '${nextServer}';\nconst {${names}} = __next;`)
          .replace(
            /import\s+(\w+)\s+from\s+['"](\.\.\/\.\.\/data\/[\w.-]+\.json)['"];?/g,
            (_m, n, r) => `import { readFileSync as __readJson } from 'node:fs';\nconst ${n} = JSON.parse(__readJson(new URL('${r}', import.meta.url), 'utf8'));`,
          );
        writeFileSync(p, src, 'utf8');
        renameSync(p, p.replace(/\.js$/, '.mjs'));
      }
    }
  };
  walk(out);
  OUT = out;
  return out;
}

/* ── 자식 프로세스 한 번 = 서버를 한 번 켰다 끄는 것 ── */

const ADMIN = 'test-only-admin-token';

function boot(dir, env, steps) {
  const url = (p) => JSON.stringify(pathToFileURL(path.join(compiled(), p)).href);
  const code = `
    const Real = Date;
    globalThis.__hourly = [];
    globalThis.setInterval = (fn) => { globalThis.__hourly.push(fn); return { unref() {} }; };
    globalThis.__days = Number(process.env.T_DAYS || 0);
    const shift = () => globalThis.__days * 86400000;
    globalThis.Date = class extends Real {
      constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift()); }
      static now() { return Real.now() + shift(); }
    };
    const { writeSync } = await import('node:fs');
    const next = (await import(${JSON.stringify(pathToFileURL(path.join(REPO, 'node_modules', 'next', 'server.js')).href)})).default;
    const desk = await import(${url('app/api/escalation/route.mjs')});
    const admin = await import(${url('app/api/admin/escalations/route.mjs')});
    const call = async (fn, path, method, body, token) => {
      const req = new next.NextRequest('http://localhost' + path, {
        method,
        headers: { 'content-type': 'application/json', ...(token ? { 'x-admin-token': ${JSON.stringify(ADMIN)} } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const res = await fn(req);
      return { status: res.status, body: await res.json() };
    };
    const api = {
      open: (b) => call(desk.POST, '/api/escalation', 'POST', b),
      say: (id, sessionId, text, key) => call(desk.POST, '/api/escalation', 'POST', { action: 'message', id, sessionId, text, key }),
      check: (id, sid) => call(desk.GET, '/api/escalation?messages=1&id=' + id + '&sessionId=' + sid, 'GET'),
      list: () => call(admin.GET, '/api/admin/escalations', 'GET', null, true),
      reply: (id, text, key) => call(admin.POST, '/api/admin/escalations', 'POST', { id, text, key }, true),
      change: (b) => call(admin.PATCH, '/api/admin/escalations', 'PATCH', b, true),
    };
    const result = await (async () => { ${steps} })();
    writeSync(1, '\\n' + JSON.stringify(result));
    process.exit(0);`;
  const childEnv = { ...process.env, LOG_SILENT: 'true', ADMIN_TOKEN: ADMIN };
  for (const k of ['ADMIN_PERSIST', 'ADMIN_PERSIST_FILE', 'STORAGE_DIR', 'STORAGE_DRIVER', 'CHAT_DATA_DIR', 'PERSIST_PII', 'PERSIST_TICKETS', 'TICKET_RETENTION_DAYS', 'NOTIFY_EMAIL_ENABLED', 'T_DAYS']) delete childEnv[k];
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    env: { ...childEnv, CHAT_DATA_DIR: dir, ...env },
    encoding: 'utf8',
  });
  return JSON.parse(out.trim().split(/\r?\n/).pop());
}

const ON = { PERSIST_PII: 'true' };

/** 지어낸 값. 첫 손님의 것만 지워졌는지 글자로 찾는다. */
const MINE = { session: 'web-fake-a', contact: '010-1234-0000', message: '가짜문의 파란우산', reply: '가짜답장 초록의자', more: '가짜추가 노란컵', memo: '가짜메모 보라연필' };
const OTHER = { session: 'web-fake-b', contact: '010-5678-0000', message: '가짜문의 은색열쇠' };
const MY_TEXT = [MINE.message, MINE.reply, MINE.more, MINE.memo];

const onDisk = (dir) => readdirSync(dir).map((f) => readFileSync(path.join(dir, f), 'utf8')).join('\n');
const absent = (text, words, why) => {
  for (const w of words) assert.ok(!text.includes(w), `${why}: 「${w}」 가 남아 있다`);
};
/** docs/STORAGE.md 4절 1번: 폴더의 *.json 복사. */
const backupOf = (dir) => {
  const to = path.join(tmp('cb-bak-'), 'chatbot');
  mkdirSync(to, { recursive: true });
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.json'))) cpSync(path.join(dir, f), path.join(to, f));
  return to;
};
const restoreInto = (backup) => {
  const to = path.join(tmp('cb-restore-'), 'chatbot');
  cpSync(backup, to, { recursive: true });
  return to;
};

const FIRST_DAY = `
  const a = await api.open(${JSON.stringify({ sessionId: MINE.session, message: MINE.message, contact: MINE.contact })});
  const b = await api.open(${JSON.stringify({ sessionId: OTHER.session, message: OTHER.message, contact: OTHER.contact })});
  const id = a.body.ticket.id;
  const reply = await api.reply(id, ${JSON.stringify(MINE.reply)}, 'k1');
  const seen = await api.check(id, ${JSON.stringify(MINE.session)});
  const said = await api.say(id, ${JSON.stringify(MINE.session)}, ${JSON.stringify(MINE.more)}, 'c1');
  return { a, b, reply, seen, said };`;

test('저장 스위치가 없으면(기본값) 접수는 파일에 남지 않는다', opts, () => {
  const dir = tmp('cb-off-');
  const day = boot(dir, {}, FIRST_DAY);
  assert.equal(day.a.status, 201);
  assert.deepEqual(day.seen.body.messages.map((m) => m.text), [MINE.reply]);
  assert.ok(!readdirSync(dir).some((f) => f.startsWith('tickets')), '접수 파일이 생기면 안 된다');
  const after = boot(dir, {}, `return await api.check('ESC-0001', ${JSON.stringify(MINE.session)});`);
  assert.equal(after.status, 404);
});

test('접수, 답장, 고객 확인, 다시 켜기, 백업 되살리기, 30일 지난 것 지우기', opts, () => {
  const dir = tmp('cb-on-');

  // 첫날: 접수, 상담원 답장, 고객 확인, 고객의 덧붙인 말. 응답 직후 끈다.
  const day = boot(dir, ON, FIRST_DAY);
  assert.equal(day.a.status, 201);
  assert.equal(day.b.status, 201);
  assert.equal(day.reply.status, 200);
  assert.deepEqual(day.seen.body.messages.map((m) => m.text), [MINE.reply], '고객이 답장을 본다');
  assert.equal(day.seen.body.ticket.status, 'in_progress');
  assert.equal(day.said.status, 200);

  // 다시 켜기: 그대로 남아 있고, 남의 세션으로는 안 열리고, 접수번호가 이어진다. 그 뒤 완료 처리.
  const second = boot(dir, ON, `
    const seen = await api.check('ESC-0001', ${JSON.stringify(MINE.session)});
    const stranger = await api.check('ESC-0001', ${JSON.stringify(OTHER.session)});
    const list = await api.list();
    const c = await api.open({ sessionId: 'web-fake-c', message: '가짜문의 하얀신발' });
    const done = await api.change({ id: 'ESC-0001', status: 'resolved', note: ${JSON.stringify(MINE.memo)} });
    return { seen, stranger, list, c, done };`);
  assert.deepEqual(second.seen.body.messages.map((m) => m.text), [MINE.reply, MINE.more]);
  assert.equal(second.stranger.status, 404);
  assert.equal(second.list.body.tickets.find((t) => t.id === 'ESC-0001').contact, MINE.contact, '상담 중에는 연락처가 남는다');
  assert.equal(second.c.body.ticket.id, 'ESC-0003');
  assert.equal(second.done.status, 200);
  // 끝난 접수의 연락처는 본 파일에도, 직전 저장본에도 남지 않는다.
  absent(onDisk(dir), [MINE.contact], '완료 처리 뒤 저장 폴더');
  assert.ok(onDisk(dir).includes(OTHER.contact), '열린 접수의 연락처는 남는다');

  // 완료 뒤 다시 켜기와 백업 되살리기: 30일 안에는 대화가 남고, 되살린 폴더가 원본과 같다.
  const LOOK = `
    const seen = await api.check('ESC-0001', ${JSON.stringify(MINE.session)});
    const list = await api.list();
    return { seen, tickets: list.body.tickets.map(({ tenantLabel, piiLabels, rev, ...t }) => t) };`;
  const third = boot(dir, ON, LOOK);
  assert.equal(third.seen.body.ticket.status, 'resolved');
  assert.equal(third.seen.body.ticket.contactOnFile, false);
  assert.equal(third.seen.body.messages.length, 2);
  const backup = backupOf(dir);
  const restored = boot(restoreInto(backup), ON, LOOK);
  assert.deepEqual(restored.tickets, third.tickets);
  assert.deepEqual(restored.seen.body.messages, third.seen.body.messages);

  // 31일 뒤에 켜기: 끝난 접수의 글은 지워지고, 번호와 상태는 남고, 열린 접수는 그대로다.
  const late = boot(dir, { ...ON, T_DAYS: '31' }, LOOK);
  const gone = late.tickets.find((t) => t.id === 'ESC-0001');
  assert.equal(gone.status, 'resolved');
  assert.equal(gone.message, '');
  assert.deepEqual(late.seen.body.messages, []);
  absent(JSON.stringify(late), [...MY_TEXT, MINE.contact], '31일 뒤 응답');
  absent(onDisk(dir), [...MY_TEXT, MINE.contact], '31일 뒤 저장 폴더');
  assert.equal(late.tickets.find((t) => t.id === 'ESC-0002').message, OTHER.message);

  // 지우기 전에 떠 둔 백업을 31일 뒤에 되살려도 켜는 즉시 다시 지워진다.
  const oldDir = restoreInto(backup);
  const old = boot(oldDir, { ...ON, T_DAYS: '31' }, LOOK);
  absent(JSON.stringify(old), MY_TEXT, '옛 백업 되살린 응답');
  absent(onDisk(oldDir), [...MY_TEXT, MINE.contact], '옛 백업 되살린 폴더');
});

test('서버를 켜 둔 채 30일이 지나면 고객이 다시 확인할 때도 지워진 상태다', opts, () => {
  const dir = tmp('cb-running-');
  const r = boot(dir, ON, `
    await api.open(${JSON.stringify({ sessionId: MINE.session, message: MINE.message })});
    await api.reply('ESC-0001', ${JSON.stringify(MINE.reply)}, 'k1');
    await api.change({ id: 'ESC-0001', status: 'resolved' });
    globalThis.__days = 31;
    return await api.check('ESC-0001', ${JSON.stringify(MINE.session)});`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.messages, []);
  absent(onDisk(dir), MY_TEXT, '켜 둔 서버의 저장 폴더');
});

test('아무도 접수를 열지 않아도 한 시간마다 하는 정리가 30일 지난 글을 지운다', opts, () => {
  const dir = tmp('cb-idle-');
  boot(dir, ON, `
    await api.open(${JSON.stringify({ sessionId: MINE.session, message: MINE.message })});
    await api.change({ id: 'ESC-0001', status: 'resolved' });
    globalThis.__days = 31;
    for (const fn of globalThis.__hourly) fn();
    return 1;`);
  absent(onDisk(dir), [MINE.message], '손대지 않은 서버의 저장 폴더');
});

test('30일은 끝낸 날부터 센다. 끝난 접수의 메모를 고쳐도 늘어나지 않는다', opts, () => {
  const dir = tmp('cb-memo-');
  boot(dir, ON, `
    await api.open(${JSON.stringify({ sessionId: MINE.session, message: MINE.message })});
    await api.change({ id: 'ESC-0001', status: 'resolved' });
    globalThis.__days = 20;
    await api.change({ id: 'ESC-0001', note: ${JSON.stringify(MINE.memo)} });
    return 1;`);
  const late = boot(dir, { ...ON, T_DAYS: '31' }, `return (await api.list()).body.tickets[0];`);
  assert.equal(late.message, '');
  assert.equal(late.note, undefined);
  absent(onDisk(dir), [MINE.message, MINE.memo], '31일 뒤 저장 폴더');
});

test('상담 접수만 저장하는 스위치로도 같은 흐름이 남고, 대화 기록 파일은 만들지 않는다', opts, () => {
  const dir = tmp('cb-tickets-only-');
  boot(dir, { PERSIST_TICKETS: 'true' }, FIRST_DAY);
  const after = boot(dir, { PERSIST_TICKETS: 'true' }, `return await api.check('ESC-0001', ${JSON.stringify(MINE.session)});`);
  assert.deepEqual(after.body.messages.map((m) => m.text), [MINE.reply, MINE.more]);
  assert.ok(existsSync(path.join(dir, 'tickets.json')));
  assert.ok(!readdirSync(dir).some((f) => f.startsWith('convlog')));
});
