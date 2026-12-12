// 작업 폴더의 CRLF 를 LF 로 되돌린다(저장소 인덱스는 이미 LF). git 내용은 바뀌지 않는다.
const fs = require('fs');
const path = require('path');
const files = [
  'src/app/admin/page.tsx', 'src/app/api/admin/auth/route.ts', 'src/app/api/admin/backup/route.ts',
  'src/app/api/admin/kb/route.ts', 'src/app/api/health/route.ts', 'src/app/globals.css', 'src/app/page.tsx',
  'src/components/PublicFooter.tsx', 'src/components/SystemPage.tsx', 'src/lib/adminGate.ts',
  'src/lib/adminStore.ts', 'src/lib/http.ts', 'src/lib/storage.ts',
  'tests/persist.test.mjs', 'tests/unit.test.mjs', 'tests/widget.test.mjs',
];
for (const f of files) {
  const p = path.join(__dirname, '..', f);
  const s = fs.readFileSync(p, 'utf8');
  const t = s.replace(/\r\n/g, '\n');
  if (s !== t) { fs.writeFileSync(p, t, 'utf8'); console.log('LF', f); }
}
