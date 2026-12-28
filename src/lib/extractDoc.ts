/**
 * 답변 지식 가져오기 (채널톡 벤치마킹 7순위) — 웹페이지 1장, PDF, XLSX, CSV, 글 파일(txt)에서 본문 글자만 뽑는다.
 * 뽑은 글은 기존 문서 등록 폼에 채워질 뿐이다. 나누기, 미리보기, 등록은 종전 경로가 한다.
 */
import { lookup as dnsLookup } from 'node:dns';
import { isIP } from 'node:net';
import http from 'node:http';
import https from 'node:https';
import { inflateRawSync } from 'node:zlib';
import { MAX_DOC_CHARS } from '@/lib/ingest';
import { readKnowledgePack, rejectedSummary } from '@/lib/knowledgePack';
import { kstDate } from '@/lib/kst';

export const MAX_PAGE_BYTES = 2 * 1024 * 1024;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_UNZIPPED_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 10_000;

export class ExtractError extends Error {}

/** 인터넷에 공개된 주소인가. 사내망, 이 서버 자신, 클라우드 메타데이터 주소는 가져오지 않는다. */
export function isPublicAddress(addr: string): boolean {
  if (isIP(addr) === 4) {
    const [a, b, c] = addr.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) return false;
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    return true;
  }
  if (isIP(addr) === 6) {
    // 전 세계 유니캐스트(2000::/3)만 허용하고, IPv4 를 품는 6to4 와 Teredo 는 막는다.
    const x = addr.toLowerCase();
    if (!/^[23][0-9a-f]{3}:/.test(x)) return false;
    return !/^(2002:|2001:0*:)/.test(x);
  }
  return false;
}

export function parsePageUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new ExtractError('주소 형식을 확인해 주세요. 예: https://example.com/guide'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new ExtractError('http 또는 https 로 시작하는 주소만 가져올 수 있습니다.');
  if (u.username || u.password || u.port) throw new ExtractError('계정 정보나 포트 번호가 든 주소는 가져올 수 없습니다.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && !isPublicAddress(host)) throw new ExtractError('인터넷에 공개된 주소만 가져올 수 있습니다.');
  return u;
}

interface Got { status: number; location: string; type: string; body: Buffer }

function getOnce(u: URL): Promise<Got> {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'https:' ? https : http).get(u, {
      headers: { 'User-Agent': 'GowonChat-KBImport/1.0', Accept: 'text/html,text/plain' },
      // 이름을 푸는 자리에서 검사한다 — 검사한 주소와 실제로 붙는 주소가 같아야 한다.
      lookup: (hostname, opts, cb) => {
        dnsLookup(hostname, { all: true }, (err, list) => {
          if (err) return (cb as (e: Error) => void)(err);
          if (!list.length || list.some((a) => !isPublicAddress(a.address))) return (cb as (e: Error) => void)(new ExtractError('인터넷에 공개된 주소만 가져올 수 있습니다.'));
          if ((opts as { all?: boolean }).all) return (cb as unknown as (e: null, a: typeof list) => void)(null, list);
          cb(null, list[0].address, list[0].family);
        });
      },
    }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (d: Buffer) => {
        size += d.length;
        if (size > MAX_PAGE_BYTES) { req.destroy(new ExtractError('페이지가 너무 큽니다(2MB 초과). 필요한 부분을 복사해 본문 칸에 붙여 주세요.')); return; }
        chunks.push(d);
      });
      res.on('end', () => { clearTimeout(timer); resolve({ status: res.statusCode || 0, location: String(res.headers.location || ''), type: String(res.headers['content-type'] || ''), body: Buffer.concat(chunks) }); });
      res.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new ExtractError('10초 안에 응답이 없습니다. 주소를 확인해 주세요.')), TIMEOUT_MS);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·' };
function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function tidy(s: string): string {
  return s.replace(/[ \t ]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function htmlToText(html: string): { title: string; text: string } {
  const title = tidy(decodeEntities((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || '').replace(/<[^>]*>/g, '')));
  let s = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|template|svg|head|nav|footer)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  s = s.replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, '\n\n$1\n')
    .replace(/<\/(p|div|section|article|li|tr|table|ul|ol|blockquote)>|<br\s*\/?>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' ')
    .replace(/<[^>]*>/g, '');
  return { title, text: tidy(decodeEntities(s)) };
}

const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, '');

