// B9 — 첫 화면 체험(tryAnswer)이 틀린 값으로 답하지 않는가.
// 안내문 5개(업종이 다름)와 질문 47개(없는 것 23개)는 결과를 보기 전에 정답과 함께 적었다.
// 작업자가 붙인 정답이며 사람 검수 전이다.
// want: 답에 꼭 있어야 할 말(null 이면 「못 찾음」이어야 함) · not: 답에 있으면 안 되는 말(물은 줄만 답하는지)
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const DEPS = ['ingest', 'knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv'];
const load = async () => ({ ...(await importLib('tryAnswer', DEPS)), ...(await importLib('trySamples', [])) });

export const DOCS = {
  // 제목 없는 줄 글 — 물은 줄만 답해야 한다
  salon: `영업시간 10시부터 20시
커트 2만 원
주차 건물 뒤 2대
매주 화요일 휴무
펌은 예약 손님만 받습니다. 단, 평일 오후 3시 전에는 예약 없이도 됩니다.`,
  cafe: `# 영업 시간
매일 오전 8시부터 밤 10시까지 엽니다. 설날과 추석 당일은 쉽니다.

# 단체 주문
음료 20잔 이상 단체 주문은 하루 전까지 전화로 받습니다.

# 콘센트와 와이파이
모든 자리에 콘센트가 있고 와이파이 비밀번호는 영수증에 적혀 있습니다.

# 반려동물
소형견은 이동장에 넣으면 함께 들어올 수 있습니다.`,
  gym: `# 이용 요금
1개월 7만 원, 3개월 18만 원, 6개월 30만 원입니다. 가입비는 없습니다.

# 운영 시간
평일 오전 6시부터 밤 11시, 주말은 오전 9시부터 오후 6시까지입니다.

# 개인 지도
1:1 개인 지도는 10회 50만 원이며 첫 상담은 무료입니다.

# 샤워실과 수건
샤워실은 무료이고 수건은 하루 1천 원에 빌려 드립니다.`,
  pension: `# 입실과 퇴실
입실은 오후 3시, 퇴실은 오전 11시입니다.

# 바비큐
바비큐는 숯과 그릴 포함 3만 원이며 밤 9시까지 이용할 수 있습니다.

# 환불 규정
이용일 7일 전 취소는 전액 환불, 3일 전까지는 50% 환불, 그 뒤에는 환불되지 않습니다.

# 수영장
수영장은 7월과 8월에만 엽니다. 다만 비가 오는 날은 닫습니다.`,
  // 제목 없는 한 문단 — 물은 문장만, 이어지는 예외 문장은 함께
  vet: `진료 시간은 평일 오전 9시부터 오후 7시까지입니다. 일요일은 휴진입니다. 예방접종은 예약 없이 받을 수 있습니다. 중성화 수술은 상담 후 날짜를 잡습니다. 단, 수술 전날 밤 10시부터는 금식해야 합니다.`,
};

export const CASES = [
  ['salon', '주차 되나요', ['건물 뒤 2대'], ['커트', '영업시간']],
  ['salon', '커트 가격 얼마예요', ['2만 원'], ['주차']],
  ['salon', '화요일에 문 여나요', ['휴무'], ['커트']],
  ['salon', '펌 예약 없이 되나요', ['예약 손님만', '단, 평일 오후 3시'], ['커트']],
  ['salon', '영업시간 몇 시까지예요', ['20시'], ['주차']],
  ['salon', '염색 가격 얼마예요', null],
  ['salon', '카드 결제 되나요', null],
  ['salon', '남자 커트도 하나요', null],
  ['salon', '발레파킹 되나요', null],

  ['cafe', '몇 시에 문 열어요', ['오전 8시']],
  ['cafe', '단체 주문 언제까지 해야 해요', ['하루 전']],
  ['cafe', '와이파이 비밀번호 뭐예요', ['영수증']],
  ['cafe', '강아지 데려가도 되나요', ['소형견']],
  ['cafe', '추석에도 하나요', ['추석']],
  ['cafe', '디카페인 있나요', null],
  ['cafe', '주차 되나요', null],
  ['cafe', '케이크 예약 되나요', null],
  ['cafe', '단체 주문 할인 있나요', null],
  ['cafe', '노트북 써도 되나요', null],

  ['gym', '3개월 요금 얼마예요', ['18만 원']],
  ['gym', '주말 운영 시간 알려주세요', ['오전 9시']],
  ['gym', '개인 지도 가격 알려주세요', ['50만 원']],
  ['gym', '수건 주나요', ['1천 원']],
  ['gym', '가입비 있나요', ['가입비는 없습니다']],
  ['gym', '일일권 얼마예요', null],
  ['gym', '필라테스 수업 있나요', null],
  ['gym', '사우나 있나요', null],
  ['gym', '락커 대여 되나요', null],
  ['gym', '12개월 요금 얼마예요', null],

  ['pension', '체크인 몇 시예요', ['오후 3시']],
  ['pension', '퇴실 시간 알려주세요', ['오전 11시']],
  ['pension', '바비큐 가격 얼마예요', ['3만 원']],
  ['pension', '예약 취소하면 환불 되나요', ['7일 전']],
  ['pension', '수영장 언제 열어요', ['7월', '다만 비가']],
  ['pension', '반려견 동반 되나요', null],
  ['pension', '조식 나오나요', null],
  ['pension', '추가 인원 요금 얼마예요', null],
  ['pension', '수영장 온수 되나요', null],
  ['pension', '픽업 서비스 있나요', null],

  ['vet', '일요일 진료하나요', ['휴진'], ['중성화']],
  ['vet', '예방접종 예약해야 하나요', ['예약 없이'], ['중성화']],
  ['vet', '중성화 수술 어떻게 해요', ['상담 후', '금식'], ['예방접종']],
  ['vet', '진료 시간 알려주세요', ['오후 7시'], ['중성화']],
  ['vet', '고양이 미용 되나요', null],
  ['vet', '야간 응급 진료 되나요', null],
  ['vet', '예방접종 비용 얼마예요', null],
  ['vet', '호텔링 되나요', null],
];

