// B3 재기 실행: node _지울것/b3-run.mjs [set1|set2]
import { DOC, SET1 } from '../tests/b3-questions.mjs';
import { loadDoc, measure } from '../tests/b3-grade.mjs';

const which = process.argv[2] || 'set1';
const mod = await import('../tests/b3-questions.mjs');
const items = which === 'set2' ? mod.SET2 : SET1;
const n = await loadDoc(DOC);
console.log(`문서 항목 ${n}개, 질문 ${items.length}개`);
const { by, wrong } = await measure(items);
for (const [k, v] of Object.entries(by)) console.log(`${k}: ${v.ok}/${v.n}`);
for (const { item, r, err } of wrong) {
  console.log(`--- [${item.kind}] ${item.q} → ${err} (source=${r.source}, intent=${r.intent}, esc=${r.escalate})`);
  console.log('    ' + String(r.reply).replace(/\n/g, ' / ').slice(0, 160));
}
