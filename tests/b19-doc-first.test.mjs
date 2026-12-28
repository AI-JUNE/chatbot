// B19 — 올린 문서(doc_)와 고원 기본 자료를 섞어 찾아, 문서에 결제 대목이 있어도 「카드 되나요」가 기본 자료와 동점이라
// 후보 목록으로 가고 「결제 청구 카드」는 기본 자료가 이기던 것. 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답, 사람 검수 전).
// 뒤쪽 시험은 관리자 확인 없이 자료를 올리거나 고치는 요청이 거절되는지를 라우트를 실제로 불러 본다(next/server 만 가짜).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileLibs } from './_compile.mjs';
import { DOC as B3_DOC, SET1, SET2 } from './b3-questions.mjs';
import { gradeOne } from './b3-grade.mjs';

const require = createRequire(import.meta.url);
const NAMES = ['chat', 'storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst'];

const STUB = `export class NextResponse extends Response {
  static json(body, init = {}) { return new NextResponse(JSON.stringify(body), { ...init, headers: { 'content-type': 'application/json', ...(init.headers || {}) } }); }
}
export class NextRequest extends Request { get nextUrl() { return new URL(this.url); } }
`;

let dirCache = null;
/** lib 을 한 벌로 컴파일하고 `next/server` 를 가짜로 바꾼 뒤 그 자리를 돌려준다(채팅과 라우트가 같은 저장소를 본다). */
function libDir() {
  if (dirCache) return dirCache;
  const dir = compileLibs(NAMES);
  writeFileSync(path.join(dir, 'next-server-stub.mjs'), STUB, 'utf8');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.mjs') && x !== 'next-server-stub.mjs')) {
    const p = path.join(dir, f);
    const src = readFileSync(p, 'utf8');
    if (src.includes("'next/server'")) writeFileSync(p, src.replace(/from 'next\/server'/g, "from './next-server-stub.mjs'"), 'utf8');
  }
  dirCache = dir;
  return dir;
}
const lib = (name) => import(pathToFileURL(path.join(libDir(), `${name}.mjs`)).href);

