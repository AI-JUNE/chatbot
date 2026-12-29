const fs = require('fs');
const lines = fs.readFileSync('D:/Desktop/GOWON/Dev/_자동개발/prompts/_전서비스과제_1224.md', 'utf8').split('\n');
const from = Number(process.argv[2] || 88), to = Number(process.argv[3] || 124);
for (let i = from - 1; i < to; i++) {
  const cells = lines[i].split('|').map(s => s.trim());
  // cells: '', id, task, criteria, status, commit, ''
  const n = cells.length;
  console.log(`${i + 1} ${cells[1]} | 상태: ${(cells[n - 3] || '').slice(0, 160)} | 커밋: ${(cells[n - 2] || '').slice(0, 40)}`);
}