/** 한 문항 채점: ok(맞음) · miss(있는데 못 찾음) · wrong(없는데 답함, 또는 엉뚱한 값) */
export function grade(r, want, not = []) {
  if (want === null) return r.found ? 'wrong' : 'ok';
  if (!r.found) return 'miss';
  if (!want.every((w) => r.answer.includes(w))) return 'wrong';
  if (not.some((w) => r.answer.includes(w))) return 'wrong';
  return 'ok';
}

test('B9: 새 안내문 5개 질문 47개 — 지어낸 값 0건', async () => {
  const m = await load();
  const tally = { ok: 0, miss: 0, wrong: 0 };
  const bad = [];
  for (const [doc, q, want, not] of CASES) {
    const r = m.tryAnswer(DOCS[doc], q);
    const g = grade(r, want, not);
    tally[g] += 1;
    if (g !== 'ok') bad.push(`${g} ${doc}: ${q} => ${r.found ? r.answer.replace(/\n/g, ' / ') : '(못 찾음)'}`);
  }
  console.log(`B9 결과: 맞음 ${tally.ok}, 못 찾음 ${tally.miss}, 틀림 ${tally.wrong} / ${CASES.length}`);
  for (const b of bad) console.log('  ' + b);
  assert.equal(tally.wrong, 0, bad.join('\n'));
  assert.ok(tally.ok >= 42, `맞음 ${tally.ok}`);
});

// 고친 뒤에 처음 적은 질문(고칠 때 보지 않음). 새 안내문 1개(세탁소, 제목 없는 줄 글과 목록)를 더했다. 사람 검수 전.
export const DOCS2 = {
  laundry: `운영 시간은 평일 오전 8시부터 오후 9시까지입니다.
와이셔츠 한 벌 2천 원, 정장 한 벌 1만 2천 원입니다.
이불 세탁은 3일 걸립니다. 다만 극세사 이불은 받지 않습니다.
수거 배달은 아파트 단지 안에서만 무료입니다.`,
};
export const CASES2 = [
  ['laundry', '와이셔츠 가격 얼마예요', ['2천 원'], ['이불']],
  ['laundry', '이불 세탁 며칠 걸려요', ['3일', '극세사'], ['와이셔츠']],
  ['laundry', '배달 해 주나요', ['아파트 단지'], ['정장']],
  ['laundry', '운영 시간 알려주세요', ['오후 9시'], ['이불']],
  ['laundry', '가죽 세탁 되나요', null],
  ['laundry', '주말에도 하나요', null],
  ['laundry', '운동화 세탁 가격 얼마예요', null],
  ['laundry', '얼룩 제거 되나요', null],
  ['salon', '커트 몇 시까지 돼요', ['20시']],
  ['salon', '파마 가격 얼마예요', null],
  ['salon', '두피 관리 있나요', null],
  ['cafe', '와이파이 있어요', ['와이파이']],
  ['cafe', '설날에 쉬나요', ['설날']],
  ['cafe', '음료 포장 되나요', null],
  ['cafe', '단체 주문 몇 잔부터예요', ['20잔']],
  ['gym', '6개월 얼마예요', ['30만 원']],
  ['gym', '샤워실 있어요', ['샤워실']],
  ['gym', '첫 상담 무료인가요', ['무료']],
  ['gym', '그룹 수업 시간표 알려주세요', null],
  ['gym', '1년 회원권 가격', null],
  ['pension', '바비큐 몇 시까지 돼요', ['밤 9시']],
  ['pension', '3일 전에 취소하면 환불 되나요', ['50%']],
  ['pension', '수영장 겨울에도 해요', null],
  ['pension', '와이파이 되나요', null],
  ['vet', '중성화 수술 전에 밥 먹어도 되나요', ['금식']],
  ['vet', '토요일 진료 시간 알려주세요', null],
  ['vet', '입원 되나요', null],
  ['vet', '스케일링 비용 얼마예요', null],
];

