// 처음 온 손님 질문 살펴보기 2(미용실, 12-29 16시 20분). 기대값은 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);

const DOC = [
  '영업시간: 매일 10시~20시, 마지막 접수 19시',
  '휴무: 매주 화요일',
  '위치: 서울 마포구 망원로 5, 1층 (망원역 1번 출구 도보 3분)',
  '커트: 남성 18,000원, 여성 25,000원',
  '펌: 70,000원부터 (기장 추가 10,000원)',
  '염색: 60,000원부터',
  '예약: 네이버 예약 또는 전화 02-333-4444',
  '노쇼: 예약 시간 15분 지나면 자동 취소',
  '주차: 건물 앞 2대 가능',
  '결제: 카드, 현금, 지역화폐',
].join('\n');

const CASES = [
  ['커트 얼마예요?', /18,000|25,000/],
  ['남자 머리 자르는 데 얼마예요?', /18,000/],
  ['파마 가격 알려주세요', /70,000/],
  ['몇 시까지 받아요?', /19시|20시/],
  ['화요일에 해요?', /화요일/],
  ['늦으면 어떻게 돼요?', /15분/],
  ['예약 안 하고 가도 돼요?', /예약/],
  ['주차 돼요?', /2대/],
  ['지역화폐 되나요?', /지역화폐/],
  ['탈색도 해요?', 'none'],
  ['두피 스파 있어요?', 'none'],
  ['머리 기르면 펌 비싸져요?', /기장 추가/],
];

store.resetKB();
const res = ingest.ingestDocument(DOC, { title: '가게 안내', category: '문서', maxChars: 500 });
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
let i = 0;
let ok = 0;
for (const [q, want] of CASES) {
  const r = chat.replyTo(q, `pb-${i++}`);
  const pass = want === 'none' ? r.source !== 'kb' : want.test(r.reply);
  if (pass) ok++;
  console.log(pass ? '맞음' : '틀림', q, '=>', r.source, JSON.stringify(r.reply.slice(0, 90)), JSON.stringify((r.suggestions ?? []).map((s) => s.question)));
}
console.log(`${ok}/${CASES.length}`);
