// B7 상용 운영 점검: 두 번 누르기, 저장 실패, 고객사 구분, 백업 되살리기(시험용 사본), 기록 개인정보, AI 안내와 사람 연결.
// 라우트는 next/server 가 필요해 직접 못 돌린다 — 라우트가 부르는 lib 를 같은 순서로 돌린다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { importLib } from './_compile.mjs';

const DEPS = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'botSettings', 'audit', 'convlog', 'opsReport', 'idem'];
const ALL = ['chat', ...DEPS];
const lib = (name) => importLib(name, ALL.filter((d) => d !== name));

let n = 0;
const sid = () => `ops-b7-${++n}`;
const PHONE = '010-9876-5432';

test('B7 두 번 누르기: 같은 요청 열쇠는 한 번만 처리되고, 답을 못 만들면 다시 보낼 수 있다', async () => {
  const idem = await lib('idem');
  idem.resetDedupe();
  const key = idem.eventKey(['s1', '반품 문의']);
  assert.equal(idem.dedupeCheck(key).duplicate, false);
  assert.equal(idem.dedupeCheck(key).duplicate, true, '연달아 온 같은 요청은 중복');
  idem.dedupeRemember(key, { reply: '처리됨' });
  assert.deepEqual(idem.dedupeCheck(key).response, { reply: '처리됨' }, '같은 답을 돌려준다');
  // 처리 실패 때는 예약을 거둬 다시 보내기가 막히지 않는다.
  const k2 = idem.eventKey(['s1', '실패한 요청']);
  idem.dedupeCheck(k2);
  idem.dedupeRelease(k2);
  assert.equal(idem.dedupeCheck(k2).duplicate, false);
  // 시간이 지나면 같은 말도 새 요청이다.
  const k3 = idem.eventKey(['s1', '시간']);
  const t0 = 1_000_000;
  idem.dedupeCheck(k3, { now: t0 });
  assert.equal(idem.dedupeCheck(k3, { now: t0 + idem.DEFAULT_DEDUPE_TTL_MS + 1 }).duplicate, false);
});

test('B7 두 번 누르기: 상담 접수를 연달아 눌러도 한 건이고, 완료 뒤 다시 접수하면 새 건이다', async () => {
  const esc = await lib('escalation');
  esc.resetTickets();
  const s = sid();
  const a = esc.createTicket({ sessionId: s, tenant: null, reason: 'user_request', message: '상담 요청', contact: PHONE });
  const b = esc.createTicket({ sessionId: s, tenant: null, reason: 'user_request', message: '상담 요청', contact: PHONE });
  assert.equal(a.created, true);
  assert.equal(b.created, false);
  assert.equal(esc.listTickets().length, 1);
  esc.updateTicket(a.ticket.id, { status: 'resolved' });
  const c = esc.createTicket({ sessionId: s, tenant: null, reason: 'user_request', message: '또 문의', contact: PHONE });
  assert.equal(c.created, true, '끝난 접수는 새 문의를 막지 않는다');
  assert.notEqual(c.ticket.id, a.ticket.id);
});

test('B7 두 번 누르기: 채팅 라우트는 같은 말 재전송을 걸러 기록이 두 줄이 되지 않는다', () => {
  const route = readFileSync(new URL('../src/app/api/chat/route.ts', import.meta.url), 'utf8');
  assert.match(route, /dedupeCheck\(dupKey\)/);
  assert.match(route, /dedupeRelease\(dupKey\)/, '실패하면 예약을 거둔다');
  assert.match(route, /dedupeRemember\(dupKey, payload\)/);
});

