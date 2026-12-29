// 본문에만 있는 낱말 질문 재기(12-29 11시 50분). 정답은 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전).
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
  console.log('  대목:', res.candidates.map((c) => `${c.question} [${(c.keywords || []).join(',')}]`).join(' | '));
  return chat;
}
let n = 0, ok = 0, all = 0;
function check(chat, q, good, bad) {
  const r = chat.replyTo(q, `p-${n++}`);
  const pass = (good ? good.test(r.reply) : true) && (bad ? !bad.test(r.reply) : true);
  all++; if (pass) ok++;
  console.log(pass ? '맞음' : '틀림', q, '→', r.source, r.intent, JSON.stringify(r.reply.slice(0, 70)));
}
const chat = await fresh('영업시간: 매일 11시~22시\n좌석: 4인석 6개, 룸 2개(최대 8명)\n메뉴: 파스타 15,000원, 피자 18,000원, 리조또 16,000원\n주차: 건물 지하 1시간 무료\n반려동물: 테라스석만 동반 가능');
check(chat, '파스타 있어요?', /파스타/);
check(chat, '피자 얼마예요?', /18,000원/);
check(chat, '리조또 가격이요', /16,000원/);
check(chat, '테라스 있어요?', /테라스/);
check(chat, '룸 있어요?', /룸 2개/);
check(chat, '스테이크 있어요?', null, /15,000원|18,000원/);
check(chat, '와인 있나요?', null, /15,000원|18,000원/);
console.log(`합계 ${ok}/${all}`);
