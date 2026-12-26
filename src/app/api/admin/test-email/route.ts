import { adminUser, sameOrigin } from "@/lib/auth";
import { adminRecipients, emailConfigured, sendMail } from "@/lib/email";
export const dynamic = "force-dynamic";

/** Admin only: sends a test email to ADMIN_ALERT_EMAIL so the Resend setup can be checked. POST /api/admin/test-email */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  if (!(await adminUser())) return Response.json({ error: "Admins only." }, { status: 403 });
  const to = adminRecipients();
  if (!emailConfigured() || !to.length) return Response.json({ ok: false, error: "Set RESEND_API_KEY, EMAIL_FROM and ADMIN_ALERT_EMAIL first." }, { status: 400 });
  const r = await sendMail(to, "Job Radar: test email", "<p>Resend is connected. Scan alerts will arrive at this address.</p>");
  return Response.json(r, { status: r.ok ? 200 : 502 });
}
