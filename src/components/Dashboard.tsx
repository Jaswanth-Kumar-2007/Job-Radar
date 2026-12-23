"use client";
import RunLoader from "@/components/RunLoader";
import Link from "next/link";
import { useEffect, useState } from "react";
import JobCard from "./JobCard";
import type { MiniJob } from "./JobRow";
import Logo from "./Logo";
import { useUser } from "./UserProvider";
import { logoUrl } from "@/lib/logo";

type Dash = {
  stats: { open_jobs: number; companies: number; internships: number; with_salary: number; with_deadline: number };
  trends: { newJobsPerDay: { day: string; n: number }[]; note: string };
  trendingCompanies: { key: string; name: string; website?: string | null; newJobs: number; openJobs: number }[];
  sections: Record<string, MiniJob[]>; stale?: boolean;
};
const TABS: [string, string][] = [["latest", "Latest"], ["discovered", "Newly discovered"], ["closing", "Closing soon"], ["internships", "Internships"], ["hft", "HFT / Quant"], ["ai", "AI / ML"], ["hardware", "Hardware & semis"]];
const LINKS: Record<string, string> = { latest: "/jobs", discovered: "/jobs?view=new", closing: "/jobs?view=closing", internships: "/jobs?view=internships", hft: "/jobs?category=hft", ai: "/jobs?domain=ai-ml", hardware: "/jobs?domain=hardware" };

function Trend({ data }: { data: { day: string; n: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.n)), w = 600, h = 120, bw = w / data.length;
  return (
    <svg viewBox={`0 0 ${w} ${h + 22}`} className="trend" role="img" aria-label="New jobs discovered per day, last 30 days">
      {data.map((d, i) => { const bh = Math.max(2, (d.n / max) * h); return <rect key={d.day} x={i * bw + 2} y={h - bh} width={bw - 4} height={bh} rx={3}><title>{`${d.day}: ${d.n} new jobs`}</title></rect>; })}
      <text x="0" y={h + 16} className="axis">{data[0]?.day.slice(5)}</text><text x={w} y={h + 16} textAnchor="end" className="axis">{data[data.length - 1]?.day.slice(5)}</text>
    </svg>
  );
}

export default function Dashboard() {
  const { user, ready } = useUser();
  const [d, setD] = useState<Dash | null>(null), [err, setErr] = useState(false), [tab, setTab] = useState("latest");
  const [rec, setRec] = useState<{ data: MiniJob[]; needsPreferences?: boolean } | null>(null);
  const [fol, setFol] = useState<{ key: string; name: string; logo?: string | null; newLast7Days: number; openJobs: number }[] | null>(null);

  useEffect(() => { fetch("/api/v1/dashboard").then((r) => (r.ok ? r.json() : Promise.reject())).then(setD).catch(() => setErr(true)); }, []);
  useEffect(() => {
    if (!user) return;
    fetch("/api/me/recommendations?limit=8").then((r) => (r.ok ? r.json() : null)).then(setRec).catch(() => {});
    fetch("/api/me/follows").then((r) => (r.ok ? r.json() : null)).then((j) => j && setFol(j.data)).catch(() => {});
  }, [user]);

  if (err) return <div className="banner warn">The dashboard is temporarily unavailable. <button className="link" onClick={() => location.reload()}>Retry</button></div>;
  if (!d) return <RunLoader label="Loading your dashboard…" />;
  const s = d.stats;
  return (
    <div className="dash">
      <h1>Dashboard</h1>
      <div className="stats">
        {[[s.open_jobs, "open jobs"], [s.companies, "companies hiring"], [s.internships, "internships"], [s.with_deadline, "with a closing date"], [s.with_salary, "with disclosed salary"]].map(([n, l]) => <div key={l as string} className="stat"><b>{Number(n).toLocaleString()}</b><span>{l}</span></div>)}
      </div>

      {ready && user && (
        <section className="card">
          <div className="row between"><h2>Recommended for you</h2><Link href="/alerts">Edit preferences</Link></div>
          {rec === null && <div className="skeleton" style={{ height: 120 }} />}
          {rec?.needsPreferences && <p className="muted">Tell us your roles, skills or companies and we’ll rank jobs for you with an explanation for each match. <Link href="/alerts">Set preferences →</Link></p>}
          {rec && !rec.needsPreferences && !rec.data.length && <p className="muted">No matches right now — new jobs are checked every hour.</p>}
          <div className="cards dcards">{rec?.data.map((j) => <JobCard key={j.id} j={j as never} />)}</div>
        </section>
      )}
      {ready && user && fol && (
        <section className="card">
          <div className="row between"><h2>Followed companies</h2><Link href="/watchlist">Open watchlist</Link></div>
          {!fol.length && <p className="muted">You’re not following any company yet. Open a company page and press Follow.</p>}
          <div className="folrow">{fol.slice(0, 8).map((c) => <Link key={c.key} href={`/watchlist`} className="folchip"><Logo name={c.name} src={c.logo} size={32} /><span>{c.name}</span>{c.newLast7Days > 0 && <b className="chip tag new">{c.newLast7Days} new</b>}</Link>)}</div>
        </section>
      )}
      {ready && !user && <div className="card promo-inline"><b>Get personal recommendations, a company watchlist and deadline reminders.</b> <Link className="btn primary" href="/signup">Create free account</Link></div>}

      <section className="card">
        <div className="tabs" role="tablist">{TABS.map(([k, l]) => <button key={k} className={`tab ${tab === k ? "on" : ""}`} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
        <div className="cards dcards">{(d.sections[tab] ?? []).map((j) => <JobCard key={j.id} j={j as never} />)}</div>
        {!(d.sections[tab] ?? []).length && <p className="muted">{tab === "discovered" ? "Jobs found by the radar in the last 24 hours appear here after the next hourly refresh." : "Nothing here right now."}</p>}
        <p><Link href={LINKS[tab]}>See all →</Link></p>
      </section>

      <div className="two">
        <section className="card"><h2>Hiring trend</h2><Trend data={d.trends.newJobsPerDay} /><p className="muted small">{d.trends.note}</p></section>
        <section className="card"><h2>Trending companies</h2><p className="muted small">Most new postings in the last 7 days</p>
          <ol className="trendlist">{d.trendingCompanies.map((c) => <li key={c.key}><Logo name={c.name} src={logoUrl(c.website)} size={28} /><Link href={`/companies/${c.key}`} className="grow">{c.name}</Link><span className="muted small">{c.newJobs} new · {c.openJobs} open</span></li>)}</ol>
          {!d.trendingCompanies.length && <p className="muted small">Trends appear after a few hourly refreshes.</p>}</section>
      </div>
    </div>
  );
}