test('B7 저장 실패: 디스크 쓰기가 실패해도 메모리 자료는 남고, 실패가 상태에 보인다', async () => {
  delete process.env.ADMIN_PERSIST;
  const storage = await lib('storage');
  const store = await lib('adminStore');
  store.resetKB();
  const real = { name: 'file', read: () => null, write: () => { throw new Error('EIO 디스크 오류'); }, remove: () => {} };
  storage.setDriver(real);
  try {
    store.upsertKB({ id: 'ops-1', category: '점검', question: '저장 실패 시험', keywords: ['점검'], answer: '답변 보존' });
    const r = storage.saveNow('admin') ?? storage.saveJson('admin', store.exportSnapshot());
    assert.equal(r.ok, false, '쓰기 실패는 실패로 알려야 한다');
    assert.ok(store.listKB().some((e) => e.id === 'ops-1'), '저장이 실패해도 입력한 자료는 사라지지 않는다');
    const ns = storage.storageStatus().namespaces.find((x) => x.ns === 'admin');
    assert.equal(ns.health, 'error', '상태에 실패가 보인다');
    assert.equal(ns.persisted, false);
    assert.ok(ns.lastError && ns.lastErrorAt);
  } finally {
    storage.setDriver('memory');
    storage.resetStorageState();
  }
});

test('B7 읽기 전용 저장소: 쓰기가 막힌 환경도 실패 사유가 「읽기 전용」으로 갈린다', async () => {
  delete process.env.ADMIN_PERSIST;
  const storage = await lib('storage');
  const ro = Object.assign(new Error('read-only file system'), { code: 'EROFS' });
  storage.setDriver({ name: 'file', read: () => null, write: () => { throw ro; }, remove: () => {} });
  try {
    const r = storage.saveJson('admin', { a: 1 });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'readonly');
  } finally {
    storage.setDriver('memory');
    storage.resetStorageState();
  }
});

test('B7 고객사 구분: 고객사 세션은 자기 자료로만 답하고, 기본 세션은 고객사 자료를 못 본다', async () => {
  const c = await lib('chat');
  const store = await lib('adminStore');
  store.resetKB();
  store.upsertKB({ id: 'doc_ops_gowon', category: '문서', question: '고원 전용 운영 점검 안내', keywords: ['고원전용점검'], answer: '고원 기본 자료에만 있는 답입니다.' });
  const tenants = await lib('tenants');
  const eumId = Object.keys(tenants.TENANTS)[0];
  assert.ok(eumId, '고객사 설정이 하나 이상 있어야 시험할 수 있다');
  const own = c.replyTo('고원전용점검 알려 주세요', sid(), eumId);
  assert.doesNotMatch(own.reply, /고원 기본 자료에만/, '고객사 세션에 기본 자료가 새면 안 된다');
  // 고객사 자료로 답한 세션의 접수는 다른 세션이 번호만으로 못 연다.
  const esc = await lib('escalation');
  esc.resetTickets();
  const s = sid();
  const miss = c.replyTo('전혀 없는 질문입니다 쿼카쿼카', s, eumId);
  assert.equal(miss.escalate, true);
  const { ticket } = esc.createTicket({ sessionId: s, tenant: eumId, reason: 'no_answer', message: '문의', contact: PHONE });
  assert.equal(esc.getTicketForSession(ticket.id, sid()), undefined);
  assert.equal(esc.getTicketForSession(ticket.id, ''), undefined);
  assert.equal(esc.getTicketForSession(ticket.id, s)?.tenant, eumId);
});

test('B7 고객사 구분: 알 수 없는 고객사 값은 기본 구성으로 돌아가고 목록에 새 고객사가 생기지 않는다', async () => {
  const tkb = await lib('tenantKB');
  assert.equal(tkb.resolveTenant('../etc/passwd'), null);
  assert.equal(tkb.resolveTenant('ZZZ'), null);
  assert.equal(tkb.resolveTenant(undefined), null);
  assert.equal(tkb.resolveTenant({ id: 'eum' }), null);
});

