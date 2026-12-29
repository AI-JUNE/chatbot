// 다시 봄(12-30): B51~B54 를 처음 보는 눈으로. 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답이며 사람 검수 전).
// 각 줄: [안내문 이름, 질문, 있어야 할 것(답이나 후보), 답에 있으면 안 되는 것]
import { importLib } from '../tests/_compile.mjs';

const NAMES = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text', 'knowledgePack', 'kst', 'choice', 'prose', 'idem', 'convlog', 'tryAnswer'];
process.env.STORAGE_DRIVER = 'memory';
const ALL = ['chat', ...NAMES];
const store = await importLib('adminStore', ALL.filter((n) => n !== 'adminStore'));
const ingest = await importLib('ingest', ALL.filter((n) => n !== 'ingest'));
const chat = await importLib('chat', NAMES);

const DOCS = {
  // 영업시간 대목이 없는 가게(B52: 시각 물음을 고원 상담시간으로 답하지 않는지)
  shop: ['주소: 마포구 성미산로 12', '주차: 2대 가능', '포장: 가능, 용기 500원'].join('\n'),
  // 시각이 든 대목이 여럿(B52 체크인 · B53 진료시간)
  pension: ['입실: 15시', '퇴실: 11시', '객실 요금: 120,000원', '인원 추가: 1인 20,000원', '바비큐: 1세트 30,000원'].join('\n'),
  vet: ['진료시간: 평일 10시~20시, 일요일 휴진', '예방접종: 종합백신 30,000원', '야간 응급: 진료하지 않음'].join('\n'),
  // 당일 대목이 있는 쇼핑몰(B54)
  mall: ['배송: 오후 2시 전 결제하면 당일 발송, 다음 날 도착', '반품: 받은 날부터 7일 안', '영업시간: 평일 9시~18시'].join('\n'),
};
const CASES = [
  ['shop', '몇 시까지 해요?', null, /09:00|18:00/],
  ['shop', '상담시간 알려주세요', null, /09:00~18:00/],
  ['shop', '오늘 받을 수 있어요?', null, /당일|\d[\d,]*원/],
  ['pension', '체크인 몇 시부터예요?', /입실|15시/, /09:00|18:00/],
  ['pension', '세 명 추가하면 얼마예요?', /20,000|인원 추가/, /120,000/],
  ['pension', '바베큐 가격', /30,000|바비큐/, /120,000/],
  ['pension', '오늘 체크인 돼요?', /입실|15시/, /당일|09:00/],
  ['vet', '접종 얼마예요?', /30,000|예방접종/, /09:00/],
  ['vet', '밤에도 진료해요?', /야간 응급|진료하지/, /09:00|18:00/],
  ['vet', '진료 몇 시에 끝나요?', /20시|진료시간/, /09:00|18:00/],
  ['mall', '오늘 시키면 언제 와요?', /당일 발송|2시 전/, /09:00/],
  ['mall', '당일 배송 돼요?', /당일 발송/, /9시~18시/],
  ['mall', '오늘 영업해요?', /9시~18시|영업시간/, /당일 발송/],
  ['mall', '오늘 받은 물건 반품돼요?', /7일|반품/, /당일 발송/],
  ['mall', '오늘 도착한 상품이 깨졌어요', null, /당일 발송/],
];
let bad = 0;
let k = 0;
let cur = '';
for (const [doc, q, want, never] of CASES) {
  if (doc !== cur) {
    store.resetKB();
    const res = ingest.ingestDocument(DOCS[doc], { title: '가게 안내', category: '문서', maxChars: 500 });
    store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
    cur = doc;
  }
  const r = chat.replyTo(q, `rv-${k++}`);
  const sug = (r.suggestions ?? []).map((s) => s.question).join(' | ');
  const ok = (want ? want.test(`${r.reply} || ${sug}`) : true) && !never.test(r.reply);
  if (!ok) bad += 1;
  console.log(`${ok ? '맞음' : '틀림'} | ${doc} | ${q} | ${r.intent} | ${r.reply.replace(/\s+/g, ' ').slice(0, 80)} | 후보: ${sug.slice(0, 70)}`);
}
console.log(`틀림 ${bad} / ${CASES.length}`);