/** 라우트 파일을 옮겨 적어 같은 자리에 두고 불러온다. */
async function route(rel, as) {
  const ts = require('typescript');
  const src = readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
    .replace(/from ['"]@\/lib\/([\w-]+)['"]/g, "from './$1.mjs'")
    .replace(/from ['"]next\/server['"]/g, "from './next-server-stub.mjs'");
  const file = path.join(libDir(), `${as}.mjs`);
  writeFileSync(file, js, 'utf8');
  return import(pathToFileURL(file).href);
}

const SHOP = [
  '# 결제 안내', '카드 결제는 모든 카드가 됩니다. 현금 결제도 됩니다. 3개월 무이자 할부가 됩니다.', '',
  '# 영업 시간', '평일 11시부터 21시까지 엽니다. 일요일은 쉽니다.', '',
  '# 주차', '건물 뒤 주차장 2대를 쓸 수 있습니다.',
].join('\n');

async function fresh(doc) {
  process.env.STORAGE_DRIVER = 'memory';
  const store = await lib('adminStore');
  const ingest = await lib('ingest');
  store.resetKB();
  if (doc) store.bulkUpsertKB(ingest.ingestDocument(doc, { title: '우리 가게 안내', category: '문서', maxChars: 500 }).candidates.map(({ chunkIndex, ...e }) => e));
  return { store, chat: await lib('chat') };
}

test('B19: 문서에 있는 결제 질문은 문서로 답한다(기본 자료와 동점이거나 기본 자료가 이기던 것)', async () => {
  const { chat } = await fresh(SHOP);
  for (const q of ['카드 되나요', '결제 청구 카드', '할부 되나요']) {
    const r = chat.previewReply(q);
    assert.equal(r.source, 'kb', `${q}: ${r.source}`);
    assert.match(r.reply, /모든 카드가 됩니다/, q);
  }
  // 문서에 없는 고원 질문은 지금처럼 기본 안내(요금 규칙)
  const fee = chat.previewReply('요금이 얼마인가요');
  assert.match(fee.reply, /이용 규모/);
  assert.match(chat.previewReply('주차 되나요').reply, /2대/);
});

test('B19: 문서가 하나도 없을 때와 고객사(이음) 답은 그대로', async () => {
  const { chat } = await fresh(null);
  const card = chat.previewReply('카드 되나요');
  assert.equal(card.source, 'kb');
  assert.match(card.reply, /결제 방법/, '문서가 없으면 기본 자료가 답한다');
  // 고객사 대화는 고객사 자료만 본다 — 올린 문서가 있어도 끼어들지 않는다
  const questions = ['신청은 어떻게 하나요', '카드 되나요', '활동 시간이 언제예요', '주차 되나요'];
  const before = questions.map((q) => chat.previewReply(q, 'eum').reply);
  const { chat: c2 } = await fresh(SHOP);
  const after = questions.map((q) => c2.previewReply(q, 'eum').reply);
  assert.deepEqual(after, before, '고객사 답이 바뀌었다');
  for (const r of after) assert.equal(/모든 카드가 됩니다|건물 뒤 주차장/.test(r), false, '고객사 대화에 기본 세션 문서가 샜다');
});

test('B19: B3 문항의 틀림이 늘지 않는다', async () => {
  const { chat } = await fresh(null);
  const store = await lib('adminStore');
  const ingest = await lib('ingest');
  store.resetKB();
  store.bulkUpsertKB(ingest.ingestDocument(B3_DOC, { title: '오름 필라테스 안내', category: '문서', maxChars: 500 }).candidates.map(({ chunkIndex, ...e }) => e));
  const by = {};
  for (const item of [...SET1, ...SET2]) {
    const err = gradeOne(item, chat.previewReply(item.q));
    by[item.kind] ??= { n: 0, ok: 0 };
    by[item.kind].n += 1;
    if (!err) by[item.kind].ok += 1;
  }
  // 고친 뒤 B3 값: 묶음 1 35/40·21/25·14/20, 묶음 2 14/15·10/10·5/5 → 합 49/55·31/35·19/25 이상
  assert.ok(by.in.ok >= 49, `in ${by.in.ok}/${by.in.n}`);
  assert.ok(by.out.ok >= 31, `out ${by.out.ok}/${by.out.n}`);
  assert.ok(by.near.ok >= 19, `near ${by.near.ok}/${by.near.n}`);
});

test('B19: 관리자 확인 없이 자료를 올리거나 고치는 요청은 라우트에서 거절되고 자료 수가 그대로다', async () => {
  const { store } = await fresh(null);
  const saved = { ADMIN_TOKEN: process.env.ADMIN_TOKEN, ADMIN_AUTH_REQUIRED: process.env.ADMIN_AUTH_REQUIRED };
  process.env.ADMIN_TOKEN = 'b19-correct-token';
  process.env.ADMIN_AUTH_REQUIRED = 'true';
  try {
    const imp = await route('src/app/api/admin/kb/import/route.ts', 'route-kb-import');
    const kb = await route('src/app/api/admin/kb/route.ts', 'route-kb');
    const n0 = store.listKB().length;
    const body = JSON.stringify({ text: SHOP, title: '우리 가게 안내', commit: true });
    const entry = JSON.stringify({ question: '주차 되나요', keywords: ['주차'], answer: '됩니다', category: '문서' });
    for (const headers of [{}, { 'x-admin-token': 'wrong' }, { 'x-admin-token': '' }]) {
      const h = { 'content-type': 'application/json', ...headers };
      const r1 = await imp.POST(new Request('http://localhost/api/admin/kb/import', { method: 'POST', headers: h, body }));
      assert.equal(r1.status, 401, `import ${JSON.stringify(headers)}`);
      const r2 = await kb.POST(new Request('http://localhost/api/admin/kb', { method: 'POST', headers: h, body: entry }));
      assert.equal(r2.status, 401, `kb ${JSON.stringify(headers)}`);
      const r3 = await kb.DELETE(new Request('http://localhost/api/admin/kb?id=kb_refund', { method: 'DELETE', headers: h }));
      assert.equal(r3.status, 401, `kb delete ${JSON.stringify(headers)}`);
      assert.equal(store.listKB().length, n0, '거절된 요청이 자료 수를 바꿨다');
    }
    // 맞는 표식이면 같은 요청이 들어간다(거절이 라우트를 아예 막아서 생긴 통과가 아님)
    const ok = await imp.POST(new Request('http://localhost/api/admin/kb/import', { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-token': 'b19-correct-token' }, body }));
    assert.equal(ok.status, 200, await ok.clone().text());
    assert.ok(store.listKB().length > n0);
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});
