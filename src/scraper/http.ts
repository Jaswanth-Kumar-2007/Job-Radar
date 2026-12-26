export class HttpError extends Error {
  constructor(public status: number, url: string) { super(`HTTP ${status} ${new URL(url).host}`); }
  /** 404/410: the board does not exist (dead slug) - retrying is pointless. */
  get fatal() { return this.status === 404 || this.status === 410; }
}

const UA = "JobRadar/1.0 (+open job aggregator; respects robots/ToS of public job APIs)";

/** HTML (or other non-JSON) came back where the API should have answered JSON. Not parsed, never treated as an empty job list. */
export class InvalidResponseError extends Error {
  constructor(url: string) { super(`INVALID_RESPONSE: ${new URL(url).host} returned HTML instead of JSON`); }
}

/** The host answered 429/503 repeatedly: slow down. Not the company's fault, so it is never counted as a failure. */
export class RateLimitError extends HttpError {
  constructor(status: number, url: string, public retryAfterMs: number) { super(status, url); this.message = `rate limited by ${new URL(url).host} (HTTP ${status}), backing off ${Math.round(retryAfterMs / 1000)}s`; }
}

// ---- per-host politeness: minimum gap between requests + shared cooldown after 429/503 -------------------------
const GAP_MS: Record<string, number> = {
  "boards-api.greenhouse.io": 60, "api.lever.co": 120, "api.ashbyhq.com": 120, "api.smartrecruiters.com": 150,
  "www.amazon.jobs": 400, "en.wikipedia.org": 250, "explore.jobs.netflix.net": 300, "www.janestreet.com": 500,
};
const DEFAULT_GAP = Number(process.env.HOST_GAP_MS ?? 150);
const gates = new Map<string, { next: number; until: number; penalty: number }>();
const gateFor = (host: string) => gates.get(host) ?? gates.set(host, { next: 0, until: 0, penalty: 0 }).get(host)!;

// Every Workday company lives on its own host, but Workday limits by our (shared) IP address. One extra gate paces ALL Workday hosts together.
const WORKDAY_GAP_MS = Number(process.env.WORKDAY_GAP_MS ?? 600);
async function waitTurn(host: string) {
  const g = gateFor(host), now = Date.now();
  let start = Math.max(now, g.next, g.until); // reserve our slot synchronously so concurrent callers queue up in order
  if (host.endsWith(".myworkdayjobs.com")) {
    const all = gateFor("*workday");
    start = Math.max(start, all.next);
    all.next = start + WORKDAY_GAP_MS + Math.random() * 200; // small jitter: no regular rhythm for the limiter to latch onto
  }
  g.next = start + (GAP_MS[host] ?? (host.endsWith(".myworkdayjobs.com") ? 700 : DEFAULT_GAP));
  if (start > now) await sleep(start - now);
}
function parseRetryAfter(v: string | null): number | null {
  if (!v) return null;
  const n = Number(v); if (Number.isFinite(n)) return n * 1000;
  const d = Date.parse(v); return Number.isNaN(d) ? null : Math.max(0, d - Date.now());
}
function noteRateLimit(host: string, retryAfter: number | null): number {
  const g = gateFor(host);
  g.penalty = Math.min(g.penalty + 1, 6);
  const wait = Math.min(Math.max(retryAfter ?? 0, 15_000 * 2 ** (g.penalty - 1)), 10 * 60_000); // 15s,30s,60s... capped at 10 min
  g.until = Math.max(g.until, Date.now() + wait);
  return wait;
}
const noteOk = (host: string) => { const g = gateFor(host); if (g.penalty && Date.now() > g.until) g.penalty = Math.max(0, g.penalty - 1); };

async function request<T>(url: string, init: RequestInit, parse: "json" | "text", tries: number): Promise<T> {
  const host = new URL(url).host;
  let err: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      await waitTurn(host);
      const r = await fetch(url, { ...init, headers: { "User-Agent": UA, Accept: "application/json", ...(init.headers ?? {}) }, signal: AbortSignal.timeout(30_000) });
      if (r.status === 429 || r.status === 503) {
        const wait = noteRateLimit(host, parseRetryAfter(r.headers.get("retry-after")));
        throw new RateLimitError(r.status, url, wait);
      }
      if (!r.ok) throw new HttpError(r.status, url);
      noteOk(host);
      if (parse === "text") return (await r.text()) as T;
      const body = await r.text();
      if (/html/i.test(r.headers.get("content-type") ?? "") || /^\s*</.test(body)) {
        // An HTML page where JSON was expected is a throttle/bot-challenge/maintenance page, never "zero jobs". Back the host off and retry later.
        if (host.endsWith(".myworkdayjobs.com")) throw new RateLimitError(429, url, noteRateLimit(host, null));
        throw new InvalidResponseError(url);
      }
      return JSON.parse(body) as T;
    } catch (e) {
      err = e;
      if (e instanceof RateLimitError) continue;            // the shared host cooldown makes the next waitTurn() sleep long enough
      if (e instanceof HttpError && e.status >= 400 && e.status < 500) break; // 404 etc: retrying will not help
      if (i < tries - 1) await sleep(800 * (i + 1) ** 2 + Math.random() * 400);
    }
  }
  throw err;
}
export const getJson = <T>(url: string, tries = 3) => request<T>(url, {}, "json", tries);
export const getText = (url: string, tries = 2) => request<string>(url, { headers: { Accept: "text/html,application/xml,*/*" } }, "text", tries);
export const postJson = <T>(url: string, body: unknown, tries = 3) =>
  request<T>(url, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }, "json", tries);

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** True when the machine has no working internet (so failures are not the company's fault). */
export async function isOffline(): Promise<boolean> {
  for (const u of ["https://www.cloudflare.com/cdn-cgi/trace", "https://api.github.com/zen", "https://www.google.com/generate_204"]) {
    try { const r = await fetch(u, { signal: AbortSignal.timeout(6_000) }); if (r.status < 500) return false; } catch { /* try next */ }
  }
  return true;
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", bull: "•", hellip: "…", copy: "©", reg: "®", trade: "™" };
const decode = (t: string) => t.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] === "#") { const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
  return ENT[e.toLowerCase()] ?? m;
});
/** HTML (possibly entity-escaped, as Greenhouse sends it) -> readable text with `## headings`, `- bullets`, `**bold**`, blank-line paragraphs. */
export function stripHtml(h: string): string {
  let s = /&lt;\/?[a-z]/i.test(h) && !/<\/?[a-z][^>]*>/i.test(h) ? decode(h) : h; // escaped HTML -> real HTML
  s = s.replace(/<\s*(script|style)[\s\S]*?<\/\s*\1\s*>/gi, "")
    .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, (_, t) => `\n\n## ${t.replace(/<[^>]+>/g, "").trim()}\n`)
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, t) => (t.replace(/<[^>]+>/g, "").trim() ? `**${t.replace(/<[^>]+>/g, "").trim()}**` : ""))
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, t) => { const x = t.replace(/<[^>]+>/g, "").trim(); return /^https?:/i.test(href) && x && x !== href ? `${x} (${href})` : x; })
    .replace(/<li\b[^>]*>/gi, "\n- ").replace(/<\/li>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|ul|ol|table|tr|section|article|blockquote)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");
  s = decode(decode(s)); // double-decode: some feeds escape twice
  return s.replace(/\r/g, "").replace(/[ \t\u00a0]+/g, " ").replace(/ *\n */g, "\n").replace(/\n- *\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export const MAX_DESC = 30_000;
