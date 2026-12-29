import { DOC } from '../tests/b3-questions.mjs';
import { loadDoc, lib } from '../tests/b3-grade.mjs';

await loadDoc(DOC);
const store = await lib('adminStore');
const kn = await lib('knowledge');
const docs = store.listKB().filter((e) => e.id.startsWith('doc_'));
for (const e of docs) console.log(e.question, '|', e.keywords.join(', '));
for (const q of process.argv.slice(2)) {
  const m = kn.matchKnowledge(q, 1, docs);
  console.log('Q', q, '→', m ? `${m.entry.question} score=${m.score} ${JSON.stringify(m.matched)}` : 'none');
}
