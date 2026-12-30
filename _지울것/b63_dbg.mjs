const T='file:///D:/Desktop/GOWON/Dev/3. Chatbot/tests/'; const {importLib}=await import(new URL('_compile.mjs',T));
const NAMES=['storage','logger','monitoring','knowledge','normalize','rules','adminStore','slots','session','llm','tenantKB','ingest','pii','limits','tenants','botSettings','escalation','handoff','refusal','intents','hours','audit','http','num','text','knowledgePack','kst','choice','prose','idem','convlog','tryAnswer'];
const ing=await importLib('ingest',NAMES.filter(n=>n!=='ingest'));
const K=await importLib('knowledge',NAMES.filter(n=>n!=='knowledge'));
const doc=`[배송 안내]
- 평일 오후 2시 이전 주문은 당일 출고됩니다
- 배송비 3,000원, 50,000원 이상 무료배송
- 제주/도서산간은 추가 3,500원
[교환 및 반품]
- 받으신 날부터 7일 안에 신청해 주세요
- 단순 변심 반품 배송비는 왕복 6,000원입니다
- 불량이나 오배송은 저희가 배송비를 부담합니다
[적립금]
- 구매 금액의 1%가 적립되고 5,000원부터 쓸 수 있습니다`;
const r=ing.ingestDocument(doc,{title:'이용 안내',category:'문서',maxChars:500});
for(const c of r.candidates)console.log(c.id,'|',c.question,'|',c.keywords.join(','));
for (const q of ['배송비 얼마예요?','제주도는요?','오늘 주문하면 오늘 나가요?']) { const m=K.matchKnowledge(q,2,r.candidates); console.log(q,'=>',m&&m.entry.id,m&&m.score,JSON.stringify(m&&m.matched)); }
process.exit(0)
