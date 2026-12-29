// 웹페이지 주소 또는 PDF·XLSX 파일에서 본문만 뽑아 돌려준다. 저장하지 않는다(등록은 /api/admin/kb/import).
import { NextRequest } from 'next/server';
import { fetchPage, fileToText, ExtractError, MAX_FILE_BYTES } from '@/lib/extractDoc';
import { MAX_DOC_CHARS } from '@/lib/ingest';
import { ok, fail, readJson, requireAdmin } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  try {
    let got: { title: string; text: string; note?: string };
    if ((req.headers.get('content-type') || '').startsWith('multipart/form-data')) {
      if (Number(req.headers.get('content-length') || 0) > MAX_FILE_BYTES + 64 * 1024) return fail('invalid_input', '파일이 너무 큽니다(5MB 초과). 나눠서 올려 주세요.');
      const file = (await req.formData().catch(() => null))?.get('file');
      if (!file || typeof file === 'string') return fail('invalid_input', '파일을 골라 주세요.');
      got = await fileToText(file.name, Buffer.from(await file.arrayBuffer()));
    } else {
      const parsed = await readJson<{ url?: unknown }>(req);
      if (!parsed.ok) return parsed.res;
      if (typeof parsed.data.url !== 'string' || !parsed.data.url.trim()) return fail('invalid_input', '가져올 주소를 입력해 주세요.');
      got = await fetchPage(parsed.data.url);
    }
    if (!got.text) return fail('invalid_input', '본문 글자를 찾지 못했습니다. 화면에서 내용을 복사해 본문 칸에 붙여 주세요.');
    const text = got.text.slice(0, MAX_DOC_CHARS);
    return ok({ title: got.title.slice(0, 120), text, truncated: got.text.length > MAX_DOC_CHARS, ...(got.note ? { note: got.note } : {}) });
  } catch (e) {
    if (e instanceof ExtractError) return fail('invalid_input', e.message);
    return fail('invalid_input', '가져오지 못했습니다. 내용을 복사해 본문 칸에 붙여 주세요.');
  }
}
