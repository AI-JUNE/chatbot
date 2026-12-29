const fs = require('fs');
const t = fs.readFileSync('D:/Desktop/GOWON/Dev/_자동개발/prompts/_전서비스과제_1224.md', 'utf8').split('\n');
const n = Number(process.argv[2] || 0);
for (let i = 92; i < 143; i++) {
  const l = t[i];
  if (!l) continue;
  const cells = l.split('|').map(s => s.trim());
  if (n && !l.startsWith('| B' + n + ' ')) continue;
  if (n) { console.log(l); continue; }
  console.log(i + 1, cells.slice(1, 2).join(), '::', cells.slice(2, 3).join().slice(0, 60), '::', cells.slice(-3).map(c => c.slice(0, 80)).join(' || '));
}
