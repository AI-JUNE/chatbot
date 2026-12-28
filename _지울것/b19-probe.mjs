// B19 재현 — 기대값은 결과 보기 전에 적었다(작업자가 붙인 정답, 사람 검수 전).
import { lib } from '../tests/b3-grade.mjs';

process.env.STORAGE_DRIVER = 'memory';
const DOC = [
  '# 결제 안내', '카드 결제는 모든 카드가 됩니다. 현금 결제도 됩니다. 3개월 무이자 할부가 됩니다.', '',
  '# 영업 시간', '평일 11시부터 21시까지 엽니다. 일요일은 쉽니다.', '',
  '# 주차', '건물 뒤 주차장 2대를 쓸 수 있습니다.',
].join('\n');
const ingest = await lib('ingest');
const store = await lib('adminStore');
const chat = await lib('chat');
const kbCount0 = store.listKB().length;
const show = (q) => { const r = chat.previewReply(q); return `${r.source}/${r.escalate ? 'esc' : '-'} ${String(r.reply).slice(0, 60).replace(/\n/g, ' ')}`; };

console.log('-- 문서 없을 때(기본 자료만)');
for (const q of ['카드 되나요', '결제 청구 카드', '요금이 얼마인가요']) console.log(q, '=>', show(q));

store.bulkUpsertKB(ingest.ingestDocument(DOC, { title: '우리 가게 안내', category: '문서', maxChars: 500 }).candidates.map(({ chunkIndex, ...e }) => e));
console.log('기본 자료', kbCount0, '건, 문서 넣은 뒤', store.listKB().length, '건');
console.log('-- 문서 넣은 뒤 (기대: 앞 셋은 문서 결제 대목, 요금은 지금과 같게)');
for (const q of ['카드 되나요', '결제 청구 카드', '할부 되나요', '요금이 얼마인가요', '주차 되나요']) console.log(q, '=>', show(q));
