import { adminUser, sameOrigin } from "@/lib/auth";
import { runRetention } from "@/lib/retention";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Admin only: run the retention rules now (close expired, delete old, forget old removals). Same code as the scheduled cleanup. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  if (!(await adminUser())) return Response.json({ error: "Admins only." }, { status: 403 });
  try { return Response.json({ ok: true, result: await runRetention() }, { headers: { "Cache-Control": "no-store" } }); }
  catch (e) { return Response.json({ error: "Cleanup failed: " + (e as Error).message.slice(0, 120) }, { status: 503 }); }
}
