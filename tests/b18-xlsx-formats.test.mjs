// B18 — 엑셀의 날짜, 시각, 퍼센트가 서식을 읽지 않아 46023, 0.375, 0.1 로 등록되어 손님에게 그대로 나가던 것.
// 빈 글자 항목(<si/>)을 세지 않아 뒤 값이 한 칸씩 밀리던 것도 함께. 기대값은 결과 보기 전에 적었다.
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

// 칸 서식: 0 일반, 1 날짜(14), 2 시각(20 h:mm), 3 날짜와 시각(22), 4 퍼센트(9), 5 퍼센트 소수 둘(10),
// 6 사용자 yyyy"년" m"월" d"일", 7 사용자 hh:mm, 8 사용자 0.0%, 9 사용자 #,##0"원"(수), 10 [h]:mm(지난 시간), 11 hh:mm:ss
const STYLES = `<styleSheet><numFmts count="5">
<numFmt numFmtId="164" formatCode="yyyy&quot;년&quot; m&quot;월&quot; d&quot;일&quot;"/>
<numFmt numFmtId="165" formatCode="hh:mm"/><numFmt numFmtId="166" formatCode="0.0%"/>
<numFmt numFmtId="167" formatCode="#,##0&quot;원&quot;"/><numFmt numFmtId="168" formatCode="[h]:mm"/></numFmts>
<cellXfs count="12"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="20"/><xf numFmtId="22"/><xf numFmtId="9"/><xf numFmtId="10"/>
<xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="166"/><xf numFmtId="167"/><xf numFmtId="168"/><xf numFmtId="21"/></cellXfs></styleSheet>`;

const sheet = (cells) => `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>항목</t></is></c><c r="B1" t="inlineStr"><is><t>값</t></is></c></row>${cells
  .map(([label, v, s], i) => `<row r="${i + 2}"><c r="A${i + 2}" t="inlineStr"><is><t>${label}</t></is></c><c r="B${i + 2}"${s === undefined ? '' : ` s="${s}"`}><v>${v}</v></c></row>`)
  .join('')}</sheetData></worksheet>`;

const valueOf = (text) => Object.fromEntries(text.split('\n\n').map((b) => {
  const [a, v] = b.split('\n');
  return [a.replace('항목: ', ''), v?.replace('값: ', '')];
}));

test('B18: 날짜, 시각, 날짜와 시각, 퍼센트, 소수 끝자리 오차를 읽는 글로', async () => {
  const m = await lib();
  const rows = [
    ['날짜', 46023, 1], ['여는 시각', 0.375, 2], ['닫는 시각', 0.83333333333333337, 7], ['날짜와 시각', 46023.75, 3],
    ['할인', 0.1, 4], ['할인 소수', 0.0725, 5], ['적립', 0.07, 4], ['한국어 날짜', 46023, 6], ['소수 퍼센트', 0.125, 8],
    ['가격', 20000, 9], ['서식 없음', 20000, 0], ['서식 칸 없음', 20000], ['끝자리 오차', '0.30000000000000004', 0],
    ['지난 시간', 1.5, 10], ['초까지', 0.5000115740740741, 11], ['1900-03-01', 61, 1], ['1900-02-28', 59, 1],
  ];
  const got = valueOf(m.xlsxToText(zip({ 'xl/styles.xml': STYLES, 'xl/worksheets/sheet1.xml': sheet(rows) })));
  assert.deepEqual(got, {
    '날짜': '2026-01-01', '여는 시각': '09:00', '닫는 시각': '20:00', '날짜와 시각': '2026-01-01 18:00',
    '할인': '10%', '할인 소수': '7.25%', '적립': '7%', '한국어 날짜': '2026-01-01', '소수 퍼센트': '12.5%',
    '가격': '20000', '서식 없음': '20000', '서식 칸 없음': '20000', '끝자리 오차': '0.3',
    '지난 시간': '36:00', '초까지': '12:00:01', '1900-03-01': '1900-03-01', '1900-02-28': '1900-02-28',
  });
});

test('B18: 1904 날짜 체계', async () => {
  const m = await lib();
  const wb = '<workbook><workbookPr date1904="1"/></workbook>';
  const got = valueOf(m.xlsxToText(zip({ 'xl/workbook.xml': wb, 'xl/styles.xml': STYLES, 'xl/worksheets/sheet1.xml': sheet([['날짜', 44561, 1], ['시각', 0.375, 2]]) })));
  assert.deepEqual(got, { '날짜': '2026-01-01', '시각': '09:00' });
});

test('B18: 빈 글자 항목(<si/>)을 세어 뒤 값이 밀리지 않는다', async () => {
  const m = await lib();
  const sst = '<sst><si><t>상품</t></si><si/><si><t>커트</t></si><si><t></t></si><si><t>염색</t></si></sst>';
  const ws = '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c></row><row r="3"><c r="A3" t="s"><v>1</v></c></row><row r="4"><c r="A4" t="s"><v>4</v></c></row></sheetData></worksheet>';
  assert.equal(m.xlsxToText(zip({ 'xl/sharedStrings.xml': sst, 'xl/worksheets/sheet1.xml': ws })), '상품: 커트\n\n상품: 염색');
});

test('B18: 서식 파일이 없거나 깨져도 수는 그대로, 글자 칸·논리값은 손대지 않는다', async () => {
  const m = await lib();
  const ws = sheet([['날짜', 46023, 1], ['시각', 0.375, 2]]);
  assert.deepEqual(valueOf(m.xlsxToText(zip({ 'xl/worksheets/sheet1.xml': ws }))), { '날짜': '46023', '시각': '0.375' });
  assert.deepEqual(valueOf(m.xlsxToText(zip({ 'xl/styles.xml': '<styleSheet><cellXfs', 'xl/worksheets/sheet1.xml': ws }))), { '날짜': '46023', '시각': '0.375' });
  // 서식 번호가 목록 밖이면 수 그대로
  assert.deepEqual(valueOf(m.xlsxToText(zip({ 'xl/styles.xml': STYLES, 'xl/worksheets/sheet1.xml': sheet([['밖', 46023, 99]]) }))), { '밖': '46023' });
  const str = '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>항목</t></is></c><c r="B1" t="inlineStr"><is><t>값</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>계산 글</t></is></c><c r="B2" t="str" s="1"><v>46023</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>논리</t></is></c><c r="B3" t="b" s="4"><v>1</v></c></row></sheetData></worksheet>';
  assert.deepEqual(valueOf(m.xlsxToText(zip({ 'xl/styles.xml': STYLES, 'xl/worksheets/sheet1.xml': str }))), { '계산 글': '46023', '논리': '1' });
});
