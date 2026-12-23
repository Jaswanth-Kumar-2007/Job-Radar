import { cached, err, guarded, json, options } from "@/lib/api";
import { getJob } from "@/lib/query";
export const dynamic = "force-dynamic";
export const OPTIONS = options;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return guarded(req, async () => {
    const { value, stale } = await cached(`job:${id}`, 30_000, () => getJob(decodeURIComponent(id)));
    return value ? json({ data: value, meta: { stale } }) : err(404, "not_found", "Job not found.");
  });
}
