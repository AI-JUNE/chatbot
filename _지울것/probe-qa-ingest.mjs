// 콘솔 자료 가져오기에 Q./A. FAQ 글을 올리면 어떻게 나뉘고 답하는지 살펴본다(확인용, 커밋하지 않음).
import { compileLibs } from '../tests/_compile.mjs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const NAMES = ['chat', 'storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text'];
const dir = compileLibs(NAMES);
const lib = (n) => import(pathToFileURL(path.join(dir, `${n}.mjs`)).href);
process.env.STORAGE_DRIVER = 'memory';
const store = await lib('adminStore');
const ingest = await lib('ingest');
const chat = await lib('chat');

const DOC = `Q. 주차 되나요?
A. 건물 지하에 2시간 무료로 주차하실 수 있습니다.
Q. 반려견 동반 되나요?
A. 소형견만 이동장에 넣어 오시면 됩니다.
Q. 단체 예약 받나요?
A. 10명 이상은 하루 전까지 전화로 예약해 주세요.
Q. 콘센트 있나요?
A. 창가 자리마다 콘센트가 있습니다.
Q. 포장 되나요?
A. 모든 메뉴를 포장해 드립니다.`;

const { candidates } = ingest.ingestDocument(DOC, { title: '카페 FAQ', category: '문서', maxChars: 500 });
console.log('후보 수', candidates.length);
for (const c of candidates) console.log(JSON.stringify({ q: c.question, kw: c.keywords, a: c.answer }));
store.resetKB();
store.bulkUpsertKB(candidates.map(({ chunkIndex, ...e }) => e));
for (const q of ['주차 되나요', '강아지 데려가도 되나요', '단체 예약 되나요', '콘센트 있나요', '포장 되나요', '와이파이 있나요']) {
  const r = chat.previewReply(q);
  console.log(q, '=>', r.source, JSON.stringify(r.reply).slice(0, 160));
}
