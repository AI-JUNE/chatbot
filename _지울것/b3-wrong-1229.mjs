// B44 시도 뒤 B3 묶음의 틀린 질문 목록
import { DOC, SET1, SET2 } from '../tests/b3-questions.mjs';
import { loadDoc, measure } from '../tests/b3-grade.mjs';

await loadDoc(DOC);
for (const [name, set] of [['SET1', SET1], ['SET2', SET2]]) {
  const { by, wrong } = await measure(set);
  console.log(name, JSON.stringify(by));
  for (const w of wrong) console.log(' ', w.item.kind, '|', w.item.q, '|', w.err, '|', w.r.source, '|', w.r.reply.replace(/\s+/g, ' ').slice(0, 90));
}
