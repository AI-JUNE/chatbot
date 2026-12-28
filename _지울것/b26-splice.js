// B26: parseDateTimeParts 본문(461~540줄)을 새 본문으로 바꾼다. 한 번만 쓴다.
const fs = require('fs');
const p = 'D:/Desktop/GOWON/Dev/3. Chatbot/src/lib/slots.ts';
const lines = fs.readFileSync(p, 'utf8').split('\n');
const start = lines.findIndex((l) => l.startsWith('export function parseDateTimeParts('));
let end = start;
while (lines[end] !== '}') end++;
if (start < 0 || !lines[start + 1].includes("const t = (input || '').trim();")) throw new Error('자리를 못 찾음');
const body = `export function parseDateTimeParts(input: string, now: Date = new Date()): DateTimeParts {
  const t = spokenToDigits((input || '').trim());
  if (!t) return { date: null, time: null };

  // 「2시 말고 4시」, 「내일 말고 모레」 — 마지막으로 거둔 말 뒤가 고객이 정한 값이다 (B26).
  // 종전에는 앞의 값을 읽어 「1월 5일 오후 2시 말고 4시」가 2시로 접수됐다.
  let cut = -1;
  let cutStart = -1;
  for (const m of t.matchAll(NOT_THIS_RE)) {
    cutStart = m.index ?? 0;
    cut = cutStart + m[0].length;
  }
  const before = cut >= 0 ? t.slice(0, cutStart) : '';
  const tail = cut >= 0 ? t.slice(cut) : '';

  let date: string | null = null;
  /** 달력에 없는 날을 말했다 — 「못 알아들었다」와 다른 사실이다 (DS 68-1). */
  let impossible: string | null = null;
  const found = (p: DatePart | null): p is DatePart => !!p && (p.date !== null || p.impossible !== null);
  const tailDate = cut >= 0 ? parseDatePart(tail, now) : null;
  // 거둔 것이 날짜인데(「오늘 말고」) 뒤에 날짜가 없으면, 앞 날짜를 쓰지 않고 날짜를 다시 묻는다.
  const dateSource = found(tailDate) ? tailDate : cut >= 0 && DATE_TAIL_RE.test(before) ? null : parseDatePart(t, now);
  if (dateSource) {
    date = dateSource.date;
    impossible = dateSource.impossible;
  }

  let time: string | null = null;
  let noMeridiem = false;
  // 「반」도 분이다 (DS 45-3) — 종전 식은 숫자만 봤으므로 「2시 반」이 **2시 00분**으로 확정됐고,
  // 봇은 그것을 「오후 2시」라고 되읽었다(30분 당겨진 약속이 접수된다). 「시」 바로 뒤의 「반」만
  // 본다. 「3시 반납」 같은 말은 30분으로 읽히지만, 그 값은 **되읽어 주므로** 고객이 고칠 수 있다
  // — 조용히 2시 00분으로 적어 두는 쪽(종전)이 고칠 기회조차 없다.
  //
  // 「시」 꼴과 콜론 꼴을 **따로** 본다 (DS 68-2) — 한 식으로 \`[:시]\` 를 묶으면 「시」 뒤의 맨 수가
  // 분이 된다. 둘 다 걸리면 **앞에 있는 것**을 쓴다(종전 식도 왼쪽부터 찾았다).
  const pick = (s: string) => {
    const ko = s.match(HOUR_KO);
    const colon = s.match(HOUR_COLON);
    const hm = !ko ? colon : !colon ? ko : (ko.index ?? 0) <= (colon.index ?? 0) ? ko : colon;
    return hm ? { hm, isKo: hm === ko } : null;
  };
  const tailTime = cut >= 0 ? pick(tail) : null;
  const offset = tailTime ? cut : 0;
  const chosen = tailTime ?? (cut >= 0 && TIME_TAIL_RE.test(before) ? null : pick(t));
  if (chosen) {
    const { hm, isKo } = chosen;
    const spoken = Number(hm[1]);
    const mnt = isKo ? (hm[3] ? 30 : hm[2] === undefined ? 0 : Number(hm[2])) : Number(hm[2]);
    const from = offset + (hm.index ?? 0);
    const half = meridiemFor(t, from, from + hm[0].length);
    const { h, nextDay } = toHour24(spoken, half);
    if (h >= 0 && h <= 23 && mnt >= 0 && mnt <= 59) {
      time = \`\${pad(h)}:\${pad(mnt)}\`;
      // 오전·오후 없이 1~6시를 말했다(「내일 3시」) — 새벽으로 단정하지 않는다 (B26).
      // 콜론 꼴은 「3:30」처럼 한 자리로 적었을 때만(「03:30」은 24시 표기로 본다).
      if (half === null && spoken >= 1 && spoken <= 6 && (isKo || hm[1].length === 1)) noMeridiem = true;
      // 「밤 12시」·「자정」·「밤 1시」는 그 날 밤이 넘어간 자리다 — 다음 날이다 (DS 68-3, B26).
      // 종전에는 「오늘 밤 12시」가 정오로, 「1월 3일 밤 1시」가 그날 13시로 확정됐다.
      if (nextDay && date) {
        const [y, m, d] = date.split('-').map(Number);
        date = ymdToString(normalizeYmd(y, m, d + 1));
      }
    }
  }

  return { date, time, ...(impossible ? { impossible } : {}), ...(noMeridiem ? { noMeridiem: true as const } : {}) };
}`;
lines.splice(start, end - start + 1, ...body.split('\n'));
fs.writeFileSync(p, lines.join('\n'), 'utf8');
console.log('바꿈', start + 1, end + 1);
