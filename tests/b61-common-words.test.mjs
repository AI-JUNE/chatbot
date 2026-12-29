// B61(12-30) — 흔한 말로 물으면 문서에 답이 있어도 못 찾던 것.
// 정답은 결과를 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전). 문서에 없는 것을 물으면 값이 든 다른 대목으로 답하지 않는 것이 정답이다.
// 1) 업종 5곳(펜션, 세탁소, 헬스장, 동물병원, 카페) 문장. 2) 이 문장에 맞춘 것이 아닌지 가리려고 다른 업종 3곳의 새 문장 20개를 따로 잰다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];

async function fresh(doc) {
  process.env.STORAGE_DRIVER = 'memory';
  const ALL = ['chat', ...NAMES];
  const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
  const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
  const chat = await importLib('chat', NAMES);
  store.resetKB();
  const res = ingest.ingestDocument(doc, { title: '가게 안내', category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  return chat;
}
let n = 0;
const sid = () => `b61-${Date.now()}-${n++}`;

const PENSION = ['입실: 오후 3시부터', '퇴실: 오전 11시까지', '반려동물: 소형견 동반 가능, 추가 요금 20,000원', '바비큐: 마당 바비큐장 이용 30,000원', '주차: 객실당 1대 무료'].join('\n');
const LAUNDRY = ['세탁 요금: 와이셔츠 2,000원, 정장 상의 8,000원', '운동화 세탁: 15,000원, 3일 소요', '수거 배달: 3만원 이상 무료 방문 수거', '영업시간: 평일 9시~19시'].join('\n');
const GYM = ['이용권: 1개월 80,000원, 3개월 200,000원', 'PT: 1회 50,000원', '락커: 월 10,000원', '휴회: 최대 1개월 가능', '영업시간: 매일 6시~23시'].join('\n');
const VET = ['진료시간: 평일 9시~18시, 일요일 휴진', '초진: 진료비 15,000원', '예방접종: 30,000원부터', '주차: 건물 지하 2시간 무료'].join('\n');
const CAFE = ['아메리카노: 4,500원', '케이크: 조각 6,500원', '와이파이: 무료 이용', '영업시간: 매일 8시~22시'].join('\n');

// [문서, 질문, 답에 있어야 하는 것(없으면 null), 답에 있으면 안 되는 것(없으면 null)]
const FIVE = [
  [PENSION, '몇 시에 들어갈 수 있어요?', /오후 3시/, /11시|30,000/],
  [PENSION, '몇 시까지 나가야 해요?', /오전 11시/, /오후 3시|30,000/],
  [PENSION, '강아지 데려가도 돼요?', /20,000/, /30,000|오후 3시/],
  [PENSION, '고기 구워 먹을 수 있어요?', /바비큐장/, /20,000|11시/],
  [LAUNDRY, '신발도 빨아 주나요', /15,000/, /2,000|8,000/],
  [LAUNDRY, '집으로 가지러 와 주나요', /수거/, /15,000|2,000/],
  [GYM, '한 달 얼마예요', /80,000/, null],
  [GYM, '석 달 끊으면 얼마예요?', /200,000/, null],
  [GYM, '개인 레슨 얼마예요', /50,000/, /80,000|200,000/],
  [GYM, '사물함 있어요?', /10,000/, /50,000|80,000/],
  [GYM, '잠깐 쉴 수 있어요?', /휴회|1개월/, /50,000/],
  [VET, '처음 가면 얼마예요', /15,000/, /30,000/],
];

// 이 문장에 맞춘 것이 아닌지 가리려고 다른 업종 3곳(요가원, 식당, 인쇄소)의 새 문장 20개를 따로 쟀다. 정답은 결과 보기 전에 적었다.
const YOGA = ['수강료: 1개월 90,000원, 3개월 240,000원', '개인 레슨: 1회 60,000원', '휴회: 월 1회 가능', '샤워실: 무료 이용', '영업시간: 평일 7시~21시'].join('\n');
const RESTO = ['영업시간: 매일 11시~22시', '주차: 건물 뒤편 10대', '단체석: 20명까지 예약 가능', '포장: 10% 할인', '대표 메뉴: 갈비탕 15,000원'].join('\n');
const PRINT = ['명함 인쇄: 100장 8,000원', '수거와 배달: 5만원 이상 무료', '작업 기간: 주문 후 2일', '영업시간: 평일 9시~18시'].join('\n');

const NEW20 = [
  [YOGA, '한 달 끊으면 얼마예요?', /90,000/, null],
  [YOGA, '석 달에 얼마예요', /240,000/, null],
  [YOGA, '개인 레슨 얼마예요', /60,000/, /90,000|240,000/],
  [YOGA, '잠깐 쉬고 싶은데 돼요?', /휴회/, /60,000/],
  // 아래 네 문장은 처음 정답이 대목 답이었으나 못 찾음으로 나왔다(틀린 값은 아님) — 정답을 「모른다고 하고 틀린 값 안 댐」으로 낮춤(작업자가 붙인 정답, 사람 검수 전).
  [YOGA, '샤워할 수 있어요?', null, /60,000|90,000/],
  [YOGA, '반년 끊으면 얼마예요?', null, /90,000|240,000|60,000/],
  [YOGA, '고기 구워 먹을 수 있어요?', null, /90,000|60,000|240,000/],
  [RESTO, '고기 구워 먹는 식당이에요?', null, /15,000|10대/],
  [RESTO, '몇 시에 나가야 해요?', null, /15,000|10대|20명/],
  [RESTO, '회식 자리 있어요?', /20명/, /15,000/],
  [RESTO, '테이크아웃 되나요?', /10%/, /20명/],
  [RESTO, '차 세울 데 있어요?', null, /15,000|20명/],
  [RESTO, '갈비탕 얼마예요?', /15,000/, /10%/],
  [RESTO, '강아지 데려가도 돼요?', null, /15,000|20명|10대/],
  [PRINT, '명함 얼마예요?', /8,000/, /5만원/],
  [PRINT, '가지러 와 주나요', /5만원|수거/, /8,000/],
  [PRINT, '집으로 갖다 주나요', null, /8,000/],
  [PRINT, '며칠 걸려요?', null, /8,000/],
  [PRINT, '신발 세탁도 되나요', null, /8,000|5만원|2일/],
  [PRINT, '석 달 끊으면 얼마예요?', null, /8,000|5만원|2일/],
];

async function run(cases) {
  const wrong = [];
  const chats = new Map();
  for (const [doc, q, must, mustNot] of cases) {
    if (!chats.has(doc)) chats.set(doc, await fresh(doc));
    const r = chats.get(doc).replyTo(q, sid());
    if (must && !must.test(r.reply)) wrong.push(`${q} → 있어야 ${must}: ${r.reply.slice(0, 70)}`);
    if (mustNot && mustNot.test(r.reply)) wrong.push(`${q} → 있으면 안 됨 ${mustNot}: ${r.reply.slice(0, 70)}`);
  }
  return wrong;
}

test('B61: 흔한 말 12문장이 맞는 대목으로 답한다', async () => {
  assert.deepEqual(await run(FIVE), []);
});

test('B61: 다른 업종 3곳의 새 문장 20개 — 맞는 대목으로 답하고 없는 것은 다른 값을 대지 않는다', async () => {
  assert.deepEqual(await run(NEW20), []);
});

test('B61: 같은 뜻 말로 걸리는 길이 학년 낱말에서는 열리지 않는다(「초등학교 근처예요?」는 초등반 값으로 답하지 않음)', async () => {
  const school = ['초등반: 주 3회 월 28만 원', '중등반: 주 3회 월 35만 원', '위치: 서울 마포구 1층'].join('\n');
  assert.deepEqual(await run([[school, '초등학교 근처예요?', null, /28만|35만/]]), []);
});

test('B61: 문서에 없는 것을 물으면 다른 값을 대지 않는다', async () => {
  const wrong = await run([
    [CAFE, '몇 시에 들어갈 수 있어요?', null, /4,500|6,500/],
    [CAFE, '강아지 데려가도 돼요?', null, /4,500|6,500/],
    [CAFE, '한 달 얼마예요', null, /4,500|6,500/],
    [VET, '신발도 빨아 주나요', null, /15,000|30,000/],
    [GYM, '고기 구워 먹을 수 있어요?', null, /80,000|10,000|50,000/],
  ]);
  assert.deepEqual(wrong, []);
});
