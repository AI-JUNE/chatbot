const fs = require('fs');
const t = fs.readFileSync('D:/Desktop/GOWON/Dev/_자동개발/prompts/_전서비스과제_1224.md', 'utf8').split('\n');
for (let i = 93; i < 136; i++) {
  const c = t[i].split(' | ');
  if (c.length < 5) continue;
  const st = c[3] || '';
  console.log(i + 1, c[0], '::', st.slice(0, 90), '... [끝]', st.slice(-160), '|| 커밋', c[4]);
}
