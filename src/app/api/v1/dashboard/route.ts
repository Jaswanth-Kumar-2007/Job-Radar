import { cached, guarded, json, options } from "@/lib/api";
import { dashboardData } from "@/lib/recommend";
export const dynamic = "force-dynamic";
export const OPTIONS = options;

export async function GET(req: Request) {
  return guarded(req, async () => {
    const { value, stale } = await cached("dashboard", 60_000, dashboardData);
    return json({ ...value, stale });
  });
}
