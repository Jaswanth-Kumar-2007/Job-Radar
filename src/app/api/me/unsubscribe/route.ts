import { pool } from "@/lib/db";
import { checkVerifyToken } from "@/lib/verify";
export const dynamic = "force-dynamic";

/** GET /api/me/unsubscribe?t=<token from the email footer>: turns the weekly email off for that account. No login needed. */
export async function GET(req: Request) {
  const t = new URL(req.url).searchParams.get("t") ?? "";
  const uid = Number(t.split(".")[0]);
  let ok = false;
  if (Number.isInteger(uid) && uid > 0) {
    const email = (await pool.query(`SELECT email FROM users WHERE id=$1`, [uid]).catch(() => null))?.rows[0]?.email as string | undefined;
    if (checkVerifyToken(t, () => email, "unsub")) { await pool.query(`UPDATE user_prefs SET watch_email=false, remind_email=false WHERE user_id=$1`, [uid]); ok = true; }
  }
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui,sans-serif;max-width:480px;margin:15vh auto;padding:0 16px"><h1>${ok ? "You are unsubscribed" : "This link is not valid"}</h1><p>${ok ? "Job Radar will not email you job updates any more. You can switch them back on in your profile." : "It may have expired. Log in and switch the emails off in your profile."}</p><p><a href="/profile">Open my profile</a></p></body>`;
  return new Response(html, { status: ok ? 200 : 400, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
