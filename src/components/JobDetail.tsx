"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CATEGORY_LABEL, ago, daysLeft, fmtDate } from "@/lib/format";
import { useMarks } from "./UserProvider";
import Icon, { IconButton } from "./Icons";
import Logo from "./Logo";
import Description from "./Description";
import { LEVEL_LABEL } from "@/lib/skills";

type Job = {
  id: string; title: string; url: string; location?: string; remote: boolean; source: string; status: string;
  postedAt?: string; employmentType?: string | null; workMode?: string | null; updatedAt?: string | null;
  salary?: { min: number; max: number; currency: string; period: string } | null; sources?: { source: string; url: string }[];
  deadline?: string; deadlineOrigin?: string; firstSeen: string; lastSeen: string;
  company: { key: string; name: string; categories: string[]; logo?: string | null }; description?: string; aiSummary?: string; skills?: string[]; level?: string;
};

async function ai(body: object): Promise<{ text?: string; error?: string }> {
  try {
    const r = await fetch("/api/v1/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    return r.ok ? { text: j.data.text } : { error: j.error?.message ?? "AI request failed" };
  } catch { return { error: "Network error - check your connection and try again." }; }
}

function AIPanel({ job }: { job: Job }) {
  const [out, setOut] = useState<{ title: string; text?: string; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [resume, setResume] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => { setResume(localStorage.getItem("jr:resume") ?? ""); setOut(job.aiSummary ? { title: "Summary", text: job.aiSummary } : null); }, [job.id, job.aiSummary]);
  const run = async (task: string, title: string) => {
    if ((task === "fit" || task === "cover") && !resume.trim()) { setOut({ title, error: "Paste your resume text below first (it stays in your browser)." }); return; }
    if (task === "ask" && !q.trim()) return;
    setBusy(true); setOut({ title });
    const r = await ai({ jobId: job.id, task, resume, question: q });
    setOut({ title, ...r }); setBusy(false);
  };
  return (
    <section className="card ai">
      <h3>✨ AI assistant</h3>
      <div className="row">
        <button disabled={busy} onClick={() => run("summary", "Summary")}>Summarize</button>
        <button disabled={busy} onClick={() => run("fit", "Fit with my resume")}>Am I a fit?</button>
        <button disabled={busy} onClick={() => run("cover", "Cover letter")}>Cover letter</button>
      </div>
      <textarea placeholder="Paste your resume text (saved only in this browser)…" value={resume} rows={3}
        onChange={(e) => { setResume(e.target.value); localStorage.setItem("jr:resume", e.target.value); }} />
      <div className="row">
        <input placeholder="Ask about this job… (visa? remote? team?)" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && run("ask", "Answer")} />
        <button disabled={busy} onClick={() => run("ask", "Answer")}>Ask</button>
      </div>
      {out && <div className="aiout"><b>{out.title}</b>{busy && <span className="muted"> thinking…</span>}
        {out.error ? <p className="warn">{out.error}</p> : <div className="pre">{out.text}</div>}</div>}
    </section>
  );
}

