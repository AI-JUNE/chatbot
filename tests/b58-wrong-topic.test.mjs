// B58(12-30 새벽) — 뜻이 다른 말에 엉뚱한 대목이 답으로 나가지 않기(B55, B56 에서 남은 것).
// 다른 업종 5곳(안경점, 쇼핑몰, 미용실, 학원, 꽃집)의 새 문장 20개. 정답은 결과를 보기 전에 적었다
// (작업자가 붙인 정답이며 사람 검수 전). 「없는 것을 물으면」 값이 든 다른 대목으로 답하지 않는 것이 정답이다.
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
const sid = () => `b58-${Date.now()}-${n++}`;

const OPTICIAN = ['영업시간: 평일 10시~21시, 일요일 11시~19시', '시력검사: 무료, 10분 정도', '렌즈 가격: 단초점 50,000원부터, 누진 200,000원부터', 'AS: 구매 후 1년 무상 수리', '안경 맞춤: 테를 고른 뒤 렌즈 가공에 30분'].join('\n');
const SHOP = ['배송: 주문 후 2~3일 소요, 3만원 이상 무료배송', '환불과 교환: 수령 후 7일 이내 가능, 단순 변심은 배송비 3,000원', '고객센터: 평일 10시~17시'].join('\n');
const SALON = ['영업시간: 화~일 10시~20시, 월요일 휴무', '커트: 남성 15,000원, 여성 25,000원', '펌: 일반펌 80,000원부터', '예약: 전화 또는 카카오톡으로 가능', '주차: 건물 지하 2시간 무료'].join('\n');
const ACADEMY = ['수강료: 초등 월 200,000원, 중등 월 250,000원', '수업시간: 평일 오후 4시~9시', '환불: 수강 시작 전 전액, 시작 후에는 일할 계산', '상담: 무료 레벨테스트 가능'].join('\n');
const FLOWER = ['당일 배달: 오후 2시 전 주문 시 당일 배달', '꽃다발 가격: 30,000원부터', '영업시간: 매일 9시~19시', '화환: 근조 80,000원, 축하 70,000원'].join('\n');

// [문서, 질문, 답에 있어야 하는 것(없으면 null), 답에 있으면 안 되는 것(없으면 null)]
const CASES = [
  [OPTICIAN, '안경 닦는 거 무료예요?', null, /30분|50,000|200,000/],
  [OPTICIAN, '안경 수리 무료예요?', /무상 수리/, null],
  [SHOP, '오늘 배송된 거 교환하고 싶어요', /7일/, /2~3일/],
  [SHOP, '배송 얼마나 걸려요?', /2~3일/, null],
  [SHOP, '교환 비용 얼마예요?', /3,000원/, null],
  [SHOP, '사이즈 교환돼요?', /7일 이내/, /2~3일|3만원/], // B60: 교환 대목으로
  [SHOP, '오늘 주문하면 내일 와요?', /2~3일/, /7일|3,000원/], // B60: 배송 대목으로
  [SALON, '머리 자르는 거 얼마예요?', /15,000|25,000/, null],
  [SALON, '월요일에 해요?', /휴무/, null],
  [SALON, '파마 가격', /80,000/, null],
  [SALON, '네일도 해요?', null, /15,000|25,000|80,000/],
  [SALON, '주차 되나요', /2시간 무료/, null],
  [ACADEMY, '중학생 한 달에 얼마예요?', /250,000/, /오후 4시|전액/], // B60: 모른다고 하던 것을 월 수강료 대목으로(정답은 작업자가 붙인 것, 사람 검수 전)
  [ACADEMY, '다니다 그만두면 돈 돌려받아요?', null, /200,000|250,000|오후 4시/],
  [ACADEMY, '레벨 테스트 있나요?', /레벨테스트/, null],
  [ACADEMY, '주말 수업도 있나요?', null, /오후 4시~9시|250,000/],
  [FLOWER, '오늘 꽃 받을 수 있나요', /당일 배달/, /30,000|80,000|70,000/], // B60: 당일 배달 대목으로
  [FLOWER, '장례식장에 보낼 화환 가격', /근조 80,000/, null],
  [FLOWER, '생일 꽃다발 얼마', /30,000/, null],
  [FLOWER, '꽃 시들면 교환돼요?', null, /오후 2시|30,000|80,000|70,000/],
];

test('B58: 새 문장 20개(다른 업종 5곳)가 맞는 대목으로 답하고 없는 것을 물으면 다른 값을 대지 않는다', async () => {
  const wrong = [];
  const chats = new Map();
  for (const [doc, q, must, mustNot] of CASES) {
    if (!chats.has(doc)) chats.set(doc, await fresh(doc));
    const r = chats.get(doc).replyTo(q, sid());
    if (must && !must.test(r.reply)) wrong.push(`${q} → 있어야 ${must}: ${r.reply.slice(0, 60)}`);
    if (mustNot && mustNot.test(r.reply)) wrong.push(`${q} → 있으면 안 됨 ${mustNot}: ${r.reply.slice(0, 60)}`);
  }
  assert.deepEqual(wrong, []);
});
