/**
 * 저장소 어댑터 — 인메모리 스텁을 벗어나기 위한 최소 영속화 계층.
 *
 * 설계 원칙
 * - **드라이버 교체 가능**: `memory`(휘발) / `file`(원자적 쓰기). DB 드라이버는 같은 인터페이스로 추가한다.
 * - **오류를 삼키지 않는다**: 쓰기·읽기 실패는 상태(`storageStatus`)에 남고 로그·모니터링으로 나간다.
 *   단, 애플리케이션 흐름은 깨지 않는다(저장 실패해도 메모리 상태로 계속 동작).
 * - **읽기전용 FS 구분**: Vercel 런타임 등에서 나는 EROFS/EACCES/EPERM/ENOSPC는 "환경상 예상된 상태"로
 *   `readonly`로 분류해 오류와 구분한다(오탐 알림 방지).
 * - **개인정보 게이트**: `pii: true` 네임스페이스(티켓·대화로그)는 `PERSIST_PII=true` **[승인 필요]** 전까지
 *   디스크에 쓰지 않는다. 코드는 완성해 두고 스위치만 잠근다.
 *
 * 환경변수
 * - `STORAGE_DRIVER`  memory | file (기본 file)
 * - `CHAT_DATA_DIR`   운영 데이터 폴더(빌드 폴더 **밖**). 설정되면 `STORAGE_DIR` 보다 우선한다.
 *                     배포는 빌드 폴더를 통째로 갈아 끼우므로, 이 값이 없으면 `<cwd>/data` 에 쓴 자료는
 *                     다음 배포 때 함께 치워진다(docs/STORAGE.md).
 * - `STORAGE_DIR`     파일 드라이버 저장 디렉터리(하위 호환, 기본 `<cwd>/data`)
 * - `PERSIST_TICKETS` true면 상담원 요청만 영속화
 * - `PERSIST_PII`     true일 때만 개인정보 포함 네임스페이스 영속화 [승인 필요]
 * - `ADMIN_PERSIST=false`     전체 영속화 비활성(하위 호환)
 * - `ADMIN_PERSIST_FILE`      admin 네임스페이스 파일 경로 지정(하위 호환)
 */
import fs from 'fs';
import path from 'path';
import { log } from '@/lib/logger';
import { captureError } from '@/lib/monitoring';

export type DriverName = 'memory' | 'file';

/** 저장소 드라이버. 실패는 반드시 throw 한다(상위에서 분류·기록). */
export interface StorageDriver {
  readonly name: DriverName;
  read(ns: string): string | null;
  write(ns: string, payload: string): void;
  remove(ns: string): void;
  /** 직전에 성공한 저장본(한 벌). 손상 복구에 쓴다. 없는 드라이버는 복구를 하지 않는다. */
  readBackup?(ns: string): string | null;
  /** 읽지 못한 파일을 지우지 않고 옆으로 옮긴다(다음 저장이 증거를 덮지 않게). 옮긴 파일 이름을 돌려준다. */
  quarantine?(ns: string): string | null;
}

// ---- 네임스페이스 등록 ----

export interface Namespace {
  /** 파일명·상태 키. 영숫자와 하이픈만. */
  id: string;
  /**
   * 사람이 읽는 이름 — **관리 콘솔 저장소 상태 카드의 제목으로 그대로 그려진다** (DS 47-3).
   * 그래서 코드 어휘를 쓰지 않고 콘솔 메뉴와 같은 말을 쓴다(「지식베이스」·「감사 로그」…).
   * 새 네임스페이스를 더할 때 이 칸을 비우면 화면에 영문 식별자가 뜬다.
   */
  label: string;
  /** 개인정보를 포함할 수 있는가 — true면 PERSIST_PII 승인 전까지 디스크에 쓰지 않는다. */
  pii: boolean;
}

