// B65(12-30) — 상용 기준 3·2·4: 고객사 자료가 서로 새지 않는지, 저장 파일이 다시 켜도 남는지, 폴더 사본으로 되살려도 같은지.
// 고객 자료 대신 지어낸 자료만 쓴다. 실제 발송·운영 주소 호출은 없다(메모리 저장소와 임시 폴더만).
// 이 제품의 저장소는 DB 가 아니라 JSON 파일이다(docs/STORAGE.md) — 파일 저장소로 시험한 것이며 DB 엔진 시험이 아니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileLibs, importLib } from './_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];

const DOC = `Q. 큐브공방 수강료는 얼마인가요?
A. 큐브공방 월 수강료는 777,000원입니다.
Q. 큐브공방 휴무일은 언제인가요?
A. 큐브공방은 매주 화요일에 쉽니다.`;

async function fresh() {
  process.env.STORAGE_DRIVER = 'memory';
  const ALL = ['chat', ...NAMES];
  const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
  const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
  const chat = await importLib('chat', NAMES);
  store.resetKB();
  const res = ingest.ingestDocument(DOC, { title: '큐브공방 안내', category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  store.upsertCustomRule({ label: '큐브규칙', keywords: ['큐브비밀'], reply: '큐브비밀 규칙 답변 777' });
  return chat;
}
let n = 0;
const sid = () => `b65-${Date.now()}-${n++}`;
const say = (chat, s, q, t) => chat.replyTo(q, s, t).reply.replace(/\s+/g, ' ');
const LEAK = /777|화요일|큐브비밀/;

test('B65: 이음 고객사 대화는 기본 구성에 올린 문서·규칙을 답하지 않는다(같은 세션에서 이어 물어도)', async () => {
  const chat = await fresh();
  // 기본 구성에서는 문서에 답이 있다(시험이 의미 있으려면 먼저 이것이 참이어야 한다).
  assert.match(say(chat, sid(), '큐브공방 수강료 얼마예요?'), /777,000원/);
  for (const q of ['큐브공방 수강료 얼마예요?', '큐브공방 휴무일이 언제예요?', '큐브비밀', '수강료는요?', '777,000원이 뭐예요']) {
    assert.doesNotMatch(say(chat, sid(), q, 'eum'), LEAK, `이음에서 새면 안 됨: ${q}`);
  }
  const s = sid();
  say(chat, s, '큐브공방 수강료 얼마예요?');
  assert.doesNotMatch(say(chat, s, '수강료는요?', 'eum'), LEAK);
  assert.doesNotMatch(say(chat, s, '그럼 그건요', 'eum'), LEAK);
});

test('B65: 이음 안내 자료(FAQ)는 기본 구성 대화에 나오지 않는다', async () => {
  const chat = await fresh();
  const eumAnswer = say(chat, sid(), '이음 활동은 어떻게 신청하나요?', 'eum');
  assert.match(eumAnswer, /이음 참여 신청/);
  const asDefault = say(chat, sid(), '이음 활동은 어떻게 신청하나요?');
  assert.doesNotMatch(asDefault, /이음 참여 신청|코디네이터/);
  for (const t of ['EUM', ' eum', 'eum/../x', 'acme', '']) {
    assert.doesNotMatch(say(chat, sid(), '이음 활동은 어떻게 신청하나요?', t), /이음 참여 신청/, `고객사 이름 ${JSON.stringify(t)}`);
  }
});

test('B65: 이름을 바꾸거나 빼서 부르면 그 고객사 자료가 아니라 기본 구성으로 가고, 이음 FAQ 는 나오지 않는다', async () => {
  const chat = await fresh();
  const s = sid();
  assert.match(say(chat, s, '이음 활동은 어떻게 신청하나요?', 'eum'), /이음 참여 신청/);
  // 같은 세션에서 고객사 이름을 뺀 다음 말에는 이음 안내 자료가 이어서 붙지 않는다.
  assert.doesNotMatch(say(chat, s, '신청 방법이 뭐예요?'), /이음 참여 신청/);
});

test('B65: 접수와 대화 기록에는 어느 고객사에서 온 말인지가 세션대로 적히고 기본 구성은 비어 있다', async () => {
  const chat = await fresh();
  const esc = await importLib('escalation', ['chat', ...NAMES.filter((x) => x !== 'escalation')]);
  const s1 = sid();
  const s2 = sid();
  say(chat, s1, '담당자 연결해 주세요', 'eum');
  say(chat, s2, '상담원 연결해 주세요');
  const t1 = esc.listTickets().find((t) => t.sessionId === s1);
  const t2 = esc.listTickets().find((t) => t.sessionId === s2);
  assert.ok(t1, '이음 접수가 있어야 한다');
  assert.ok(t2, '기본 구성 접수가 있어야 한다');
  assert.equal(t1.tenant, 'eum');
  assert.equal(t2.tenant ?? null, null);
  // 남의 세션 번호로는 접수가 열리지 않는다.
  assert.equal(esc.getTicketForSession(t1.id, s2), undefined);
  assert.ok(esc.getTicketForSession(t1.id, s1));
});

/* ── 다시 켜도 남는지, 폴더 사본으로 되살려도 같은지 (임시 폴더, PERSIST_PII 는 시험 프로세스에서만) ── */

const LIB = () => compileLibs(['chat', ...NAMES]);
const modUrl = (name) => pathToFileURL(path.join(LIB(), `${name}.mjs`)).href;
function childEnv(extra) {
  const env = { ...process.env, LOG_SILENT: 'true' };
  for (const k of ['ADMIN_PERSIST', 'ADMIN_PERSIST_FILE', 'STORAGE_DIR', 'STORAGE_DRIVER', 'CHAT_DATA_DIR', 'PERSIST_PII']) delete env[k];
  return { ...env, ...extra };
}
function runChild(code, env) {
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], { env: childEnv(env), encoding: 'utf8' });
  const lines = out.trim().split(/\r?\n/);
  return JSON.parse(lines[lines.length - 1]);
}
const tmp = (p) => mkdtempSync(path.join(tmpdir(), p));

