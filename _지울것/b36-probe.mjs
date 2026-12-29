// 인원·좌석 질문 재기(12-29 11시 40분). 정답은 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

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
  console.log('  대목:', res.candidates.map((c) => c.question).join(' | '));
  return chat;
}
let n = 0, ok = 0, all = 0;
function check(chat, q, good, bad) {
  const r = chat.replyTo(q, `p-${n++}`);
  const pass = (good ? good.test(r.reply) : true) && (bad ? !bad.test(r.reply) : true);
  all++; if (pass) ok++;
  console.log(pass ? '맞음' : '틀림', q, '→', r.source, r.intent, JSON.stringify(r.reply.slice(0, 70)));
}
let chat = await fresh('영업시간: 매일 11시~22시\n단체: 20명까지 예약 가능\n좌석: 4인석 6개, 룸 2개(최대 8명)\n주차: 건물 지하 1시간 무료\n메뉴: 파스타 15,000원');
check(chat, '몇 명까지 돼요?', /20명/);
check(chat, '최대 몇 명까지 예약 돼요?', /20명/);
check(chat, '단체 예약 돼요?', /20명/);
check(chat, '룸 있어요?', /룸 2개/);
check(chat, '10명 가도 돼요?', /20명|8명/);
check(chat, '인원 제한 있어요?', /20명/);
check(chat, '좌석이 몇 개예요?', /4인석/);
check(chat, '아이랑 가도 돼요?', null, /20명|4인석|파스타|11시|지하/);
chat = await fresh('# 수업 안내\n그룹 수업은 정원 6명입니다.\n\n# 가격\n10회 25만 원');
check(chat, '한 반에 몇 명이에요?', /6명/);
check(chat, '정원이 몇 명이에요?', /6명/);
check(chat, '몇 명이서 수업해요?', /6명/);
console.log(`합계 ${ok}/${all}`);
