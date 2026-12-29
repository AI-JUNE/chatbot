// B34 재현 — 기대값은 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';
const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);
let n = 0;
const sid = () => `b34-${n++}`;
const DOC = '영업시간: 평일 10시~20시, 토요일 10시~17시\n휴무: 매주 일요일\n주소: 서울 강남구 테헤란로 1\n주차: 건물 뒤 2대';
const load = (doc) => { store.resetKB(); if (doc) store.bulkUpsertKB(ingest.ingestDocument(doc, { title: '가게 안내', category: '문서', maxChars: 500 }).candidates.map(({ chunkIndex, ...e }) => e)); };
load(DOC);
let ok = 0, bad = 0;
const check = (name, cond, r) => { cond ? ok++ : bad++; console.log(`${cond ? 'O' : 'X'} ${name} | ${r.intent} ${r.source} | ${String(r.reply).replace(/\n/g, ' / ').slice(0, 110)}`); };
for (const q of ['오늘 영업해요?', '지금 문 열었어요?', '주말에도 영업하나요?', '일요일에 문 여나요?', '내일 오픈해요?', '오늘 하나요?', '토요일도 하세요?']) {
  const r = chat.replyTo(q, sid());
  check(`가게: ${q}`, /10시|일요일/.test(r.reply) && r.source === 'kb', r);
}
for (const [q, re] of [['영업 담당자 연결해 주세요', /escalat|agent|handoff/], ['주차 되나요?', /kb/]]) {
  const r = chat.replyTo(q, sid());
  check(`그대로: ${q}`, re.test(`${r.intent} ${r.source}`), r);
}
load(null);
for (const q of ['오늘 영업해요?']) {
  const r = chat.replyTo(q, sid());
  console.log(`자료 없음: ${q} | ${r.intent} ${r.source} | ${String(r.reply).slice(0, 80)}`);
}
console.log(`맞음 ${ok} / 틀림 ${bad}`);
