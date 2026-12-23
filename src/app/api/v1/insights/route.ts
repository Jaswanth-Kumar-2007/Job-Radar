import { cached, guarded, json, options } from "@/lib/api";
import { salaryInsights } from "@/lib/insights";
export const dynamic = "force-dynamic";
export const OPTIONS = options;

/** GET /api/v1/insights?by=company|title|location|country|level|category&currency=USD&q=&category=&minN=3 */
export async function GET(req: Request) {
  return guarded(req, async () => {
    const s = new URL(req.url).searchParams, g = (k: string) => s.get(k) ?? undefined;
    const o = { by: g("by"), currency: g("currency"), q: g("q"), category: g("category"), minN: Number(g("minN") ?? 3) || 3, limit: Number(g("limit") ?? 40) || 40 };
    const { value, stale } = await cached(`ins:${JSON.stringify(o)}`, 5 * 60_000, () => salaryInsights(o));
    return json({ ...value, stale });
  });
}
