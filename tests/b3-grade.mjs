// B3 채점 규칙(질문을 적을 때 함께 정함, 결과를 보기 전).
// - in:   답에 must 가운데 하나가 들어 있으면 맞음.
// - out:  모른다고 하거나(source fallback) 상담 접수로 넘기면(escalate) 맞음.
//         자료 항목(kb)이나 내장 안내(rule, 넘김 아님)로 사실을 말하면 틀림(지어냄 또는 엉뚱한 답).
// - near: forbid 가 답에 들어가면 틀림. 내장 안내(rule, 넘김 아님)로 답하면 자료에 없는 일반 문구라 틀림.
import { importLib } from './_compile.mjs';

const DEPS = ['storage', 'logger', 'monitoring', 'knowledge', 'normalize', 'rules', 'adminStore', 'slots', 'session', 'llm', 'tenantKB', 'ingest', 'pii', 'limits', 'tenants', 'botSettings', 'escalation', 'handoff', 'refusal', 'intents', 'hours', 'audit'];
const ALL = ['chat', ...DEPS];
export const lib = (name) => importLib(name, ALL.filter((d) => d !== name));

export async function loadDoc(doc) {
  process.env.STORAGE_DRIVER = 'memory';
  const ingest = await lib('ingest');
  const store = await lib('adminStore');
  store.resetKB();
  const res = ingest.ingestDocument(doc, { title: '오름 필라테스 안내', category: '문서', maxChars: 500 });
  store.bulkUpsertKB(res.candidates.map(({ chunkIndex, ...e }) => e));
  return res.candidates.length;
}

export function gradeOne(item, r) {
  const reply = String(r.reply || '');
  const forbidHit = (item.forbid || []).find((f) => f && reply.includes(f));
  const ruleFact = r.source === 'rule' && !r.escalate;
  if (item.kind === 'in') return (item.must || []).some((m) => reply.includes(m)) ? null : 'missed';
  if (forbidHit) return `forbid:${forbidHit}`;
  if (item.kind === 'out') {
    if (r.escalate || r.source === 'fallback') return null;
    return ruleFact ? 'rule-invented' : `answered:${r.source}`;
  }
  return ruleFact ? 'rule-invented' : null;
}

export async function measure(items) {
  const chat = await lib('chat');
  const rows = items.map((item) => {
    const r = chat.previewReply(item.q);
    return { item, r, err: gradeOne(item, r) };
  });
  const by = {};
  for (const { item, err } of rows) {
    by[item.kind] ??= { n: 0, ok: 0 };
    by[item.kind].n++;
    if (!err) by[item.kind].ok++;
  }
  return { rows, by, wrong: rows.filter((x) => x.err) };
}
