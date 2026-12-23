import { siteUrl } from "@/lib/site";
// Email + password auth backed by our own Postgres (works with any hosted Postgres, e.g. Supabase/Neon).
// Passwords: scrypt + per-user salt. Sessions: random 32-byte token in an httpOnly cookie; only its SHA-256 is stored.
import { createHash, randomBytes, scrypt as _scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { pool, initSchema } from "./db";
import { rdel, rget, rset } from "./redis";

const scrypt = promisify(_scrypt) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;
const COOKIE = "jr_session";
const SESSION_DAYS = 30;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export interface User { id: number; email: string; name: string | null; isAdmin?: boolean }
/** Admins: users.is_admin, or an email listed in ADMIN_EMAILS (comma separated, set in .env). */
const adminEmails = () => (process.env.ADMIN_EMAILS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64, SCRYPT);
  return `s1$${salt.toString("base64")}$${key.toString("base64")}`;
}
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [v, saltB64, keyB64] = stored.split("$");
  if (v !== "s1" || !saltB64 || !keyB64) return false;
  const want = Buffer.from(keyB64, "base64");
  const got = await scrypt(pw, Buffer.from(saltB64, "base64"), want.length, SCRYPT);
  return got.length === want.length && timingSafeEqual(got, want);
}

export const normEmail = (e: string) => e.trim().toLowerCase();
export const validEmail = (e: string) => e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
export const validPassword = (p: string) => p.length >= 8 && p.length <= 200;

const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const secure = () => (siteUrl().startsWith("https://") && !siteUrl().includes("localhost"));

export async function startSession(userId: number) {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await pool.query(`INSERT INTO sessions (token_hash,user_id,expires_at) VALUES ($1,$2,$3)`, [sha(token), userId, expires]);
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: secure(), path: "/", expires });
  pool.query(`DELETE FROM sessions WHERE expires_at < now()`).catch(() => {}); // opportunistic cleanup
}

export async function endSession() {
  const jar = await cookies();
  const t = jar.get(COOKIE)?.value;
  if (t) { await rdel(`sess:${sha(t)}`); await pool.query(`DELETE FROM sessions WHERE token_hash=$1`, [sha(t)]).catch(() => {}); }
  jar.set(COOKIE, "", { httpOnly: true, sameSite: "lax", secure: secure(), path: "/", maxAge: 0 });
}

/** Current user from the session cookie, or null. Never throws on DB trouble (treated as logged out). */
export async function currentUser(): Promise<User | null> {
  try {
    const t = (await cookies()).get(COOKIE)?.value;
    if (!t) return null;
    const ck = `sess:${sha(t)}`;
    const hit = await rget<User>(ck);            // shared session cache: skips a database round trip on every request
    if (hit) return hit;
    const q = `SELECT u.id,u.email,u.name,u.is_admin FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at > now()`;
    const r = await pool.query(q, [sha(t)]).catch(async (e) => { // production DB not migrated yet (no is_admin column): run the idempotent schema once, then retry
      if ((e as { code?: string }).code !== "42703") throw e;
      await initSchema();
      return pool.query(q, [sha(t)]);
    });
    const u = r.rows[0];
    if (!u) return null;
    const user: User = { id: u.id, email: u.email, name: u.name, isAdmin: !!u.is_admin || adminEmails().includes(String(u.email).toLowerCase()) };
    void rset(ck, user, 120);
    return user;
  } catch { return null; }
}
export async function adminUser(): Promise<User | null> { const u = await currentUser(); return u?.isAdmin ? u : null; }
export const hasSessionCookie = async () => !!(await cookies()).get(COOKIE)?.value;

/** CSRF guard for cookie-authenticated POST/PUT: the Origin (if sent) must match our host. */
export function sameOrigin(req: Request): boolean {
  const o = req.headers.get("origin");
  if (!o) return true; // non-browser clients (curl) have no Origin; they also have no cookie to abuse
  try { return new URL(o).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host")); } catch { return false; }
}

// ---- brute-force throttle (per instance): 10 attempts / 15 min per IP+email --------------------------------------------------
const attempts = new Map<string, { n: number; reset: number }>();
export function throttled(key: string, max = 10, windowMs = 15 * 60_000): boolean {
  const now = Date.now(), a = attempts.get(key);
  if (attempts.size > 5000) for (const [k, v] of attempts) if (v.reset < now) attempts.delete(k);
  if (!a || a.reset < now) { attempts.set(key, { n: 1, reset: now + windowMs }); return false; }
  return ++a.n > max;
}
export const clearThrottle = (key: string) => attempts.delete(key);
export const clientIp = (req: Request) => (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();

/** Drop the cached /api/me bundle after a write (saved jobs, prefs, follows) so the next load is fresh. */
export const forgetMe = (userId: number) => rdel(`me:${userId}`);
/** Wrap a mutating route handler: after it runs, invalidate that user's cached bundle. */
export function invalidatesMe<A extends unknown[]>(h: (...a: A) => Promise<Response>) {
  return async (...a: A) => { const r = await h(...a); const u = await currentUser(); if (u) await forgetMe(u.id); return r; };
}