export default function JobDetail({ id, onClose, onSkill, standalone = false }: { id: string; onClose?: () => void; onSkill?: (s: string) => void; standalone?: boolean }) {
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offlineCopy, setOfflineCopy] = useState(false);
  const [saved, toggleSaved] = useMarks("saved");
  const [applied, toggleApplied] = useMarks("applied");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setError(null); setOfflineCopy(false);
    try {
      const r = await fetch(`/api/v1/jobs/${encodeURIComponent(id)}`);
      if (r.status === 404) { setJob(null); setError("This job is no longer available."); return; }
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()).data as Job; setJob(j);
      try { localStorage.setItem(`jr:job:${id}`, JSON.stringify(j)); } catch { /* quota */ }
    } catch {
      const c = localStorage.getItem(`jr:job:${id}`); // network/DB failure: fall back to the copy we saved earlier
      if (c) { setJob(JSON.parse(c)); setOfflineCopy(true); } else setError("Couldn't load this job (server or network problem).");
    }
  }, [id]);
  useEffect(() => { setJob(null); load(); }, [load]);

  if (error && !job) return <div className="detail empty"><p>{error}</p><button onClick={load}>Retry</button></div>;
  if (!job) return <div className="detail empty"><div className="skeleton" style={{ height: 24, width: "60%" }} /><div className="skeleton" style={{ height: 200, marginTop: 16 }} /></div>;

  const left = daysLeft(job.deadline);
  const share = () => { navigator.clipboard?.writeText(`${location.origin}/jobs/${encodeURIComponent(job.id)}`); setCopied(true); setTimeout(() => setCopied(false), 1500); };
  return (
    <article className={`detail ${standalone ? "standalone" : ""}`}>
      {onClose && <button className="close" onClick={onClose} aria-label="Close">✕</button>}
      {offlineCopy && <div className="banner warn">Showing a saved copy — can’t reach the server right now.</div>}
      {job.status === "closed" && <div className="banner warn">This job is no longer listed by the company.</div>}
      <header className="dhead">
        <Logo name={job.company.name} src={job.company.logo} size={52} />
        <div>
          <h2>{job.title}</h2>
          <p className="sub"><Link href={`/companies/${job.company.key}`}>{job.company.name}</Link>
            {job.company.categories.map((c) => <span key={c} className={`chip tag ${c}`}>{CATEGORY_LABEL[c] ?? c}</span>)}</p>
        </div>
      </header>
      <div className="row actions">
        <a className="btn primary applybtn" href={job.url} target="_blank" rel="noopener noreferrer">Apply on company site <span className="circ"><Icon name="out" size={15} /></span></a> <a className="btn" href={process.env.NEXT_PUBLIC_RESUME_BUILDER_URL || "https://github.com/Jaswanth-Kumar-2007/Resume-Builder"} target="_blank" rel="noopener noreferrer">Make your resume ↗</a>
        <IconButton icon="heart" label={saved.has(job.id) ? "Saved — click to remove" : "Save job"} active={saved.has(job.id)} onClick={() => toggleSaved(job.id)} />
        <IconButton icon="check" label={applied.has(job.id) ? "Marked as applied" : "Mark as applied"} active={applied.has(job.id)} onClick={() => toggleApplied(job.id)} fill={false} />
        <IconButton icon="share" label={copied ? "Link copied!" : "Copy link"} active={copied} onClick={share} fill={false} />
        {!standalone && <IconButton icon="open" label="Open full page" href={`/jobs/${encodeURIComponent(job.id)}`} />}
      </div>
      <dl className="facts">
        <div><dt>Location</dt><dd>{job.location || "Not specified"}{job.remote ? " · Remote-friendly" : ""}</dd></div>
        <div><dt>Job type</dt><dd>{({ internship: "Internship", full_time: "Full-time", part_time: "Part-time", contract: "Contract" } as Record<string, string>)[job.employmentType ?? ""] ?? "Not specified"}{job.workMode ? ` · ${({ remote: "Remote", hybrid: "Hybrid", onsite: "On-site" } as Record<string, string>)[job.workMode]}` : ""}</dd></div>
        <div><dt>Salary</dt><dd>{job.salary ? <>{job.salary.currency} {job.salary.min.toLocaleString()} – {job.salary.max.toLocaleString()} per {job.salary.period} <small className="muted">(disclosed in the posting)</small></> : <span className="muted">Not disclosed</span>}</dd></div>
        <div><dt>Discovered</dt><dd>{fmtDate(job.firstSeen)} ({ago(job.firstSeen)}){job.updatedAt ? <small className="muted"> · updated {ago(job.updatedAt)}</small> : null}</dd></div>
        {job.sources && job.sources.length > 0 && <div><dt>Also listed on</dt><dd>{job.sources.map((x) => <a key={x.url} href={x.url} target="_blank" rel="noopener noreferrer" style={{ marginRight: 10 }}>{x.source}</a>)}</dd></div>}
        <div><dt>Posted</dt><dd>{job.postedAt ? `${fmtDate(job.postedAt)} (${ago(job.postedAt)})` : `First seen ${ago(job.firstSeen)}`}</dd></div>
        <div><dt>Closing date</dt><dd>{job.deadline
          ? <span className={left !== null && left <= 7 ? "urgent" : ""}>{fmtDate(job.deadline)} · {left! >= 0 ? `${left} days left` : "closed"}
              <small className="muted"> ({job.deadlineOrigin === "api" ? "published by the company" : "stated in the description"})</small></span>
          : <span className="muted">Not published — the company hasn’t set one; open until removed</span>}</dd></div>
        {job.level && <div><dt>Experience level</dt><dd>{LEVEL_LABEL[job.level] ?? job.level}</dd></div>}
        <div><dt>Last verified</dt><dd>{ago(job.lastSeen)} · via {job.source}</dd></div>
      </dl>
      {!!job.skills?.length && (
        <section className="card"><h3>Skills mentioned</h3>
          <div className="skills">{job.skills.map((k) => onSkill
            ? <button key={k} className="chip skill" onClick={() => onSkill(k)}>{k}</button>
            : <Link key={k} className="chip skill" href={`/jobs?skill=${encodeURIComponent(k)}`}>{k}</Link>)}</div></section>)}
      <AIPanel job={job} />
      <section className="card">
        <h3>Job description</h3>
        {job.description ? <Description text={job.description} />
          : <p className="muted">The full description hasn’t been fetched yet. <a href={job.url} target="_blank" rel="noopener noreferrer">View it on the company site ↗</a></p>}
      </section>
    </article>
  );
}
