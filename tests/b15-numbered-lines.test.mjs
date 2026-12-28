// B15 — 번호 붙은 가격표·영업시간 줄이 문서 등록 때 제목으로 읽혀 본문에서 사라지던 것.
// 12-28 재현: 「가격 안내 / 1. 커트 20,000원 / 2. 염색 50,000원 / 3. 펌 80,000원 / 주차는 건물 뒤 2대」를 올리면
// 커트·염색 값이 없고 빠진 조각 0건이라 성공으로 보이며, 주차의 출처가 「3. 펌 80,000원」이 됐다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const DEPS = ['knowledge', 'normalize', 'prose', 'limits', 'order', 'text', 'num', 'csv'];
const load = () => importLib('ingest', DEPS);
const OPTS = { title: '미용실 안내', category: '문서' };
const allText = (r) => r.candidates.map((c) => c.answer).join('\n');

test('B15: 번호 붙은 가격표 — 모든 값이 남고 주차 출처에 「펌」이 없다', async () => {
  const m = await load();
  const doc = '가격 안내\n1. 커트 20,000원\n2. 염색 50,000원\n3. 펌 80,000원\n주차는 건물 뒤 2대';
  const r = m.ingestDocument(doc, OPTS);
  const text = allText(r);
  for (const v of ['커트 20,000원', '염색 50,000원', '펌 80,000원', '주차는 건물 뒤 2대']) assert.ok(text.includes(v), `${v} 가 사라졌다:\n${text}`);
  assert.equal(r.dropped.length, 0);
  const parking = r.candidates.find((c) => c.answer.includes('주차'));
  assert.ok(parking);
  assert.equal(parking.source.includes('펌'), false, parking.source);
  // 번호 목록은 줄바꿈을 지킨다
  assert.match(parking.answer, /1\. 커트 20,000원\n2\. 염색 50,000원/);
});

test('B15: 번호 붙은 영업시간, 점 없는 번호 줄, 금액·시각이 든 한 줄', async () => {
  const m = await load();
  const t1 = allText(m.ingestDocument('1. 평일 10:00~20:00\n2. 주말 11:00~18:00', OPTS));
  assert.ok(t1.includes('평일 10:00~20:00') && t1.includes('주말 11:00~18:00'), t1);
  const t2 = allText(m.ingestDocument('10 커트 20,000원\n주차는 건물 뒤 2대입니다.', OPTS));
  assert.ok(t2.includes('커트 20,000원'), t2);
  // 한 줄뿐이고 뒤에 본문이 있어도 금액이 들면 본문
  const t3 = allText(m.ingestDocument('1. 커트 20,000원\n예약은 전화로 받습니다.', OPTS));
  assert.ok(t3.includes('커트 20,000원'), t3);
  // 뒤에 본문 없이 끝나는 번호 줄
  const t4 = allText(m.ingestDocument('주차는 건물 뒤 2대입니다.\n\n3. 예약 필수', OPTS));
  assert.ok(t4.includes('예약 필수'), t4);
});

test('B15: 진짜 제목(제1조 (목적), 1.2 설치 방법, 5. 기타)과 번호 계층은 그대로 제목', async () => {
  const m = await load();
  const doc = [
    '제1조 (목적)', '이 약관은 서비스 이용 조건을 정합니다.', '',
    '1.2 설치 방법', '설치 파일을 내려받아 실행합니다.', '',
    '5. 기타', '문의는 고객센터로 해 주세요.',
  ].join('\n');
  const chunks = m.chunkDocument(doc);
  const heads = chunks.map((c) => c.heading);
  for (const h of ['제1조 (목적)', '1.2 설치 방법', '5. 기타']) assert.ok(heads.includes(h), `${h} 가 제목이 아니다: ${JSON.stringify(heads)}`);
  for (const c of chunks) assert.equal(/제1조|1\.2 설치|5\. 기타/.test(c.text), false, c.text);

  const tree = m.chunkDocument('1. 개요\n1.1 배경\n배경 설명 본문입니다.');
  assert.equal(tree.length, 1);
  assert.equal(tree[0].heading, '1.1 배경');
  assert.equal(tree[0].text.includes('개요'), false);
});

test('B15: 본문 없는 # 제목도 조용히 빠지지 않는다', async () => {
  const m = await load();
  const r = m.ingestDocument('# 영업 안내\n평일 10시부터 영업합니다.\n\n# 주차 건물 뒤 2대', OPTS);
  const kept = allText(r).includes('주차 건물 뒤 2대') || r.dropped.some((d) => d.heading.includes('주차'));
  assert.ok(kept, JSON.stringify(r));
  // 아래에 소제목이 있는 큰 제목은 본문으로 만들지 않는다
  const tree = m.chunkDocument('# 요금 안내\n## 기본 요금\n월 3만 원입니다.');
  assert.equal(tree.length, 1);
  assert.equal(tree[0].text, '월 3만 원입니다.');
});
