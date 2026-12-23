import { cached, guarded, json, options } from "@/lib/api";
import { listCompanies } from "@/lib/query";
export const dynamic = "force-dynamic";
export const OPTIONS = options;

export async function GET(req: Request) {
  return guarded(req, async () => {
    const s = new URL(req.url).searchParams;
    const f = { q: s.get("q") ?? undefined, category: s.get("category") ?? undefined, page: Number(s.get("page") ?? 1) || 1, limit: Number(s.get("limit") ?? 48) || 48 };
    const { value, stale } = await cached(`companies:${JSON.stringify(f)}`, 30_000, () => listCompanies(f));
    return json({ ...value, meta: { ...value.meta, stale } });
  });
}
