import { pool } from "@/lib/db";
import { currentUser, sameOrigin, invalidatesMe } from "@/lib/auth";
export const dynamic = "force-dynamic";

/** POST {jobId, kind: "saved"|"applied", on: boolean} — or {bulk: [{jobId, kind}]} to merge guest data after login. */
async function handlePOST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: "Not logged in." }, { status: 401 });
  const b = await req.json().catch(() => null) as { jobId?: string; kind?: string; on?: boolean; bulk?: { jobId: string; kind: string }[] } | null;
  const items = (b?.bulk ?? (b?.jobId ? [{ jobId: b.jobId, kind: b.kind ?? "", on: b.on !== false }] : []))
    .filter((x) => typeof x.jobId === "string" && x.jobId.length < 300 && (x.kind === "saved" || x.kind === "applied")).slice(0, 500);
  if (!items.length) return Response.json({ error: "Nothing to update." }, { status: 400 });
  try {
    for (const it of items) {
      if ((it as { on?: boolean }).on === false) await pool.query(`DELETE FROM user_jobs WHERE user_id=$1 AND job_id=$2 AND kind=$3`, [user.id, it.jobId, it.kind]);
      else await pool.query(`INSERT INTO user_jobs (user_id,job_id,kind) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [user.id, it.jobId, it.kind]);
    }
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "Could not save right now." }, { status: 503 }); }
}

export const POST = invalidatesMe(handlePOST);
