// 다음 건 찾기 2: 괄호·기호 제목 안내문(기대값은 돌리기 전에 적음, 사람 검수 전)
import { importLib } from '../tests/_compile.mjs';

const { tryAnswer } = await importLib('tryAnswer', ['ingest', 'knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv']);
const t = (name, doc, q, want) => {
  const r = tryAnswer(doc, q);
  const got = r.found ? r.answer : null;
  const ok = want === null ? got === null : got !== null && got.includes(want);
  console.log(`${ok ? '맞음' : '틀림'} ${name} 「${q}」 → ${JSON.stringify(got)}`);
};
const BR = '[영업시간]\n평일 10시~20시\n[주차 안내]\n건물 뒤 2대 무료\n[가격]\n커트 2만 원\n염색 5만 원';
t('대괄호', BR, '주차 되나요', '건물 뒤');
t('대괄호', BR, '몇 시에 열어요', '10시');
t('대괄호', BR, '염색 얼마예요', '5만');
t('대괄호', BR, '커트 가격', '2만');
t('대괄호', BR, '배달 되나요', null);
const SQ = '■ 영업시간\n평일 10시~20시\n■ 주차\n건물 뒤 2대 무료\n■ 휴무\n매주 월요일';
t('네모', SQ, '주차 되나요', '건물 뒤');
t('네모', SQ, '언제 쉬어요', '월요일');
const ARROWH = '▶ 오시는 길\n강남역 3번 출구 5분\n▶ 주차\n건물 뒤 2대';
t('세모', ARROWH, '오시는 길 알려주세요', '강남역');
t('세모', ARROWH, '주차 되나요', '2대');
const COLON = '영업시간: 평일 10시~20시\n주차: 건물 뒤 2대\n휴무: 매주 월요일\n전화: 02-123-4567';
t('쌍점', COLON, '주차 되나요', '건물 뒤');
t('쌍점', COLON, '전화번호 알려주세요', '02-123');
t('쌍점', COLON, '언제 쉬어요', '월요일');
t('쌍점', COLON, '몇 시에 열어요', '10시');
// 고칠 때 보지 않은 것(돌리기 전에 적음)
const LIST = '● 주차 가능\n● 포장 가능\n● 반려견 동반 가능';
t('목록', LIST, '포장 되나요', '포장 가능');
t('목록', LIST, '배달 되나요', null);
const PRICE = '● 커트 2만 원\n● 염색 5만 원';
t('값 목록', PRICE, '염색 얼마예요', '5만');
const MULTI = '[주차 안내]\n건물 뒤 2대 무료\n주말은 1시간 2천 원\n[예약]\n전화로만 받습니다';
t('여러 줄 제목', MULTI, '주차 되나요', '주말');
t('여러 줄 제목', MULTI, '주말 주차비 얼마예요', '2천');
t('여러 줄 제목', MULTI, '예약 어떻게 해요', '전화로만');
t('여러 줄 제목', MULTI, '와이파이 있나요', null);
const ANGLE = '<오시는 길>\n강남역 3번 출구에서 5분\n<연락처>\n010-1234-5678';
t('꺾쇠', ANGLE, '오시는 길', '강남역');
t('꺾쇠', ANGLE, '전화번호 알려주세요', '010');
const SENT = '■ 모든 메뉴는 포장됩니다.\n주차는 건물 뒤 2대';
t('문장 기호 줄', SENT, '포장 되나요', '포장됩니다');
t('문장 기호 줄', SENT, '주차 되나요', '건물 뒤');
