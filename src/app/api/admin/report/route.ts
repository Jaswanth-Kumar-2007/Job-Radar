import { adminUser, sameOrigin } from "@/lib/auth";
import { emailConfigured } from "@/lib/email";
import { loadSettings, saveSettings, sendWeeklyReport } from "@/lib/weeklyReport";
import { pool } from "@/lib/db";
import { SKILL_NAMES } from "@/lib/skills";
export const dynamic = "force-dynamic";

/** Admin only. GET: the saved settings. PUT {enabled,to,companies,skills}: save. POST: send the report now. */
export async function GET(req: Request) {
  if (!(await adminUser())) return Response.json({ error: "Admins only." }, { status: 403 });
  if (new URL(req.url).searchParams.get("options")) { // the lists for the two dropdowns: every tracked company, and the known skills
    const rows = (await pool.query(`SELECT key, name FROM companies WHERE enabled AND not_possible IS NULL ORDER BY lower(name)`)).rows as { key: string; name: string }[];
    return Response.json({ companies: rows, skills: SKILL_NAMES }, { headers: { "Cache-Control": "no-store" } });
  }
  const s = await loadSettings();
  const names = s.companies.length ? (await pool.query(`SELECT key, name FROM companies WHERE key = ANY($1::text[])`, [s.companies])).rows : [];
  return Response.json({ settings: s, companies: names, emailReady: emailConfigured() }, { headers: { "Cache-Control": "no-store" } });
}
export async function PUT(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  if (!(await adminUser())) return Response.json({ error: "Admins only." }, { status: 403 });
  const b = await req.json().catch(() => ({})) as Record<string, unknown>;
  return Response.json({ settings: await saveSettings({ enabled: typeof b.enabled === "boolean" ? b.enabled : undefined, to: b.to as string[] | undefined, companies: b.companies as string[] | undefined, skills: b.skills as string[] | undefined }) });
}
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  if (!(await adminUser())) return Response.json({ error: "Admins only." }, { status: 403 });
  const r = await sendWeeklyReport(true);
  return Response.json(r, { status: r.ok ? 200 : 400 });
}
