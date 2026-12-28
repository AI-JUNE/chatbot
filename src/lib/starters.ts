/**
 * 추천 질문 편집 (채널톡 벤치마킹 6순위).
 *
 * 첫 화면에 뜨는 추천 질문 버튼을 관리 화면에서 정한다. 고객사(테넌트)별로 따로 저장하고,
 * 저장된 목록이 없으면 종전 동작(등록된 FAQ 앞 4건)을 그대로 쓴다.
 * 목록에는 질문 문장만 있고 고객 정보는 없다(`starters`, pii: false) — 전화번호나 이메일이 든 문장은 저장하지 않는다.
 */
import { loadJson, saveNow, savedInfo, scheduleSave, type SavedInfo } from '@/lib/storage';
import { maskPii } from '@/lib/pii';
import { cut } from '@/lib/limits';
import { isValidTenantId } from '@/lib/tenants';
import { toNfc } from '@/lib/normalize';

export const STARTER_NS = 'starters';
/** 위젯이 한 번에 보이는 개수와 같다. */
export const MAX_STARTERS = 4;
/** 버튼 한 개의 글자 수 — 375px 폭에서 두 줄을 넘기지 않는 길이. */
export const STARTER_LEN = 40;

/** 기본 구성(고원)의 열쇠. */
const DEFAULT_KEY = '';

let store: Record<string, string[]> = {};

function keyOf(tenant: string | null | undefined): string {
  return tenant ? tenant : DEFAULT_KEY;
}

/** 저장된 추천 질문. 없으면 빈 목록. */
export function getStarters(tenant: string | null | undefined): string[] {
  return [...(store[keyOf(tenant)] ?? [])];
}

/** 저장된 목록이 있으면 그 목록, 없으면 null(= 종전 동작). */
export function starterOverride(tenant: string | null | undefined): string[] | null {
  const list = store[keyOf(tenant)];
  return list && list.length ? [...list] : null;
}

export function normalizeStarter(text: unknown): string {
  return typeof text === 'string' ? toNfc(text).replace(/\s+/g, ' ').trim() : '';
}

/** 추천으로 올릴 수 있는 문장인가 — 비어 있지 않고, 길이 안이고, 연락처가 없다. */
export function isUsableStarter(text: string): boolean {
  return Boolean(text) && text.length <= STARTER_LEN && !maskPii(text).masked;
}

export type StarterSaveResult = { ok: true; starters: string[]; saved: SavedInfo } | { ok: false; error: string };

/** 한 고객사의 목록을 통째로 바꿔 저장한다. 한 줄이라도 어긋나면 아무것도 바꾸지 않는다. 빈 목록은 「종전 동작으로 되돌리기」다. */
export function saveStarters(tenant: unknown, input: unknown): StarterSaveResult {
  let key = DEFAULT_KEY;
  if (typeof tenant === 'string' && tenant.trim()) {
    if (!isValidTenantId(tenant.trim())) return { ok: false, error: '고객사가 올바르지 않습니다.' };
    key = tenant.trim();
  }
  if (!Array.isArray(input)) return { ok: false, error: '추천 질문 목록 형식이 올바르지 않습니다.' };
  if (input.length > MAX_STARTERS) return { ok: false, error: `추천 질문은 ${MAX_STARTERS}건까지 저장할 수 있습니다.` };
  const next: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < input.length; i++) {
    const text = normalizeStarter(input[i]);
    if (!text) return { ok: false, error: `${i + 1}번째 줄이 비어 있습니다.` };
    if (text.length > STARTER_LEN) return { ok: false, error: `${i + 1}번째 줄은 ${STARTER_LEN}자 이내로 적어 주세요.` };
    if (maskPii(text).masked) return { ok: false, error: `${i + 1}번째 줄에 전화번호나 이메일이 있습니다. 연락처 없이 적어 주세요.` };
    const dup = text.toLowerCase();
    if (seen.has(dup)) return { ok: false, error: `${i + 1}번째 줄이 앞의 줄과 같습니다.` };
    seen.add(dup);
    next.push(cut(text, STARTER_LEN));
  }
  if (next.length) store[key] = next;
  else delete store[key];
  scheduleSave(STARTER_NS, exportStarters);
  // B17: 보관을 지금 끝내고 결과를 돌려준다 — 실패하면 화면이 「보관되지 않았습니다」를 보인다.
  return { ok: true, starters: [...next], saved: savedInfo(saveNow(STARTER_NS)) };
}

function exportStarters() {
  return { version: 1, lists: store };
}

export function resetStarters(): void {
  store = {};
}

(function loadPersisted() {
  const r = loadJson(STARTER_NS);
  if (!r.ok || !r.data || typeof r.data !== 'object') return;
  const lists = (r.data as { lists?: unknown }).lists;
  if (!lists || typeof lists !== 'object') return;
  for (const [k, v] of Object.entries(lists as Record<string, unknown>)) {
    if (Array.isArray(v)) saveStarters(k, v);
  }
})();
