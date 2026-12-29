import { DOC, SET1, SET2 } from '../tests/b3-questions.mjs';
import { loadDoc, measure } from '../tests/b3-grade.mjs';

for (const [name, set] of [['묶음1', SET1], ['묶음2', SET2]]) {
  await loadDoc(DOC);
  const { by, wrong } = await measure(set);
  console.log(name, JSON.stringify(by));
  for (const w of wrong) console.log('  X', w.item.kind, w.item.q, '→', w.err, '|', String(w.r.reply).replace(/\n/g, ' / ').slice(0, 70));
}
