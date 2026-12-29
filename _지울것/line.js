const fs = require('fs');
const f = 'D:/Desktop/GOWON/Dev/_자동개발/prompts/_전서비스과제_1224.md';
const lines = fs.readFileSync(f, 'utf8').split('\n');
for (const n of process.argv.slice(2)) {
  const l = lines[Number(n) - 1];
  const cells = l.split('|');
  console.log(n, cells[1], '\n상태:', cells[4], '\n커밋:', cells[5], '\n');
}
