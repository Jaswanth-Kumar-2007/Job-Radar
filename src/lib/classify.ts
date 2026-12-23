import { createHash } from "node:crypto";

export type Employment = "internship" | "full_time" | "part_time" | "contract";
export type WorkMode = "remote" | "hybrid" | "onsite";

/** Employment type. Unless the posting says otherwise, a career-site posting is treated as full-time. */
export function detectEmployment(title: string, desc?: string | null): Employment {
  const t = title.toLowerCase(), head = `${t}\n${(desc ?? "").slice(0, 1500).toLowerCase()}`;
  if (/\b(intern|interns|internship|co-?op|trainee|summer analyst|summer associate|apprentice)\b/.test(t) || /\binternship\b/.test(head.slice(0, 600))) return "internship";
  if (/\b(contract|contractor|temporary|temp|freelance|fixed[- ]term|consultant \(contract\))\b/.test(t) || /\b(contract(or)? position|contract role|fixed[- ]term contract|temporary position)\b/.test(head)) return "contract";
  if (/\bpart[- ]?time\b/.test(t) || /\bpart[- ]?time (position|role|job|employee|basis|schedule|hours)\b/.test(head) && !/full[- ]?time or part[- ]?time|part[- ]?time or full[- ]?time/.test(head)) return "part_time";
  return "full_time";
}

export function detectWorkMode(title: string, location?: string | null, desc?: string | null, remoteFlag = false): WorkMode {
  const loc = (location ?? "").toLowerCase(), head = `${title} ${loc} ${(desc ?? "").slice(0, 1500)}`.toLowerCase();
  if (/\bhybrid\b/.test(head)) return "hybrid";
  if (remoteFlag || /\bremote\b/.test(`${title} ${loc}`.toLowerCase()) || /\b(fully remote|100% remote|work from home|work from anywhere)\b/.test(head)) return "remote";
  return "onsite";
}

const SYM: Record<string, string> = { "$": "USD", "US$": "USD", "USD": "USD", "£": "GBP", "GBP": "GBP", "€": "EUR", "EUR": "EUR", "₹": "INR", "INR": "INR", "Rs.": "INR", "Rs": "INR", "CAD": "CAD", "C$": "CAD", "CA$": "CAD", "AU$": "AUD", "A$": "AUD", "AUD": "AUD", "SGD": "SGD", "S$": "SGD", "CHF": "CHF", "HKD": "HKD", "JPY": "JPY", "¥": "JPY" };
export interface Salary { min: number; max: number; currency: string; period: "year" | "month" | "hour" | "week" | "day" }

const num = (s: string, unit?: string) => {
  let v = parseFloat(s.replace(/,/g, ""));
  if (!isFinite(v)) return NaN;
  const u = (unit ?? "").toLowerCase();
  if (u === "k") v *= 1e3; else if (u === "m") v *= 1e6; else if (u === "lpa" || u === "lakh" || u === "lakhs" || u === "lac") v *= 1e5; else if (u === "cr" || u === "crore") v *= 1e7;
  return v;
};
/**
 * Only extracts salaries that are explicitly written as a range with a currency symbol/code ("$120,000 - $160,000", "₹12-18 LPA").
 * Anything ambiguous returns null: we never guess a salary.
 */
