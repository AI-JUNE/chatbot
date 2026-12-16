// 카카오톡 채널 상담 버튼 (채널톡 벤치마킹 3순위): 주소 없으면 버튼 없음, 카카오 주소만 허용, 못 찾았을 때와 상담원 연결에만 표시.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importLib } from './_compile.mjs';

const URL1 = 'https://pf.kakao.com/_abcdef/chat';

test('카카오 버튼: 주소가 없거나 무효면 버튼이 없다', async () => {
  const k = await importLib('kakaoChannel');
  assert.equal(k.resolveKakaoChannel(null, {}), null);
  assert.equal(k.resolveKakaoChannel('eum', { KAKAO_CHANNEL_URL: '' }), null);
  assert.equal(k.resolveKakaoChannel(null, { KAKAO_CHANNEL_URL: 'http://pf.kakao.com/_a' }), null); // https 만
  assert.equal(k.resolveKakaoChannel(null, { KAKAO_CHANNEL_URL: 'https://evil.example.com/kakao.com' }), null);
  assert.equal(k.resolveKakaoChannel(null, { KAKAO_CHANNEL_URL: 'https://notkakao.com/x' }), null);
  assert.equal(k.resolveKakaoChannel(null, { KAKAO_CHANNEL_URL: 'javascript:alert(1)' }), null);
});

test('카카오 버튼: 유효한 주소면 이름과 주소를 돌려주고, 고객사별 주소가 앞선다', async () => {
  const k = await importLib('kakaoChannel');
  const b = k.resolveKakaoChannel(null, { KAKAO_CHANNEL_URL: URL1 });
  assert.equal(b.label, '카카오톡으로 상담하기');
  assert.equal(b.url, URL1);
  const env = { KAKAO_CHANNEL_URL: URL1, KAKAO_CHANNEL_URL_EUM: 'https://pf.kakao.com/_eum' };
  assert.equal(k.resolveKakaoChannel('eum', env).url, 'https://pf.kakao.com/_eum');
  assert.equal(k.resolveKakaoChannel('other', env).url, URL1);
  // 고객사 값이 무효면 공통 값으로 돌아간다.
  assert.equal(k.resolveKakaoChannel('eum', { ...env, KAKAO_CHANNEL_URL_EUM: 'https://x.example.com' }).url, URL1);
});

test('카카오 버튼: 답을 못 찾았거나 상담원 연결을 안내하는 턴에만 붙인다', async () => {
  const k = await importLib('kakaoChannel');
  assert.equal(k.shouldOfferKakao({ source: 'fallback' }), true);
  assert.equal(k.shouldOfferKakao({ source: 'kb', escalate: true }), true);
  assert.equal(k.shouldOfferKakao({ source: 'rule', ticketId: 'ESC-0001' }), true);
  assert.equal(k.shouldOfferKakao({ source: 'kb' }), false);
  assert.equal(k.shouldOfferKakao({ source: 'rule' }), false);
  assert.equal(k.shouldOfferKakao({ source: 'empty', escalate: true }), false);
});

test('카카오 버튼: 엔진과 위젯이 연결돼 있고 새 창 고지를 갖춘다', () => {
  const chat = readFileSync(new URL('../src/lib/chat.ts', import.meta.url), 'utf8');
  assert.match(chat, /shouldOfferKakao\(escalated\)/);
  assert.match(chat, /kakao\?: \{ label: string; url: string \}/);
  const w = readFileSync(new URL('../src/components/ChatWidget.tsx', import.meta.url), 'utf8');
  assert.match(w, /data-testid="kakao-channel-button"/);
  assert.match(w, /m\.kakao\.label\} — 새 창에서 열립니다/);
  assert.match(w, /kakao: isCTA\(data\.kakao\)/);
});
