import { pool } from "@/lib/db";
import { emailConfigured, esc, sendMail } from "@/lib/email";
import { makeVerifyToken } from "@/lib/verify";
import { siteUrl } from "@/lib/site";
import { clearThrottle, clientIp, hashPassword, normEmail, sameOrigin, startSession, throttled, validEmail, validPassword } from "@/lib/auth";
export const dynamic = "force-dynamic";
const bad = (status: number, error: string) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return bad(403, "Bad origin.");
  if (throttled(`signup:${clientIp(req)}`, 8)) return bad(429, "Too many attempts. Try again in a few minutes.");
  const b = await req.json().catch(() => null) as { email?: string; password?: string; name?: string } | null;
  const email = normEmail(b?.email ?? ""), password = b?.password ?? "", name = (b?.name ?? "").trim().slice(0, 80) || null;
  if (!validEmail(email)) return bad(400, "Enter a valid email address.");
  if (!validPassword(password)) return bad(400, "Password must be at least 8 characters.");
  try {
    const hash = await hashPassword(password);
    const r = await pool.query(`INSERT INTO users (email,name,password_hash) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING id`, [email, name, hash]);
    if (!r.rows[0]) return bad(409, "An account with this email already exists. Try logging in.");
    await pool.query(`INSERT INTO user_prefs (user_id, watch_email, remind_email) VALUES ($1, $2, $2) ON CONFLICT DO NOTHING`, [r.rows[0].id, process.env.USER_EMAILS === "on"]);
    // The login address is where job updates go. Ask the owner of the address to confirm it once (a link, valid 3 days); nothing else is sent before that.
    if (process.env.USER_EMAILS === "on" && emailConfigured()) {
      const link = `${siteUrl()}/api/auth/verify?t=${encodeURIComponent(makeVerifyToken(r.rows[0].id, email))}`;
      sendMail(email, "Confirm your email for Job Radar", `<p>Welcome to Job Radar. Confirm this address to get your weekly job matches by email:</p><p><a href="${esc(link)}">Confirm my email</a></p><p>The link works for 3 days. If you did not sign up, ignore this email and nothing will be sent.</p>`).catch(() => {});
    }
    await startSession(r.rows[0].id);
    clearThrottle(`signup:${clientIp(req)}`);
    return Response.json({ ok: true, user: { id: r.rows[0].id, email, name } }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { console.error("[signup]", (e as Error).message); return bad(503, "Service temporarily unavailable. Please try again."); }
}