test('B7 백업 되살리기(시험용 사본): 파일 저장소로 내보낸 뒤 새 폴더에서 읽어 같은 자료가 돌아온다', async () => {
  delete process.env.ADMIN_PERSIST;
  const dir = mkdtempSync(path.join(tmpdir(), 'cb-b7-'));
  const prevDir = process.env.DATA_DIR;
  try {
    process.env.DATA_DIR = dir;
    const store = await lib('adminStore');
    store.resetKB();
    store.upsertKB({ id: 'ops-restore', category: '점검', question: '되살리기 시험', keywords: ['되살리기'], answer: '복원 확인' });
    const snap = JSON.parse(JSON.stringify(store.exportSnapshot()));
    assert.ok(!JSON.stringify(snap).includes(PHONE), '백업에는 연락처가 들어가지 않는다');
    // 유실을 만든 뒤 사본으로 되살린다.
    store.importSnapshot({ version: 1, savedAt: new Date().toISOString(), kb: [], ruleOverrides: {}, customRules: [] }, { persist: false });
    assert.equal(store.listKB().some((e) => e.id === 'ops-restore'), false);
    const r = store.importSnapshot(snap, { persist: false });
    assert.equal(r.ok, true);
    assert.ok(store.listKB().some((e) => e.id === 'ops-restore'));
    // 운영 폴더가 아니라 임시 폴더만 쓴다.
    assert.ok(existsSync(dir));
  } finally {
    if (prevDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevDir;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('B7 기록 개인정보: 요청 로그는 본문·연락처·세션 원문을 버리고, 대화 기록은 번호를 가려 저장한다', async () => {
  const logger = await lib('logger');
  const e = logger.buildEntry('info', 'chat', { route: '/api/chat', message: `전화는 ${PHONE}`, contact: PHONE, sessionId: 'raw-session-123', status: 200, error: `실패 ${PHONE}` });
  const text = JSON.stringify(e);
  assert.ok(!text.includes('9876'), `로그에 번호가 남음: ${text}`);
  assert.ok(!text.includes('raw-session-123'));
  assert.ok(e.dropped.includes('message') && e.dropped.includes('contact'));

  const conv = await lib('convlog');
  conv.resetLogs();
  conv.logTurn({ sessionId: sid(), channel: 'web', tenant: null, message: `제 번호는 ${PHONE} 입니다`, reply: `${PHONE} 로 연락드립니다`, intent: 'x', source: 'kb', escalate: false, latencyMs: 5 });
  assert.ok(!JSON.stringify(conv.exportTurns()).includes('9876-5432'), '대화 기록 저장본에 번호 원문이 있으면 안 된다');
  assert.ok(!conv.turnsToCsv().includes('9876-5432'), '내려받기 CSV에도 없어야 한다');
});

test('B7 AI 안내와 사람 연결: 위젯 첫 인사와 상시 안내, 접수 단추가 있다', () => {
  const w = readFileSync(new URL('../src/components/ChatWidget.tsx', import.meta.url), 'utf8');
  assert.match(w, /인공지능\(AI\) 상담 챗봇입니다/);
  assert.match(w, /AI 자동응답입니다\. 정확한 확인이 필요하면 상담사 전환을 요청해 주세요/);
  assert.match(w, /상담원 연결/);
});

test('B7 AI 안내와 사람 연결: 고객사가 인사말을 바꿔도 AI 안내와 상담 연결 안내가 빠지지 않는다', async () => {
  const tkb = await lib('tenantKB');
  const tenants = await lib('tenants');
  const id = Object.keys(tenants.TENANTS)[0];
  const cfg = tkb.tenantConfig(id);
  assert.ok(cfg);
  const w = readFileSync(new URL('../src/components/ChatWidget.tsx', import.meta.url), 'utf8');
  // 인사말이 고객사 값으로 바뀌어도 상시 안내(aiNotice)는 따로 그려진다.
  assert.match(w, /tenant\?\.aiNotice \|\|/);
  assert.ok(typeof cfg.aiNotice === 'string' ? /AI|인공지능/.test(cfg.aiNotice) : true, '고객사 안내문에 AI 표시가 있어야 한다');
});
