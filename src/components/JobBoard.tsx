"use client";
import RunLoader from "@/components/RunLoader";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import JobDetail from "./JobDetail";
import Logo from "./Logo";
import Icon, { IconButton } from "./Icons";
import { useMarks, useUser } from "./UserProvider";
import { CATEGORY_LABEL, ago, daysLeft, fmtDate, hue } from "@/lib/format";
import { LEVEL_LABEL } from "@/lib/skills";

type Item = {
  id: string; title: string; location?: string; remote: boolean; url: string; postedAt?: string; deadline?: string; firstSeen: string; source: string;
  company: { key: string; name: string; categories: string[]; logo?: string | null }; skills?: string[]; level?: string;
  isNew?: boolean; updatedAt?: string | null; employmentType?: string | null; workMode?: string | null; sourceCount?: number;
  salary?: { min: number; max: number; currency: string; period: string } | null;
};
type F = { q: string; category: string; remote: boolean; hasDeadline: boolean; closing: string; posted: string; sort: string; saved: boolean; location: string; skill: string; level: string; company: string;
  view: string; domain: string; employment: string; workMode: string; region: string; salaryMin: string; companyName: string; source: string };
const DEFAULT: F = { q: "", category: "", remote: false, hasDeadline: false, closing: "", posted: "", sort: "newest", saved: false, location: "", skill: "", level: "", company: "", view: "", domain: "", employment: "", workMode: "", region: "", salaryMin: "", companyName: "", source: "" };
const csv = (v: string) => (v ? v.split(",") : []);
const tog = (v: string, x: string) => (csv(v).includes(x) ? csv(v).filter((y) => y !== x) : [...csv(v), x]).join(",");
const EMP = [["internship", "Internship"], ["full_time", "Full-time"], ["part_time", "Part-time"], ["contract", "Contract"]];
const MODES = [["remote", "Remote"], ["hybrid", "Hybrid"], ["onsite", "On-site"]];
const SOURCES = ["greenhouse", "lever", "ashby", "smartrecruiters", "workday", "eightfold", "amazon", "browser", "web", "feed", "rss"];
const DOMAINS = [["ai-ml", "AI / ML"], ["hardware", "Hardware & semiconductor"], ["quant", "Quant / trading"], ["data", "Data & analytics"], ["devops", "DevOps / cloud"], ["security", "Security"]];
const TABS = [["", "All jobs"], ["new", "New on Radar"], ["posted24", "Posted 24h"], ["posted7", "Posted 7 days"], ["updated", "Recently updated"], ["internships", "Internships"], ["closing", "Closing soon"]];
const CATS = [["", "All companies"], ["maang", "MAANG"], ["hft", "HFT / Quant"], ["big-tech", "Big Tech"], ["ai", "AI"], ["fintech", "Fintech"], ["india", "India"]];
const POSTED = [["", "Any time"], ["1", "Past 24 hours"], ["7", "Past week"], ["30", "Past month"]];

const fromUrl = (): { f: F; job: string | null } => {
  const s = new URLSearchParams(location.search);
  return { f: { q: s.get("q") ?? "", category: s.get("category") ?? "", remote: s.get("remote") === "1", hasDeadline: s.get("hasDeadline") === "1", closing: s.get("closing") ?? s.get("closingWithinDays") ?? "",
    posted: s.get("posted") ?? s.get("postedWithinDays") ?? "", sort: s.get("sort") ?? "newest", saved: s.get("saved") === "1", location: s.get("location") ?? "", skill: s.get("skill") ?? "", level: s.get("level") ?? "", company: s.get("company") ?? "", view: s.get("view") ?? "", domain: s.get("domain") ?? "", employment: s.get("employment") ?? "", workMode: s.get("workMode") ?? "", region: s.get("region") ?? "", salaryMin: s.get("salaryMin") ?? "", companyName: s.get("companyName") ?? "", source: s.get("source") ?? "" }, job: s.get("job") };
};

/** Checkbox-styled row (single-select groups use it as a radio). */
function Opt({ on, label, onClick, radio }: { on: boolean; label: string; onClick: () => void; radio?: boolean }) {
  return <button type="button" className="opt" role={radio ? "radio" : "checkbox"} aria-checked={on} onClick={onClick}><span className={`box ${on ? "on" : ""} ${radio ? "rad" : ""}`}>{on && <Icon name="check" size={13} />}</span>{label}</button>;
}

