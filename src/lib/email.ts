/** Sends one email through Resend (https://resend.com). Needs RESEND_API_KEY and EMAIL_FROM (an address on a domain verified in Resend, or onboarding@resend.dev for tests). */
const DEFAULT_FROM = "Job Radar <onboarding@resend.dev>"; // Resend test sender: delivers only to the Resend account owner until a domain is verified
export const emailFrom = () => process.env.EMAIL_FROM || DEFAULT_FROM;
export const emailConfigured = () => !!process.env.RESEND_API_KEY;
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function sendMail(to: string | string[], subject: string, html: string): Promise<{ ok: boolean; error?: string }> {
  const key = process.env.RESEND_API_KEY, from = emailFrom();
  if (!key) return { ok: false, error: "RESEND_API_KEY is not set" };
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject, html }),
    });
    if (r.ok) return { ok: true };
    return { ok: false, error: `Resend answered ${r.status}: ${((await r.text().catch(() => "")) || "").slice(0, 160)}` };
  } catch (e) { return { ok: false, error: (e as Error).message }; }
}

/** Alerts for the site owner: ADMIN_ALERT_EMAIL can hold several addresses separated by commas. */
export const adminRecipients = () => ((process.env.ADMIN_ALERT_EMAIL ?? "").trim() || (process.env.WEEKLY_REPORT_TO ?? "").trim()).split(",").map((x) => x.trim()).filter(Boolean);
