export function ago(d?: string | Date | null): string {
  if (!d) return "—";
  const m = Math.max(0, Math.round((Date.now() - +new Date(d)) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  const days = Math.round(m / 1440);
  return days < 60 ? `${days}d ago` : `${Math.round(days / 30)}mo ago`;
}
export function daysLeft(d?: string | Date | null): number | null {
  return d ? Math.ceil((+new Date(d) - Date.now()) / 864e5) : null;
}
export const fmtDate = (d?: string | Date | null) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");
export const CATEGORY_LABEL: Record<string, string> = { maang: "MAANG", hft: "HFT / Quant", "big-tech": "Big Tech", ai: "AI", fintech: "Fintech", india: "India" };
export function hue(s: string) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
