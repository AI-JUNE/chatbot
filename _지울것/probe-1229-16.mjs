// 처음 온 손님 질문 살펴보기(12-29 16시). 기대값은 결과 보기 전에 적음(작업자가 붙인 정답이며 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);

const DOC = [
  '영업시간: 평일 11시~22시, 주말 10시~22시 (브레이크타임 15시~17시)',
  '휴무: 매주 월요일',
  '위치: 서울 마포구 성미산로 12, 2층 (망원역 2번 출구 도보 5분)',
  '주차: 건물 뒤 공영주차장, 1시간 무료',
  '예약: 전화 02-123-4567 또는 네이버 예약',
  '메뉴: 파스타 15,000원, 피자 18,000원, 샐러드 12,000원',
  '포장: 가능, 포장 용기 500원',
  '배달: 하지 않습니다',
  '결제: 카드, 현금, 제로페이 가능',
  '반려동물: 테라스석만 동반 가능',
  '와이파이: 있음, 비밀번호는 매장에 안내',
  '키즈: 아기 의자 2개 있음',
].join('\n');

// [질문, 기대(정규식이면 답에 있어야 함, 'none' 이면 지어내지 않음 = kb 가 아니거나 후보)]
const CASES = [
  ['브레이크타임 있어요?', /15시~17시/],
  ['점심시간에 쉬어요?', /15시~17시|브레이크/],
  ['마지막 주문 몇 시예요?', 'none'],
  ['지하철역에서 가까워요?', /망원역/],
  ['역에서 얼마나 걸려요?', /도보 5분/],
  ['아기 의자 있어요?', /아기 의자/],
  ['애기랑 가도 돼요?', /아기 의자|키즈/],
  ['제로페이 돼요?', /제로페이/],
  ['계좌이체 돼요?', 'none'],
  ['강아지 데려가도 돼요?', /반려동물|테라스/],
  ['배달 돼요?', /하지 않습니다/],
  ['전화번호 알려주세요', /02-123-4567/],
  ['월요일에 문 열어요?', /월요일/],
  ['파스타 얼마예요?', /15,000/],
  ['스테이크 있어요?', 'none'],
  ['비밀번호 뭐예요?', /와이파이|매장에 안내/],
];

store.resetKB();
const res = ingest.ingestDocument(DOC, { title: '가게 안내', category: '문서', maxChars: 500 });
store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
let i = 0;
let ok = 0;
for (const [q, want] of CASES) {
  const r = chat.replyTo(q, `pr-${i++}`);
  const pass = want === 'none' ? !(r.source === 'kb' && /\d/.test(r.reply) && !/찾지|후보|혹시/.test(r.reply)) || r.source !== 'kb' : want.test(r.reply);
  if (pass) ok++;
  console.log(pass ? '맞음' : '틀림', q, '=>', r.source, JSON.stringify(r.reply.slice(0, 100)), JSON.stringify((r.suggestions ?? []).map((s) => s.question)));
}
console.log(`${ok}/${CASES.length}`);
