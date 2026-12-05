const fs = require('fs');
const lines = fs.readFileSync('src/app/admin/page.tsx', 'utf8').split('\n');
let inBlock = false;
lines.forEach((l, i) => {
  const t = l.trim();
  if (inBlock) { if (t.includes('*/')) inBlock = false; return; }
  if (t.startsWith('/*')) { if (!t.includes('*/')) inBlock = true; return; }
  if (t.startsWith('//') || t.startsWith('{/*')) return;
  const code = l.replace(/\/\/.*$/, '');
  if (/[—]/.test(code)) console.log(i + 1 + ': ' + t.slice(0, 220));
});
