"use client";
import { useMemo, useState } from "react";
import { hue } from "@/lib/format";
import BRANDS from "@/lib/brands.json";

const BRAND_SET = new Set<string>(BRANDS);
export const brandSlug = (name: string) => {
  const n = name.toLowerCase().replace(/\b(inc|llc|ltd|corp|corporation|co|company|group|holdings|technologies|labs|careers|us)\b\.?/g, "").replace(/[^a-z0-9]/g, "");
  return BRAND_SET.has(n) ? n : null;
};

/** Company logo: official brand icon when we have one, else the favicon of its own website, else a colored letter. */
export default function Logo({ name, src, size = 40 }: { name: string; src?: string | null; size?: number }) {
  const chain = useMemo(() => {
    const out: { url: string; brand: boolean }[] = [];
    const b = brandSlug(name); if (b) out.push({ url: `/brands/${b}.svg`, brand: true });
    if (src) {
      out.push({ url: src, brand: false });
      try { const d = new URL(src).searchParams.get("domain"); if (d) out.push({ url: `https://icons.duckduckgo.com/ip3/${d}.ico`, brand: false }); } catch { /* ignore */ }
    }
    return out;
  }, [name, src]);
  const [i, setI] = useState(0);
  const style = { width: size, height: size, borderRadius: Math.round(size / 4.2), fontSize: Math.round(size * 0.42) };
  const cur = chain[i];
  if (cur) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={`logo img${cur.brand ? " brand" : ""}`} style={style} src={cur.url} alt="" loading="lazy" referrerPolicy="no-referrer"
      onError={() => setI((x) => x + 1)} onLoad={(e) => { if (!cur.brand && (e.target as HTMLImageElement).naturalWidth <= 16) setI((x) => x + 1); }} />; // 16px = the generic globe => next source
  }
  return <div className="logo" style={{ ...style, background: `linear-gradient(135deg, hsl(${hue(name)} 65% 48%), hsl(${(hue(name) + 40) % 360} 65% 38%))` }} aria-hidden>{name[0]?.toUpperCase()}</div>;
}
