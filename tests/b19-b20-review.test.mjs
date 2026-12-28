// B19·B20 다시 봄(12-29) — 처음 보는 눈으로 다시 읽고 경계값을 잼. 기대값은 결과 보기 전에 적었다.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { importLib, compileLibs } from './_compile.mjs';

const lib = () => importLib('extractDoc', []);

const NAMES = ['chat', 'storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit', 'http', 'num', 'text'];
let dir = null;
const chatLib = (name) => {
  dir ??= compileLibs(NAMES);
  return import(pathToFileURL(path.join(dir, `${name}.mjs`)).href);
};

async function fresh(doc) {
  process.env.STORAGE_DRIVER = 'memory';
  const store = await chatLib('adminStore');
  const ingest = await chatLib('ingest');
  store.resetKB();
  if (doc) store.bulkUpsertKB(ingest.ingestDocument(doc, { title: '우리 가게 안내', category: '문서', maxChars: 500 }).candidates.map(({ chunkIndex, ...e }) => e));
  return { chat: await chatLib('chat') };
}

test('B19 다시 봄: 올린 문서의 두 대목이 동점이어도 고원 기본 자료가 대신 답하지 않는다', async () => {
  const doc = ['# 결제 안내', '카드 결제는 모든 카드가 됩니다.', '', '# 멤버십', '멤버십 카드는 매장에서 만들 수 있습니다.', '', '# 주차', '건물 뒤 2대입니다.'].join('\n');
  const { chat } = await fresh(doc);
  const r = chat.previewReply('카드 되나요');
  assert.equal(/결제 방법/.test(r.reply), false, `기본 자료가 답함: ${r.reply}`);
  // 답하지 못하면 문서의 두 대목을 후보로 보인다(기본 자료 후보가 끼지 않음)
  if (r.source !== 'kb') {
    const ids = (r.suggestions ?? []).map((s) => s.id);
    assert.ok(ids.length && ids.every((id) => id.startsWith('doc_')), `후보: ${JSON.stringify(r.suggestions)}`);
  }
  // 문서가 없으면 기본 자료 그대로
  const { chat: c2 } = await fresh(null);
  assert.match(c2.previewReply('카드 되나요').reply, /결제 방법/);
});

const utf16le = (s) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]);
const utf16be = (s) => {
  const le = Buffer.from(s, 'utf16le');
  const be = Buffer.alloc(le.length);
  for (let i = 0; i + 1 < le.length; i += 2) { be[i] = le[i + 1]; be[i + 1] = le[i]; }
  return Buffer.concat([Buffer.from([0xfe, 0xff]), be]);
};

test('B20 다시 봄: 메모장 「유니코드」·엑셀 「유니코드 텍스트」(UTF-16, BOM) 글이 깨지지 않는다', async () => {
  const m = await lib();
  // 고치기 전: BOM 을 보지 않아 EUC-KR 로 다시 읽어 깨진 글이 그대로 등록됐다.
  assert.equal((await m.fileToText('안내.txt', utf16le('영업시간 10시~20시\r\n주차 2대'))).text, '영업시간 10시~20시\n주차 2대');
  assert.equal((await m.fileToText('안내.txt', utf16be('주차 2대'))).text, '주차 2대');
  // 엑셀의 「유니코드 텍스트」는 탭으로 나눈 표다 — CSV 로 올리면 엑셀과 같은 「머리글: 값」.
  assert.equal((await m.fileToText('가격.csv', utf16le('상품\t가격\r\n커트\t20,000원\r\n'))).text, '상품: 커트\n가격: 20,000원');
  assert.equal(m.decodeTextFile(utf16le('')), '');
});

test('B20 다시 봄: .tsv 는 첫 줄에 쉼표가 있어도 탭으로 나눈다', async () => {
  const m = await lib();
  const r = await m.fileToText('a.tsv', Buffer.from('상품\t가격(원, 부가세 포함)\n커트\t20,000\n'));
  assert.equal(r.text, '상품: 커트\n가격(원, 부가세 포함): 20,000');
  // .csv 는 종전 그대로(첫 줄에 쉼표가 있으면 쉼표)
  assert.equal((await m.fileToText('a.csv', Buffer.from('상품,가격\n커트,"20,000원"\n'))).text, '상품: 커트\n가격: 20,000원');
});
