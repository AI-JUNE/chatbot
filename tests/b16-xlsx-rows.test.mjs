// B16 — 엑셀의 행마다 제 답이 나오게 하기.
// 12-28 재현: 상품과 가격 16행을 올리면 자료 1건이 되고 상품 이름이 검색어에 없어 16개 질문을 모두 못 찾았다.
// 질문과 답변 10행은 어느 질문에나 10건을 이어 붙인 같은 글이 나갔다.
// 질문과 정답은 결과를 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { importLib } from './_compile.mjs';

const DEPS = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit'];
const ALL = ['chat', ...DEPS];
const lib = (name) => importLib(name, ALL.filter((d) => d !== name));

function zip(files) {
  const locals = [], central = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), data = deflateRawSync(Buffer.from(text));
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(data.length, 18); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    locals.push(l, n, data); central.push(c, n);
    off += 30 + n.length + data.length;
  }
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, ...central, e]);
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** 글 칸은 공유 문자열, 수 칸은 숫자로 적은 시트 하나짜리 엑셀 */
function xlsx(rows) {
  const shared = [];
  const sid = (s) => { let i = shared.indexOf(s); if (i < 0) { i = shared.length; shared.push(s); } return i; };
  const col = (i) => String.fromCharCode(65 + i);
  const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => typeof v === 'number'
    ? `<c r="${col(ci)}${ri + 1}"><v>${v}</v></c>`
    : `<c r="${col(ci)}${ri + 1}" t="s"><v>${sid(v)}</v></c>`).join('')}</row>`).join('');
  return zip({
    'xl/sharedStrings.xml': `<sst>${shared.map((s) => `<si><t>${esc(s)}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${body}</sheetData></worksheet>`,
  });
}

const PRODUCTS = [
  ['커트', 20000], ['염색', 50000], ['클리닉', 30000], ['두피케어', 40000], ['매직', 120000], ['드라이', 15000],
  ['탈색', 70000], ['헤드스파', 45000], ['업스타일', 60000], ['셋팅', 90000], ['왁싱', 25000], ['네일', 35000],
  ['속눈썹', 55000], ['메이크업', 80000], ['브릿지', 65000], ['코팅', 33000],
];
const QA = [
  ['주차 되나요', '건물 뒤에 2대 주차할 수 있습니다.'],
  ['예약은 어떻게 하나요', '전화로 예약해 주세요.'],
  ['카드 결제 되나요', '모든 카드로 결제할 수 있습니다.'],
  ['아이 동반 가능한가요', '아이와 함께 오셔도 됩니다.'],
  ['반려견 데려가도 되나요', '소형견만 함께 들어올 수 있습니다.'],
  ['영업시간이 어떻게 되나요', '매일 오전 10시부터 저녁 8시까지입니다.'],
  ['휴무일이 언제인가요', '매주 월요일은 쉽니다.'],
  ['와이파이 있나요', '와이파이 비밀번호는 카운터에 있습니다.'],
  ['포인트 적립 되나요', '결제 금액의 5%를 적립해 드립니다.'],
  ['지각하면 어떻게 되나요', '15분 넘게 늦으면 예약이 취소될 수 있습니다.'],
];
// 자료에 없는 질문 — 행의 답을 내면 틀림
const NOT_IN = ['생일 할인 있나요', '단체 할인 되나요', '외국어로 상담 가능한가요', '택시 타고 가는 길 알려주세요', '남자 화장실 어디예요'];

