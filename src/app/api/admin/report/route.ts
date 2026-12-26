import { adminUser, sameOrigin } from "@/lib/auth";
import { emailConfigured } from "@/lib/email";
import { loadSettings, saveSettings, sendWeeklyReport } from "@/lib/weeklyReport";
import { pool } from "@/lib/db";
export const dynamic = "force-dynamic";

/** Admin only. GET: the saved settings. PUT {enabled,to,companies,skills}: save. POST: send the report now. */
export async function GET() {
  if (!(await adminUser())) return Response.json({ error: "Admins only." }, { status: 403 });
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
