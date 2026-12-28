// 처음 온 고객의 자료 가져오기 — 한국어판 엑셀의 「CSV 로 저장」(CP949)과 메모장 글(txt)을 올리면
// 「PDF 또는 XLSX 파일만」으로 끊기던 것(12-29 작업자가 더함). 기대값은 결과 보기 전에 적었다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importLib } from './_compile.mjs';

const lib = () => importLib('extractDoc', []);

// 「상품,가격\r\n커트,"20,000원"\r\n」을 CP949(EUC-KR)로 적은 바이트
const CP949 = Buffer.from([
  0xbb, 0xf3, 0xc7, 0xb0, 0x2c, 0xb0, 0xa1, 0xb0, 0xdd, 0x0d, 0x0a,
  0xc4, 0xbf, 0xc6, 0xae, 0x2c, 0x22, 0x32, 0x30, 0x2c, 0x30, 0x30, 0x30, 0xbf, 0xf8, 0x22, 0x0d, 0x0a,
]);

test('CSV: UTF-8(BOM 포함)·CP949 모두 엑셀과 같은 「머리글: 값」으로 읽는다', async () => {
  const m = await lib();
  const utf8 = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('상품,가격,비고\n커트,"20,000원",\n"염색 ""뿌리""","50,000원","줄\n바꿈"\n', 'utf8')]);
  const r = await m.fileToText('가격표.csv', utf8);
  assert.equal(r.title, '가격표');
  assert.equal(r.text, '상품: 커트\n가격: 20,000원\n\n상품: 염색 "뿌리"\n가격: 50,000원\n비고: 줄 바꿈');
  const k = await m.fileToText('가격표.CSV', CP949);
  assert.equal(k.text, '상품: 커트\n가격: 20,000원');
});

test('CSV: 탭으로 나눈 글, 빈 줄, 머리글만 있는 파일, 빈 파일', async () => {
  const m = await lib();
  assert.equal((await m.fileToText('a.tsv', Buffer.from('질문\t답변\n주차 되나요\t건물 뒤 2대\n\n'))).text, '질문: 주차 되나요\n답변: 건물 뒤 2대');
  assert.equal((await m.fileToText('a.csv', Buffer.from('상품,가격\n'))).text, '상품 가격');
  await assert.rejects(m.fileToText('a.csv', Buffer.from(' \n,,\n')), m.ExtractError);
});

test('txt: UTF-8·CP949 글을 그대로 읽고, 읽지 못하는 형식은 무엇으로 바꿀지 말한다', async () => {
  const m = await lib();
  assert.equal((await m.fileToText('안내.txt', Buffer.from('영업시간 10시~20시\r\n\r\n\r\n주차 2대'))).text, '영업시간 10시~20시\n\n주차 2대');
  // 「상품」 CP949
  assert.equal((await m.fileToText('안내.txt', Buffer.from([0xbb, 0xf3, 0xc7, 0xb0]))).text, '상품');
  await assert.rejects(m.fileToText('빈.txt', Buffer.from('   ')), m.ExtractError);
  for (const name of ['옛 엑셀.xls', '안내.hwp', '안내.docx']) {
    await assert.rejects(m.fileToText(name, Buffer.from('x')), (e) => e instanceof m.ExtractError && /PDF 로 저장|CSV 로/.test(e.message), name);
  }
  await assert.rejects(m.fileToText('그림.png', Buffer.from('x')), (e) => /CSV, 글 파일\(txt\)/.test(e.message));
  // 크기 상한은 그대로
  await assert.rejects(m.fileToText('큰.csv', Buffer.alloc(m.MAX_FILE_BYTES + 1, 0x61)), m.ExtractError);
});