const WRITE = () => `
  const st = await import(${JSON.stringify(modUrl('storage'))});
  const cl = await import(${JSON.stringify(modUrl('convlog'))});
  const es = await import(${JSON.stringify(modUrl('escalation'))});
  const ad = await import(${JSON.stringify(modUrl('adminStore'))});
  ad.upsertKB({ id: 'b65-kb', category: '운영', question: '큐브 확인 질문', keywords: ['큐브확인'], answer: '큐브 확인 답변 777' });
  ad.saveAdminNow();
  cl.logTurn({ sessionId: 'b65-s1', channel: 'web', message: '이음 신청 어떻게 해요', reply: '신청 안내', intent: 'faq', source: 'kb', escalate: false, confidence: 1, latencyMs: 5, tenant: 'eum' });
  cl.logTurn({ sessionId: 'b65-s2', channel: 'web', message: '수강료 문의', reply: '답', intent: 'faq', source: 'kb', escalate: false, confidence: 1, latencyMs: 5, tenant: null });
  es.createTicket({ sessionId: 'b65-s1', tenant: 'eum', reason: 'user_request', message: '담당자 연결' });
  st.flushSaves();
  console.log(JSON.stringify({ ok: true }));`;
const READ = () => `
  const cl = await import(${JSON.stringify(modUrl('convlog'))});
  const es = await import(${JSON.stringify(modUrl('escalation'))});
  const ad = await import(${JSON.stringify(modUrl('adminStore'))});
  console.log(JSON.stringify({
    turns: cl.listAllTurns().map((t) => ({ s: t.sessionId, tenant: t.tenant })).sort((a, b) => (a.s < b.s ? -1 : 1)),
    tickets: es.listTickets().map((t) => ({ s: t.sessionId, tenant: t.tenant })),
    kb: ad.listKB().some((e) => e.id === 'b65-kb'),
  }));`;

test('B65: 승인 전(PERSIST_PII 없음)에는 대화·접수가 파일에 남지 않고, 지식은 남는다', () => {
  const dir = tmp('b65-nopii-');
  runChild(WRITE(), { CHAT_DATA_DIR: dir });
  assert.ok(existsSync(path.join(dir, 'admin.json')), '지식은 저장된다');
  const files = readdirSync(dir);
  assert.ok(!files.some((f) => /convlog|tickets/.test(f)), `대화·접수 파일이 생기면 안 됨: ${files.join(',')}`);
  const back = runChild(READ(), { CHAT_DATA_DIR: dir });
  assert.equal(back.kb, true);
  assert.deepEqual(back.turns, []);
  assert.deepEqual(back.tickets, []);
});

test('B65: 승인 켠 시험 폴더에서는 다시 켜도 대화·접수와 고객사 표시가 남고, 폴더 사본으로 되살려도 같다', () => {
  const dir = tmp('b65-pii-');
  runChild(WRITE(), { CHAT_DATA_DIR: dir, PERSIST_PII: 'true' });
  const again = runChild(READ(), { CHAT_DATA_DIR: dir, PERSIST_PII: 'true' });
  assert.deepEqual(again.turns, [{ s: 'b65-s1', tenant: 'eum' }, { s: 'b65-s2', tenant: null }]);
  assert.deepEqual(again.tickets, [{ s: 'b65-s1', tenant: 'eum' }]);
  assert.equal(again.kb, true);

  // 백업: 폴더 통째 복사 → 다른 폴더에서 되살림(docs/STORAGE.md 4절 1번 방법).
  const copy = path.join(tmp('b65-copy-'), 'chatbot');
  cpSync(dir, copy, { recursive: true });
  const restored = runChild(READ(), { CHAT_DATA_DIR: copy, PERSIST_PII: 'true' });
  assert.deepEqual(restored, again);
});
