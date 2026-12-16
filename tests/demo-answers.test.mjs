// 12-15 시연에서 본 엉뚱한 답변의 재발 방지: 기간 질문에 요금 답, 자료에 없는 규정 질문에 정해진 답, 「24시간 상담」 표시.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importLib } from './_compile.mjs';

const load = () => importLib('chat', ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest']);
let n = 0;
const ask = async (q) => (await load()).replyTo(q, `demo-answers-${++n}`);

test('기간을 묻는 말은 요금 안내가 아니라 도입 기간으로 답한다', async () => {
  process.env.STORAGE_DRIVER = 'memory';
  for (const q of ['구축 기간은 얼마나 걸리나요?', '도입하는 데 얼마나 걸려요?']) {
    const r = await ask(q);
    assert.notEqual(r.intent, 'pricing', q);
    assert.equal(r.source, 'kb', q);
    assert.match(r.reply, /2~3주/, q);
  }
  for (const q of ['요금 얼마예요', '얼마인가요?', '한 달에 얼마나 나와요 비용']) assert.equal((await ask(q)).intent, 'pricing', q);
});

test('자료에 없는 환불 규정 질문은 지어내지 않고 상담사 전환을 안내한다', async () => {
  for (const q of ['우리 회사 환불 규정 알려줘', '반품 정책이 어떻게 되나요']) {
    const r = await ask(q);
    assert.equal(r.source, 'fallback', q);
    assert.equal(r.escalate, true, q);
    assert.match(r.reply, /상담사/, q);
  }
  assert.equal((await ask('환불하고 싶어요')).intent, 'refund');
});

test('확인되지 않은 약속을 말하지 않는다: 24시간, 위약금 없음', () => {
  for (const f of ['src/lib/rules.ts', 'src/lib/knowledge.ts']) {
    const s = readFileSync(f, 'utf8');
    assert.doesNotMatch(s, /24시간 (안내|1차)|위약금은 없/, f);
  }
  assert.doesNotMatch(readFileSync('src/components/ChatWidget.tsx', 'utf8'), /'24시간 상담'/);
});

test('기본 안내 자료와 규칙 답변에 코드로 확인되지 않는 약속이 없다', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['src/lib/knowledge.ts', 'src/lib/rules.ts']) {
    const s = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    for (const claim of ['암호화되어 저장', '암호화 저장', '즉시 연결', '후불 청구', '문자로 발송', '다음 영업일에 등록된', '우선순위로', '기술팀이']) {
      assert.ok(!s.includes(claim), `${f}: ${claim}`);
    }
  }
});
