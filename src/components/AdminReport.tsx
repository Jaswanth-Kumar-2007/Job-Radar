"use client";
import { useEffect, useRef, useState } from "react";
import { MultiSelect, type Opt } from "./MultiSelect";

type Co = { key: string; name: string };
type Saved = { settings: { enabled: boolean; to: string[]; companies: string[]; skills: string[]; lastSentAt?: string | null }; companies: Co[]; emailReady: boolean };
type Lists = { companies: Co[]; skills: string[] };

/** Admin tab: pick the companies and skills (from dropdown lists) for the weekly email report, who receives it, and send one now. Every change is saved at once. */
export function ReportTab() {
  const [d, setD] = useState<Saved | null>(null), [lists, setLists] = useState<Lists | null>(null), [err, setErr] = useState<string | null>(null), [msg, setMsg] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [to, setTo] = useState(""), [skills, setSkills] = useState<string[]>([]), [enabled, setEnabled] = useState(true), [companies, setCompanies] = useState<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const get = async (u: string) => { const r = await fetch(u, { cache: "no-store" }); const j = await r.json(); if (!r.ok) throw new Error(j.error ?? "Failed"); return j; };
    Promise.all([get("/api/admin/report"), get("/api/admin/report?options=1")]).then(([j, l]: [Saved, Lists]) => {
      setD(j); setLists(l); setTo(j.settings.to.join(", ")); setSkills(j.settings.skills); setEnabled(j.settings.enabled); setCompanies(j.settings.companies);
    }).catch((e) => setErr(e.message));
  }, []);

  const list = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  async function save(next: { enabled: boolean; to: string; skills: string[]; companies: string[] }) {
    setMsg("Saving…");
    const r = await fetch("/api/admin/report", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: next.enabled, to: list(next.to), skills: next.skills, companies: next.companies }) }).catch(() => null);
    setMsg(r?.ok ? "Saved." : "Could not save.");
  }
  const cur = (o: Partial<{ enabled: boolean; to: string; skills: string[]; companies: string[] }>) => ({ enabled, to, skills, companies, ...o });
  async function sendNow() {
    setBusy(true);
    await save(cur({}));
    const r = await fetch("/api/admin/report", { method: "POST" }).catch(() => null);
    const j = await r?.json().catch(() => null);
    setBusy(false); setMsg(j?.message ?? "Could not send.");
  }
  if (err) return <p className="muted">{err}</p>;
  if (!d || !lists) return <p className="muted">Loading…</p>;
  // companies that are saved but no longer in the list (disabled or not possible) stay selectable so they can be removed
  const known = new Set(lists.companies.map((c) => c.key));
  const coOpts: Opt[] = [...lists.companies, ...d.companies.filter((c) => !known.has(c.key))].map((c) => ({ value: c.key, label: c.name }));
  const skOpts: Opt[] = [...new Set([...lists.skills, ...skills])].map((s) => ({ value: s, label: s }));
  return (
    <section>
      <p className="muted small">Once a week, after the scan round, Job Radar emails the new jobs of the companies you pick below. Pick skills to receive only jobs that mention them. Choices are saved as soon as you make them. {d.emailReady ? "" : "Email is not set up yet: add RESEND_API_KEY and EMAIL_FROM."}</p>
      <label className="small"><input type="checkbox" checked={enabled} onChange={(e) => { setEnabled(e.target.checked); save(cur({ enabled: e.target.checked })); }} /> Send the weekly report</label>
      <div style={{ margin: "10px 0" }}><label className="small">Send to (comma separated)</label><br />
        <input aria-label="Report recipients" value={to} onChange={(e) => { setTo(e.target.value); if (timer.current) clearTimeout(timer.current); const v = e.target.value; timer.current = setTimeout(() => save(cur({ to: v })), 800); }} style={{ width: "100%", maxWidth: 480 }} placeholder="you@example.com" /></div>
      <div style={{ margin: "10px 0" }}><label className="small">Skills ({skills.length} chosen; none = every new job)</label>
        <MultiSelect label="Skills" options={skOpts} value={skills} placeholder="Choose skills" onChange={(v) => { setSkills(v); save(cur({ skills: v })); }} /></div>
      <div style={{ margin: "10px 0" }}><label className="small">Companies ({companies.length} chosen)</label>
        <MultiSelect label="Companies" options={coOpts} value={companies} placeholder="Choose companies" onChange={(v) => { setCompanies(v); save(cur({ companies: v })); }} /></div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button className="btn" disabled={busy || !companies.length} onClick={sendNow}>Send a report now</button>
        {msg && <span className="small" role="status">{msg}</span>}
        {d.settings.lastSentAt && <span className="muted small">Last sent {new Date(d.settings.lastSentAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</span>}
      </div>
    </section>
  );
}
