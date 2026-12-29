import { importLib } from '../tests/_compile.mjs';
const ingest = await importLib('ingest', ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'adminStore', 'tenantKB', 'pii', 'text', 'prose', 'num', 'kst']);
const res = ingest.ingestDocument('콘센트: 창가 자리와 2층 바 자리에 있어요\n와이파이: 비밀번호는 영수증에 적혀 있어요\n디저트: 크로플 6,500원, 치즈케이크 7,000원', { title: '가게 안내', category: '문서', maxChars: 500 });
for (const c of res.candidates) console.log(c.question, '=>', JSON.stringify(c.keywords));