export function extractSalary(text?: string | null): Salary | null {
  if (!text) return null;
  const t = text.replace(/\u00a0/g, " ").slice(0, 6000);
  const cur = "(?<![A-Za-z])(US\\$|CA\\$|C\\$|AU\\$|A\\$|S\\$|\\$|£|€|₹|¥|USD|GBP|EUR|INR|CAD|AUD|SGD|CHF|HKD|JPY|Rs\\.?)";
  const amt = "(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)\\s?(k|m|lpa|lakhs?|lac|cr|crore)?";
  const re = new RegExp(`${cur}\\s?${amt}\\s?(?:-|–|—|to)\\s?(?:${cur}\\s?)?${amt}(?:\\s?(?:per|\\/|a)\\s?(hour|hr|year|yr|annum|month|week|day)|\\s?(p\\.?a\\.?|annually|annual|yearly|hourly|monthly))?`, "i");
  const m = t.match(re);
  if (!m) return null;
  const currency = SYM[m[1]] ?? SYM[m[1].toUpperCase()];
  if (!currency) return null;
  const u1 = m[3], u2 = m[6];
  const unit = u2 ?? u1; // "12-18 LPA" puts the unit after the second number
  let min = num(m[2], u1 ?? (unit && /^(lpa|lakh|lakhs|lac|cr|crore)$/i.test(unit) ? unit : undefined)), max = num(m[5], u2 ?? u1);
  if (u1 == null && u2 && /^(k|m)$/i.test(u2)) min = num(m[2], u2);
  if (!isFinite(min) || !isFinite(max) || max < min) return null;
  const per = (m[7] ?? m[8] ?? "").toLowerCase();
  let period: Salary["period"] = /hour|hr|hourly/.test(per) ? "hour" : /month/.test(per) ? "month" : /week/.test(per) ? "week" : /day/.test(per) ? "day" : "year";
  if (!per && /lpa|lakh|lac|cr|crore/i.test(`${u1 ?? ""}${u2 ?? ""}`)) period = "year";
  // Sanity: an unlabeled "year" figure must look like a yearly salary, otherwise it's something else (a price, a count...).
  const floor = { year: currency === "INR" ? 100_000 : currency === "JPY" ? 1_000_000 : 10_000, month: 500, hour: 5, week: 100, day: 20 }[period];
  if (max < floor || max > 5e8) return null;
  if (new RegExp(`${m[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s?(million|billion|mn|bn)`, "i").test(t)) return null;
  if (period === "year" && currency !== "INR" && currency !== "JPY" && max > 3e6) return null;
  if (!per && min < floor) return null;
  return { min: Math.round(min), max: Math.round(max), currency, period };
}
export const ANNUAL = { year: 1, month: 12, week: 52, day: 260, hour: 2080 } as const;

const STOP = /\b(remote|hybrid|onsite|on-site|m\/f\/d|f\/m\/d|m\/w\/d|all genders|contract|fixed term|new grad|2025|2026|2027)\b/g;
export const normTitle = (t: string) => t.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, " ").replace(STOP, " ").replace(/&/g, " and ").replace(/[^a-z0-9+#]+/g, " ").trim();
export const normLocation = (l?: string | null) => (l ?? "").toLowerCase().split(/[;|]|\band\b/)[0].replace(/\(.*?\)/g, "").replace(/\b(remote|hybrid)\b/g, "").split(",")[0].replace(/[^a-z0-9 ]+/g, " ").replace(/\bbangalore\b/, "bengaluru").replace(/\s+/g, " ").trim();
/** Identity of a *real-world opening*: same company + title + city. Used to link the same job seen via different sources. */
export const dedupeKey = (companyKey: string, title: string, location?: string | null) =>
  createHash("md5").update(`${companyKey}|${normTitle(title)}|${normLocation(location)}`).digest("hex");
/** URLs that differ only by tracking params / fragments / trailing slash are the same link. */
export function normUrl(u: string): string {
  try { const x = new URL(u); x.hash = ""; [...x.searchParams.keys()].filter((k) => /^(utm_|gh_src|gh_jid_src|source|src|ref|lever-source|lever-origin|trk)/i.test(k)).forEach((k) => x.searchParams.delete(k)); return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "") + x.search).toLowerCase(); } catch { return u.toLowerCase(); }
}
export const contentHash = (title: string, location: string | null | undefined, deadline: Date | string | null) =>
  createHash("md5").update(`${title}\u0001${location ?? ""}\u0001${deadline ? new Date(deadline).toISOString() : ""}`).digest("hex");
