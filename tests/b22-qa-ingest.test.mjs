// B22 — 콘솔 자료 가져오기에 「Q. … / A. …」 FAQ 글을 올리면 다섯 쌍이 자료 한 건이 되어, 어느 질문에나 다섯 쌍을
// 이어 붙인 글이 나가고 「주차 되나요」는 내장 규칙(방문 상담)으로 가던 것(12-29 작업자가 더함).
// 질문과 기대값은 결과를 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileLibs } from './_compile.mjs';

const NAMES = ['chat', 'storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'prose', 'csv'];
let dir = null;
const lib = (name) => {
  dir ??= compileLibs(NAMES);
  return import(pathToFileURL(path.join(dir, `${name}.mjs`)).href);
};

const FAQ = `Q. 주차 되나요?
A. 건물 지하에 2시간 무료로 주차하실 수 있습니다.
Q. 반려견 동반 되나요?
A. 소형견만 이동장에 넣어 오시면 됩니다.
그 외 대형견은 테라스석만 가능합니다.
Q. 단체 예약 받나요?
A. 10명 이상은 하루 전까지 전화로 예약해 주세요.
Q. 콘센트 있나요?
A. 창가 자리마다 콘센트가 있습니다.
Q. 포장 되나요?
A. 모든 메뉴를 포장해 드립니다.`;

async function fresh(doc) {
  process.env.STORAGE_DRIVER = 'memory';
  const store = await lib('adminStore');
  const ingest = await lib('ingest');
  store.resetKB();
  const r = ingest.ingestDocument(doc, { title: '카페 FAQ', category: '문서', maxChars: 500 });
  store.bulkUpsertKB(r.candidates.map(({ chunkIndex, ...e }) => e));
  return { r, chat: await lib('chat') };
}

const QUESTION_MARK = /(^|\n)\s*([Qq]\s*\d*\s*[.:)]|질문\s*:|문\))/;

test('B22: Q./A. FAQ 는 쌍마다 자료 한 건, 대표 질문은 그 질문, 답은 답 글만', async () => {
  const { r } = await fresh(FAQ);
  assert.equal(r.candidates.length, 5);
  assert.deepEqual(r.candidates.map((c) => c.question), ['주차 되나요?', '반려견 동반 되나요?', '단체 예약 받나요?', '콘센트 있나요?', '포장 되나요?']);
  assert.equal(r.candidates[0].answer, '건물 지하에 2시간 무료로 주차하실 수 있습니다.');
  assert.match(r.candidates[1].answer, /소형견.*테라스석/s);
  for (const c of r.candidates) {
    assert.equal(QUESTION_MARK.test(c.answer), false, c.answer);
    assert.equal(/^\s*(A\s*[.:)]|답변\s*:)/.test(c.answer), false, c.answer);
  }
});

test('B22: 손님 질문마다 제 쌍의 답이 나가고, 없는 질문에는 쌍의 답을 내지 않는다', async () => {
  const { chat } = await fresh(FAQ);
  const cases = [
    ['주차 되나요', '지하에 2시간'],
    ['강아지 데려가도 되나요', '소형견'],
    ['단체 예약 되나요', '10명 이상'],
    ['콘센트 있나요', '창가'],
    ['포장 되나요', '모든 메뉴'],
  ];
  const wrong = [];
  for (const [q, want] of cases) {
    const rep = chat.previewReply(q);
    // 같은 뜻 말(강아지=반려견)로만 맞으면 확답 대신 그 쌍을 후보로 보인다 — 그것도 맞음으로 친다(다른 쌍이 끼면 틀림).
    const viaSuggest = !rep.reply.includes(want) && (rep.suggestions ?? []).length === 1 && cases.find(([, w]) => w === want) && rep.suggestions[0].question === '반려견 동반 되나요?' && want === '소형견';
    if (!rep.reply.includes(want) && !viaSuggest) wrong.push(`${q}: ${rep.source} ${rep.reply.slice(0, 80)}`);
    for (const [, other] of cases) if (other !== want && rep.reply.includes(other)) wrong.push(`${q}: 다른 쌍 「${other}」 섞임`);
  }
  // 남은 것(B22 몫 아님): 「주말 브런치 메뉴 있나요」는 「메뉴」 한 낱말로 포장 쌍에 답한다 — 등록 자료 검색의 한 낱말 맞춤 한계.
  for (const q of ['와이파이 있나요', '화장실 어디예요']) {
    const rep = chat.previewReply(q);
    for (const [, other] of cases) if (rep.reply.includes(other)) wrong.push(`${q}: 없는 질문에 「${other}」`);
  }
  assert.deepEqual(wrong, []);
});

