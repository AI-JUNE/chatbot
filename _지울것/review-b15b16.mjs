// B15·B16 다시 봄 — 결과 보기 전에 기대값을 적었다(작업자가 붙인 정답, 사람 검수 전).
import { importLib } from '../tests/_compile.mjs';
const m = await importLib('ingest', ['knowledge', 'normalize', 'prose', 'limits', 'order', 'text', 'num', 'csv']);
const OPTS = { title: '안내', category: '문서' };
let bad = 0;
const check = (name, ok, info) => { if (!ok) bad += 1; console.log(`${ok ? 'OK ' : 'BAD'} ${name}${ok ? '' : `\n    ${info}`}`); };

// B15 — 진짜 제목이어야 하는 것(값처럼 보이는 낱말: 시스템, 원인, 시설)
for (const [doc, head] of [
  ['1.2 시스템 요구사항\n윈도우 10 이상에서 동작합니다.', '1.2 시스템 요구사항'],
  ['3.1 원인 분석\n접속 지연의 원인은 네트워크입니다.', '3.1 원인 분석'],
  ['2 시설 안내\n샤워실과 탈의실이 있습니다.', '2 시설 안내'],
  ['4. 원격 지원\n원격으로 도와드립니다.', '4. 원격 지원'],
]) {
  const c = m.chunkDocument(doc);
  check(`제목 유지: ${head}`, c.length === 1 && c[0].heading === head, JSON.stringify(c));
}
// B15 — 본문이어야 하는 값 줄
for (const [doc, v] of [
  ['1. 커트 2만 원\n예약은 전화로 받습니다.', '커트 2만 원'],
  ['1. 오전 9시 오픈\n예약은 전화로 받습니다.', '오전 9시 오픈'],
  ['2. 할인 10%\n예약은 전화로 받습니다.', '할인 10%'],
  ['1. 커트 20,000 원\n예약은 전화로 받습니다.', '커트 20,000 원'],
]) {
  const t = m.ingestDocument(doc, OPTS).candidates.map((c) => c.answer).join('\n');
  check(`값 유지: ${v}`, t.includes(v), t);
}
// B15 — 빈 글, 번호 줄 하나뿐
check('빈 글', m.chunkDocument('').length === 0, JSON.stringify(m.chunkDocument('')));
check('번호 줄 하나뿐', m.ingestDocument('1. 예약 필수', OPTS).candidates.some((c) => c.answer.includes('예약 필수')), JSON.stringify(m.ingestDocument('1. 예약 필수', OPTS)));
// 큰 값: 번호 줄 3,000개
{
  const doc = Array.from({ length: 3000 }, (_, i) => `${i + 1}. 상품${i + 1} ${1000 + i}원`).join('\n');
  const t0 = Date.now();
  const r = m.ingestDocument(doc, OPTS);
  const ms = Date.now() - t0;
  const all = r.candidates.map((c) => c.answer).join('\n');
  check(`번호 줄 3000개 ${ms}ms`, ms < 2000 && all.includes('상품1 1000원') && all.includes('상품2999 3998원'), `${ms}ms ${r.candidates.length}`);
}

// B16 — 긴 답변 행: 답이 두 번 등록되거나 「질문:」이 손님에게 나가면 안 됨
{
  const long = '네, 가능합니다. '.repeat(60).trim();
  const doc = `질문: 주차 되나요\n답변: ${long}\n\n질문: 카드 결제 되나요\n답변: 모든 카드 됩니다.`;
  const r = m.ingestDocument(doc, OPTS);
  const parking = r.candidates.filter((c) => c.answer.includes('네, 가능합니다'));
  check('긴 답변 행: 「질문:」 노출 없음', r.candidates.every((c) => !/^질문:/m.test(c.answer)), JSON.stringify(r.candidates.map((c) => [c.question, c.answer.slice(0, 40)])));
  check('긴 답변 행: 대표 질문이 「주차 되나요」', parking.every((c) => c.question === '주차 되나요'), JSON.stringify(parking.map((c) => c.question)));
}
// B16 — 「문의」 열이 전화번호인 매장 표: 대표 질문이 번호가 되면 안 됨
{
  const doc = '매장: 강남점\n문의: 02-123-4567\n\n매장: 홍대점\n문의: 02-765-4321';
  const r = m.ingestDocument(doc, OPTS);
  check('문의 열이 번호면 대표 질문으로 안 씀', r.candidates.every((c) => !/^0\d/.test(c.question)), JSON.stringify(r.candidates.map((c) => c.question)));
  check('문의 열이 번호인 행의 답에 번호 있음', r.candidates.some((c) => c.answer.includes('02-123-4567')), JSON.stringify(r.candidates.map((c) => c.answer)));
}
// B16 — 질문 열만 있고 답변 열이 없는 표
{
  const doc = '질문: 주차 되나요\n비고: 건물 뒤 2대\n\n질문: 카드 되나요\n비고: 모든 카드';
  const r = m.ingestDocument(doc, OPTS);
  check('답변 열 없는 표는 행 전체가 답', r.candidates.some((c) => c.answer.includes('건물 뒤 2대')), JSON.stringify(r.candidates));
}
console.log(`틀림 ${bad}`);
