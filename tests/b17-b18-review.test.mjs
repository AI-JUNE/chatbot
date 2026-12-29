// B17·B18 다시 봄(12-29) — 처음 보는 눈으로 경계값을 다시 잼. 기대값은 결과 보기 전에 적었다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { importLib } from './_compile.mjs';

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

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
// 칸 서식 번호 = 아래 목록의 자리
const FORMATS = [
  [0], [14], [9],
  [169, '[Red]0.0%'], [170, 'General'], [171, '[$-412]yyyy-mm-dd;@'], [172, '#,##0_);[Red](#,##0)'], [173, '@'],
  [174, 'mm:ss'], [175, '0.00E+00'], [176, '[$-412]AM/PM\\ h:mm'], [177, '"총 "0"명"'], [178, '0"시간"'],
];
const STYLES = `<styleSheet><numFmts>${FORMATS.filter((f) => f[1]).map(([id, code]) => `<numFmt numFmtId="${id}" formatCode="${esc(code)}"/>`).join('')}</numFmts>
<cellXfs>${FORMATS.map(([id]) => `<xf numFmtId="${id}"/>`).join('')}</cellXfs></styleSheet>`;

const sheet = (cells) => `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>항목</t></is></c><c r="B1" t="inlineStr"><is><t>값</t></is></c></row>${cells
  .map(([label, v, s, t], i) => `<row r="${i + 2}"><c r="A${i + 2}" t="inlineStr"><is><t>${label}</t></is></c><c r="B${i + 2}" s="${s}"${t ? ` t="${t}"` : ''}><v>${v}</v></c></row>`)
  .join('')}</sheetData></worksheet>`;

const valueOf = (text) => Object.fromEntries(text.split('\n\n').map((b) => {
  const [a, v] = b.split('\n');
  return [a.replace('항목: ', ''), v?.replace('값: ', '')];
}));

test('B18 다시 봄: 음수·아주 큰 수의 날짜 칸, 색·지역 표시가 붙은 서식, 글 서식, 지수, 오전/오후, 단위 글은 바르게', async () => {
  const m = await importLib('extractDoc', []);
  const rows = [
    ['음수 날짜', -1, 1], ['큰 날짜', 3000000, 1], ['퍼센트 큼', 1.5, 2], ['퍼센트 0', 0, 2],
    ['색 퍼센트', 0.5, 3], ['일반', 0.375, 4], ['지역 날짜', 46023, 5], ['음수 금액', -5000, 6], ['글 서식', 123, 7],
    ['분초', 0.0010416666666666667, 8], ['지수', 12345, 9], ['오전오후', 0.625, 10], ['인원', 12, 11], ['시간 단위', 3, 12],
    ['글 칸', '미정', 1, 'str'],
  ];
  const got = valueOf(m.xlsxToText(zip({ 'xl/styles.xml': STYLES, 'xl/worksheets/sheet1.xml': sheet(rows) })));
  assert.deepEqual(got, {
    '음수 날짜': '-1', '큰 날짜': '3000000', '퍼센트 큼': '150%', '퍼센트 0': '0%',
    '색 퍼센트': '50.0%', '일반': '0.375', '지역 날짜': '2026-01-01', '음수 금액': '-5000', '글 서식': '123',
    '분초': '00:01:30', '지수': '12345', '오전오후': '15:00', '인원': '12', '시간 단위': '3',
    '글 칸': '미정',
  });
});

test('B17 다시 봄: 쓰던 글 알림은 같은 값이면 상태를 바꾸지 않고(다시 그리기 고리 없음), 알리는 함수는 고정', () => {
  const src = readFileSync(new URL('../src/app/admin/page.tsx', import.meta.url), 'utf8');
  assert.match(src, /const onPanelDirty = useCallback\(\(panel: DraftPanel, dirty: boolean\) => \{\s*setPanelDirty\(\(p\) => \(!!p\[panel\] === dirty \? p :/);
  // 세 화면 모두 같은 알림 함수를 받는다.
  for (const panel of ['StartersPanel', 'BotSettingsPanel', 'TestCasesPanel']) {
    assert.match(src, new RegExp(`<${panel}\\b[^\\n]*onDirty=\\{onPanelDirty\\}`), panel);
  }
});
