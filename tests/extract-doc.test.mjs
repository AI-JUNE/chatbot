// 지식 가져오기(채널톡 벤치마킹 7순위): 사내망 주소 차단, HTML 본문 추출, XLSX 행 추출.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { importLib } from './_compile.mjs';

const lib = () => importLib('extractDoc', []);

function zip(files) {
  const locals = [], central = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), data = deflateRawSync(Buffer.from(text));
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(data.length, 18); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    locals.push(l, n, data); central.push(c, n);
    off += 30 + n.length + data.length;
  }
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, ...central, e]);
}

test('가져오기: 사내망, 자기 자신, 메타데이터 주소는 공개 주소가 아니다', async () => {
  const m = await lib();
  for (const a of ['127.0.0.1', '10.0.0.5', '172.20.1.1', '192.168.0.1', '169.254.169.254', '100.100.1.1', '0.0.0.0', '::1', '::ffff:127.0.0.1', 'fe80::1', 'fd00::1', '2002:7f00:1::']) assert.equal(m.isPublicAddress(a), false, a);
  for (const a of ['8.8.8.8', '223.130.195.95', '2404:6800:4004:80a::200e']) assert.equal(m.isPublicAddress(a), true, a);
});

test('가져오기: http(s) 가 아니거나 포트·계정이 든 주소는 요청 전에 거절한다', async () => {
  const m = await lib();
  for (const u of ['file:///etc/passwd', 'ftp://example.com', 'http://user:pw@example.com', 'http://example.com:8080', 'http://127.0.0.1/', 'http://[::1]/', 'http://2130706433/', '그냥 글']) assert.throws(() => m.parsePageUrl(u), m.ExtractError, u);
  await assert.rejects(m.fetchPage('http://localhost/'), m.ExtractError);
});

test('가져오기: HTML 에서 제목과 본문만 뽑는다', async () => {
  const m = await lib();
  const r = m.htmlToText('<html><head><title>이용 안내</title><style>a{}</style></head><body><nav>메뉴</nav><h2>환불</h2><p>7일 안에 &amp; 미사용</p><script>alert(1)</script></body></html>');
  assert.equal(r.title, '이용 안내');
  assert.equal(r.text, '환불\n7일 안에 & 미사용');
});

test('가져오기: XLSX 는 머리글과 값으로 한 행씩 뽑는다', async () => {
  const m = await lib();
  const buf = zip({
    'xl/sharedStrings.xml': '<sst><si><t>질문</t></si><si><t>답변</t></si><si><t>운영시간</t></si><si><r><t>평일 </t></r><r><t>9시</t></r></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c></row><row r="3"><c r="B3" t="inlineStr"><is><t>값만</t></is></c></row></sheetData></worksheet>',
  });
  assert.equal(m.xlsxToText(buf), '질문: 운영시간\n답변: 평일 9시\n\n답변: 값만');
  assert.throws(() => m.xlsxToText(Buffer.from('엑셀 아님, 그냥 글자입니다 충분히 긴 내용')), m.ExtractError);
});
