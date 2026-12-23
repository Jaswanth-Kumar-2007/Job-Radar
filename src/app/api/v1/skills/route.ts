import { cached, guarded, json, options } from "@/lib/api";
import { getSkillFacets } from "@/lib/query";
export const dynamic = "force-dynamic";
export const OPTIONS = options;

/** Most common skills across open jobs (use as the `skill` filter values of /api/v1/jobs). */
export async function GET(req: Request) {
  return guarded(req, async () => {
    const { value, stale } = await cached("skills", 10 * 60_000, getSkillFacets);
    return json({ data: value, meta: { stale } }, 200, { "Cache-Control": "public, s-maxage=600" });
  });
}