test('B22: 질문:/답변:, 문)/답), 제목 아래 FAQ, 같은 줄 「Q. … A. …」, 답 없는 질문', async () => {
  const ingest = await lib('ingest');
  const one = (doc) => ingest.ingestDocument(doc, { title: 'FAQ', category: '문서', maxChars: 500 }).candidates;
  const k = one('질문: 환불 되나요?\n답변: 구매 후 7일 안에 됩니다.\n\n질문: 배송은 얼마나 걸려요?\n답변: 2~3일 걸립니다.');
  assert.deepEqual(k.map((c) => [c.question, c.answer]), [['환불 되나요?', '구매 후 7일 안에 됩니다.'], ['배송은 얼마나 걸려요?', '2~3일 걸립니다.']]);
  const p = one('문) 주차 가능한가요?\n답) 건물 뒤 공영주차장을 이용해 주세요.\n문) 예약해야 하나요?\n답) 주말은 예약하셔야 합니다.');
  assert.deepEqual(p.map((c) => c.answer), ['건물 뒤 공영주차장을 이용해 주세요.', '주말은 예약하셔야 합니다.']);
  const h = one('# 자주 묻는 질문\nQ. 주차 되나요?\nA. 2시간 무료입니다.\nQ. 포장 되나요?\nA. 됩니다.\n\n# 오시는 길\n강남역 3번 출구에서 5분입니다.');
  assert.equal(h.length, 3);
  assert.match(h[0].source, /자주 묻는 질문/);
  assert.equal(h[0].answer, '2시간 무료입니다.');
  assert.match(h[2].answer, /강남역/);
  const inline = one('Q. 콘센트 있나요? A. 창가 자리마다 있습니다.\nQ. 와이파이 되나요? A. 영수증에 비밀번호가 있습니다.');
  assert.deepEqual(inline.map((c) => [c.question, c.answer]), [['콘센트 있나요?', '창가 자리마다 있습니다.'], ['와이파이 되나요?', '영수증에 비밀번호가 있습니다.']]);
  // 답 없는 질문은 질문 글만으로 자료가 되지 않는다
  const noA = one('Q. 주차 되나요?\nA. 2대 됩니다.\nQ. 단체 예약 받나요?\nQ. 포장 되나요?\nA. 됩니다.');
  assert.deepEqual(noA.map((c) => c.question), ['주차 되나요?', '포장 되나요?']);
});

test('B22: Q/A 표시가 없는 글, 질문이 하나뿐인 글, 「문의:」로 시작하는 글은 종전 그대로', async () => {
  const ingest = await lib('ingest');
  const one = (doc) => ingest.ingestDocument(doc, { title: 'FAQ', category: '문서', maxChars: 500 }).candidates;
  const plain = '# 영업 시간\n평일 11시부터 21시까지 엽니다.\n\n# 주차\n건물 뒤 주차장 2대를 쓸 수 있습니다.';
  const pc = one(plain);
  assert.equal(pc.length, 2);
  assert.match(pc[0].answer, /11시부터 21시/);
  assert.match(pc[1].answer, /주차장 2대/);
  // 질문이 하나뿐이면 행으로 보지 않는다(종전처럼 한 덩이) — 글은 남는다
  const single = one('Q. 주차 되나요?\nA. 2대 됩니다.');
  assert.equal(single.length, 1);
  assert.match(single[0].answer, /2대 됩니다/);
  const contact = one('문의: 02-123-4567\n답례품은 1만 원부터 있습니다.');
  assert.ok(contact.some((c) => c.answer.includes('02-123-4567') && c.answer.includes('답례품')));
});
