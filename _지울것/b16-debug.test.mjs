import test from 'node:test';
import { importLib } from '../tests/_compile.mjs';
test('debug', async () => {
  const ing = await importLib('ingest', ['knowledge', 'normalize', 'prose', 'limits', 'order']);
  const kn = await importLib('knowledge', ['normalize', 'ingest', 'prose', 'limits', 'order']);
  const text = '질문: 아이 동반 가능한가요\n답변: 아이와 함께 오셔도 됩니다.\n\n질문: 반려견 데려가도 되나요\n답변: 소형견만 함께 들어올 수 있습니다.';
  const r = ing.ingestDocument(text, { title: 'x' });
  console.log(JSON.stringify(r.candidates.map((c) => [c.question, c.keywords])));
  console.log(JSON.stringify(kn.matchKnowledge('아이 데려가도 돼요', 2, r.candidates)));
  console.log(JSON.stringify(kn.matchKnowledge('아이 데려가도 돼요', 2, [r.candidates[0]])));
});
