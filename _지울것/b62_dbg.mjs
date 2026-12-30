const T='file:///D:/Desktop/GOWON/Dev/3. Chatbot/tests/'; const {importLib}=await import(new URL('_compile.mjs',T));
const NAMES=['storage','logger','monitoring','knowledge','normalize','rules','adminStore','slots','session','llm','tenantKB','ingest','pii','limits','tenants','botSettings','escalation','handoff','refusal','intents','hours','audit','http','num','text','knowledgePack','kst','choice','prose','idem','convlog','tryAnswer'];
const ing=await importLib('ingest',NAMES.filter(n=>n!=='ingest'));
for (const s of ['저희 공방은 매주 월요일에 쉬고, 화요일부터 일요일까지 오전 10시부터 저녁 8시까지 엽니다.','원데이 클래스는 1인 45,000원이며 두 시간 정도 걸립니다.','만든 작품은 굽는 데 4주가 걸리고 택배로도 보내 드립니다.','택배비는 5,000원입니다.','하루 전 취소는 절반만 돌려드립니다.','주차는 건물 뒤편에 두 대까지 가능합니다.']) console.log(ing.extractKeywords(s,50).join(','));
process.exit(0)
