// B34·B35 다시 보기 재현(12-29 11시). 기대는 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
async function fresh(doc) {
  process.env.STORAGE_DRIVER = 'memory';
  const ALL = ['chat', ...NAMES];
  const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
  const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
  const chat = await importLib('chat', NAMES);
  store.resetKB();
  if (doc) {
    const res = ingest.ingestDocument(doc, { title: '가게 안내', category: '문서', maxChars: 500 });
    store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
    console.log('  대목:', res.candidates.map((c) => c.question).join(' | '));
  }
  return chat;
}
let n = 0;
let ok = 0;
let all = 0;
function check(chat, q, good, bad, label) {
  const r = chat.replyTo(q, `rv-${n++}`);
  const pass = (good ? good.test(r.reply) : true) && (bad ? !bad.test(r.reply) : true);
  all++;
  if (pass) ok++;
  console.log(pass ? '맞음' : '틀림', label, q, '→', r.source, r.intent, JSON.stringify(r.reply.slice(0, 70)));
}

const SHOP = '영업시간: 평일 10시~20시, 토요일 10시~17시\n휴무: 매주 일요일\n주소: 서울 강남구 테헤란로 1\n주차: 건물 뒤 2대\n메뉴: 파스타 15,000원';
let chat = await fresh(SHOP);
// B34: 문을 여는 물음이 아닌 말은 영업시간으로 답하지 않는다
for (const q of ['주문 여러 개 해도 돼요?', '질문 여쭤봐도 될까요?', '주문 여기서 하나요?', '창문 열어도 되나요?', '방문 열심히 할게요']) check(chat, q, null, /10시~20시/, 'B34 아님');
for (const q of ['가게 문 열었나요?', '문 여나요?', '오늘 문 열어요?']) check(chat, q, /10시~20시/, null, 'B34 맞음');

// B35: 다른 것의 요금 대목이 메뉴보다 먼저 걸리지 않는다
chat = await fresh('# 주차 요금\n30분 1,000원\n\n# 메뉴\n파스타 15,000원\n\n# 위치\n역 앞 2층');
check(chat, '가격이 얼마예요?', /15,000원/, /1,000원$/, 'B35');
check(chat, '가격 알려주세요', /15,000원/, null, 'B35');
check(chat, '주차 요금 얼마예요?', /30분 1,000원/, /파스타/, 'B35 주차');
chat = await fresh('배달 요금: 3,000원\n메뉴: 짜장면 7,000원, 짬뽕 8,000원\n영업시간: 매일 11시~21시');
check(chat, '가격이 얼마예요?', /7,000원/, null, 'B35');
check(chat, '요금 어떻게 돼요?', /7,000원/, null, 'B35');
check(chat, '배달 요금 얼마예요?', /3,000원/, null, 'B35 배달');
chat = await fresh('# 추가 요금\n주말 10,000원 추가\n\n# 이용 요금\n1시간 20,000원');
check(chat, '요금이 얼마예요?', /20,000원/, null, 'B35');
console.log(`합계 ${ok}/${all}`);