test('B9: 고친 뒤 처음 쓴 질문 28개 — 지어낸 값 0건', async () => {
  const m = await load();
  const docs = { ...DOCS, ...DOCS2 };
  const tally = { ok: 0, miss: 0, wrong: 0 };
  const bad = [];
  for (const [doc, q, want, not] of CASES2) {
    const r = m.tryAnswer(docs[doc], q);
    const g = grade(r, want, not);
    tally[g] += 1;
    if (g !== 'ok') bad.push(`${g} ${doc}: ${q} => ${r.found ? r.answer.replace(/\n/g, ' / ') : '(못 찾음)'}`);
  }
  console.log(`B9 새 질문: 맞음 ${tally.ok}, 못 찾음 ${tally.miss}, 틀림 ${tally.wrong} / ${CASES2.length}`);
  for (const b of bad) console.log('  ' + b);
  assert.equal(tally.wrong, 0, bad.join('\n'));
});

test('B9: 12-28 재현한 것 — 겹친 낱말 하나로 다른 값을 답하지 않고, 같은 뜻 말로 찾는다', async () => {
  const m = await load();
  const [clinic, , shop] = m.TRY_SAMPLES;
  assert.equal(m.tryAnswer(clinic.text, '임플란트 비용 얼마인가요').found, false);
  const t = m.tryAnswer(shop.text, '택배 언제 와요');
  assert.ok(t.found && t.answer.includes('2일에서 3일'), JSON.stringify(t));
  const b = m.tryAnswer(shop.text, '반품 되나요');
  assert.ok(b.found && b.answer.includes('7일'), JSON.stringify(b));
  const p = m.tryAnswer('영업시간 10시부터 20시\n커트 2만 원\n주차 건물 뒤 2대', '주차 되나요');
  assert.ok(p.found && p.answer === '주차 건물 뒤 2대', JSON.stringify(p));
});

test('B9: 빈 값과 낱말 없는 질문, 아주 긴 안내문', async () => {
  const m = await load();
  assert.equal(m.tryAnswer(DOCS.gym, '?').found, false);
  assert.equal(m.tryAnswer(DOCS.gym, '   ').found, false);
  assert.equal(m.tryAnswer(DOCS.gym, '알려주세요').found, false);
  assert.equal(m.tryAnswer('', '수건 주나요').found, false);
  const long = Array.from({ length: 200 }, (_, i) => `상품${i} 가격 ${i}천 원`).join('\n') + '\n주차 건물 뒤 2대';
  const r = m.tryAnswer(long, '주차 되나요');
  assert.ok(r.found && r.answer.includes('건물 뒤') && !r.answer.includes('상품'), JSON.stringify(r).slice(0, 200));
});

test('B9 다시 봄: 「우리카드」를 뜻 없는 말로 버리지 않고, 「사원증」, 「일원동」을 금액으로 읽지 않는다', async () => {
  // 결과를 보기 전에 정답을 적음(작업자가 붙인 정답이며 사람 검수 전)
  const m = await load();
  const card = '삼성카드, 현대카드는 3개월 무이자 할부가 됩니다.\n주차는 2시간 무료입니다.';
  const staff = '사원증을 보여 주시면 할인해 드립니다.\n주차는 건물 뒤에 있습니다.';
  const branch = '일원동 지점은 주차가 됩니다.\n구원 약국 옆 건물입니다.';
  const price = '커트 2만 원\n염색 5만 원부터\n두피 관리 삼만오천 원';
  const no = [[card, '우리카드 할부 되나요'], [staff, '가격 얼마예요'], [branch, '가격 얼마예요'], [branch, '요금 얼마예요']];
  for (const [doc, q] of no) assert.equal(m.tryAnswer(doc, q).found, false, q);
  const yes = [
    [card, '삼성카드 할부 되나요', '무이자'],
    [card, '보통 주차 몇 시간 무료예요', '2시간'],
    [card, '우리 주차 되나요', '2시간'],
    [staff, '할인 되나요', '사원증'],
    [price, '염색 가격', '5만 원'],
    [price, '두피 관리 가격', '삼만오천 원'],
  ];
  for (const [doc, q, want] of yes) {
    const r = m.tryAnswer(doc, q);
    assert.ok(r.found && r.answer.includes(want), `${q} => ${JSON.stringify(r)}`);
  }
});

test('B9 뒤: 체험에서 못 찾으면 다음에 할 일을 보인다(내 안내문은 낱말·내용 더하기, 예시는 예시 질문)', async () => {
  const { readFileSync } = await import('node:fs');
  const s = readFileSync('src/components/TryIt.tsx', 'utf8');
  assert.match(s, /const NOT_FOUND = '[^']*예시 질문을 눌러 보세요/);
  assert.match(s, /const NOT_FOUND_OWN = '[^']*안내문에 그 내용을 적거나[^']*다시 물어보세요/);
  assert.match(s, /own \? NOT_FOUND_OWN : NOT_FOUND/);
});

test('B9: 체험 답은 등록 자료의 검색(knowledge.ts)을 바꾸지 않는다 — tryAnswer 안에서만 고침', async () => {
  const { readFileSync } = await import('node:fs');
  const s = readFileSync('src/lib/tryAnswer.ts', 'utf8');
  assert.doesNotMatch(s, /SYNONYM_GROUPS\.push|SYNONYM_GROUPS\[/);
});
