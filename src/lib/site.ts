/** Public base URL. Tolerates an empty/invalid SITE_URL (falls back to Vercel's URL, then localhost) so a bad env value never breaks the build. */
export function siteUrl(): string {
  const raw = (process.env.SITE_URL ?? "").trim() || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  for (const c of [raw, raw && `https://${raw}`, "http://localhost:3000"]) {
    try { if (c) return new URL(c).origin; } catch { /* try next */ }
  }
  return "http://localhost:3000";
}
