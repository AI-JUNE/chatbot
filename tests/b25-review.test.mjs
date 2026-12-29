// B25 다시 봄 — 체험 경계 8개를 결과 보기 전에 적어 잼(작업자가 붙인 정답이며 사람 검수 전). 고치기 전 7/8.
// 틀린 것: 「캠핑장비 빌려주나요」의 「장비」를 비용으로 읽어 「캠핑장 이용료 2만 원」으로 답함.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const lib = () => importLib('tryAnswer', []);
const one = (t, doc, q) => { const r = t.tryAnswer(doc, q); return r.found ? r.answer : null; };

test('B25 다시 봄: 「비·료」로 끝나도 값이 아닌 말(장비, 설비)은 남의 값으로 답하지 않는다', async () => {
  const t = await lib();
  assert.equal(one(t, '캠핑장 이용료 2만 원\n바비큐 그릴 대여 가능', '캠핑장비 빌려주나요'), null);
  assert.equal(one(t, '헬스 1개월 7만 원\n운동복 대여 무료', '운동장비 빌려주나요'), null);
  assert.doesNotMatch(one(t, '주방 설비 점검은 매달 합니다\n주방 이용 무료', '주방설비 있나요') ?? '', /무료/);
});

test('B25 다시 봄: 값이 같은 줄에 있으면 답하고, 없으면 옆 줄의 값으로 답하지 않는다', async () => {
  const t = await lib();
  assert.match(one(t, '주차: 건물 뒤 2대(1시간 무료)\n영업 10시~20시', '주차비 얼마예요') ?? '', /무료/);
  assert.match(one(t, '택배는 다음 날 출발합니다\n택배비 3,000원(5만 원 이상 무료)', '택배비 따로 있어요') ?? '', /3,000원/);
  assert.equal(one(t, '포장 가능합니다\n배달은 3,000원', '포장비 있나요'), null);
  assert.equal(one(t, '주차는 건물 지하 2층입니다\n커트 20,000원', '주차료 내야 하나요'), null);
  const pool = one(t, '수영장 이용 무료\n바비큐 이용료 2만 원', '수영장 이용료 얼마예요') ?? '';
  assert.match(pool, /수영장 이용 무료/);
  assert.doesNotMatch(pool, /2만/);
});
