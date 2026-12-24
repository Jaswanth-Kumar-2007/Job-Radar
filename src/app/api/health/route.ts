import { dbMode, dbOk } from "@/lib/db";
import { getStatus } from "@/lib/query";
export const dynamic = "force-dynamic";

/** Liveness/readiness probe for hosting platforms. 200 = web+DB ok; 503 = DB unreachable. */
export async function GET() {
  if (!(await dbOk())) return Response.json({ status: "down", db: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  try {
    const s = await getStatus();
    return Response.json({ status: s.worker.healthy ? "ok" : "degraded", db: true, dbMode: dbMode(), worker: s.worker, companies: s.summary }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ status: "degraded", db: true }, { headers: { "Cache-Control": "no-store" } }); }
}
