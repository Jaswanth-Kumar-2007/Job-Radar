import { ensureScraperRunning } from "@/lib/keepalive";
import { sameOrigin } from "@/lib/auth";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Pinged once per browser session by the site. Starts the scraper only if it is overdue (throttled inside ensureScraperRunning). */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ ok: false }, { status: 403 });
  try { await ensureScraperRunning(); } catch { /* never bother a visitor */ }
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
