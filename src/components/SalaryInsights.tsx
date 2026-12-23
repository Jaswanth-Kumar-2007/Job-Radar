"use client";
import RunLoader from "@/components/RunLoader";
import { useEffect, useState } from "react";

type Row = { label: string; n: number; min: number; p25: number; median: number; avg: number; p75: number; max: number };
type Res = { currency: string; by: string; minSamples: number; note: string; overall: { n: number; avg: number | null; median: number | null }; currencies: { c: string; n: number }[]; data: Row[] };
const BYS: [string, string][] = [["company", "Company"], ["title", "Job title"], ["location", "City"], ["country", "Country"], ["level", "Experience level"], ["category", "Company category"]];
const fmt = (n: number | null, cur: string) => (n == null ? "–" : new Intl.NumberFormat("en", { style: "currency", currency: cur, maximumFractionDigits: 0, notation: n >= 1e6 ? "compact" : "standard" }).format(n));

export default function SalaryInsights() {
  const [by, setBy] = useState("company"), [cur, setCur] = useState("USD"), [q, setQ] = useState(""), [minN, setMinN] = useState(3);
  const [res, setRes] = useState<Res | null>(null), [err, setErr] = useState(false);
  useEffect(() => {
    setRes(null); setErr(false);
    const t = setTimeout(() => fetch(`/api/v1/insights?by=${by}&currency=${cur}&minN=${minN}&q=${encodeURIComponent(q)}`).then((r) => (r.ok ? r.json() : Promise.reject())).then(setRes).catch(() => setErr(true)), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [by, cur, q, minN]);

  const hi = Math.max(1, ...(res?.data ?? []).map((r) => r.p75));
  return (
    <div>
      <h1>Salary insights</h1>
      <p className="muted">Built only from pay ranges that companies state in their job postings. Nothing is estimated. Each posting counts as the midpoint of its range, shown per year. Currencies are never converted.</p>
      <div className="row ctl">
        <select value={by} onChange={(e) => setBy(e.target.value)} aria-label="Group by">{BYS.map(([k, v]) => <option key={k} value={k}>By {v.toLowerCase()}</option>)}</select>
        <select value={cur} onChange={(e) => setCur(e.target.value)} aria-label="Currency">{(res?.currencies ?? [{ c: "USD", n: 0 }]).map((c) => <option key={c.c} value={c.c}>{c.c}{c.n ? ` (${c.n.toLocaleString()} jobs)` : ""}</option>)}</select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by title or company…" aria-label="Filter" />
        <select value={minN} onChange={(e) => setMinN(Number(e.target.value))} aria-label="Minimum samples"><option value={2}>≥ 2 postings</option><option value={3}>≥ 3 postings</option><option value={5}>≥ 5 postings</option><option value={10}>≥ 10 postings</option></select>
      </div>
      {err && <div className="banner warn">Insights are temporarily unavailable. <button className="link" onClick={() => setBy(by)}>Retry</button></div>}
      {!res && !err && <RunLoader compact label="Crunching salaries…" />}
      {res && <>
        <div className="stats"><div className="stat"><b>{res.overall.n.toLocaleString()}</b><span>postings with a stated {res.currency} salary</span></div>
          <div className="stat"><b>{fmt(res.overall.median, res.currency)}</b><span>median (per year)</span></div><div className="stat"><b>{fmt(res.overall.avg, res.currency)}</b><span>average (per year)</span></div></div>
        {!res.data.length && <div className="empty"><p>Not enough disclosed salaries for this selection (a group needs at least {res.minSamples} postings). Salary information is unavailable rather than guessed.</p></div>}
        <div className="sal">{res.data.map((r) => (
          <div key={r.label} className="salrow">
            <div className="lbl"><b>{r.label}</b><span className="muted small">{r.n} posting{r.n > 1 ? "s" : ""}</span></div>
            <div className="bar" title={`${fmt(r.min, res.currency)} – ${fmt(r.max, res.currency)} across postings`}>
              <span className="rng" style={{ left: `${(r.p25 / hi) * 100}%`, width: `${Math.max(1, ((r.p75 - r.p25) / hi) * 100)}%` }} />
              <span className="med" style={{ left: `${(r.median / hi) * 100}%` }} />
            </div>
            <div className="num"><b>{fmt(r.median, res.currency)}</b><span className="muted small">median · avg {fmt(r.avg, res.currency)}</span></div>
          </div>))}</div>
        <p className="muted small">Bar = middle 50% of postings (25th–75th percentile), marker = median. {res.note}</p>
      </>}
    </div>
  );
}
