/**
 * 런타임 테스트용 TS 컴파일 하네스.
 *
 * 목적: 정적(텍스트) 검사만으로는 "실제로 그렇게 동작하는가"를 보장할 수 없다.
 * next/react에 의존하지 않는 순수 lib 모듈을 tsc로 임시 디렉터리에 컴파일해
 * node:test에서 실제로 import하여 동작을 검증한다.
 *
 * 제약
 * - 대상은 `src/lib/*.ts` 중 next/react를 import하지 않는 모듈만.
 * - 경로 별칭 `@/lib/x` 는 컴파일 후 `./x.mjs` 로 치환한다(모두 평면 구조).
 * - typescript 미설치 등으로 컴파일이 불가하면 예외를 던진다(테스트에서 skip 처리).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = fileURLToPath(new URL('../', import.meta.url));

/** typescript 컴파일러 실행 파일 경로(없으면 null). */
export function tscPath() {
  const bin = path.join(REPO, 'node_modules', 'typescript', 'bin', 'tsc');
  return existsSync(bin) ? bin : null;
}

/** 묶음마다 한 번만 컴파일한다(마지막 묶음 하나만 기억하면 번갈아 부를 때마다 tsc 가 다시 돈다). */
const compiled = new Map();

/**
 * lib 모듈들을 컴파일하고 출력 디렉터리를 반환한다.
 * @param {string[]} names 예: ['logger', 'monitoring']
 * @returns {string} 컴파일 결과 디렉터리(<out>/lib/<name>.mjs)
 */
export function compileLibs(names) {
  const key = [...names].sort().join(',');
  const hit = compiled.get(key);
  if (hit) return hit;

  const tsc = tscPath();
  if (!tsc) throw new Error('typescript가 설치되어 있지 않습니다(npm ci 필요).');

  // 시험 파일마다 따로 프로세스가 뜨므로(node --test) 메모리 안 기억만으로는 tsc 가 파일 수만큼 돈다.
  // 소스·자료·이 파일의 내용이 같으면 디스크에 만든 결과를 함께 쓴다(B57).
  const stamp = cacheStamp(names);
  const cacheRoot = path.join(tmpdir(), `cb-rt-cache-${stamp}`);
  const cachedLib = path.join(cacheRoot, 'out', 'lib');
  if (existsSync(path.join(cacheRoot, 'done'))) {
    compiled.set(key, cachedLib);
    return cachedLib;
  }

  const work = mkdtempSync(path.join(tmpdir(), 'cb-rt-'));
  const outDir = path.join(work, 'out');
  mkdirSync(outDir, { recursive: true });

  const files = names.map((n) => path.join(REPO, 'src', 'lib', `${n}.ts`));
  for (const f of files) if (!existsSync(f)) throw new Error(`대상 파일이 없습니다: ${f}`);

  const tsconfig = {
    compilerOptions: {
      target: 'ES2022',
      lib: ['ES2022', 'DOM'],
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: false,
      skipLibCheck: true,
      esModuleInterop: true,
      noEmit: false,
      declaration: false,
      sourceMap: false,
      outDir,
      rootDir: path.join(REPO, 'src'),
      baseUrl: REPO,
      paths: { '@/*': ['src/*'] },
      types: [],
    },
    files,
  };
  const cfgPath = path.join(work, 'tsconfig.json');
  writeFileSync(cfgPath, JSON.stringify(tsconfig), 'utf8');

  // 타입 오류가 있어도 emit은 진행된다(타입 검증은 별도 `npm run typecheck` 책임).
  let tscFail = '';
  try {
    execFileSync(process.execPath, [tsc, '-p', cfgPath], { stdio: 'pipe' });
  } catch (e) {
    /* emit만 확인한다. tsc 가 죽어 산출물이 없으면(메모리 부족 등) 아래에서 까닭을 보인다 */
    tscFail = `종료 ${e.status ?? e.signal ?? e.code}, ${String(e.stdout ?? '').slice(0, 300)} ${String(e.stderr ?? '').slice(0, 300)}`;
  }

  const libDir = path.join(outDir, 'lib');
  if (!existsSync(libDir)) throw new Error(`컴파일 산출물이 없습니다. ${tscFail}`);

  // 테넌트 FAQ 등 data/*.json 정적 import 대응 — 컴파일 산출물(out/lib)에서 '../../data/x.json'이
  // 가리키는 <work>/data 위치에 원본을 그대로 복사한다.
  const dataDir = path.join(REPO, 'data');
  if (existsSync(dataDir)) cpSync(dataDir, path.join(work, 'data'), { recursive: true });

  for (const f of readdirSync(libDir).filter((f) => f.endsWith('.js'))) {
    const p = path.join(libDir, f);
    const src = readFileSync(p, 'utf8')
      .replace(/(from\s+['"])@\/lib\/([\w-]+)(['"])/g, '$1./$2.mjs$3')
      .replace(/(import\s*\(\s*['"])@\/lib\/([\w-]+)(['"])/g, '$1./$2.mjs$3')
      // JSON 정적 import는 순수 ESM에서 import attribute가 필요하다 —
      // 하네스에서는 파일 읽기로 바꿔 Node 버전에 상관없이 동작시킨다(런타임 의미는 동일).
      .replace(
        /import\s+(\w+)\s+from\s+['"](\.\.\/\.\.\/data\/[\w.-]+\.json)['"];?/g,
        (_m, name, rel) =>
          `import { readFileSync as __readJson } from 'node:fs';\nconst ${name} = JSON.parse(__readJson(new URL('${rel}', import.meta.url), 'utf8'));`,
      );
    writeFileSync(p, src, 'utf8');
    renameSync(p, p.replace(/\.js$/, '.mjs'));
  }

  // 끝났다는 표시를 마지막에 두고 통째로 옮긴다. 동시에 만든 다른 프로세스가 먼저 옮겼으면 그 결과를 쓴다.
  writeFileSync(path.join(work, 'done'), '1', 'utf8');
  try {
    renameSync(work, cacheRoot);
    compiled.set(key, cachedLib);
    return cachedLib;
  } catch {
    if (existsSync(path.join(cacheRoot, 'done'))) {
      compiled.set(key, cachedLib);
      return cachedLib;
    }
  }

  compiled.set(key, libDir);
  return libDir;
}

/** 이름 묶음과 소스·자료·이 파일의 내용으로 만든 짧은 표(내용이 바뀌면 달라진다). */
function cacheStamp(names) {
  const h = createHash('sha1');
  h.update([...names].sort().join(',') + '\n');
  h.update(readFileSync(fileURLToPath(import.meta.url)));
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx|json)$/.test(e.name)) {
        h.update(p.slice(REPO.length) + '\n');
        h.update(readFileSync(p));
      }
    }
  };
  walk(path.join(REPO, 'src'));
  walk(path.join(REPO, 'data'));
  return h.digest('hex').slice(0, 16);
}

/** 컴파일 후 모듈 하나를 import 한다. */
export async function importLib(name, deps = []) {
  const dir = compileLibs([name, ...deps]);
  const file = path.join(dir, `${name}.mjs`);
  if (!existsSync(file)) throw new Error(`컴파일 결과에 ${name}.mjs 가 없습니다.`);
  return import(pathToFileURL(file).href);
}
