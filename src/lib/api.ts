import { rdel, rget, rset } from "./redis";
// Shared helpers for the open public API: CORS, rate limiting, stale-cache fallback, uniform errors.
export const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export function json(data: unknown, status = 200, extra: Record<string, string> = {}) {
  return Response.json(data, { status, headers: { ...CORS, "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120", ...extra } });
}
export const err = (status: number, code: string, message: string, extra: Record<string, string> = {}) =>
  Response.json({ error: { code, message } }, { status, headers: { ...CORS, "Cache-Control": "no-store", ...extra } });
export const options = () => new Response(null, { status: 204, headers: CORS });

// ---- rate limit (in-memory per instance; put a CDN/proxy limit in front for multi-instance hosting) ----
const buckets = new Map<string, { n: number; reset: number }>();
export function rateLimit(req: Request, limit = 120, windowMs = 60_000): Response | null {
  const ip = (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();
  const now = Date.now();
  if (buckets.size > 5000) for (const [k, b] of buckets) if (b.reset < now) buckets.delete(k);
  const b = buckets.get(ip);
  if (!b || b.reset < now) { buckets.set(ip, { n: 1, reset: now + windowMs }); return null; }
  if (++b.n > limit) return err(429, "rate_limited", `Too many requests (limit ${limit}/min).`, { "Retry-After": String(Math.ceil((b.reset - now) / 1000)) });
  return null;
}

// ---- stale-cache fallback: if the DB is down, serve the last good answer instead of failing ----
const store = new Map<string, { at: number; v: unknown }>();
/** Layers: in-memory (this instance) -> Redis (shared by all instances, if configured) -> database. A day-old copy is kept as the outage fallback. */
export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<{ value: T; stale: boolean }> {
  let hit = store.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return { value: hit.v as T, stale: false };
  const shared = await rget<{ at: number; v: T }>(`c:${key}`);
  if (shared && (!hit || shared.at > hit.at)) { hit = shared; store.set(key, shared); }
  if (hit && Date.now() - hit.at < ttlMs) return { value: hit.v as T, stale: false };
  try {
    const v = await fn();
    const at = Date.now();
    store.set(key, { at, v });
    void rset(`c:${key}`, { at, v }, 86_400);
    if (store.size > 500) store.delete(store.keys().next().value!);
    return { value: v, stale: false };
  } catch (e) {
    if (hit) return { value: hit.v as T, stale: true }; // up to any age: better than an error page
    throw e;
  }
}

/** Wrap a handler: rate limit + consistent error responses (DB outage => 503, never an HTML crash page). */
export async function guarded(req: Request, handler: () => Promise<Response>, limit = 120): Promise<Response> {
  const limited = rateLimit(req, limit); if (limited) return limited;
  try { return await handler(); } catch (e) {
    const m = (e as Error).message ?? "";
    const code = (e as { code?: string }).code ?? "";
    const dbDown = /^(ECONN|ETIMEDOUT|57P|08|53)/.test(code) || /Connection|timeout|terminated|ECONN/i.test(m);
    console.error("[api]", m);
    return dbDown ? err(503, "db_unavailable", "The database is temporarily unavailable. Please retry shortly.", { "Retry-After": "30" })
                  : err(500, "internal_error", "Unexpected server error.");
  }
}