export async function fetchPage(raw: string): Promise<{ title: string; text: string }> {
  let u = parsePageUrl(raw);
  const host = bareHost(u.hostname);
  for (let hop = 0; hop < 4; hop++) {
    let got: Got;
    try { got = await getOnce(u); } catch (e) {
      if (e instanceof ExtractError) throw e;
      throw new ExtractError('페이지에 연결하지 못했습니다. 주소를 확인해 주세요.');
    }
    if (got.status >= 300 && got.status < 400 && got.location) {
      u = parsePageUrl(new URL(got.location, u).toString());
      if (bareHost(u.hostname) !== host) throw new ExtractError(`다른 사이트(${u.hostname})로 넘어가는 주소입니다. 최종 주소를 직접 입력해 주세요.`);
      continue;
    }
    if (got.status !== 200) throw new ExtractError(`페이지를 열지 못했습니다(응답 ${got.status}).`);
    if (!/^text\/(html|plain)/i.test(got.type)) throw new ExtractError('글로 된 웹페이지가 아닙니다. PDF 나 엑셀은 파일로 올려 주세요.');
    const head = got.body.subarray(0, 2048).toString('latin1');
    const charset = /charset=["']?([\w-]+)/i.exec(got.type)?.[1] || /charset=["']?([\w-]+)/i.exec(head)?.[1] || 'utf-8';
    let decoded: string;
    try { decoded = new TextDecoder(charset).decode(got.body); } catch { decoded = got.body.toString('utf-8'); }
    return /^text\/plain/i.test(got.type) ? { title: '', text: tidy(decoded) } : htmlToText(decoded);
  }
  throw new ExtractError('주소가 계속 다른 곳으로 넘어갑니다. 최종 주소를 직접 입력해 주세요.');
}

/** ZIP 에서 이름이 맞는 항목만 푼다(XLSX 용). 푼 크기의 합에 상한을 둔다. */
function unzip(buf: Buffer, want: (name: string) => boolean): Map<string, string> {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new ExtractError('엑셀 파일을 읽지 못했습니다. .xlsx 파일인지 확인해 주세요.');
  const count = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  const out = new Map<string, string>();
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new ExtractError('엑셀 파일이 손상돼 있습니다.');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const skip = buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf-8', p + 46, p + 46 + nlen);
    p += 46 + nlen + skip;
    if (!want(name)) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    let data: Buffer;
    try {
      data = method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: MAX_UNZIPPED_BYTES - total });
    } catch { throw new ExtractError('엑셀 내용이 너무 크거나 손상돼 있습니다.'); }
    total += data.length;
    if (total >= MAX_UNZIPPED_BYTES) throw new ExtractError('엑셀 내용이 너무 큽니다.');
    out.set(name, data.toString('utf-8'));
  }
  return out;
}

const xmlText = (xml: string) => decodeEntities((xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').match(/<t(?:\s[^>]*)?>[\s\S]*?<\/t>/g) || []).map((t) => t.replace(/<[^>]*>/g, '')).join(''));

/**
 * 칸 서식 하나가 무엇을 보이는가 (B18). 엑셀은 날짜·시각·퍼센트를 수로 적고 서식으로만 보이므로, 서식을 읽지 않으면
 * 날짜는 46023, 여는 시각은 0.375, 할인 10%는 0.1 로 등록되어 손님에게 그대로 나갔다.
 */
type CellKind = { kind: 'date' | 'time' | 'datetime'; seconds: boolean; elapsed: boolean } | { kind: 'percent'; decimals: number } | null;

/** 기본 서식 번호(엑셀 규격 18.8.30, 한국어판의 27~36·50~58 날짜 포함). */
function builtinKind(id: number): CellKind {
  if (id === 9) return { kind: 'percent', decimals: 0 };
  if (id === 10) return { kind: 'percent', decimals: 2 };
  if ((id >= 14 && id <= 17) || (id >= 27 && id <= 31) || (id >= 34 && id <= 36) || (id >= 50 && id <= 58)) return { kind: 'date', seconds: false, elapsed: false };
  if (id === 18 || id === 20 || id === 32) return { kind: 'time', seconds: false, elapsed: false };
  if (id === 19 || id === 21 || id === 33 || id === 45 || id === 47) return { kind: 'time', seconds: true, elapsed: false };
  if (id === 46) return { kind: 'time', seconds: true, elapsed: true };
  if (id === 22) return { kind: 'datetime', seconds: false, elapsed: false };
  return null;
}

/** 사용자 서식 글(`yyyy-mm-dd`, `h:mm`, `0.0%`)을 읽는다. 따옴표 글자·역슬래시 글자·[색]·[$-412] 는 서식 글자가 아니다. */
function customKind(code: string): CellKind {
  const section = code.split(';')[0];
  const bare = section.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[(?![hms]+\])[^\]]*\]/gi, '');
  if (bare.includes('%')) return { kind: 'percent', decimals: (/\.(0+)/.exec(bare)?.[1].length) ?? 0 };
  const hasTime = /[hs]/i.test(bare);
  // 「m」은 달도 되고 분도 된다 — 시·초가 함께 있으면 분, 수 자리(#, 0)가 없고 혼자면 달(`mmm`).
  const hasDate = /[yd]/i.test(bare) || (/m/i.test(bare) && !hasTime && !/[#0?]/.test(bare));
  const seconds = /s/i.test(bare);
  const elapsed = /\[h+\]|\[m+\]/i.test(bare);
  if (hasDate && hasTime) return { kind: 'datetime', seconds, elapsed: false };
  if (hasDate) return { kind: 'date', seconds: false, elapsed: false };
  if (hasTime) return { kind: 'time', seconds, elapsed };
  return null;
}

const attr = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];