export const NAMESPACES: Record<string, Namespace> = {
  admin: { id: 'admin', label: '지식베이스, 시나리오 룰', pii: false },
  audit: { id: 'audit', label: '감사 로그', pii: false },
  partners: { id: 'partners', label: '파트너와 귀속', pii: false },
  // 평가는 평가값·서버가 만든 근거 라벨·세션 해시뿐이라 개인정보가 없다(DS 32-1).
  feedback: { id: 'feedback', label: '답변 평가', pii: false },
  // 개인정보가 들어 있다는 사실을 **이름에 적는다** — 승인 대기 상태의 사유가 그것이다.
  opsstats: { id: 'opsstats', label: '월간 보고 집계', pii: false },
  testcases: { id: 'testcases', label: '테스트 케이스', pii: false },
  starters: { id: 'starters', label: '추천 질문', pii: false },
  botsettings: { id: 'botsettings', label: '답변 설정', pii: false },
  // 하루, 한 달 AI 호출 건수만(`lib/llm`). 질문과 답은 없다.
  llmusage: { id: 'llmusage', label: 'AI 호출 횟수', pii: false },
  tickets: { id: 'tickets', label: '상담원 요청(개인정보)', pii: true },
  convlog: { id: 'convlog', label: '대화 기록(개인정보)', pii: true },
};

// ---- 설정 ----

function envDriver(): DriverName {
  if (process.env.ADMIN_PERSIST === 'false') return 'memory';
  return process.env.STORAGE_DRIVER === 'memory' ? 'memory' : 'file';
}

/** 개인정보 포함 네임스페이스 영속화 승인 여부. 기본 false. */
export function piiPersistApproved(): boolean {
  return process.env.PERSIST_PII === 'true';
}

/**
 * 상담원 요청(접수와 상담 대화)만 저장하는 스위치 — 2026-12-29 대표 결정(상담 완료 30일 뒤 삭제).
 * 대화 기록 전체는 여기에 들지 않고 `PERSIST_PII` 를 따른다.
 */
export function ticketPersistApproved(): boolean {
  return process.env.PERSIST_TICKETS === 'true';
}

/** 운영 데이터 폴더가 지정되었는가 — 지정되면 빌드 폴더 밖에 보관한다는 뜻이다. */
export function dataDirConfigured(): boolean {
  return Boolean((process.env.CHAT_DATA_DIR || '').trim());
}

function baseDir(): string {
  const chat = (process.env.CHAT_DATA_DIR || '').trim();
  if (chat) return chat;
  return process.env.STORAGE_DIR || path.join(process.cwd(), 'data');
}

/** 네임스페이스별 파일 경로(admin은 하위 호환 경로 우선). */
export function filePathFor(ns: string): string {
  if (ns === 'admin' && process.env.ADMIN_PERSIST_FILE) return process.env.ADMIN_PERSIST_FILE;
  return path.join(baseDir(), `${ns}.json`);
}

// ---- 드라이버 구현 ----

class MemoryDriver implements StorageDriver {
  readonly name: DriverName = 'memory';
  private map = new Map<string, string>();
  read(ns: string): string | null {
    return this.map.has(ns) ? (this.map.get(ns) as string) : null;
  }
  write(ns: string, payload: string): void {
    this.map.set(ns, payload);
  }
  remove(ns: string): void {
    this.map.delete(ns);
  }
}

/** Windows 에서 다른 프로세스(백신·색인·동시 쓰기)가 잠시 쥔 파일은 rename 이 EPERM/EBUSY 로 실패한다. */
const RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RETRY_DELAYS_MS = [5, 15, 40, 80, 160, 300];

function sleepSync(ms: number): void {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      /* 대기 */
    }
  }
}

/** 잠깐 잠긴 파일 때문에 나는 실패만 몇 번 다시 해 본다. 그 밖의 오류는 바로 올린다. */
function withRetry<T>(fn: () => T): T {
  for (let i = 0; ; i++) {
    try {
      return fn();
    } catch (e) {
      const code = (e as NodeJS.ErrnoException | null)?.code;
      if (process.platform !== 'win32' || i >= RETRY_DELAYS_MS.length || typeof code !== 'string' || !RETRY_CODES.has(code)) throw e;
      sleepSync(RETRY_DELAYS_MS[i]);
    }
  }
}

