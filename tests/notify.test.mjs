// 담당자 메일 알림 (채널톡 벤치마킹 1순위): 꺼짐이면 호출 없음, 켜져도 연락처 원문은 본문에 없음, 실패해도 접수 유지.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const TICKET = {
  id: 'ESC-0007',
  tenant: 'eum',
  reasonCode: 'customer_request',
  message: '담당자와 통화하고 싶어요',
  summary: '[상담원 이관 요약] 접수번호 ESC-0007\n직전 대화\n  [고객] 010-1234-5678 로 전화 주세요\n개인정보 마스킹: 해당 없음',
  contact: '010-1234-5678',
  createdAt: '2026-12-15T01:00:00.000Z',
};

const ON = { NOTIFY_EMAIL_ENABLED: 'true', NOTIFY_EMAIL_TO: 'ops@example.com' };

test('알림: 스위치가 꺼져 있으면 발송 수단을 호출하지 않는다', async () => {
  const n = await importLib('notify', ['handoff', 'pii', 'tenants']);
  let calls = 0;
  const r = await n.notifyTicketCreated(TICKET, {
    env: { NOTIFY_EMAIL_TO: 'ops@example.com' },
    transport: async () => {
      calls += 1;
    },
  });
  assert.equal(calls, 0);
  assert.deepEqual(r, { sent: false, reason: 'disabled' });
});

test('알림: 받는 주소가 없으면 호출하지 않는다', async () => {
  const n = await importLib('notify', ['handoff', 'pii', 'tenants']);
  let calls = 0;
  const r = await n.notifyTicketCreated(TICKET, {
    env: { NOTIFY_EMAIL_ENABLED: 'true' },
    transport: async () => {
      calls += 1;
    },
  });
  assert.equal(calls, 0);
  assert.equal(r.reason, 'no_recipient');
});

test('알림: 켜면 본문에 접수번호·사유·관리 화면 링크가 있고 전화번호 원문은 없다', async () => {
  const n = await importLib('notify', ['handoff', 'pii', 'tenants']);
  let mail = null;
  const r = await n.notifyTicketCreated(TICKET, {
    env: { ...ON, NEXT_PUBLIC_SITE_URL: 'https://chatbot.example.com' },
    transport: async (m) => {
      mail = m;
    },
  });
  assert.equal(r.sent, true);
  assert.deepEqual(mail.to, ['ops@example.com']);
  assert.match(mail.subject, /ESC-0007/);
  assert.match(mail.text, /ESC-0007/);
  assert.match(mail.text, /고객이 상담원 연결을 요청/);
  assert.match(mail.text, /https:\/\/chatbot\.example\.com\/admin/);
  assert.doesNotMatch(mail.text, /010-?1234-?5678/);
  assert.doesNotMatch(mail.text, /12345678/);
});

test('알림: 고객사별 받는 주소가 공통 주소보다 앞서고, 잘못된 주소는 버린다', async () => {
  const n = await importLib('notify', ['handoff', 'pii', 'tenants']);
  const env = { NOTIFY_EMAIL_TO: 'a@example.com', NOTIFY_EMAIL_TO_EUM: 'eum@example.com, 잘못된주소, b@example.com' };
  assert.deepEqual(n.resolveRecipients('eum', env), ['eum@example.com', 'b@example.com']);
  assert.deepEqual(n.resolveRecipients(null, env), ['a@example.com']);
  assert.deepEqual(n.resolveRecipients('other', env), ['a@example.com']);
});

test('알림: 발송이 실패해도 예외를 내지 않는다', async () => {
  const n = await importLib('notify', ['handoff', 'pii', 'tenants']);
  const r = await n.notifyTicketCreated(TICKET, {
    env: ON,
    transport: async () => {
      throw new Error('boom');
    },
  });
  assert.deepEqual(r, { sent: false, reason: 'failed' });
});

test('알림: 발송 주소는 https 만 받는다(없거나 http 면 수단 없음)', async () => {
  const n = await importLib('notify', ['handoff', 'pii', 'tenants']);
  assert.equal(n.endpointTransport({}), null);
  assert.equal(n.endpointTransport({ NOTIFY_MAIL_ENDPOINT: 'http://mail.example.com/send' }), null);
  assert.equal(typeof n.endpointTransport({ NOTIFY_MAIL_ENDPOINT: 'https://mail.example.com/send' }), 'function');
  const r = await n.notifyTicketCreated(TICKET, { env: ON });
  assert.deepEqual(r, { sent: false, reason: 'no_endpoint' });
});

test('알림: 접수 저장소가 알림 모듈을 부르고, 재사용 경로에서는 부르지 않는다', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/lib/escalation.ts', import.meta.url), 'utf8');
  assert.match(src, /import \{ notifyTicketCreated \} from '@\/lib\/notify'/);
  assert.equal((src.match(/notifyTicketCreated\(/g) ?? []).length, 1);
});
