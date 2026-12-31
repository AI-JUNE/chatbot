/**
 * 채널별 현황(PolyFlow 챗봇 1) 정적 불변식 — 콜봇 통계와 같은 열 구조, 합계 행, 칸 안 막대.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (p) => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), 'utf8');

test('convStats 가 채널별 표 자료를 준다', () => {
  const src = read('src/lib/convlog.ts');
  assert.match(src, /export interface ChannelBucket/);
  assert.match(src, /channelRows:/);
  assert.match(src, /answered/);
});

test('콘솔 채널별 현황 표: 열 이름, 합계 행, 측정 전 표기', () => {
  const src = read('src/app/admin/page.tsx');
  for (const h of ['채널별 현황', '응답률', '상담 전환율', '합계']) {
    assert.ok(src.includes(h), `${h} 없음`);
  }
  assert.match(src, /<tfoot>/);
  assert.match(src, /channelRows\?: /);
});

test('채널별 현황 문구에 금지 기호가 없다', () => {
  const src = read('src/app/admin/page.tsx');
  const i = src.indexOf('채널별 현황 (PolyFlow 챗봇 1)');
  assert.ok(src.indexOf('채널별 현황 끝', i) > i, '끝 표시');
  const block = src.slice(i, src.indexOf('채널별 현황 끝', i));
  assert.ok(!/[·—]|→|!/.test(block.replace(/!==|!=|!\w|\(!|\{!/g, '')), '꾸밈 기호');
});
