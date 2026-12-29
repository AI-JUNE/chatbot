// 다음 건 찾기: 처음 온 손님이 흔히 붙이는 FAQ 꼴(기대값은 돌리기 전에 적음, 사람 검수 전)
import { importLib } from '../tests/_compile.mjs';

const DEPS = ['ingest', 'knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv'];
const { tryAnswer } = await importLib('tryAnswer', DEPS);
const t = (name, doc, q, want) => {
  const r = tryAnswer(doc, q);
  const got = r.found ? r.answer : null;
  const ok = want === null ? got === null : got !== null && got.includes(want) && !/\?/.test(got);
  console.log(`${ok ? '맞음' : '틀림'} ${name} 「${q}」 → ${JSON.stringify(got)}`);
};
// 물음표로 끝나는 질문 줄 다음에 답 줄(표시 없음) — 기대: 답 줄만
const QMARK = '주차 되나요?\n건물 지하에 2시간 무료입니다.\n포장 되나요?\n모든 메뉴 포장됩니다.\n예약 받나요?\n10명 이상만 받습니다.';
t('물음표 줄', QMARK, '주차 되나요', '지하');
t('물음표 줄', QMARK, '포장 되나요', '모든 메뉴');
t('물음표 줄', QMARK, '예약 되나요', '10명');
t('물음표 줄', QMARK, '와이파이 있나요', null);
// 번호 붙은 질문 — 기대: 답 줄만
const NUM = '1. 주차 되나요?\n건물 지하에 2시간 무료입니다.\n2. 포장 되나요?\n모든 메뉴 포장됩니다.';
t('번호 질문', NUM, '주차 되나요', '지하');
t('번호 질문', NUM, '포장 되나요', '모든 메뉴');
// 화살표 답 — 기대: 답 글
const ARROW = 'Q. 주차 되나요?\n→ 건물 지하에 2시간 무료입니다.\nQ. 포장 되나요?\n→ 모든 메뉴 포장됩니다.';
t('화살표', ARROW, '주차 되나요', '지하');
// 한 줄 「질문? 답」 — 기대: 답 글 포함
const ONE = '주차 되나요? 건물 지하에 2시간 무료입니다.\n포장 되나요? 모든 메뉴 포장됩니다.';
t('한 줄', ONE, '주차 되나요', '지하');
t('한 줄', ONE, '포장 되나요', '모든 메뉴');
// 고칠 때 보지 않은 것(돌리기 전에 적음)
const MIX = '영업시간 10시~20시\n주차 되나요?\n건물 뒤 2대 가능합니다.\n카드 되나요?\n모든 카드 됩니다.';
t('섞임', MIX, '몇 시에 열어요', '10시');
t('섞임', MIX, '주차 되나요', '건물 뒤');
t('섞임', MIX, '카드 결제 되나요', '모든 카드');
t('섞임', MIX, '배달 되나요', null);
const MULTI = '예약 취소 되나요?\n하루 전까지 됩니다.\n당일 취소는 예약금이 환불되지 않습니다.\n주차 되나요?\n2대 됩니다.';
t('여러 줄 답', MULTI, '예약 취소 되나요', '당일 취소');
t('여러 줄 답', MULTI, '주차 되나요', '2대');
const NOANS = '주차 되나요?\n포장 되나요?\n모든 메뉴 포장됩니다.';
t('답 없는 질문', NOANS, '주차 되나요', null);
t('답 없는 질문', NOANS, '포장 되나요', '모든 메뉴');
const FULLW = '반려동물 동반 가능한가요？\n소형견만 됩니다.\n와이파이 되나요？\n비밀번호는 영수증에 있습니다.';
t('전각 물음표', FULLW, '강아지 데려가도 되나요', '소형견');
t('전각 물음표', FULLW, '와이파이 되나요', '영수증');