/** `xl/styles.xml` 의 칸 서식 목록 → 서식 번호(`s="n"`)마다 무엇을 보이는가. 서식 파일이 없으면 빈 목록(모두 수 그대로). */
function cellKinds(styles: string | undefined): CellKind[] {
  if (!styles) return [];
  const custom = new Map<number, string>();
  for (const f of styles.match(/<numFmt\b[^>]*>/g) || []) {
    const id = Number(attr(f, 'numFmtId'));
    const code = attr(f, 'formatCode');
    if (Number.isFinite(id) && code !== undefined) custom.set(id, decodeEntities(code));
  }
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? '';
  return (xfs.match(/<xf\b[^>]*>/g) || []).map((xf) => {
    const id = Number(attr(xf, 'numFmtId') ?? 0);
    const code = custom.get(id);
    return code !== undefined ? customKind(code) : builtinKind(id);
  });
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * 엑셀의 날짜 수(일 단위, 소수는 하루 안의 시각)를 글로 (B18).
 * 1900 체계는 엑셀이 1900-02-29 를 있는 날로 세므로 60 앞뒤로 기준일이 하루 다르다. 1904 체계는 1904-01-01 이 0 이다.
 * 시각은 초 단위로 반올림한다(0.375 가 0.37499999… 로 적혀도 09:00).
 */
function serialToText(serial: number, kind: Exclude<CellKind, null | { kind: 'percent' }>, date1904: boolean): string {
  let days = Math.floor(serial);
  let secs = Math.round((serial - days) * 86400);
  if (secs >= 86400) { days += 1; secs -= 86400; }
  const time = () => {
    const h = kind.elapsed ? Math.floor((Math.round(serial * 86400)) / 3600) : Math.floor(secs / 3600);
    const t = `${pad(h)}:${pad(Math.floor((secs % 3600) / 60))}`;
    return kind.seconds ? `${t}:${pad(secs % 60)}` : t;
  };
  if (kind.kind === 'time') return time();
  const base = date1904 ? Date.UTC(1904, 0, 1) : days < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30);
  const d = new Date(base + days * 86400000);
  const date = date1904 || days !== 60 ? `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` : '1900-02-29';
  return kind.kind === 'date' ? date : `${date} ${time()}`;
}

/** 서식이 있으면 사람이 읽는 글로, 없으면 수 그대로(끝자리 오차 `0.30000000000000004` 만 15자리로 다듬는다). */
function numberText(v: string, kind: CellKind, date1904: boolean): string {
  const n = Number(v);
  if (!v.trim() || !Number.isFinite(n)) return v;
  if (kind?.kind === 'percent') {
    const p = Number((n * 100).toFixed(Math.min(kind.decimals, 10)));
    return `${kind.decimals ? p.toFixed(kind.decimals) : String(p)}%`;
  }
  if (kind && n >= 0 && n < 2958466) return serialToText(n, kind, date1904);
  return /[.eE]/.test(v) ? String(Number(n.toPrecision(15))) : v;
}

