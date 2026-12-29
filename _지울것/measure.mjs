// 전체 시험을 돌리며 가장 낮은 여유 메모리와 걸린 시간을 잰다. 사용: node _지울것/measure.mjs [node --test 추가 인자...]
import { spawn } from 'node:child_process';
import os from 'node:os';
import { writeFileSync } from 'node:fs';

const extra = process.argv.slice(2);
const t0 = Date.now();
let minFree = os.freemem();
const timer = setInterval(() => { minFree = Math.min(minFree, os.freemem()); }, 500);
const child = spawn(process.execPath, ['--test', ...extra, 'tests/*.test.mjs'], { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
let out = '';
child.stdout.on('data', (d) => { out += d; });
child.stderr.on('data', (d) => { out += d; });
const limit = setTimeout(() => child.kill(), 25 * 60 * 1000);
child.on('exit', (code) => {
  clearInterval(timer); clearTimeout(limit);
  const pick = (k) => (out.match(new RegExp(`^ℹ ${k} (\\d+)`, 'm')) || [])[1];
  const res = {
    args: extra, code, 초: Math.round((Date.now() - t0) / 1000),
    최저여유GB: +(minFree / 1024 ** 3).toFixed(2),
    tests: pick('tests'), pass: pick('pass'), fail: pick('fail'), skipped: pick('skipped'), todo: pick('todo'),
  };
  writeFileSync(`_지울것/measure-${extra.join('_') || 'base'}.json`, JSON.stringify(res, null, 1));
  writeFileSync(`_지울것/measure-${extra.join('_') || 'base'}.log`, out.slice(-20000));
  console.log(JSON.stringify(res));
});