/** Renders the children and, when `promo` is set, the gradient promo card right after them (like the reference design). */
function WithPromo({ children, promo }: { children: React.ReactNode; promo: boolean }) {
  return <>{children}{promo && (
    <article className="jcard promo">
      <h2>Find your <span>dream job</span></h2>
      <p>Create a free account to save jobs, track applications and get alerts for the roles, skills and companies you pick.</p>
      <Link href="/signup" className="promo-btn">Create free account</Link>
    </article>)}</>;
}

const fmtMoney = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(n % 1000 ? 1 : 0)}k` : String(n));

export default function JobBoard() {
  const { user, ready } = useUser();
  const [f, setF] = useState<F>(DEFAULT);
  const [urlReady, setUrlReady] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [meta, setMeta] = useState<{ total: number; page: number; pages: number } | null>(null);
  const [stats, setStats] = useState<{ openJobs: number; companies: number; newLast24h: number; jobsWithDeadline: number; scan?: { week: number; of: number; pass: string; tracked: number; scanned: number; nextRound: string } | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [cachedAt, setCachedAt] = useState<number | null>(null);
  const [saved, toggleSaved] = useMarks("saved");
  const [applied] = useMarks("applied");
  const [qInput, setQInput] = useState("");
  const [skills, setSkills] = useState<{ name: string; n: number }[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const savedIds = f.saved ? [...saved].slice(0, 100).join(",") : "";

  useEffect(() => { const u = fromUrl(); setF(u.f); setQInput(u.f.q); setJobId(u.job); setUrlReady(true); }, []);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (f.q) p.set("q", f.q); if (f.category) p.set("category", f.category); if (f.remote) p.set("remote", "1");
    if (f.hasDeadline) p.set("hasDeadline", "1"); if (f.closing) p.set("closingWithinDays", f.closing);
    if (f.posted) p.set("postedWithinDays", f.posted); if (f.sort !== "newest") p.set("sort", f.sort); if (f.location) p.set("location", f.location);
    if (f.company) p.set("company", f.company); if (f.skill) p.set("skill", f.skill); if (f.level) p.set("level", f.level);
    if (f.view) p.set("view", f.view); if (f.domain) p.set("domain", f.domain); if (f.employment) p.set("employment", f.employment); if (f.workMode) p.set("workMode", f.workMode); if (f.region) p.set("region", f.region);
    if (f.salaryMin) p.set("salaryMin", f.salaryMin); if (f.companyName) p.set("companyName", f.companyName); if (f.source) p.set("source", f.source);
    return p;
  }, [f]);

  useEffect(() => { // shareable address bar
    if (!urlReady) return;
    const p = new URLSearchParams(query); if (f.saved) p.set("saved", "1"); if (jobId) p.set("job", jobId);
    history.replaceState(null, "", p.toString() ? `?${p}` : location.pathname);
  }, [query, f.saved, jobId, urlReady]);

  useEffect(() => { const t = setTimeout(() => setF((x) => (x.q === qInput ? x : { ...x, q: qInput })), 300); return () => clearTimeout(t); }, [qInput]);

  const load = useCallback(async (page: number, append: boolean, silent = false) => {
    abort.current?.abort(); const ac = (abort.current = new AbortController());
    if (!silent) setLoading(true);
    const p = new URLSearchParams(query); p.set("page", String(page)); p.set("limit", "24");
    if (f.saved) { if (!savedIds) { setItems([]); setMeta({ total: 0, page: 1, pages: 1 }); setLoading(false); return; } p.set("ids", savedIds); }
    const cacheKey = `jr:list:${p.toString()}`;
    try {
      const r = await fetch(`/api/v1/jobs?${p}`, { signal: ac.signal });
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json();
      setItems((cur) => (append ? [...cur, ...j.data] : j.data)); setMeta(j.meta);
      setProblem(j.meta.stale ? "The server can’t reach its database right now — showing the last known results." : null); setCachedAt(null);
      if (!append) { try { localStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), j })); } catch { /* quota */ } }
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      const c = localStorage.getItem(cacheKey);
      if (c && !append) { const { at, j } = JSON.parse(c); setItems(j.data); setMeta(j.meta); setCachedAt(at); setProblem("Can’t reach the server. Showing saved results."); }
      else setProblem("Can’t reach the server right now. We’ll keep retrying automatically.");
    } finally { if (!ac.signal.aborted) setLoading(false); }
  }, [query, f.saved, savedIds]);

  useEffect(() => { if (urlReady && (!f.saved || ready)) load(1, false); }, [load, urlReady, f.saved, ready]);

  useEffect(() => { // live refresh: every 60s (15s while failing) and on tab focus
    if (!urlReady) return;
    const tick = () => { if (document.visibilityState === "visible" && (meta?.page ?? 1) <= 1) load(1, false, true); };
    const t = setInterval(tick, problem ? 15_000 : 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick); };
  }, [urlReady, load, meta?.page, problem]);

  useEffect(() => {
    const go = () => fetch("/api/v1/stats").then((r) => r.json()).then((j) => setStats(j.data)).catch(() => {});
    go(); const t = setInterval(go, 60_000); return () => clearInterval(t);
  }, []);
  useEffect(() => { fetch("/api/v1/skills").then((r) => r.json()).then((j) => setSkills(j.data)).catch(() => {}); }, []);
  useEffect(() => { const h = (e: KeyboardEvent) => e.key === "Escape" && setJobId(null); window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, []);
  useEffect(() => { document.body.classList.toggle("no-scroll", !!jobId); return () => document.body.classList.remove("no-scroll"); }, [jobId]);

  const set = (patch: Partial<F>) => setF((x) => ({ ...x, ...patch }));
  const reset = () => { setF(DEFAULT); setQInput(""); };
  const labelOf = (list: string[][], v: string) => list.find((x) => x[0] === v)?.[1] ?? v;
  const pills = [
    ...csv(f.category).map((v) => ({ k: "category" as keyof F, v, label: labelOf(CATS, v) })), ...csv(f.level).map((v) => ({ k: "level" as keyof F, v, label: LEVEL_LABEL[v] ?? v })),
    ...csv(f.domain).map((v) => ({ k: "domain" as keyof F, v, label: labelOf(DOMAINS, v) })), ...csv(f.employment).map((v) => ({ k: "employment" as keyof F, v, label: labelOf(EMP, v) })), ...csv(f.workMode).map((v) => ({ k: "workMode" as keyof F, v, label: labelOf(MODES, v) })),
    ...csv(f.skill).map((v) => ({ k: "skill" as keyof F, v, label: v })), ...csv(f.source).map((v) => ({ k: "source" as keyof F, v, label: `via ${v}` })),
    ...(f.company ? [{ k: "company" as keyof F, v: "", label: `Company: ${f.company}` }] : []), ...(f.companyName ? [{ k: "companyName" as keyof F, v: "", label: `Company: ${f.companyName}` }] : []),
    ...(f.location ? [{ k: "location" as keyof F, v: "", label: f.location }] : []), ...(f.region ? [{ k: "region" as keyof F, v: "", label: f.region === "india" ? "India" : "International" }] : []),
    ...(f.remote ? [{ k: "remote" as keyof F, v: "", label: "Remote" }] : []), ...(f.hasDeadline ? [{ k: "hasDeadline" as keyof F, v: "", label: "Has closing date" }] : []),
    ...(f.closing ? [{ k: "closing" as keyof F, v: "", label: `Closing in ${f.closing}d` }] : []), ...(f.salaryMin ? [{ k: "salaryMin" as keyof F, v: "", label: `Salary ≥ ${Number(f.salaryMin).toLocaleString()}/yr` }] : []),
    ...(f.posted ? [{ k: "posted" as keyof F, v: "", label: POSTED.find((x) => x[0] === f.posted)?.[1] ?? "" }] : []), ...(f.saved ? [{ k: "saved" as keyof F, v: "", label: "Saved" }] : []),
  ];
  const clearPill = (k: keyof F, v: string) => set({ [k]: v ? tog(String(f[k]), v) : DEFAULT[k] } as Partial<F>);

  return (
    <div className="jobs-shell">
      <aside className={`filters-panel ${showFilters ? "open" : ""}`}>
        <div className="fp-head"><h2>Filters</h2><button className="link" onClick={reset}>Reset all</button></div>

        <h3>Companies</h3>
        {CATS.filter((c) => c[0]).map(([v, label]) => <Opt key={v} on={csv(f.category).includes(v)} label={label} onClick={() => set({ category: tog(f.category, v) })} />)}
        <input value={f.companyName} onChange={(e) => set({ companyName: e.target.value })} placeholder="Company name…" aria-label="Company name" style={{ marginTop: 8 }} />

        <h3>Domain</h3>
        {DOMAINS.map(([k, v]) => <Opt key={k} on={csv(f.domain).includes(k)} label={v} onClick={() => set({ domain: tog(f.domain, k) })} />)}

        <h3>Experience level</h3>
        {Object.entries(LEVEL_LABEL).map(([k, v]) => <Opt key={k} on={csv(f.level).includes(k)} label={v} onClick={() => set({ level: tog(f.level, k) })} />)}

        <h3>Job type</h3>
        {EMP.map(([k, v]) => <Opt key={k} on={csv(f.employment).includes(k)} label={v} onClick={() => set({ employment: tog(f.employment, k) })} />)}

        <h3>Work style</h3>
        {MODES.map(([k, v]) => <Opt key={k} on={csv(f.workMode).includes(k)} label={v} onClick={() => set({ workMode: tog(f.workMode, k) })} />)}
        <Opt on={f.hasDeadline} label="Has a closing date" onClick={() => set({ hasDeadline: !f.hasDeadline })} />
        <Opt on={f.saved} label={`Saved jobs (${saved.size})`} onClick={() => set({ saved: !f.saved })} />

        <h3>Posted</h3>
        {POSTED.map(([v, label]) => <Opt key={v} radio on={f.posted === v} label={label} onClick={() => set({ posted: v })} />)}

        <h3>Region</h3>
        <Opt radio on={!f.region} label="Anywhere" onClick={() => set({ region: "" })} /><Opt radio on={f.region === "india"} label="India" onClick={() => set({ region: "india" })} /><Opt radio on={f.region === "international"} label="International" onClick={() => set({ region: "international" })} />

        <h3>Salary (disclosed only)</h3>
        <input type="number" min={0} step={10000} value={f.salaryMin} onChange={(e) => set({ salaryMin: e.target.value })} placeholder="Min per year, e.g. 120000" aria-label="Minimum annual salary" />
        <p className="muted small">Only jobs that state a pay range. Amounts are compared as written, never currency-converted.</p>

        <h3>Source</h3>
        {SOURCES.map((v) => <Opt key={v} on={csv(f.source).includes(v)} label={v} onClick={() => set({ source: tog(f.source, v) })} />)}

        <h3>Skills (must have all)</h3>
        <select value="" onChange={(e) => e.target.value && set({ skill: tog(f.skill, e.target.value) })} aria-label="Add skill">
          <option value="">Add a skill…</option>
          {skills.map((x) => <option key={x.name} value={x.name}>{x.name} ({x.n.toLocaleString()})</option>)}</select>
        <h3>Location</h3>
        <input value={f.location} onChange={(e) => set({ location: e.target.value })} placeholder="City or country" aria-label="Location" />
        <h3>Sort by</h3>
        <select value={f.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort"><option value="newest">Newest first</option><option value="closing">Closing soonest</option><option value="company">Company A–Z</option><option value="discovered">Recently discovered</option><option value="updated">Recently updated</option><option value="salary">Highest salary</option></select>
      </aside>

      <section className="jobs-main">
        <div className="searchbar">
          <span className="circ-ico"><Icon name="search" size={20} /></span>
          <input value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="Search roles, companies, locations…" aria-label="Search jobs" />
          <button className="filter-toggle ibtn" style={{ width: 44, height: 44 }} onClick={() => setShowFilters((s) => !s)} aria-label="Toggle filters"><Icon name="filter" size={18} /></button>
        </div>
        <div className="tabs" role="tablist">{TABS.map(([v, label]) => <button key={v} role="tab" aria-selected={f.view === v} className={`tab ${f.view === v ? "on" : ""}`} onClick={() => set({ view: v })}>{label}</button>)}</div>
        {pills.length > 0 && <div className="pillrow">{pills.map((p) => <span key={`${p.k}:${p.v}:${p.label}`} className="pchip">{p.label}<button type="button" className="cbtn" onClick={() => clearPill(p.k, p.v)} aria-label={`Remove ${p.label}`}><Icon name="x" size={11} /></button></span>)}</div>}
        <p className="muted small statline">
          {meta ? <><b>{meta.total.toLocaleString()}</b> jobs</> : "Loading…"}{stats && <> · {stats.companies.toLocaleString()} companies with open jobs{stats.scan ? ` (${stats.scan.tracked.toLocaleString()} tracked)` : ""} · {stats.newLast24h.toLocaleString()} new today · {stats.jobsWithDeadline.toLocaleString()} with closing dates</>}{loading && meta && " · updating…"}
          {stats?.scan && <span className="banner" role="status" style={{ display: "block", marginTop: 6 }}>Scan rotation: week <b>{stats.scan.week}</b> of {stats.scan.of} ({stats.scan.pass === "full" ? "full pass" : "leftover pass"}) · <b>{stats.scan.scanned.toLocaleString()}</b> of <b>{stats.scan.tracked.toLocaleString()}</b> companies scanned this round · next round starts {new Date(stats.scan.nextRound).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>}
        </p>
        {problem && <div className="banner warn">⚠ {problem}{cachedAt ? ` (saved ${ago(new Date(cachedAt))})` : ""} <button className="link" onClick={() => load(1, false)}>Retry now</button></div>}

        {!loading && !items.length && !problem && <div className="empty"><p>No jobs match these filters.</p><button onClick={reset}>Clear filters</button></div>}
        <div className="cards">
          {loading && !items.length && <div style={{ gridColumn: "1 / -1" }}><RunLoader compact label="Scanning career sites…" /></div>}
          {items.map((j, i) => {
            const left = daysLeft(j.deadline), isNew = !!j.isNew, isUpdated = !!j.updatedAt && Date.now() - +new Date(j.updatedAt) < 7 * 864e5;
            const sal = j.salary ? `${j.salary.currency} ${fmtMoney(j.salary.min)}–${fmtMoney(j.salary.max)} / ${j.salary.period}` : null;
            const tags = [j.employmentType === "internship" ? "Internship" : j.level && LEVEL_LABEL[j.level], j.workMode && j.workMode !== "onsite" ? labelOf(MODES, j.workMode) : null, sal, ...(j.skills ?? []).slice(0, 2)].filter(Boolean).slice(0, 4) as string[];
            return (
              <WithPromo key={j.id} promo={i === 1 && !user && ready}>
                <article className={`jcard pc${hue(j.company.name) % 6} ${applied.has(j.id) ? "applied" : ""}`} onClick={() => setJobId(j.id)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setJobId(j.id)}>
                  <div className="jtop">
                    {left !== null ? <div className={`big ${left <= 7 ? "urgent" : ""}`}>{left >= 0 ? <>Closes in {left}<small> {left === 1 ? "day" : "days"}</small></> : "Closed"}</div>
                      : <div className="big">{ago(j.postedAt ?? j.firstSeen)}</div>}
                    {isNew ? <span className="newdot" title="First discovered by Job Radar in the last 24 hours">NEW</span> : isUpdated ? <span className="newdot upd" title="This posting changed recently">UPDATED</span> : null}
                  </div>
                  <div className="jmid">
                    <div className="grow"><h3 className="jtitle">{j.title}</h3><div className="jco">{j.company.name}</div></div>
                    <Logo name={j.company.name} src={j.company.logo} size={58} />
                  </div>
                  <div className="jmeta"><div><Icon name="pin" size={17} /> <span>{j.location || "Location n/a"}</span></div>
                    <div><Icon name="clock" size={17} /> <span>{j.postedAt ? `Posted ${fmtDate(j.postedAt)}` : "Posted: n/a"} · Found {ago(j.firstSeen)}</span></div>
                    <div className="src"><span>via {j.source}{j.sourceCount && j.sourceCount > 1 ? ` +${j.sourceCount - 1} more` : ""}</span></div></div>
                  <div className="jtags">{tags.map((t) => <span key={t} className="otag">{t}</span>)}
                    {j.company.categories.filter((c) => ["maang", "hft"].includes(c)).slice(0, 1).map((c) => <span key={c} className="otag strong">{CATEGORY_LABEL[c]}</span>)}</div>
                  <div className="jact" onClick={(e) => e.stopPropagation()}>
                    <a className="applynow" href={j.url} target="_blank" rel="noopener noreferrer">Apply now</a>
                    <IconButton icon="heart" label={saved.has(j.id) ? "Saved — click to remove" : "Save job"} active={saved.has(j.id)} onClick={() => toggleSaved(j.id)} size={48} className="heartbtn" />
                  </div>
                </article>
              </WithPromo>
            );
          })}
        </div>
        {meta && meta.page < meta.pages && <button className="more" disabled={loading} onClick={() => load(meta.page + 1, true)}>Load more jobs</button>}
      </section>

      {jobId && (<>
        <div className="drawer-bg" onClick={() => setJobId(null)} />
        <aside className="drawer" role="dialog" aria-label="Job details"><JobDetail id={jobId} onClose={() => setJobId(null)} onSkill={(k) => { set({ skill: k }); setJobId(null); }} /></aside>
      </>)}
    </div>
  );
}
