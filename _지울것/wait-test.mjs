// 백그라운드 전체 시험 출력에 끝 표시(duration_ms)가 생길 때까지 기다렸다가 요약만 보인다.
import { readFileSync, existsSync } from 'node:fs';
const f = process.argv[2];
const limit = Date.now() + 9 * 60 * 1000;
while (Date.now() < limit) {
  const s = existsSync(f) ? readFileSync(f, 'utf8') : '';
  if (s.includes('ℹ duration_ms')) {
    const lines = s.split('\n');
    console.log(lines.filter((l) => /^ℹ (tests|pass|fail|cancelled|skipped)/.test(l)).join('\n'));
    const fails = lines.filter((l) => /^✖ /.test(l));
    console.log(fails.slice(0, 40).join('\n'));
    process.exit(0);
  }
  await new Promise((r) => setTimeout(r, 5000));
}
console.log('아직 끝나지 않음');