/** XLSX → 시트 순서대로, 한 행이 한 줄. 첫 행을 머리글로 보고 「머리글: 값」으로 적는다. */
export function xlsxToText(buf: Buffer): string {
  const files = unzip(buf, (n) => n === 'xl/sharedStrings.xml' || n === 'xl/styles.xml' || n === 'xl/workbook.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  // 빈 글자 항목(`<si/>`)도 한 칸이다 — 세지 않으면 뒤 값이 한 칸씩 밀린다(B18).
  const shared = (files.get('xl/sharedStrings.xml')?.match(/<si\b[^>]*?(?:\/>|>[\s\S]*?<\/si>)/g) || []).map(xmlText);
  const kinds = cellKinds(files.get('xl/styles.xml'));
  const date1904 = /<workbookPr\b[^>]*\bdate1904="(?:1|true)"/.test(files.get('xl/workbook.xml') ?? '');
  const names = [...files.keys()].filter((n) => n.startsWith('xl/worksheets/')).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  const blocks: string[] = [];
  for (const name of names) {
    const rows: string[][] = [];
    for (const row of files.get(name)!.match(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g) || []) {
      const cells: string[] = [];
      for (const c of row.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []) {
        const ref = /\br="([A-Z]+)\d+"/.exec(c)?.[1];
        let col = cells.length;
        if (ref) col = [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
        const type = /\bt="(\w+)"/.exec(c)?.[1];
        const v = /<v>([\s\S]*?)<\/v>/.exec(c)?.[1];
        const ctag = /^<c\b[^>]*>/.exec(c)?.[0] ?? c;
        const style = attr(ctag, 's');
        let val = type === 'inlineStr' ? xmlText(c) : v === undefined ? '' : type === 's' ? shared[Number(v)] ?? ''
          : !type || type === 'n' ? numberText(decodeEntities(v), style === undefined ? null : kinds[Number(style)] ?? null, date1904)
          : decodeEntities(v);
        val = val.replace(/\s+/g, ' ').trim();
        if (col < 200) cells[col] = val;
      }
      if (cells.some(Boolean)) rows.push(cells);
    }
    blocks.push(...rowBlocks(rows));
  }
  return tidy(blocks.join('\n\n'));
}

/** 표의 행들 → 첫 행을 머리글로 보고 행마다 「머리글: 값」 덩이(엑셀과 CSV 가 같은 모양이다). */
function rowBlocks(rows: string[][]): string[] {
  if (!rows.length) return [];
  const [head, ...body] = rows;
  if (!body.length) return [head.filter(Boolean).join(' ')];
  return body.map((r) => {
    const lines: string[] = [];
    r.forEach((val, i) => { if (val) lines.push(head[i] ? `${head[i]}: ${val}` : val); });
    return lines.join('\n');
  }).filter(Boolean);
}

/**
 * 글 파일의 글자 체계를 가린다. 한국어판 엑셀과 메모장은 CSV·txt 를 흔히 CP949(EUC-KR)로 저장하므로,
 * UTF-8 로 읽어 깨지면 EUC-KR 로 다시 읽는다. 맨 앞의 BOM 은 뗀다.
 */
export function decodeTextFile(buf: Buffer): string {
  // 다시 봄(12-29): 메모장 「유니코드」와 엑셀 「유니코드 텍스트」는 UTF-16 이다 — BOM 을 보지 않으면 EUC-KR 로 읽어 깨진 글이 등록됐다.
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf.subarray(2));
  if (buf[0] === 0xfe && buf[1] === 0xff) {
    const le = Buffer.alloc(buf.length - 2 - ((buf.length - 2) % 2));
    for (let i = 0; i + 1 < le.length; i += 2) { le[i] = buf[i + 3]; le[i + 1] = buf[i + 2]; }
    return new TextDecoder('utf-16le').decode(le);
  }
  const bytes = buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? buf.subarray(3) : buf;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try { return new TextDecoder('euc-kr').decode(bytes); } catch { return new TextDecoder('utf-8').decode(bytes); }
  }
}

/**
 * CSV(쉼표, 탭이면 탭) → 행 배열. 따옴표 안의 쉼표·줄바꿈과 `""` 를 읽는다.
 * `tab` 이 참이면(.tsv) 첫 줄에 쉼표가 있어도 탭으로 나눈다(「가격(원, 부가세 포함)」 머리글이 갈리지 않게).
 */
