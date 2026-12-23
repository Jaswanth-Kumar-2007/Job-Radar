"use client";
import Link from "next/link";
import Logo from "./Logo";
import { ago, daysLeft } from "@/lib/format";

export type MiniJob = {
  id: string; title: string; location?: string | null; url: string; postedAt?: string | null; firstSeen: string; deadline?: string | null; isNew?: boolean;
  employmentType?: string | null; relevance?: number; reasons?: string[];
  salary?: { min: number; max: number; currency: string; period: string } | null;
  company: { key: string; name: string; logo?: string | null };
};

const money = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(n % 1000 ? 1 : 0)}k` : String(n));

/** Compact job line used on the dashboard and watchlist. */
export default function JobRow({ j }: { j: MiniJob }) {
  const left = daysLeft(j.deadline ?? undefined);
  return (
    <Link href={`/jobs?job=${encodeURIComponent(j.id)}`} className="jrow">
      <Logo name={j.company.name} src={j.company.logo} size={40} />
      <div className="grow">
        <div className="jr-title">{j.title}{j.isNew && <span className="chip tag new">NEW</span>}</div>
        <div className="muted small">{j.company.name} · {j.location || "Location n/a"} · found {ago(j.firstSeen)}
          {j.salary ? ` · ${j.salary.currency} ${money(j.salary.min)}–${money(j.salary.max)}/${j.salary.period}` : ""}</div>
        {j.reasons && j.reasons.length > 0 && <div className="why small">{j.reasons.join(" · ")}</div>}
      </div>
      {j.relevance != null && <span className="score" title="Relevance to your preferences">{j.relevance}%</span>}
      {left !== null && left >= 0 && <span className={`dl ${left <= 3 ? "urgent" : ""}`}>{left === 0 ? "Closes today" : left === 1 ? "Closes tomorrow" : `${left}d left`}</span>}
    </Link>
  );
}
