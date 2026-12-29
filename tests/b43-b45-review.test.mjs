// B43·B44·B45 다시 봄(12-29 19시). 처음 보는 눈으로 경계 문장 15개를 결과 보기 전에 기대와 함께 적어 재니 3개 틀림:
// 붙여 쓴 「교정상담」, 영어 「invisalign 상담」이 「상담」 하나로 임플란트 값을 답했고, 분해형(NFD) 한글 「미백 비용이 얼마인가요?」는
// 「이해하지 못했습니다」로 갔다. 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];

async function fresh(doc, title) {
  process.env.STORAGE_DRIVER = 'memory';
  const ALL = ['chat', ...NAMES];
  const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
  const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
  const chat = await importLib('chat', NAMES);
  store.resetKB();
  const res = ingest.ingestDocument(doc, { title, category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  return chat;
}

let n = 0;
const sid = () => `b43r-${Date.now()}-${n++}`;
const DENTAL = [
  '진료시간: 평일 9시 30분~18시 30분, 토요일 9시 30분~14시',
  '스케일링: 건강보험 적용 시 약 15,000원 (연 1회)',
  '임플란트: 1개 120만 원부터, 상담 후 확정',
  '치아미백: 1회 15만 원',
  '주차: 건물 지하 주차장 2시간 무료',
].join('\n');
const ACADEMY = [
  '수업 시간: 평일 15시~22시, 토요일 10시~17시',
  '초등반: 주 3회 월 28만 원',
  '중등반: 주 3회 월 35만 원',
  '환불: 수강 시작 전 전액, 1/3 경과 전 2/3 환불',
].join('\n');

test('B44 다시 봄: 붙여 쓴 말(교정상담)과 영어 주제(invisalign)도 「상담」 하나로 임플란트 값을 답하지 않는다', async () => {
  const chat = await fresh(DENTAL, '치과 안내');
  for (const q of ['교정상담 받을 수 있어요?', 'invisalign 상담 돼요?', '인비절라인 상담 돼요?']) {
    const r = chat.replyTo(q, sid());
    assert.doesNotMatch(r.reply, /120만/, `${q} → ${r.reply}`);
    assert.doesNotMatch(r.reply, /챗봇|견적|도입/, '고원 기본 자료로 넓히지 않는다');
  }
  // 낱말 자체가 문서에 있거나(임플란트상담), 뒤에 붙은 말(상담받을)이면 그대로다.
  assert.match(chat.replyTo('임플란트상담 받을 수 있어요?', sid()).reply, /120만/);
  assert.match(chat.replyTo('임플란트 상담받을 수 있어요?', sid()).reply, /120만/);
  assert.match(chat.replyTo('임플란트 상담 받을 수 있어요?', sid()).reply, /120만/);
});

test('B43 다시 봄: 분해형(NFD) 한글로 물어도 완성형과 같은 답', async () => {
  const chat = await fresh(DENTAL, '치과 안내');
  const nfd = '미백 비용이 얼마인가요?'.normalize('NFD');
  assert.notEqual(nfd, '미백 비용이 얼마인가요?');
  assert.match(chat.replyTo(nfd, sid()).reply, /15만/);
  assert.match(chat.replyTo('주차 되나요?'.normalize('NFD'), sid()).reply, /지하 주차장/);
  // 다른 낱말 속(자가미백)은 그대로 확답하지 않는다.
  assert.doesNotMatch(chat.replyTo('자가미백 키트 가격 얼마예요?', sid()).reply, /15만 원/);
});

test('B45 다시 봄: 빈 값, 아주 긴 말, 「초등학교」·「병원비」는 반 값으로 답하지 않고, 학부모 말은 그대로', async () => {
  const chat = await fresh(ACADEMY, '학원 안내');
  assert.match(chat.replyTo('', sid()).reply, /입력해 주세요/);
  assert.doesNotMatch(chat.replyTo('초등학교 근처예요?', sid()).reply, /28만/);
  assert.doesNotMatch(chat.replyTo('병원비 얼마예요?', sid()).reply, /28만|35만/);
  assert.match(chat.replyTo('초등학생 수강료 얼마예요?', sid()).reply, /28만/);
  assert.match(chat.replyTo('중학생 학원비 얼마예요?', sid()).reply, /35만/);
  const t0 = Date.now();
  const r = chat.replyTo('초등 '.repeat(700) + '얼마예요?', sid());
  assert.ok(Date.now() - t0 < 2000, '긴 말도 2초 안');
  assert.equal(typeof r.reply, 'string');
});
