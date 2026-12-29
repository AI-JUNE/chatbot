// B15·B16 다시 봄(12-29) — 처음 보는 눈으로 읽고 결과 보기 전에 기대값을 적은 경계(작업자가 붙인 정답, 사람 검수 전).
// 드러난 것: ① 「1.2 시스템 요구사항」, 「3.1 원인 분석」, 「2 시설 안내」의 「2 시」, 「1 원」을 시각·금액으로 읽어 제목이 본문이 됨
// ② 답이 긴 질문·답변 행은 「한 항목 길이」로 갈려 앞 토막이 「질문: … 답변: …」 그대로 손님에게 나가고 같은 행이 자료 두 건
// ③ 매장 표의 「문의: 02-…」 열을 질문 열로 읽어 전화번호가 대표 질문이 됨
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const DEPS = ['knowledge', 'normalize', 'prose', 'limits', 'order', 'text', 'num', 'csv'];
const load = () => importLib('ingest', DEPS);
const OPTS = { title: '안내', category: '문서' };
const allText = (r) => r.candidates.map((c) => c.answer).join('\n');

test('B15 다시 봄: 「시·원」으로 시작하는 낱말이 든 번호 제목은 제목, 값 줄은 본문', async () => {
  const m = await load();
  for (const [doc, head] of [
    ['1.2 시스템 요구사항\n윈도우 10 이상에서 동작합니다.', '1.2 시스템 요구사항'],
    ['3.1 원인 분석\n접속 지연의 원인은 네트워크입니다.', '3.1 원인 분석'],
    ['2 시설 안내\n샤워실과 탈의실이 있습니다.', '2 시설 안내'],
    ['4. 원격 지원\n원격으로 도와드립니다.', '4. 원격 지원'],
  ]) {
    const c = m.chunkDocument(doc);
    assert.equal(c.length, 1, JSON.stringify(c));
    assert.equal(c[0].heading, head, JSON.stringify(c));
  }
  for (const [doc, v] of [
    ['1. 커트 2만 원\n예약은 전화로 받습니다.', '커트 2만 원'],
    ['1. 오전 9시 오픈\n예약은 전화로 받습니다.', '오전 9시 오픈'],
    ['2. 할인 10%\n예약은 전화로 받습니다.', '할인 10%'],
    ['1. 커트 20,000 원\n예약은 전화로 받습니다.', '커트 20,000 원'],
    ['1. 커트 20,000원\n예약은 전화로 받습니다.', '커트 20,000원'],
  ]) {
    assert.ok(allText(m.ingestDocument(doc, OPTS)).includes(v), v);
  }
  // 빈 글, 번호 줄 하나뿐, 큰 값(번호 줄 3,000개)
  assert.equal(m.chunkDocument('').length, 0);
  assert.ok(allText(m.ingestDocument('1. 예약 필수', OPTS)).includes('예약 필수'));
  const big = Array.from({ length: 3000 }, (_, i) => `${i + 1}. 상품${i + 1} ${1000 + i}원`).join('\n');
  const t0 = Date.now();
  const all = allText(m.ingestDocument(big, OPTS));
  assert.ok(Date.now() - t0 < 5000);
  assert.ok(all.includes('상품1 1000원') && all.includes('상품2999 3998원'));
});

test('B16 다시 봄: 답이 긴 질문·답변 행도 한 건이고 「질문:」이 손님에게 나가지 않는다', async () => {
  const m = await load();
  const long = '네, 가능합니다. '.repeat(60).trim();
  const r = m.ingestDocument(`질문: 주차 되나요\n답변: ${long}\n\n질문: 카드 결제 되나요\n답변: 모든 카드 됩니다.`, OPTS);
  assert.equal(r.candidates.length, 2, JSON.stringify(r.candidates.map((c) => c.question)));
  for (const c of r.candidates) assert.equal(/^질문:/m.test(c.answer), false, c.answer.slice(0, 60));
  const parking = r.candidates.find((c) => c.question === '주차 되나요');
  assert.ok(parking);
  assert.equal(parking.answer, long);
  // 일반 글은 지금처럼 「한 항목 길이」를 넘지 않는다
  const prose = m.chunkDocument(`${'안내 문장입니다. '.repeat(120)}`, { maxChars: 300 });
  for (const c of prose) assert.ok(c.text.length <= 300, String(c.text.length));
});

test('B16 다시 봄: 「문의」 열이 전화번호면 대표 질문으로 쓰지 않고, 답변 열 없는 표는 행 전체가 답', async () => {
  const m = await load();
  const r = m.ingestDocument('매장: 강남점\n문의: 02-123-4567\n\n매장: 홍대점\n문의: 02-765-4321', OPTS);
  for (const c of r.candidates) assert.equal(/^0\d/.test(c.question), false, c.question);
  assert.ok(allText(r).includes('02-123-4567'));
  // 「문의」 열이 진짜 질문이고 답변 열이 있으면 그대로 질문 열
  const qa = m.ingestDocument('문의: 주차 되나요\n답변: 건물 뒤 2대\n\n문의: 카드 되나요\n답변: 모든 카드', OPTS);
  assert.deepEqual(qa.candidates.map((c) => c.question), ['주차 되나요', '카드 되나요']);
  const noAns = m.ingestDocument('질문: 주차 되나요\n비고: 건물 뒤 2대\n\n질문: 카드 되나요\n비고: 모든 카드', OPTS);
  assert.ok(allText(noAns).includes('건물 뒤 2대'));
});
