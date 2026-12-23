import { cached, guarded, json, options } from "@/lib/api";
import { searchJobs } from "@/lib/query";
export const dynamic = "force-dynamic";
export const OPTIONS = options;

export async function GET(req: Request) {
  return guarded(req, async () => {
    const s = new URL(req.url).searchParams, g = (k: string) => s.get(k) ?? undefined;
    const f = { q: g("q"), company: g("company"), category: g("category"), location: g("location"), source: g("source"), remote: g("remote"), skill: g("skill"), level: g("level"),
      hasDeadline: g("hasDeadline"), closingWithinDays: g("closingWithinDays"), postedWithinDays: g("postedWithinDays"), status: g("status"),
      sort: g("sort"), employment: g("employment"), workMode: g("workMode"), region: g("region"), companyName: g("companyName"), salaryMin: g("salaryMin"), salaryCurrency: g("salaryCurrency"), salaryDisclosed: g("salaryDisclosed"), view: g("view"), domain: g("domain"), page: Number(g("page") ?? 1) || 1, limit: Number(g("limit") ?? 30) || 30, ids: g("ids")?.split(",").slice(0, 100) };
    const { value, stale } = await cached(`jobs:${JSON.stringify(f)}`, 15_000, () => searchJobs(f));
    return json({ ...value, meta: { ...value.meta, stale } }, 200, stale ? { "X-Stale": "1" } : {});
  });
}
