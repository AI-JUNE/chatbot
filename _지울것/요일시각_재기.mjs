// 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전). 모두 「주말 08시~20시」나 「평일 06시~24시」가 든 운영시간 대목.
import { importLib } from '../tests/_compile.mjs';
const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);
store.resetKB();
const res = ingest.ingestDocument('운영시간: 평일 06시~24시, 주말 08시~20시, 명절 당일 휴관\nPT: 10회 550,000원\n주차: 건물 지하 2시간 무료', { title: '가게 안내', category: '문서', maxChars: 500 });
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
let bad = 0, i = 0;
for (const q of ['토요일 몇 시에 열어요?', '일요일 몇 시까지 해요?', '월요일 아침 몇 시부터 해요?', '토요일 영업시간 알려주세요', '일요일 문 닫는 시간이 언제예요?']) {
  const r = chat.replyTo(q, `w-${i++}`);
  const ok = /08시~20시/.test(r.reply);
  if (!ok) bad++;
  console.log(ok ? '맞음' : '틀림', '|', q, '→', r.reply.replace(/\s+/g, ' ').slice(0, 100));
}
console.log(`틀림 ${bad} / 5`);
