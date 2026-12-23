import { currentUser } from "@/lib/auth";
import { recommend } from "@/lib/recommend";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Not logged in." }, { status: 401 });
  const limit = Math.min(Number(new URL(req.url).searchParams.get("limit") ?? 20) || 20, 50);
  try { return Response.json(await recommend(user.id, limit), { headers: { "Cache-Control": "no-store" } }); }
  catch { return Response.json({ error: "Recommendations are temporarily unavailable." }, { status: 503 }); }
}