export function parseCsv(text: string, tab = false): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = tab || (!first.includes(',') && first.includes('\t')) ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows
    .map((r) => r.slice(0, 200).map((v) => v.replace(/\s+/g, ' ').trim()))
    .filter((r) => r.some(Boolean));
}

/** CSV → 엑셀과 같은 「머리글: 값」 글. */
export function csvToText(buf: Buffer, tab = false): string {
  return tidy(rowBlocks(parseCsv(decodeTextFile(buf), tab)).join('\n\n'));
}

export async function pdfToText(buf: Buffer): Promise<string> {
  try {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(buf)), { mergePages: false });
    return tidy(text.join('\n\n'));
  } catch {
    throw new ExtractError('PDF 를 읽지 못했습니다. 암호가 걸려 있거나 손상된 파일인지 확인해 주세요.');
  }
}

export async function fileToText(name: string, buf: Buffer): Promise<{ title: string; text: string; note?: string }> {
  if (buf.length > MAX_FILE_BYTES) throw new ExtractError('파일이 너무 큽니다(5MB 초과). 나눠서 올려 주세요.');
  const title = name.replace(/\.[^.]+$/, '');
  if (/\.pdf$/i.test(name)) {
    const text = await pdfToText(buf);
    if (!text) throw new ExtractError('PDF 에 글자가 없습니다. 스캔한 그림 파일이면 내용을 본문 칸에 직접 붙여 주세요.');
    return { title, text };
  }
  if (/\.xlsx$/i.test(name)) {
    const text = xlsxToText(buf);
    if (!text) throw new ExtractError('엑셀에서 내용을 찾지 못했습니다.');
    return { title, text };
  }
  // 한국어판 엑셀의 「CSV 로 저장」과 메모장 글도 받는다 — 처음 온 고객이 가진 자료가 흔히 이 꼴이다.
  if (/\.(csv|tsv)$/i.test(name)) {
    const text = csvToText(buf, /\.tsv$/i.test(name));
    if (!text) throw new ExtractError('CSV 에서 내용을 찾지 못했습니다.');
    return { title, text };
  }
  if (/\.(txt|md)$/i.test(name)) {
    const text = tidy(decodeTextFile(buf).replace(/\r\n?/g, '\n'));
    if (!text) throw new ExtractError('글 파일에 내용이 없습니다.');
    return { title, text };
  }
  // 지식 검색이 내보낸 지식 묶음(JSON) — 묶음 꼴만 먼저 보고, 문서마다 빼는 까닭은 미리보기에서 보인다 (B6).
  if (/\.json$/i.test(name)) return packFileToText(decodeTextFile(buf));
  if (/\.(xls|hwp|hwpx|docx?|pptx?)$/i.test(name)) {
    throw new ExtractError('이 파일 형식은 바로 읽지 못합니다. 엑셀은 xlsx 나 CSV 로, 문서는 PDF 로 저장해 올리거나 내용을 본문 칸에 붙여 주세요.');
  }
  throw new ExtractError('PDF, 엑셀(xlsx), CSV, 글 파일(txt), 지식 묶음(json)만 가져올 수 있습니다.');
}

/**
 * 지식 묶음 파일 글 → 본문 칸에 채울 글. 묶음 꼴이 틀리면 까닭을 말하고 채우지 않는다.
 * 본문 칸 상한을 넘으면 잘린 JSON 이 되므로 자르지 않고 나누어 내보내라고 한다.
 */
export function packFileToText(raw: string): { title: string; text: string; note: string } {
  const check = readKnowledgePack(raw, kstDate());
  if (!check.ok) throw new ExtractError(check.problems[0] || '지식 묶음을 읽지 못했습니다.');
  const text = JSON.stringify(JSON.parse(raw), null, 1);
  if (text.length > MAX_DOC_CHARS) throw new ExtractError(`지식 묶음이 ${MAX_DOC_CHARS.toLocaleString('ko-KR')}자를 넘어 한 번에 올릴 수 없습니다. 지식 검색에서 나누어 내보내세요.`);
  const left = check.rejected.length ? ` ${check.rejected.length}건은 등록하지 않습니다(${rejectedSummary(check.rejected)}).` : '';
  return {
    title: `지식 묶음 ${check.exportedAt}`,
    text,
    note: `지식 묶음에서 문서 ${check.docs.length}건을 읽었습니다.${left} 「미리보기」로 확인한 뒤 등록하세요.`,
  };
}
