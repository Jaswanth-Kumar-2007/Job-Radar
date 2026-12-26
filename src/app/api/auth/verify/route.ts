import { pool } from "@/lib/db";
import { checkVerifyToken } from "@/lib/verify";
import { siteUrl } from "@/lib/site";
export const dynamic = "force-dynamic";

/** The link in the verification email. */
export async function GET(req: Request) {
  const t = new URL(req.url).searchParams.get("t") ?? "";
  const uid = Number(t.split(".")[0]);
  let ok = false;
  try {
    const email = Number.isInteger(uid) ? (await pool.query(`SELECT email FROM users WHERE id=$1`, [uid])).rows[0]?.email as string | undefined : undefined;
    const id = checkVerifyToken(t, () => email);
    if (id) { await pool.query(`UPDATE users SET email_verified=true WHERE id=$1`, [id]); ok = true; }
  } catch { /* shows the failure page below */ }
  return Response.redirect(`${siteUrl()}/profile?email=${ok ? "verified" : "invalid"}`, 303);
}
