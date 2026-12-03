const fs = require('fs');
const f = process.argv[2];
const re = /(·|—|→|!['"`]|!<|지금 바로|상담원|내려받|한눈에|손쉽게|해 드|해 줍)/;
fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
  const t = l.trim();
  if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return;
  const code = l.replace(/\s\/\/.*$/, '');
  if (re.test(code)) console.log((i + 1) + ': ' + l.trim().slice(0, 200));
});
