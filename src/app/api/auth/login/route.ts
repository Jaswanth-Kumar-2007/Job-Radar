import { pool } from "@/lib/db";
import { clearThrottle, clientIp, normEmail, sameOrigin, startSession, throttled, verifyPassword } from "@/lib/auth";
export const dynamic = "force-dynamic";
const bad = (status: number, error: string) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
const DUMMY = "s1$AAAAAAAAAAAAAAAAAAAAAA==$" + "A".repeat(86) + "=="; // verify against something when the user doesn't exist (equalises timing)

export async function POST(req: Request) {
  if (!sameOrigin(req)) return bad(403, "Bad origin.");
  const b = await req.json().catch(() => null) as { email?: string; password?: string } | null;
  const email = normEmail(b?.email ?? ""), password = b?.password ?? "";
  const key = `login:${clientIp(req)}:${email}`;
  if (throttled(key)) return bad(429, "Too many attempts. Try again in 15 minutes.");
  if (!email || !password || password.length > 200) return bad(400, "Enter your email and password.");
  try {
    const r = await pool.query(`SELECT id,email,name,password_hash FROM users WHERE email=$1`, [email]);
    const u = r.rows[0];
    const ok = await verifyPassword(password, u?.password_hash ?? DUMMY);
    if (!u || !ok) return bad(401, "Incorrect email or password.");
    await startSession(u.id);
    pool.query(`UPDATE users SET last_login=now() WHERE id=$1`, [u.id]).catch(() => {});
    clearThrottle(key);
    return Response.json({ ok: true, user: { id: u.id, email: u.email, name: u.name } }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { console.error("[login]", (e as Error).message); return bad(503, "Service temporarily unavailable. Please try again."); }
}
