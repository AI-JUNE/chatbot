// 처음 온 고객 질문 훑기 — 기대값은 돌리기 전에 적었다.
import { importLib } from '../tests/_compile.mjs';
const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
const ALL = ['chat', ...NAMES];
process.env.STORAGE_DRIVER = 'memory';
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);
const DOC = ['영업시간: 평일 10시~20시, 토요일 11시~17시, 일요일 휴무', '주소: 서울시 마포구 월드컵로 12, 2층', '주차: 건물 뒤 3대 무료', '전화: 02-123-4567'].join('\n');
store.resetKB();
store.bulkUpsertKB(ingest.ingestDocument(DOC, { title: '우리 가게 안내', category: '문서', maxChars: 500 }).candidates.map(({ chunkIndex, ...e }) => e));
const QS = [
  ['토요일에도 열어요?', /토요일 11시/],
  ['일요일 쉬어요?', /일요일 휴무/],
  ['몇 시에 문 열어요?', /10시/],
  ['전화번호 알려주세요', /02-123-4567/],
  ['연락처가 어떻게 되나요', /02-123-4567/],
  ['주차비 있어요?', /3대 무료/],
  ['위치 알려주세요', /마포구/],
  ['오늘 영업해요?', /10시/],
];
let bad = 0;
for (const [q, want] of QS) {
  const r = chat.previewReply(q);
  const ok = want.test(r.reply);
  if (!ok) bad += 1;
  console.log(ok ? '맞음' : '틀림', q, '=>', r.reply.slice(0, 80).replace(/\n/g, ' / '));
}
console.log('틀림', bad, '/', QS.length);
