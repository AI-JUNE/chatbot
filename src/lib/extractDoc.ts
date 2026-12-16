/**
 * 답변 지식 가져오기 (채널톡 벤치마킹 7순위) — 웹페이지 1장, PDF, XLSX 에서 본문 글자만 뽑는다.
 * 뽑은 글은 기존 문서 등록 폼에 채워질 뿐이다. 나누기, 미리보기, 등록은 종전 경로가 한다.
 */
import { lookup as dnsLookup } from 'node:dns';
import { isIP } from 'node:net';
import http from 'node:http';
import https from 'node:https';
import { inflateRawSync } from 'node:zlib';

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

/** XLSX → 시트 순서대로, 한 행이 한 줄. 첫 행을 머리글로 보고 「머리글: 값」으로 적는다. */
export function xlsxToText(buf: Buffer): string {
  const files = unzip(buf, (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const shared = (files.get('xl/sharedStrings.xml')?.match(/<si>[\s\S]*?<\/si>/g) || []).map(xmlText);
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
        let val = type === 'inlineStr' ? xmlText(c) : v === undefined ? '' : type === 's' ? shared[Number(v)] ?? '' : decodeEntities(v);
        val = val.replace(/\s+/g, ' ').trim();
        if (col < 200) cells[col] = val;
      }
      if (cells.some(Boolean)) rows.push(cells);
    }
    if (!rows.length) continue;
    const [head, ...body] = rows;
    if (!body.length) { blocks.push(head.filter(Boolean).join(' ')); continue; }
    for (const r of body) {
      const lines: string[] = [];
      r.forEach((val, i) => { if (val) lines.push(head[i] ? `${head[i]}: ${val}` : val); });
      blocks.push(lines.join('\n'));
    }
  }
  return tidy(blocks.join('\n\n'));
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

export async function fileToText(name: string, buf: Buffer): Promise<{ title: string; text: string }> {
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
  throw new ExtractError('PDF 또는 XLSX 파일만 가져올 수 있습니다.');
}