function readIfExists(p: string): string | null {
  try {
    return withRetry(() => fs.readFileSync(p, 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

let tmpSeq = 0;

/** 지금 파일을 `.bak` 로 복사한다. 실패해도 본 저장은 막지 않는다(사본은 보조 수단). */
function copyToBackup(ns: string, p: string): void {
  try {
    withRetry(() => fs.copyFileSync(p, backupPathFor(ns)));
  } catch (e) {
    // 처음 쓰는 파일이면 복사할 것이 없다.
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
    try {
      log('warn', 'storage', { ns, op: 'backup-copy', error: describeError(e) });
    } catch {
      /* 로깅 실패 무시 */
    }
    // 개인정보 사본을 새로 쓰지 못했으면 옛 내용을 남기지 않는다.
    if (NAMESPACES[ns]?.pii) {
      try {
        fs.unlinkSync(backupPathFor(ns));
      } catch {
        /* 지울 수 없으면 다음 저장 때 다시 덮는다 */
      }
    }
  }
}

/** 직전 저장본 경로 — 본 파일 옆에 한 벌만 둔다. */
export function backupPathFor(ns: string): string {
  return `${filePathFor(ns)}.bak`;
}

class FileDriver implements StorageDriver {
  readonly name: DriverName = 'file';
  read(ns: string): string | null {
    return readIfExists(filePathFor(ns));
  }
  readBackup(ns: string): string | null {
    return readIfExists(backupPathFor(ns));
  }
  quarantine(ns: string): string | null {
    const p = filePathFor(ns);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = `${p}.corrupt-${stamp}`;
    try {
      withRetry(() => fs.renameSync(p, dest));
      return path.basename(dest);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }
  /**
   * 임시 파일에 쓰고 rename — 쓰는 도중 죽어도 반쪽 파일이 남지 않는다.
   * 바꾸기 전에 지금 파일을 `.bak` 로 한 벌 복사해 둔다(손상 복구용).
   *
   * 쓰기 직렬화: 이 함수는 동기 함수라 한 프로세스 안에서는 두 쓰기가 겹치지 않는다
   * (Node 이벤트 루프가 한 번에 하나만 실행한다). 임시 파일 이름에 프로세스 번호와 순번을 넣어
   * 다른 프로세스가 같은 폴더를 써도 임시 파일끼리 부딪히지 않는다.
   */
  write(ns: string, payload: string): void {
    const p = filePathFor(ns);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    tmpSeq += 1;
    const tmp = `${p}.${process.pid}.${Date.now().toString(36)}${tmpSeq.toString(36)}.tmp`;
    try {
      // 디스크까지 내려보낸 뒤 이름을 바꾼다 — 전원이 나가도 「이름만 바뀌고 내용은 빈」 파일이 남지 않게.
      const fd = fs.openSync(tmp, 'w');
      try {
        fs.writeFileSync(fd, payload, 'utf8');
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      // 개인정보 파일은 사본을 새 내용과 같게 둔다. 직전 저장본을 남기면 지운 연락처와 대화가 사본에 남는다.
      const mirror = Boolean(NAMESPACES[ns]?.pii);
      if (!mirror) copyToBackup(ns, p);
      withRetry(() => fs.renameSync(tmp, p));
      if (mirror) copyToBackup(ns, p);
    } catch (e) {
      try {
        fs.unlinkSync(tmp);
      } catch {
        /* 임시 파일 정리 실패는 무시 — 원래 오류를 그대로 올린다 */
      }
      throw e;
    }
  }
  remove(ns: string): void {
    // 사본도 함께 지운다 — 남겨 두면 다음 기동 때 「본 파일 없음」을 「쓰다 멈춤」으로 읽어 되살린다.
    for (const p of [filePathFor(ns), backupPathFor(ns)]) {
      try {
        fs.unlinkSync(p);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
    }
  }
}

let driver: StorageDriver = envDriver() === 'memory' ? new MemoryDriver() : new FileDriver();

export function currentDriver(): DriverName {
  return driver.name;
}

/** 테스트·마이그레이션용 드라이버 교체. */
export function setDriver(next: DriverName | StorageDriver): void {
  if (typeof next === 'string') driver = next === 'memory' ? new MemoryDriver() : new FileDriver();
  else driver = next;
}

// ---- 상태(오류를 삼키지 않기 위한 기록) ----

export type NsHealth = 'ok' | 'empty' | 'disabled' | 'awaiting_approval' | 'readonly' | 'error';

export interface NsStatus {
  ns: string;
  label: string;
  /**
   * 실제로 디스크(또는 드라이버)에 쓰고 있는가.
   *
   * **이 값만으로 사유를 단정할 수 없다** (DS 47-2) — 보관할 수 있는 환경인데 아직 저장분이
   * 없을 때도(`empty`) false 다. 「왜 보관되지 않는가」를 아는 칸은 `health` 하나다.
   */
  persisted: boolean;
  health: NsHealth;
  /** 마지막 성공 저장 시각(ISO). 없으면 null. */
  lastSavedAt: string | null;
  /** 마지막 실패 요약(마스킹된 코드·메시지). 없으면 null. */
  lastError: string | null;
  lastErrorAt: string | null;
  bytes: number;
  /**
   * 본 파일을 읽지 못해 직전 저장본(`.bak`)으로 되살린 시각(ISO). 없으면 이 칸이 없다.
   * 읽지 못한 본 파일은 지우지 않고 `.corrupt-<시각>` 이름으로 옆에 남는다.
   */
  recoveredAt?: string;
}

const status = new Map<string, NsStatus>();

function initialStatus(ns: string): NsStatus {
  const meta = NAMESPACES[ns];
  return {
    ns,
    label: meta ? meta.label : ns,
    persisted: false,
    health: 'empty',
    lastSavedAt: null,
    lastError: null,
    lastErrorAt: null,
    bytes: 0,
  };
}

function getStatus(ns: string): NsStatus {
  let s = status.get(ns);
  if (!s) {
    s = initialStatus(ns);
    status.set(ns, s);
  }
  return s;
}

/** 환경상 예상되는 실패(읽기전용 FS 등)인지 — 오류 알림 대상에서 제외한다. */
const READONLY_CODES = new Set(['EROFS', 'EACCES', 'EPERM', 'ENOSPC', 'EDQUOT']);

export function isReadonlyError(e: unknown): boolean {
  const code = (e as NodeJS.ErrnoException | null)?.code;
  return typeof code === 'string' && READONLY_CODES.has(code);
}

/** 저장소 전체 상태(민감정보 없음) — /api/health·관리 콘솔에서 사용. */
export function storageStatus(): {
  driver: DriverName;
  piiApproved: boolean;
  namespaces: NsStatus[];
} {
  return {
    driver: driver.name,
    piiApproved: piiPersistApproved(),
    namespaces: Object.keys(NAMESPACES).map((ns) => ({ ...getStatus(ns) })),
  };
}

// ---- 영속화 가능 여부 ----

export type PersistBlock = null | 'disabled' | 'awaiting_approval';

/** ns를 지금 디스크에 쓸 수 있는가. 막혀 있으면 사유를 돌려준다. */
export function persistBlock(ns: string): PersistBlock {
  if (process.env.ADMIN_PERSIST === 'false') return 'disabled';
  const meta = NAMESPACES[ns];
  if (meta && meta.pii && !piiPersistApproved() && !(ns === 'tickets' && ticketPersistApproved())) return 'awaiting_approval';
  return null;
}

export function isPersistEnabled(ns: string): boolean {
  return persistBlock(ns) === null;
}

// ---- 읽기·쓰기 ----

export type LoadResult =
  | { ok: true; data: unknown }
  | { ok: false; reason: 'disabled' | 'awaiting_approval' | 'empty' | 'error'; error?: string };

/** 저장된 JSON 1건 읽기. 실패해도 throw 하지 않고 사유를 돌려준다. */
export function loadJson(ns: string): LoadResult {
  const blocked = persistBlock(ns);
  if (blocked) {
    const s = getStatus(ns);
    s.persisted = false;
    s.health = blocked;
    return { ok: false, reason: blocked };
  }
  const s = getStatus(ns);
  let raw: string | null;
  try {
    raw = driver.read(ns);
  } catch (e) {
    recordFailure(ns, e, 'load');
    return { ok: false, reason: 'error', error: describeError(e) };
  }
  let mainError: unknown = null;
  if (raw !== null && raw.trim() !== '') {
    try {
      const data = JSON.parse(raw) as unknown;
      s.bytes = raw.length;
      s.health = 'ok';
      s.persisted = true;
      return { ok: true, data };
    } catch (e) {
      mainError = e;
    }
  }
  // 본 파일이 없거나(쓰다 멈춤) 읽을 수 없다 — 직전 저장본이 있으면 그것으로 되살린다.
  const recovered = recoverFromBackup(ns, mainError !== null);
  if (recovered) return recovered;
  if (mainError === null) {
    s.health = 'empty';
    return { ok: false, reason: 'empty' };
  }
  // 되살릴 사본도 없다. 손상된 파일은 지우지 않고 옆으로 옮겨 다음 저장이 덮지 않게 한다.
  let moved: string | null = null;
  try {
    moved = driver.quarantine ? driver.quarantine(ns) : null;
  } catch {
    /* 옮기지 못해도 오류 기록은 남긴다 */
  }
  const err = new Error(`저장 파일이 손상되어 읽지 못했습니다${moved ? ` (원본은 ${moved} 로 보관)` : ''}: ${describeError(mainError)}`);
  recordFailure(ns, err, 'load');
  return { ok: false, reason: 'error', error: describeError(err) };
}

/** 직전 저장본으로 되살리기. 성공하면 결과를, 사본이 없거나 사본도 깨졌으면 null. */
function recoverFromBackup(ns: string, mainCorrupt: boolean): LoadResult | null {
  if (!driver.readBackup) return null;
  let bak: string | null;
  try {
    bak = driver.readBackup(ns);
  } catch {
    return null;
  }
  if (bak === null || bak.trim() === '') return null;
  let data: unknown;
  try {
    data = JSON.parse(bak) as unknown;
  } catch {
    return null;
  }
  const s = getStatus(ns);
  let moved: string | null = null;
  if (mainCorrupt && driver.quarantine) {
    try {
      moved = driver.quarantine(ns);
    } catch {
      /* 옮기지 못해도 복구는 진행한다 */
    }
  }
  s.bytes = bak.length;
  s.health = 'ok';
  s.persisted = true;
  s.recoveredAt = new Date().toISOString();
  try {
    log('warn', 'storage', { ns, op: 'recover', driver: driver.name, from: 'backup', ...(moved ? { quarantined: moved } : {}) });
  } catch {
    /* 로깅 실패 무시 */
  }
  return { ok: true, data };
}

export type SaveResult =
  | { ok: true; bytes: number }
  | { ok: false; reason: 'disabled' | 'awaiting_approval' | 'readonly' | 'error'; error?: string };

/** JSON 1건 저장. 실패해도 throw 하지 않지만 조용히 넘어가지도 않는다(상태·로그에 남는다). */
export function saveJson(ns: string, value: unknown): SaveResult {
  const blocked = persistBlock(ns);
  if (blocked) {
    const s = getStatus(ns);
    s.persisted = false;
    s.health = blocked;
    return { ok: false, reason: blocked };
  }
  const s = getStatus(ns);
  let payload: string;
  try {
    payload = JSON.stringify(value, null, 2);
  } catch (e) {
    recordFailure(ns, e, 'serialize');
    return { ok: false, reason: 'error', error: describeError(e) };
  }
  try {
    driver.write(ns, payload);
    s.bytes = payload.length;
    s.lastSavedAt = new Date().toISOString();
    s.lastError = null;
    s.lastErrorAt = null;
    s.health = 'ok';
    s.persisted = true;
    return { ok: true, bytes: payload.length };
  } catch (e) {
    const readonly = isReadonlyError(e);
    recordFailure(ns, e, 'save', readonly);
    return { ok: false, reason: readonly ? 'readonly' : 'error', error: describeError(e) };
  }
}

/** 저장 실패를 상태·로그·모니터링에 남긴다. 여기서 예외가 다시 나가지 않게 감싼다. */
function recordFailure(ns: string, e: unknown, op: string, readonly = false): void {
  const s = getStatus(ns);
  s.persisted = false;
  s.health = readonly ? 'readonly' : 'error';
  s.lastError = describeError(e);
  s.lastErrorAt = new Date().toISOString();
  try {
    // 읽기전용 FS는 배포 환경상 예상되는 상태 → warn, 그 외는 error + 모니터링 리포트
    log(readonly ? 'warn' : 'error', 'storage', {
      ns,
      op,
      driver: driver.name,
      error: s.lastError,
    });
    if (!readonly) void captureError(e, { route: 'storage', ns, op });
  } catch {
    /* 로깅 실패가 서비스에 영향을 주지 않는다 */
  }
}

/** 오류를 사람이 읽는 짧은 문자열로(경로·개인정보 미포함). */
export function describeError(e: unknown): string {
  const code = (e as NodeJS.ErrnoException | null)?.code;
  const name = e instanceof Error ? e.name : 'Error';
  const msg = e instanceof Error ? e.message : String(e);
  // 파일 경로가 메시지에 섞여 나오므로 마지막 파일명만 남긴다
  const safe = msg.replace(/(['"]?)(\/|[A-Za-z]:\\)[^\s'"]+/g, (m) => `…/${m.split(/[\\/]/).pop() || ''}`);
  return `${code ? `${code}: ` : `${name}: `}${safe}`.slice(0, 200);
}

// ---- 디바운스 저장 ----

interface PendingSave {
  timer: ReturnType<typeof setTimeout>;
  produce: () => unknown;
}

const timers = new Map<string, PendingSave>();
const DEBOUNCE_MS = 300;

/**
 * 짧은 시간 내 여러 변경을 한 번의 쓰기로 합친다.
 * 저장 시점의 최신 상태가 필요하므로 값이 아니라 **생성 함수**를 받는다.
 */
export function scheduleSave(ns: string, produce: () => unknown): void {
  if (!isPersistEnabled(ns)) {
    // 상태만 갱신해 관리 콘솔에서 "왜 저장되지 않는지" 보이게 한다
    const blocked = persistBlock(ns);
    const s = getStatus(ns);
    s.persisted = false;
    if (blocked) s.health = blocked;
    return;
  }
  const prev = timers.get(ns);
  if (prev) clearTimeout(prev.timer);
  const timer = setTimeout(() => {
    timers.delete(ns);
    runSave(ns, produce);
  }, DEBOUNCE_MS);
  // 이 타이머 때문에 프로세스가 살아있지 않도록(테스트·서버리스)
  (timer as unknown as { unref?: () => void }).unref?.();
  timers.set(ns, { timer, produce });
}

function runSave(ns: string, produce: () => unknown): void {
  try {
    saveJson(ns, produce());
  } catch (e) {
    recordFailure(ns, e, 'produce');
  }
}

/**
 * 한 네임스페이스의 **보관을 지금 끝내고 그 결과를 돌려준다** (DS 47-1).
 *
 * 왜 필요한가: 쓰기는 디바운스(300ms) 뒤에 일어나고 그 타이머는 `unref()` 되어 있다. 즉
 * 「저장되었습니다」라고 답하는 그 순간에는 **디스크에 아무것도 닿지 않았고**, 뒤이어 실패해도
 * (읽기전용 FS·용량 초과) 그 사실은 `storageStatus()` 에만 남는다 — 운영자는 저장소 상태 탭을
 * 따로 열어 보지 않으면 모른다. 서버리스에서는 응답 뒤 인스턴스가 얼어 **타이머가 아예 돌지
 * 않을** 수도 있다. 그래서 「저장했다」고 말하는 자리는 말하기 전에 이 함수를 지난다.
 *
 * @returns 쓰기를 했으면 그 결과, 막혀 있으면 사유, **쓸 것이 없으면** `null`
 */
export function saveNow(ns: string): SaveResult | null {
  const pending = timers.get(ns);
  if (pending) {
    timers.delete(ns);
    clearTimeout(pending.timer);
    try {
      return saveJson(ns, pending.produce());
    } catch (e) {
      recordFailure(ns, e, 'produce');
      return { ok: false, reason: 'error', error: describeError(e) };
    }
  }
  // 대기 중인 쓰기가 없다 — 막혀서 등록되지 않았는지(사유가 있다), 바뀐 것이 없는지를 가린다.
  const blocked = persistBlock(ns);
  return blocked ? { ok: false, reason: blocked } : null;
}

/** 보관이 막힌 사유 — 화면이 사람 말로 옮겨 적는 코드다(오류 원문·경로는 담지 않는다). */
export type PersistReason = 'disabled' | 'awaiting_approval' | 'readonly' | 'error';

/**
 * 이번 변경이 **서버에 보관되었는가** — 응답에 실어 화면까지 가는 모양 (DS 47-1).
 * 사유는 코드로만 보낸다(문장은 화면이 한 벌로 들고 있다 · DS 29-3).
 */
export interface SavedInfo {
  persisted: boolean;
  reason?: PersistReason;
}

/** 쓰기 결과를 응답에 실을 수 있는 모양으로. `null`(쓸 것이 없음)은 이미 디스크와 같다는 뜻이다. */
export function savedInfo(r: SaveResult | null): SavedInfo {
  if (!r) return { persisted: true };
  return r.ok ? { persisted: true } : { persisted: false, reason: r.reason };
}

/**
 * 대기 중인 디바운스 저장을 **즉시 실행**한다(종료 훅·테스트·백업 직전).
 * 타이머만 취소하고 넘어가면 마지막 변경이 소리 없이 사라진다.
 */
export function flushSaves(): void {
  const pending = [...timers.entries()];
  timers.clear();
  for (const [ns, p] of pending) {
    clearTimeout(p.timer);
    runSave(ns, p.produce);
  }
}

/** 테스트용 초기화 — 대기 저장을 버리고 상태를 비운다(드라이버는 유지). */
export function resetStorageState(): void {
  for (const [, p] of timers) clearTimeout(p.timer);
  timers.clear();
  status.clear();
}
