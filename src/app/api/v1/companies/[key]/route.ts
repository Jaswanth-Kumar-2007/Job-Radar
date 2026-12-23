import { cached, err, guarded, json, options } from "@/lib/api";
import { getCompany } from "@/lib/query";
export const dynamic = "force-dynamic";
export const OPTIONS = options;

export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  return guarded(req, async () => {
    const { value, stale } = await cached(`company:${key}`, 60_000, () => getCompany(key));
    return value ? json({ data: value, meta: { stale } }) : err(404, "not_found", "Company not found.");
  });
}
