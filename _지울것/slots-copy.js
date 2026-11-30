const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const files = [
  'src/lib/slots.ts',
  'tests/unit.test.mjs',
  'tests/runtime.test.mjs',
  'tests/widget.test.mjs',
  'tests/console.test.mjs',
  'tests/aicc.test.mjs',
];
const pairs = [
  ['몇 시가 좋을까요?', '몇 시로 할지 알려 주세요.'],
  ['며칠이 좋을까요?', '며칠인지 알려 주세요.'],
  ['몇 시가 좋을까요', '몇 시로 할지 알려 주세요'],
  ['며칠이 좋을까요', '며칠인지 알려 주세요'],
  ['너무 길어요', '너무 깁니다'],
  ['달력에 없는 날이에요', '달력에 없는 날입니다'],
  ['이미 지났어요', '이미 지났습니다'],
  ['알아보지 못했어요', '확인하지 못했습니다'],
  ['번 선택지는 없어요', '번 선택지는 없습니다'],
  ['건너뛸 수 없어요', '건너뛸 수 없습니다'],
  ['돌아갈 수 없어요', '돌아갈 수 없습니다'],
];
for (const f of files) {
  const p = path.join(root, f);
  let s = fs.readFileSync(p, 'utf8');
  let n = 0;
  for (const [a, b] of pairs) {
    const parts = s.split(a);
    n += parts.length - 1;
    s = parts.join(b);
  }
  fs.writeFileSync(p, s, 'utf8');
  console.log(f, n);
}
