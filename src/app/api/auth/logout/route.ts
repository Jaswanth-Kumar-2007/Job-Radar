import { endSession, sameOrigin } from "@/lib/auth";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  await endSession();
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
