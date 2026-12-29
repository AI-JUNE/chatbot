// B6 — 지식 검색이 내보낸 「지식 묶음」(JSON)을 자료 가져오기로 받아 미리보기 뒤 등록한다.
// 형식 원본은 플랫폼 저장소 `shared/knowledgePack.ts`(읽기만). 틀린 형식, 만료, 겹친 번호, 개인정보 문서는 막고 까닭을 보인다.
// 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답, 사람 검수 전). 라우트는 next/server 만 가짜로 바꿔 실제로 부른다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileLibs } from './_compile.mjs';

const require = createRequire(import.meta.url);
const NAMES = ['knowledgePack', 'extractDoc', 'chat', 'storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'kst'];
const STUB = `export class NextResponse extends Response {
  static json(body, init = {}) { return new NextResponse(JSON.stringify(body), { ...init, headers: { 'content-type': 'application/json', ...(init.headers || {}) } }); }
}
export class NextRequest extends Request { get nextUrl() { return new URL(this.url); } }
`;
let dirCache = null;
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

const doc = (over = {}) => ({
  id: 'return-policy',
  title: '반품 신청 기간과 배송비',
  body: ['반품은 상품을 받은 날부터 7일 안에 신청할 수 있습니다.', '단순 변심 반품의 왕복 배송비는 고객이 부담합니다.'],
  questions: ['반품 며칠까지 돼요', '반품 배송비 누가 내요'],
  revision: 2,
  updatedAt: '2026-09-30',
  validUntil: '2099-09-30',
  ...over,
});
const pack = (docs, over = {}) => ({ format: 'gowon-knowledge-pack', version: 1, exportedAt: '2026-12-28', docs, ...over });

const GOOD = [
  doc(),
  doc({ id: 'gift-wrap', title: '선물 포장 안내', body: ['선물 포장은 한 상품에 2,000원이며 주문할 때 고를 수 있습니다.'], questions: ['선물 포장 되나요'] }),
  doc({ id: 'store-hours', title: '매장 운영 시간', body: ['매장은 평일 10시부터 19시까지 엽니다.', '주말과 공휴일은 쉽니다.'], questions: [] }),
];
const BAD = [
  doc({ id: 'old-event', title: '여름 할인 행사', body: ['여름 할인은 8월 31일까지입니다.'], validUntil: '2000-08-31' }),
  doc({ id: 'staff-call', title: '담당자 연락', body: ['담당자 휴대폰 010-1234-5678 로 연락하세요.'] }),
  doc({ id: 'return-policy', title: '반품 안내(옛 판)', body: ['반품은 3일 안에 됩니다.'] }),
  { id: 'Broken ID', title: '깨진 문서', body: [] },
];

test('B6: 묶음 꼴과 문서마다의 거름(형식, 같은 번호, 개인정보, 유효일)', async () => {
  const kp = await lib('knowledgePack');
  const r = kp.checkKnowledgePack(pack([...GOOD, ...BAD]), '2026-12-29');
  assert.equal(r.ok, true);
  assert.deepEqual(r.docs.map((d) => d.id), ['return-policy', 'gift-wrap', 'store-hours']);
  assert.deepEqual(r.rejected.map((x) => [x.reason, x.label]), [
    ['expired', '유효일 지남'], ['pii', '개인정보 포함'], ['duplicate', '같은 문서 번호가 두 번 있음'], ['shape', '형식 오류'],
  ]);
  // 개인정보 문서의 제목·번호는 가려서 싣는다(번호는 글자 그대로지만 전화번호 꼴이 아님)
  assert.equal(JSON.stringify(r.rejected).includes('010-1234-5678'), false);
  // 유효일은 그 날 자정에 끝난다: 오늘이 유효일이면 지남, 내일이면 쓸 수 있음
  assert.equal(kp.checkKnowledgePack(pack([doc({ validUntil: '2026-12-29' })]), '2026-12-29').rejected[0]?.reason, 'expired');
  assert.equal(kp.checkKnowledgePack(pack([doc({ validUntil: '2026-12-30' })]), '2026-12-29').docs.length, 1);
  // 날짜가 아닌 값은 형식 오류
  assert.equal(kp.checkKnowledgePack(pack([doc({ validUntil: '2026-02-30' })]), '2026-12-29').rejected[0]?.reason, 'shape');
  // 묶음 꼴이 틀리면 문서를 하나도 쓰지 않는다
  for (const [v, re] of [
    [pack(GOOD, { format: 'other' }), /형식이 아닙니다/],
    [pack(GOOD, { version: 2 }), /지원하지 않는 판\(2\)/],
    [pack(GOOD, { exportedAt: '' }), /만든 날/],
    [pack('x'), /문서 목록/],
    [pack(Array.from({ length: 501 }, (_, i) => doc({ id: `d${i}` }))), /500건/],
    [[1, 2], /지식 묶음 파일이 아닙니다/],
  ]) {
    const c = kp.checkKnowledgePack(v, '2026-12-29');
    assert.equal(c.ok, false);
    assert.equal(c.docs.length, 0);
    assert.match(c.problems[0], re);
  }
  assert.match(kp.readKnowledgePack('{ 깨진', '2026-12-29').problems[0], /JSON 파일을 읽지 못했습니다/);
  assert.match(kp.readKnowledgePack('  ', '2026-12-29').problems[0], /비어 있습니다/);
  assert.equal(kp.rejectedSummary(r.rejected), '유효일 지남 1건, 개인정보 포함 1건, 같은 문서 번호가 두 번 있음 1건, 형식 오류 1건');
});

test('B6: 후보 — 문서마다 한 건, 대표 질문은 첫 질문 표현, 긴 본문은 2,000자 안으로 나눔, 번호는 60자 안', async () => {
  const kp = await lib('knowledgePack');
  const c = kp.packToCandidates(GOOD);
  assert.deepEqual(c.map((x) => x.id), ['doc_kpack-return-policy', 'doc_kpack-gift-wrap', 'doc_kpack-store-hours']);
  assert.equal(c[0].question, '반품 며칠까지 돼요');
  assert.equal(c[2].question, '매장 운영 시간에 대해 알려주세요');
  assert.equal(c[0].source, '반품 신청 기간과 배송비');
  assert.equal(c[0].answer, GOOD[0].body.join('\n'));
  assert.ok(c[0].keywords.includes('반품'), c[0].keywords.join(','));
  assert.ok(c[1].keywords.includes('포장'), c[1].keywords.join(','));
  const long = kp.packToCandidates([doc({ id: 'long', body: ['가'.repeat(900) + ' 안내입니다.', '나'.repeat(900) + ' 안내입니다.', '다'.repeat(900) + ' 안내입니다.'] })]);
  assert.equal(long.length, 2);
  assert.deepEqual(long.map((x) => x.id), ['doc_kpack-long_1', 'doc_kpack-long_2']);
  for (const x of long) assert.ok(x.answer.length <= 2000);
  const longId = 'a'.repeat(64);
  const big = kp.packToCandidates([doc({ id: longId, body: Array.from({ length: 3 }, () => '라'.repeat(990)) })]);
  for (const x of big) assert.ok(x.id.length <= 60, x.id);
  assert.notEqual(kp.packEntryBase(longId), kp.packEntryBase('a'.repeat(63) + 'b'), '긴 번호 둘이 같은 자리로 겹쳤다');
  // 문서 등록(`doc_<이름>_001`)이 만들 수 없는 앞자리 — 붙임표가 있다
  const ingest = await lib('ingest');
  assert.equal(ingest.docIdPrefix('kpack-return').startsWith('doc_kpack-'), false);
  // 묶음처럼 보이는가: 그냥 글에 이름표 낱말이 있어도 묶음이 아님
  assert.equal(kp.looksLikePack(JSON.stringify(pack(GOOD))), true);
  assert.equal(kp.looksLikePack('# 안내\n지식 묶음 이름은 gowon-knowledge-pack 입니다.'), false);
});

test('B6: 라우트 — 미리보기는 저장하지 않고 뺀 문서와 까닭을 돌려줌, 등록 뒤 묶음 문서로 답함, 다시 올리면 만료 문서의 옛 판을 알림', async () => {
  process.env.STORAGE_DRIVER = 'memory';
  const store = await lib('adminStore');
  store.resetKB();
  const saved = { ADMIN_TOKEN: process.env.ADMIN_TOKEN, ADMIN_AUTH_REQUIRED: process.env.ADMIN_AUTH_REQUIRED };
  process.env.ADMIN_TOKEN = 'b6-token';
  process.env.ADMIN_AUTH_REQUIRED = 'true';
  try {
    const imp = await route('src/app/api/admin/kb/import/route.ts', 'route-kb-import-b6');
    const call = async (text, commit, headers = { 'x-admin-token': 'b6-token' }) => {
      const res = await imp.POST(new Request('http://localhost/api/admin/kb/import', {
        method: 'POST', headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ title: '지식 묶음 2026-12-28', category: '문서', text, commit }),
      }));
      return { status: res.status, body: await res.json() };
    };
    const n0 = store.listKB().length;
    const text = JSON.stringify(pack([...GOOD, ...BAD]), null, 1);

    // 관리자 확인이 없으면 거절
    assert.equal((await call(text, true, {})).status, 401);
    assert.equal(store.listKB().length, n0);

    const pre = await call(text, false);
    assert.equal(pre.status, 200, JSON.stringify(pre.body));
    assert.equal(pre.body.committed, false);
    assert.equal(pre.body.count, 3);
    assert.equal(pre.body.rejected.length, 4);
    assert.equal(pre.body.candidates[0].category, '지식 묶음');
    assert.equal(store.listKB().length, n0, '미리보기가 저장했다');

    const done = await call(text, true);
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.created, 3);
    assert.equal(done.body.rejected.length, 4);
    assert.equal(store.listKB().length, n0 + 3);
    const ids = store.listKB().map((e) => e.id);
    for (const bad of ['old-event', 'staff-call']) assert.equal(ids.some((id) => id.includes(bad)), false, `${bad} 가 등록됐다`);

    // 올린 묶음 문서(doc_ 앞자리)가 먼저 답한다
    const chat = await lib('chat');
    const r = chat.previewReply('반품 며칠까지 돼요');
    assert.match(r.reply, /7일 안에/, r.reply);
    assert.match(chat.previewReply('선물 포장 되나요').reply, /2,000원/);

    // 같은 묶음을 다시 올리면 새로 만들지 않고 갈아 끼운다
    const again = await call(text, true);
    assert.equal(again.body.created, 0);
    assert.equal(store.listKB().length, n0 + 3);

    // 다음 묶음에서 선물 포장 문서의 유효일이 지났으면: 그 옛 판이 「지난 등록분」으로 보이고 지워지지는 않는다
    const next = JSON.stringify(pack([GOOD[0], { ...GOOD[1], validUntil: '2001-01-01' }, GOOD[2]]));
    const pre2 = await call(next, false);
    assert.deepEqual(pre2.body.overlap.stale.map((s) => s.id), ['doc_kpack-gift-wrap']);
    assert.equal(pre2.body.overlap.overwrite.length, 2);
    assert.deepEqual(pre2.body.overlap.otherTitles, []);
    // 다른 묶음의 문서는 「지난 등록분」이 아니다(묶음은 나누어 올 수 있다)
    const other = JSON.stringify(pack([GOOD[2]]));
    assert.deepEqual((await call(other, false)).body.overlap.stale, []);

    // 묶음 꼴이 틀리면 400 이고 하나도 등록하지 않는다
    const n1 = store.listKB().length;
    const wrong = await call(JSON.stringify(pack(GOOD, { version: 9 })), true);
    assert.equal(wrong.status, 400);
    assert.match(wrong.body.message, /지원하지 않는 판/);
    const allBad = await call(JSON.stringify(pack(BAD.slice(0, 2))), true);
    assert.equal(allBad.status, 400);
    assert.match(allBad.body.message, /등록할 수 있는 문서가 없습니다\(유효일 지남 1건, 개인정보 포함 1건: 「여름 할인 행사」 유효일 지남/);
    const empty = await call(JSON.stringify(pack([])), true);
    assert.match(empty.body.message, /묶음에 문서가 없습니다/);
    assert.equal(store.listKB().length, n1);

    // 묶음이 아닌 보통 글은 종전처럼 문서 나누기로 간다
    const plain = await call('# 주차\n건물 뒤 주차장 2대를 쓸 수 있습니다.', false);
    assert.equal(plain.status, 200);
    assert.equal(plain.body.rejected, undefined);
    assert.match(plain.body.candidates[0].id, /^doc_/);
    assert.equal(plain.body.candidates[0].id.startsWith('doc_kpack-'), false);
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('B6: 파일 고르기 — .json 지식 묶음은 본문 칸에 채우고 읽은 수와 뺄 수를 알림, 묶음이 아니면 까닭', async () => {
  const ex = await lib('extractDoc');
  const buf = Buffer.from('﻿' + JSON.stringify(pack([...GOOD, BAD[0]])), 'utf8');
  const got = await ex.fileToText('kms-export.json', buf);
  assert.equal(got.title, '지식 묶음 2026-12-28');
  assert.match(got.note, /문서 3건을 읽었습니다\. 1건은 등록하지 않습니다\(유효일 지남 1건\)/);
  assert.equal(JSON.parse(got.text).docs.length, 4, '본문 칸에는 묶음 전체를 채우고 거름은 미리보기에서 한다');
  await assert.rejects(ex.fileToText('a.json', Buffer.from('{"hello":1}')), /지식 묶음 형식이 아닙니다/);
  await assert.rejects(ex.fileToText('a.json', Buffer.from('not json')), /JSON 파일을 읽지 못했습니다/);
  // 본문 칸 상한을 넘는 묶음은 자르지 않고 나누어 내보내라고 한다(잘린 JSON 이 되지 않게)
  const huge = pack(Array.from({ length: 150 }, (_, i) => doc({ id: `d${i}`, body: ['가'.repeat(990)] })));
  await assert.rejects(ex.fileToText('big.json', Buffer.from(JSON.stringify(huge))), /나누어 내보내세요/);
  await assert.rejects(ex.fileToText('a.docx', Buffer.from('x')), /PDF 로 저장/);
});

test('B6: 화면 — 고르개가 json 을 받고, 콘솔이 뺀 문서와 까닭을 보이며 미리보기 지우기에서 함께 비움', () => {
  const picker = readFileSync(new URL('../src/components/admin/KbSourcePicker.tsx', import.meta.url), 'utf8');
  assert.match(picker, /accept="[^"]*\.json"/);
  assert.match(picker, /지식 묶음 json/);
  assert.match(picker, /d\.note/);
  const page = readFileSync(new URL('../src/app/admin/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /setImpRejected\(rejected\)/);
  assert.match(page, /지식 묶음의 문서 <strong>\{impRejected\.length\}건<\/strong>은 등록하지 않습니다/);
  assert.match(page, /setImpDropped\(\[\]\); setImpRejected\(\[\]\);/);
  // 라우트 export 규칙(HTTP 메서드와 설정만)
  const r = readFileSync(new URL('../src/app/api/admin/kb/import/route.ts', import.meta.url), 'utf8');
  for (const m of r.matchAll(/^export\s+(?:async\s+)?(?:const|function)\s+(\w+)/gm)) assert.ok(['POST', 'dynamic'].includes(m[1]), m[1]);
});

test('B6: 플랫폼 원본과 같은 상한·까닭 이름(원본이 있으면 대조)', async () => {
  const src = new URL('../../10. GOWON-Platform/shared/knowledgePack.ts', import.meta.url);
  if (!existsSync(src)) return; // 원본이 없는 곳(배포 빌드 등)에서는 건너뜀
  const orig = readFileSync(src, 'utf8');
  const kp = await lib('knowledgePack');
  for (const [k, v] of Object.entries(kp.PACK_LIMITS)) assert.match(orig, new RegExp(`${k}: ${v},`), `상한 ${k}`);
  for (const label of Object.values(kp.PACK_DOC_PROBLEM_LABEL)) assert.ok(orig.includes(`'${label}'`), label);
  assert.ok(orig.includes(`KNOWLEDGE_PACK_FORMAT = '${kp.KNOWLEDGE_PACK_FORMAT}'`));
  assert.ok(orig.includes(`KNOWLEDGE_PACK_VERSION = ${kp.KNOWLEDGE_PACK_VERSION}`));
});
