// Extracts an explicitly stated application deadline from free text. Returns null when none is stated.
const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const CUE = "(?:apply\\s+(?:by|before|until)|applications?\\s+(?:close|closes|closing|due|deadline)|(?:closing|closes?|last|final)\\s+(?:date|day)|deadline|close\\s+on|open\\s+until)";
const DATE = `(?:\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS})\\.?,?\\s+\\d{4}|(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{4})`;
const RE = new RegExp(`${CUE}[^\\n\\d]{0,40}?(${DATE})`, "i");

export function extractDeadline(text?: string | null, now = new Date()): Date | null {
  if (!text) return null;
  const m = RE.exec(text);
  if (!m) return null;
  let s = m[1].replace(/(\d)(st|nd|rd|th)/i, "$1");
  const dm = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (dm) s = `${dm[3]}-${dm[2].padStart(2, "0")}-${dm[1].padStart(2, "0")}`; // dd/mm/yyyy (India/EU)
  const t = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + "T23:59:59Z" : s + " 23:59:59 UTC");
  if (isNaN(+t)) return null;
  const years = (+t - +now) / 3.15e10;
  return years > -0.01 && years < 1.5 ? t : null; // sanity: not in the past, not > 18 months out
}