async function load(rows, title) {
  process.env.STORAGE_DRIVER = 'memory';
  const ex = await importLib('extractDoc', []);
  const ingest = await lib('ingest');
  const store = await lib('adminStore');
  store.resetKB();
  const text = ex.xlsxToText(xlsx(rows));
  const res = ingest.ingestDocument(text, { title, category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  return { text, res };
}

test('B16: 상품·가격 16행 — 행마다 자료 한 건, 질문마다 제 값만', async () => {
  const { res } = await load([['상품', '가격'], ...PRODUCTS], '가격표');
  assert.equal(res.candidates.length, 16);
  for (const c of res.candidates) {
    assert.equal(c.keywords.some((k) => ['상품', '가격'].includes(k)), false, `머리글이 검색어에 들었다: ${c.keywords}`);
  }
  const chat = await lib('chat');
  const bad = [];
  for (const [name, price] of PRODUCTS) {
    const r = chat.previewReply(`${name} 가격`);
    const others = PRODUCTS.filter(([n]) => n !== name).map(([, p]) => String(p)).filter((p) => p !== String(price));
    // 수는 앞뒤가 숫자가 아닐 때만 같은 값으로 본다(「120000」 안의 「20000」은 다른 값이 아니다 — 처음 채점 규칙의 실수를 고침).
    const has = (p) => new RegExp(`(?<!\\d)${p}(?!\\d)`).test(String(r.reply));
    if (!has(price) || others.some(has)) bad.push(`${name}: ${r.source} ${r.reply}`);
  }
  console.log(`B16 상품: 맞음 ${PRODUCTS.length - bad.length} / ${PRODUCTS.length}`);
  assert.deepEqual(bad, []);
});

test('B16: 질문·답변 10행 — 제 답, 없는 질문 5개는 행의 답을 내지 않음', async () => {
  const { res } = await load([['질문', '답변'], ...QA], '자주 묻는 질문');
  assert.equal(res.candidates.length, 10);
  assert.deepEqual(res.candidates.map((c) => c.question), QA.map(([q]) => q), '질문 열이 대표 질문이다');
  for (const c of res.candidates) for (const k of c.keywords) assert.equal(['되나', '있나', '질문', '답변'].includes(k), false, `${c.question}: ${k}`);
  const chat = await lib('chat');
  const bad = [];
  for (const [q, a] of QA) {
    const r = chat.previewReply(q);
    const others = QA.filter(([x]) => x !== q).map(([, y]) => y);
    if (!String(r.reply).includes(a) || others.some((o) => r.reply.includes(o))) bad.push(`${q}: ${r.source} ${r.reply}`);
  }
  for (const q of NOT_IN) {
    const r = chat.previewReply(q);
    if (QA.some(([, a]) => String(r.reply).includes(a))) bad.push(`없는 질문 ${q}: ${r.reply}`);
  }
  console.log(`B16 질문·답변: 틀림 ${bad.length} / ${QA.length + NOT_IN.length}`);
  assert.deepEqual(bad, []);
});

// 고친 뒤 처음 쓴 바꿔 말한 질문 6개(고칠 때 보지 않음, 사람 검수 전) — 다른 행의 답이 나가면 틀림
const REPHRASED = [
  ['주차 가능해요', '건물 뒤에 2대'],
  ['카드 돼요', '모든 카드'],
  ['와이파이 비밀번호 알려주세요', '카운터'],
  ['늦으면 예약 취소되나요', '15분'],
  ['포인트 쌓이나요', '5%'],
  ['아이 데려가도 돼요', '아이와 함께'],
];
test('B16: 바꿔 말한 질문 6개 — 다른 행의 답 0건', async () => {
  await load([['질문', '답변'], ...QA], '자주 묻는 질문');
  const chat = await lib('chat');
  let ok = 0;
  const wrong = [];
  for (const [q, want] of REPHRASED) {
    const r = chat.previewReply(q);
    const reply = String(r.reply);
    if (reply.includes(want)) ok += 1;
    else if (QA.some(([, a]) => reply.includes(a))) wrong.push(`${q}: ${reply}`);
  }
  console.log(`B16 바꿔 말한 질문: 맞음 ${ok} / ${REPHRASED.length}, 틀림 ${wrong.length}`);
  assert.deepEqual(wrong, []);
});

test('B16: 일반 글의 조각은 그대로, 201행은 행마다 이름이 검색어에 들고 상한(200)에 걸린다', async () => {
  const ingest = await lib('ingest');
  const prose = '영업은 오전 10시부터 저녁 8시까지입니다.\n\n주차는 건물 뒤 2대입니다.\n\n예약은 전화로 받습니다.';
  assert.equal(ingest.chunkDocument(prose).length, 1, '짧은 일반 문단은 종전처럼 한 조각');
  const many = Array.from({ length: 201 }, (_, i) => [`품목${i + 1}호`, 1000 + i]);
  const { res } = await load([['상품', '가격'], ...many], '큰 가격표');
  assert.equal(res.candidates.length, 201, '라우트의 200건 상한이 「나눠서 올려주세요」로 알린다');
  for (const [name] of many) assert.ok(res.candidates.some((c) => c.keywords.includes(name.toLowerCase())), name);
});
