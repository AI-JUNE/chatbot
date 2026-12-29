/**
 * 관리 화면에서 고치는 답변 설정 (채널톡 벤치마킹 8순위): 최대 답변 길이, 되묻기 문구, 공감 한 줄.
 *
 * 모든 값의 기본은 「꺼짐」이다 — 설정을 한 번도 저장하지 않은 배포본은 종전과 똑같이 답한다.
 * 기본 구성에만 적용한다(고객사 프리셋 대화는 자기 프리셋을 따른다).
 */
import { loadJson, saveNow, savedInfo, scheduleSave, type SavedInfo } from '@/lib/storage';
import { toNfc } from '@/lib/normalize';
import { sentenceEndAt } from '@/lib/prose';

export const SETTINGS_NS = 'botsettings';

export interface BotSettings {
  /** 규칙·자료 답변의 최대 글자 수. 0 이면 제한 없음. */
  maxLength: number;
  /** 낱말 하나만 와서 답을 못 찾았을 때 되묻는 문구. 비어 있으면 기본 안내. */
  clarify: string;
  /** 불편·변경 문의의 답 앞에 붙이는 한 줄. 비어 있으면 붙이지 않는다. */
  empathy: string;
}

export const LINE_LEN = 200;
export const LENGTH_MIN = 80;
export const LENGTH_MAX = 2000;

const DEFAULTS: BotSettings = { maxLength: 0, clarify: '', empathy: '' };
let current: BotSettings = { ...DEFAULTS };

export function getSettings(): BotSettings {
  return { ...current };
}

export function parseSettings(input: unknown): { ok: true; value: BotSettings } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: '설정 내용을 읽지 못했습니다.' };
  const o = input as Record<string, unknown>;
  const line = (v: unknown) => (typeof v === 'string' ? toNfc(v).trim() : '');
  const clarify = line(o.clarify);
  const empathy = line(o.empathy);
  if (clarify.length > LINE_LEN || empathy.length > LINE_LEN) return { ok: false, error: `문구는 ${LINE_LEN}자까지 적어 주세요.` };
  const n = o.maxLength === undefined || o.maxLength === '' ? 0 : Number(o.maxLength);
  if (!Number.isInteger(n) || (n !== 0 && (n < LENGTH_MIN || n > LENGTH_MAX))) return { ok: false, error: `최대 답변 길이는 비우거나 ${LENGTH_MIN}~${LENGTH_MAX} 사이 숫자로 적어 주세요.` };
  return { ok: true, value: { maxLength: n, clarify, empathy } };
}

/**
 * B17: 「저장했습니다」라고 말하기 전에 보관을 끝내고 결과를 돌려준다 — 종전에는 보관이 실패해도 화면이 저장했다고 했고
 * 다시 켜면 설정이 사라졌다(답변 지식과 같은 `saveNow` 방식).
 */
export function saveSettings(input: unknown): { ok: true; value: BotSettings; saved: SavedInfo } | { ok: false; error: string } {
  const r = parseSettings(input);
  if (!r.ok) return r;
  current = r.value;
  scheduleSave(SETTINGS_NS, () => getSettings());
  return { ok: true, value: getSettings(), saved: savedInfo(saveNow(SETTINGS_NS)) };
}

export function resetSettings(): void {
  current = { ...DEFAULTS };
}

/**
 * 빼면 손님이 손해를 보는 문장 — 예외(단, 다만, 제외, 불가, 되지 않습니다)와 금액·추가 요금 (B32).
 * 종전에는 최대 길이를 80자로 두면 「단, 포장을 뜯은 상품은 환불되지 않습니다」가, 100자로 두어도
 * 「금요일과 토요일은 40,000원이 추가됩니다」가 표시 없이 빠졌다.
 */
// B32 다시 봄: 「단」은 낱말 처음일 때만(「하단 버튼」, 「판단 기준」, 「간단 문의」는 예외 문장이 아니다),
// 「할 수 없습니다」, 「제한됩니다」, 「드리지 않습니다」, 「금지」도 빼면 손해인 문장이다.
const MUST_KEEP_RE = /((?:^|[\s(「"'·])단[,\s]|다만|제외|불가|되지\s*않|안\s*됩니다|수\s*없|않습니다|않아요|금지|제한|추가\s*(요금|금액|비용|됩)|별도|할증|위약금|\d[\d,]*\s*원|\d+\s*만\s*원)/;

/**
 * 문장 경계에서만 줄인다. 상한 안에 끝나는 문장이 하나도 없으면 그대로 둔다(말허리를 자르지 않는다).
 * 예외·금액 문장(`MUST_KEEP_RE`)은 상한을 넘더라도 남기고, 그 자리를 다른 문장에서 줄인다 (B32).
 */
export function shortenAtSentence(text: string, max: number): string {
  if (!max || text.length <= max) return text;
  const ends: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const end = text[i] === '\n' ? i : sentenceEndAt(text, i);
    if (end && end > (ends[ends.length - 1] ?? 0)) ends.push(end);
  }
  if (!ends.length || ends[0] > max) return text;
  if (ends[ends.length - 1] < text.length) ends.push(text.length);
  const parts = ends.map((e, k) => text.slice(k ? ends[k - 1] : 0, e));
  const size = (p: string) => p.trim().length + 1;
  const must = parts.map((p, k) => k === 0 || MUST_KEEP_RE.test(p));
  let used = parts.reduce((acc, p, k) => acc + (must[k] ? size(p) : 0), 0);
  const keep = [...must];
  for (let k = 1; k < parts.length; k++) {
    if (keep[k]) continue;
    // 앞에서부터 차례로 채운다 — 한 문장이 안 들어가면 그 뒤의 보통 문장도 넣지 않는다(순서가 흐트러진 글을 만들지 않는다).
    if (used + size(parts[k]) > max) break;
    keep[k] = true;
    used += size(parts[k]);
  }
  if (keep.every(Boolean)) return text;
  // 문장 사이의 띄움·줄바꿈은 원문 그대로 둔다(각 조각의 앞머리가 그 띄움이다).
  return parts
    .filter((_p, k) => keep[k])
    .join('')
    .trim();
}

const EMPATHY_INTENTS = new Set(['trouble', 'refund', 'cancel', 'delivery', 'reservation_change']);

interface Styled { reply: string; intent: string; source: string; ticketId?: string; suggestions?: unknown[] }

/** 결정적 답변에 설정을 입힌다. 접수가 일어난 턴, 접수 폼, 연락처 흐름은 건드리지 않는다. */
export function applyAnswerStyle<T extends Styled>(text: string, result: T, settings: BotSettings = current): T {
  if (result.ticketId) return result;
  if (result.source === 'fallback') {
    const bare = text.trim();
    const oneWord = bare.length > 0 && bare.length <= 12 && !/\s/.test(bare);
    if (settings.clarify && oneWord && !result.suggestions?.length) return { ...result, reply: settings.clarify };
    return result;
  }
  if (result.source !== 'rule' && result.source !== 'kb') return result;
  let reply = shortenAtSentence(result.reply, settings.maxLength);
  if (settings.empathy && EMPATHY_INTENTS.has(result.intent)) reply = `${settings.empathy}\n${reply}`;
  return reply === result.reply ? result : { ...result, reply };
}

(function loadPersisted() {
  const r = loadJson(SETTINGS_NS);
  if (!r.ok) return;
  const p = parseSettings(r.data);
  if (p.ok) current = p.value;
})();
