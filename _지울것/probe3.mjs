// 콘솔 자료 가져오기: 괄호·기호 제목 안내문(기대값: 제목마다 자료 한 건, 답에 다른 제목 값 없음)
import { importLib } from '../tests/_compile.mjs';

const ingest = await importLib('ingest', ['knowledge', 'normalize', 'prose', 'text', 'limits', 'num', 'csv']);
const show = (name, doc) => {
  const c = ingest.ingestDocument(doc, { title: '안내', category: '문서', maxChars: 500 }).candidates;
  console.log(`== ${name}: ${c.length}건`);
  for (const k of c) console.log(`  Q[${k.question}] S[${k.source}] A[${JSON.stringify(k.answer)}] K[${k.keywords.join(',')}]`);
};
show('대괄호', '[영업시간]\n평일 10시~20시\n[주차 안내]\n건물 뒤 2대 무료\n[가격]\n커트 2만 원\n염색 5만 원');
show('대괄호 빈 줄', '[영업시간]\n평일 10시~20시\n\n[주차 안내]\n건물 뒤 2대 무료\n\n[가격]\n커트 2만 원\n염색 5만 원');
show('제목 아래 기호', '# 매장 안내\n■ 주차\n건물 뒤 2대\n■ 휴무\n매주 월요일');
show('목록·값·HTML', '● 주차 가능\n● 포장 가능\n<br>\n● 커트 2만 원');
show('네모','■ 영업시간\n평일 10시~20시\n■ 주차\n건물 뒤 2대 무료\n■ 휴무\n매주 월요일');
