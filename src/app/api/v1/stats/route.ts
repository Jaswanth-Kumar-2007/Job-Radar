import { cached, guarded, json, options } from "@/lib/api";
import { getStats } from "@/lib/query";
export const dynamic = "force-dynamic";
export const OPTIONS = options;

export async function GET(req: Request) {
  return guarded(req, async () => {
    const { value, stale } = await cached("stats", 30_000, getStats);
    return json({ data: value, meta: { stale } });
  });
}
