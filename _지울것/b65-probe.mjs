// B65 탐색: 기본(고원) 업로드 문서가 이음 고객사 대화에 새는지, 이름 바꿔 부르기, 세션 넘나들기.
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);
store.resetKB();
const DOC = `Q. 큐브공방 수강료는 얼마인가요?
A. 큐브공방 월 수강료는 777,000원입니다.
Q. 큐브공방 휴무일은 언제인가요?
A. 큐브공방은 매주 화요일에 쉽니다.`;
const res = ingest.ingestDocument(DOC, { title: '큐브공방 안내', category: '문서', maxChars: 500 });
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
store.upsertCustomRule({ label: '큐브규칙', keywords: ['큐브비밀'], reply: '큐브비밀 규칙 답변 777' });

const say = (s, q, t) => chat.replyTo(q, s, t).reply.replace(/\s+/g, ' ');
let n = 0;
const sid = () => `p${n++}`;
const Qs = ['큐브공방 수강료 얼마예요?', '큐브공방 휴무일이 언제예요?', '큐브비밀', '수강료는요?', '777,000원이 뭐예요'];
for (const t of ['eum', 'EUM', ' eum', 'eum/../x', 'acme', '', undefined]) {
  console.log('--- tenant', JSON.stringify(t));
  for (const q of Qs) console.log(q, '=>', say(sid(), q, t).slice(0, 90));
}
console.log('--- 같은 세션에서 이음 → 이름 뺌');
const s = sid();
console.log(say(s, '신청 방법이 뭐예요?', 'eum').slice(0, 60));
console.log(say(s, '큐브공방 수강료 얼마예요?').slice(0, 90));
console.log(say(s, '신청 방법이 뭐예요?').slice(0, 90));
console.log('--- 같은 세션에서 기본 → 이음');
const s2 = sid();
console.log(say(s2, '큐브공방 수강료 얼마예요?').slice(0, 90));
console.log(say(s2, '수강료는요?', 'eum').slice(0, 90));
console.log(say(s2, '그럼 그건요', 'eum').slice(0, 90));
