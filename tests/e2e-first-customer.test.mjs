// B2 처음 온 사람 종단 시험: 자료 넣기 → 답변 확인 → 위젯 붙이기 → 문의 접수 → 접수 확인(콘솔·고객 조회).
// 라우트가 부르는 순서 그대로 lib 를 이어 돌린다(라우트는 next/server 가 필요해 직접 못 돌린다).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importLib } from './_compile.mjs';

const DEPS = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'botSettings', 'audit'];
// 같은 묶음(이름 목록)으로 불러야 모듈 상태(자료, 접수)를 함께 쓴다.
const ALL = ['chat', ...DEPS];
const lib = (name) => importLib(name, ALL.filter((d) => d !== name));
const chat = () => lib('chat');

const DOC = `# 배송 안내
주문하신 상품은 결제 확인 후 영업일 기준 2일 안에 출고됩니다. 제주와 도서 산간 지역은 하루가 더 걸립니다.

# 교환과 반품
상품을 받은 날부터 7일 안에 교환이나 반품을 신청할 수 있습니다. 단순 변심의 반품 배송비는 고객이 부담합니다.

# 회원 탈퇴
마이페이지의 설정 메뉴에서 회원 탈퇴를 누르면 바로 처리됩니다. 탈퇴 후에는 적립금이 사라집니다.`;

let n = 0;
const sid = () => `e2e-b2-${++n}`;

test('B2 1단계: 자료 문서를 미리보기하고 등록하면 콘솔 목록에 나온다', async () => {
  process.env.STORAGE_DRIVER = 'memory';
  const ingest = await lib('ingest');
  const store = await lib('adminStore');
  store.resetKB();

  const res = ingest.ingestDocument(DOC, { title: '쇼핑몰 안내', category: '문서', maxChars: 500 });
  assert.ok(res.candidates.length >= 3, '제목 세 개가 각각 항목이 되어야 한다');
  // 등록 전에는 아직 목록에 없다(미리보기는 저장하지 않는다).
  const before = store.listKB().length;
  const r = store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  assert.equal(r.errors.length, 0);
  assert.equal(r.created.length, res.candidates.length);
  assert.equal(store.listKB().length, before + res.candidates.length);
  // 같은 문서를 다시 올려도 항목이 두 배로 늘지 않는다.
  const again = store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  assert.equal(again.created.length, 0);
  assert.equal(store.listKB().length, before + res.candidates.length);
});

test('B2 2단계: 올린 자료로 답하고, 자료에 없는 질문은 지어내지 않는다', async () => {
  const c = await chat();
  const hit = c.replyTo('반품은 며칠 안에 신청하나요?', sid());
  assert.equal(hit.source, 'kb');
  assert.match(hit.reply, /7일/);
  const ship = c.replyTo('배송은 얼마나 걸려요', sid());
  assert.match(ship.reply, /2일/);

  const miss = c.replyTo('사은품으로 제주 감귤을 보내 주시나요?', sid());
  assert.equal(miss.source, 'fallback');
  assert.equal(miss.escalate, true);
  assert.doesNotMatch(miss.reply, /감귤을 보내/);
});

test('B2 3단계: 설치 한 줄이 위젯 스크립트가 읽는 속성만 쓴다', () => {
  const embed = readFileSync(new URL('../public/embed.js', import.meta.url), 'utf8');
  const page = readFileSync(new URL('../src/app/admin/page.tsx', import.meta.url), 'utf8');
  const start = page.indexOf('const parts = [`<script src="${base}/embed.js"`]');
  assert.ok(start > 0, '설치 한 줄 생성부가 있어야 한다');
  const block = page.slice(start, start + 1500);
  const attrs = [...block.matchAll(/data-[a-z-]+/g)].map((m) => m[0]);
  assert.ok(attrs.length > 0);
  for (const a of new Set(attrs)) assert.ok(embed.includes(`'${a}'`), `${a} 를 embed.js 가 읽어야 한다`);
  assert.match(embed, /\/widget/);
});

