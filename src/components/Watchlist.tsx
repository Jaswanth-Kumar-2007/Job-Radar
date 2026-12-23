"use client";
import RunLoader from "@/components/RunLoader";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import JobRow, { MiniJob } from "./JobRow";
import Logo from "./Logo";
import Icon from "./Icons";
import { useUser } from "./UserProvider";
import { CATEGORY_LABEL } from "@/lib/format";

type Co = { key: string; name: string; categories: string[]; logo?: string | null; openJobs: number; newLast7Days: number; activity: { w: string; n: number }[] };

/** 12 weekly bars: how many jobs this company newly published each week. */
function Activity({ data }: { data: { w: string; n: number }[] }) {
  const weeks = Array.from({ length: 12 }, (_, i) => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - (11 - i) * 7); return d.toISOString().slice(0, 10); });
  const by = new Map(data.map((x) => [x.w, x.n])), vals = weeks.map((w) => by.get(w) ?? 0), max = Math.max(1, ...vals);
  return <svg viewBox="0 0 120 32" className="spark" role="img" aria-label="Hiring activity, last 12 weeks">{vals.map((v, i) => <rect key={i} x={i * 10 + 1} y={30 - Math.max(1.5, (v / max) * 28)} width={8} height={Math.max(1.5, (v / max) * 28)} rx={2}><title>{`Week of ${weeks[i]}: ${v} new`}</title></rect>)}</svg>;
}

export default function Watchlist() {
  const { user, ready, toggleFollow } = useUser();
  const [cos, setCos] = useState<Co[] | null>(null), [err, setErr] = useState(false);
  const [cat, setCat] = useState(""), [jobs, setJobs] = useState<MiniJob[] | null>(null), [sort, setSort] = useState<"discovered" | "newest">("discovered");

  const load = useCallback(() => fetch("/api/me/follows").then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => { setCos(j.data); setErr(false); }).catch(() => setErr(true)), []);
  useEffect(() => { if (user) load(); }, [user, load]);

  const cats = useMemo(() => [...new Set((cos ?? []).flatMap((c) => c.categories))].filter((c) => c !== "aggregator"), [cos]);
  const shown = useMemo(() => (cos ?? []).filter((c) => !cat || c.categories.includes(cat)), [cos, cat]);
  useEffect(() => {
    if (!shown.length) { setJobs(cos ? [] : null); return; }
    const keys = shown.map((c) => c.key).slice(0, 200).join(",");
    fetch(`/api/v1/jobs?company=${encodeURIComponent(keys)}&sort=${sort}&limit=30`).then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => setJobs(j.data)).catch(() => setJobs([]));
  }, [shown, sort, cos]);

  if (!ready) return <RunLoader label="Loading your watchlist…" />;
  if (!user) return <div className="empty" style={{ padding: "56px 0" }}><h1>Watchlist</h1><p className="muted">Log in to follow companies and get notified when they post new jobs.</p><p><Link className="btn primary" href="/login?next=/watchlist">Log in</Link> <Link className="btn" href="/signup">Create account</Link></p></div>;

  return (
    <div>
      <h1>Watchlist</h1>
      {err && <div className="banner warn">Couldn’t load your watchlist. <button className="link" onClick={load}>Retry</button></div>}
      {cos && !cos.length && <div className="empty"><p>You’re not following any companies yet.</p><p><Link className="btn primary" href="/companies">Browse companies</Link></p></div>}
      {cos && cos.length > 0 && <>
        <div className="toggles"><button className={`tgl ${!cat ? "on" : ""}`} onClick={() => setCat("")}>All ({cos.length})</button>
          {cats.map((c) => <button key={c} className={`tgl ${cat === c ? "on" : ""}`} onClick={() => setCat(c)}>{CATEGORY_LABEL[c] ?? c}</button>)}</div>
        <div className="folgrid">{shown.map((c) => (
          <div key={c.key} className="card folcard">
            <div className="row"><Logo name={c.name} src={c.logo} size={44} /><div className="grow"><Link href={`/companies/${c.key}`} className="title">{c.name}</Link>
              <div className="muted small">{c.openJobs} open · {c.newLast7Days} new this week</div></div>
              <button className="ibtn on" style={{ width: 34, height: 34 }} title={`Unfollow ${c.name}`} aria-label={`Unfollow ${c.name}`} onClick={() => toggleFollow(c.key).then(load)}><Icon name="check" size={15} /></button></div>
            <Activity data={c.activity} /><div className="muted small">Hiring activity · last 12 weeks</div>
          </div>))}</div>
        <div className="row between" style={{ marginTop: 24 }}><h2>Openings from your companies</h2>
          <select value={sort} onChange={(e) => setSort(e.target.value as "discovered" | "newest")} aria-label="Sort"><option value="discovered">Recently discovered</option><option value="newest">Recently posted</option></select></div>
        {jobs === null && <div className="skeleton" style={{ height: 160 }} />}
        {jobs && !jobs.length && <p className="muted">No open jobs from these companies right now.</p>}
        <div className="jlist">{jobs?.map((j) => <JobRow key={j.id} j={j} />)}</div>
      </>}
    </div>
  );
}
