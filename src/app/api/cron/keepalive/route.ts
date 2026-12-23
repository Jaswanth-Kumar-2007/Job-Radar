import { ensureScraperRunning } from "@/lib/keepalive";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Called daily by Vercel Cron (see vercel.json). If CRON_SECRET is set on Vercel, Vercel sends it and we require it. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "Unauthorized." }, { status: 401 });
  try { return Response.json(await ensureScraperRunning(), { headers: { "Cache-Control": "no-store" } }); }
  catch { return Response.json({ action: "failed" }, { status: 503 }); }
}
