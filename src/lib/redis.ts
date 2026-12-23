/**
 * Optional shared cache (Upstash Redis over HTTPS, free tier). Works from serverless functions (no TCP connections).
 * Set UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (or Vercel's KV_REST_API_URL / KV_REST_API_TOKEN).
 * Without them every call is a no-op and the app uses its in-memory cache, so nothing depends on Redis being up.
 */
const URL_ = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL ?? "";
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN ?? "";
export const redisEnabled = !!(URL_ && TOKEN);
let downUntil = 0;

async function cmd<T = unknown>(args: (string | number)[]): Promise<T | null> {
  if (!redisEnabled || Date.now() < downUntil) return null;
  try {
    const r = await fetch(URL_, {
      method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(args), signal: AbortSignal.timeout(900), cache: "no-store",
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return ((await r.json()) as { result: T }).result;
  } catch { downUntil = Date.now() + 15_000; return null; } // Redis trouble: skip it for 15 s, never fail a request
}

const PREFIX = "jr:";
export async function rget<T>(key: string): Promise<T | null> {
  const s = await cmd<string>(["GET", PREFIX + key]);
  if (!s) return null;
  try { return JSON.parse(s) as T; } catch { return null; }
}
export const rset = (key: string, value: unknown, ttlSec: number) => cmd(["SET", PREFIX + key, JSON.stringify(value), "EX", Math.max(1, Math.round(ttlSec))]);
export const rdel = (...keys: string[]) => keys.length ? cmd(["DEL", ...keys.map((k) => PREFIX + k)]) : Promise.resolve(null);
