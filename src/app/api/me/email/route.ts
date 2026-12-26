import { pool } from "@/lib/db";
import { currentUser, sameOrigin } from "@/lib/auth";
import { emailConfigured, esc, sendMail } from "@/lib/email";
import { makeVerifyToken } from "@/lib/verify";
import { siteUrl } from "@/lib/site";
export const dynamic = "force-dynamic";
const H = { "Cache-Control": "no-store" };

/** GET: is my email verified, and can this server send email at all? */
export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Not logged in." }, { status: 401 });
  const r = await pool.query(`SELECT email_verified FROM users WHERE id=$1`, [user.id]).catch(() => null);
  return Response.json({ verified: !!r?.rows[0]?.email_verified, configured: emailConfigured() }, { headers: H });
}

/** POST: send the verification link (at most one per 2 minutes per user, kept in memory). */
const last = new Map<number, number>();
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: "Not logged in." }, { status: 401 });
  if (!emailConfigured()) return Response.json({ error: "Email sending is not set up on this server yet." }, { status: 503 });
  if (Date.now() - (last.get(user.id) ?? 0) < 120_000) return Response.json({ error: "Please wait two minutes before asking again." }, { status: 429 });
  last.set(user.id, Date.now());
  const link = `${siteUrl()}/api/auth/verify?t=${encodeURIComponent(makeVerifyToken(user.id, user.email))}`;
  const r = await sendMail(user.email, "Confirm your email for Job Radar", `<p>Confirm this address to get your weekly job matches and deadline reminders by email:</p><p><a href="${esc(link)}">Confirm my email</a></p><p>The link works for 3 days. If you did not ask for this, ignore this email.</p>`);
  return Response.json(r.ok ? { ok: true } : { error: "Could not send the email right now." }, { status: r.ok ? 200 : 502, headers: H });
}