test('B2 4단계: 답을 못 찾으면 접수되고, 같은 세션의 접수는 두 건이 되지 않는다', async () => {
  const c = await chat();
  const esc = await lib('escalation');
  esc.resetTickets();
  const session = sid();
  const miss = c.replyTo('사은품으로 제주 감귤을 보내 주시나요?', session);
  assert.equal(miss.escalate, true);

  // 라우트(/api/escalation)가 하는 일: 세션 문맥으로 요약을 만들고 접수한다.
  const a = esc.createTicket({ sessionId: session, tenant: null, reason: 'no_answer', message: '감귤 사은품 문의', contact: '010-1234-5678', summary: '요약' });
  assert.equal(a.created, true);
  const b = esc.createTicket({ sessionId: session, tenant: null, reason: 'no_answer', message: '다시 눌렀어요', contact: '010-1234-5678' });
  assert.equal(b.created, false, '두 번 눌러도 접수는 한 건');
  assert.equal(b.ticket.id, a.ticket.id);
  assert.equal(esc.listTickets().length, 1);
});

test('B2 5단계: 접수는 콘솔 목록에 보이고, 접수한 세션만 조회하며, 처리 상태가 이어진다', async () => {
  const esc = await lib('escalation');
  esc.resetTickets();
  const session = sid();
  const { ticket } = esc.createTicket({ sessionId: session, tenant: null, reason: 'user_request', message: '상담 요청', contact: '010-1234-5678' });

  const page = esc.queryTickets();
  assert.equal(page.total, 1);
  assert.equal(page.tickets[0].id, ticket.id);
  assert.equal(esc.queuePosition(ticket.id)?.waiting, 1);

  // 접수번호만으로는 열리지 않는다. 다른 세션, 빈 세션 모두 같은 답(없음).
  assert.equal(esc.getTicketForSession(ticket.id, session)?.id, ticket.id);
  assert.equal(esc.getTicketForSession(ticket.id, 'other-session'), undefined);
  assert.equal(esc.getTicketForSession(ticket.id, ''), undefined);
  assert.equal(esc.getTicketForSession('ESC-9999', session), undefined);

  // 담당자가 처리 중 → 완료로 바꾸면 고객 조회에도 반영되고, 완료되면 연락처가 파기된다.
  const rev = esc.ticketRev(esc.getTicket(ticket.id));
  const up = esc.updateTicket(ticket.id, { status: 'in_progress', baseRev: rev });
  assert.equal(up.ok, true);
  assert.equal(esc.getTicketForSession(ticket.id, session).status, 'in_progress');
  const stale = esc.updateTicket(ticket.id, { status: 'resolved', baseRev: rev });
  assert.equal(stale.ok, false, '오래된 화면에서 덮어쓰지 못한다');
  const done = esc.updateTicket(ticket.id, { status: 'resolved' });
  assert.equal(done.ok, true);
  assert.equal(Boolean(esc.getTicketForSession(ticket.id, session).contact), false);
  assert.equal(esc.queuePosition(ticket.id), null);
});

test('B2 6단계: 잘못된 연락처는 접수 전에 거절되고 접수가 생기지 않는다', async () => {
  const pii = await lib('pii');
  const esc = await lib('escalation');
  esc.resetTickets();
  for (const bad of ['123456789', '010-123-4567', '연락처 없음']) {
    const took = pii.takeContact(bad);
    assert.equal(took.ok, false, bad);
  }
  assert.equal(pii.takeContact('010-1234-5678').ok, true);
  assert.equal(esc.listTickets().length, 0);
});

test('B2 보강: 올린 문서가 없거나 못 맞히면 내장 안내가 그대로, 상담사 요청은 문서보다 먼저다', async () => {
  const c = await chat();
  const st = await lib('adminStore');
  // 문서가 다루지 않는 말(영수증)은 종전처럼 내장 규칙이 답한다.
  const receipt = c.replyTo('세금계산서 발행되나요', sid());
  assert.equal(receipt.intent, 'receipt');
  assert.equal(receipt.source, 'rule');
  // 환불은 규칙 이름(환불·반품)으로 다시 찾아 문서의 반품 대목이 답한다(B3).
  const refund = c.replyTo('환불하고 싶어요', sid());
  assert.equal(refund.source, 'kb');
  assert.match(refund.reply, /7일/);
  // 문서 항목이 있어도 사람을 부르는 말은 접수로 이어진다.
  const agent = c.replyTo('상담원 연결해 주세요', sid());
  assert.equal(agent.escalate, true);
  assert.ok(agent.ticketId);
  // 문서를 지우면 같은 질문이 내장 규칙으로 돌아간다(문서 항목만 가리는 조건).
  for (const e of st.listKB().filter((e) => e.id.startsWith('doc_'))) st.deleteKB(e.id);
  const back = c.replyTo('반품은 며칠 안에 신청하나요?', sid());
  assert.equal(back.source, 'rule');
});
