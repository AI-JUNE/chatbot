// 첫 화면 체험: 화면에 놓인 예시 질문은 전부 근거 달린 답이 나와야 하고, 근거 없는 질문에는 답하지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importLib } from './_compile.mjs';

const DEPS = ['ingest', 'knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv'];
const load = async () => ({ ...(await importLib('tryAnswer', DEPS)), ...(await importLib('trySamples', [])) });

const EXPECT = {
  clinic: ['오후 2시', '하루 전', '지하 2층', '1만 5천'],
  academy: ['28만', '수요일', '보강 수업', '세 곳'],
  shop: ['2일에서 3일', '5만 원', '7일', '30도'],
};

test('체험: 예시 질문 12개가 모두 맞는 대목으로 답한다', async () => {
  const m = await load();
  for (const s of m.TRY_SAMPLES) {
    s.questions.forEach((q, i) => {
      const r = m.tryAnswer(s.text, q);
      assert.equal(r.found, true, `${s.id}: ${q}`);
      assert.ok(r.answer.includes(EXPECT[s.id][i]), `${s.id}: ${q} => ${r.answer}`);
      assert.ok(r.source, `${s.id}: ${q} 근거 이름 없음`);
      assert.ok(r.excerpt, `${s.id}: ${q} 근거 문장 없음`);
    });
  }
});

test('체험: 안내문에 없는 질문에는 답을 만들지 않는다', async () => {
  const m = await load();
  const s = m.TRY_SAMPLES[0];
  for (const q of ['대통령 이름 알려줘', '비트코인 전망 어때']) assert.equal(m.tryAnswer(s.text, q).found, false, q);
  assert.equal(m.tryAnswer('', '주차 되나요').found, false);
});

test('체험: 창구가 저장, 기록, 생성 모델을 부르지 않는다', () => {
  for (const f of ['src/lib/tryAnswer.ts', 'src/app/api/try/route.ts']) {
    const s = readFileSync(f, 'utf8');
    assert.doesNotMatch(s, /@\/lib\/(storage|convlog|llm|opsReport|adminStore|escalation)/, f);
  }
});

test('사용법 화면: 3단계, 단계마다 캡처, 자주 묻는 질문 5개 이내', () => {
  const s = readFileSync('src/app/guide/page.tsx', 'utf8');
  const steps = s.slice(s.indexOf('const STEPS'), s.indexOf('const FAQ'));
  assert.equal([...steps.matchAll(/img: '\/img\/landing\/[^']+\.webp'/g)].length, 3);
  const faq = s.slice(s.indexOf('const FAQ'), s.indexOf('export default'));
  const n = [...faq.matchAll(/\{ q: '/g)].length;
  assert.ok(n >= 1 && n <= 5, `FAQ ${n}개`);
});
