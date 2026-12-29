/**
 * 12-29 15시 화면 검사(1440 폭) 지적: 첫 화면 체험 칸에 「해 보세요」 권유.
 * 용어 표준 3절: 권유는 빈 상태와 오류 안내에서만 쓴다. 체험 칸 설명과 첫 안내는 사실 문장으로 둔다.
 * 「개인정보 수집·이용」의 가운뎃점은 법령식 나열이라 유지한다(DESIGN_LOG 결정).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

test('첫 화면과 체험 칸에 「해 보세요」가 없다', () => {
  for (const f of ['src/app/page.tsx', 'src/components/TryIt.tsx']) {
    const lines = read(f).split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(l));
    const hits = lines.filter((l) => l.includes('해 보세요'));
    assert.equal(hits.length, 0, `${f}: ${hits.join(' / ')}`);
  }
});

test('체험 칸 설명은 무엇이 나오는지 사실로 적는다', () => {
  assert.match(read('src/app/page.tsx'), /근거가 된 대목이 나옵니다/);
  assert.match(read('src/components/TryIt.tsx'), /여기에 답이 나옵니다/);
});
