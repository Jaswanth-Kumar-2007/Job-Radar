"use client";
import Link from "next/link";
import { useRef, useState } from "react";

type Job = { id: string; title: string; company: string; location: string | null; remote: boolean; url: string; level: string | null; skills: string[] };
type Turn = { role: "user" | "assistant"; content: string; jobs?: Job[] };

/** Chat page: describe your interests, get real open jobs from the database, with a short explanation from the AI. */
export default function Assistant() {
  const [turns, setTurns] = useState<Turn[]>([{ role: "assistant", content: "Hi! Tell me what kind of work you are interested in (field, skills, level, remote or a city) and I will find matching open jobs." }]);
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), end = useRef<HTMLDivElement>(null);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim(); if (!t || busy) return;
    const next: Turn[] = [...turns, { role: "user", content: t }];
    setTurns(next); setText(""); setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/v1/ai/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next.slice(1).map(({ role, content }) => ({ role, content })) }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error?.message ?? "Something went wrong.");
      setTurns([...next, { role: "assistant", content: j.data.reply, jobs: j.data.jobs }]);
    } catch (x) { setErr((x as Error).message); }
    setBusy(false); setTimeout(() => end.current?.scrollIntoView({ behavior: "smooth" }), 50);
  }
  return (
    <main className="wrap" style={{ maxWidth: 760 }}>
      <h1>Job finder chat</h1>
      <p className="muted small">Describe your interests. The assistant searches the open jobs in Job Radar and explains the best matches. It only shows jobs that exist here.</p>
      <div style={{ display: "grid", gap: 12, margin: "16px 0" }}>
        {turns.map((m, i) => (
          <div key={i} style={{ justifySelf: m.role === "user" ? "end" : "start", maxWidth: "92%" }}>
            <div style={{ padding: "10px 14px", borderRadius: 12, background: m.role === "user" ? "#3B2D7A" : "#f1f2f8", color: m.role === "user" ? "#fff" : "#1a1a2e", whiteSpace: "pre-wrap" }}>{m.content}</div>
            {m.jobs && m.jobs.length > 0 && (
              <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
                {m.jobs.map((j) => (
                  <div key={j.id} style={{ border: "1px solid #e3e6ef", borderRadius: 10, padding: "8px 12px", background: "#fff", color: "#1a1a2e" }}>
                    <Link href={`/jobs/${encodeURIComponent(j.id)}`} style={{ fontWeight: 700 }}>{j.title}</Link>
                    <div className="small">{j.company} · {j.location ?? "location n/a"}{j.remote ? " · remote" : ""}{j.level ? ` · ${j.level}` : ""}</div>
                    {j.skills.length > 0 && <div className="small" style={{ color: "#667" }}>{j.skills.slice(0, 6).join(", ")}</div>}
                    <a className="small" href={j.url} target="_blank" rel="noopener noreferrer">Apply on the company site ↗</a>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="muted small">Thinking…</div>}
        {err && <div role="alert" className="small" style={{ color: "#b3261e" }}>{err}</div>}
        <div ref={end} />
      </div>
      <form onSubmit={send} style={{ display: "flex", gap: 8 }}>
        <input aria-label="Your message" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. I like backend work with Python, entry level, remote" style={{ flex: 1 }} maxLength={1500} />
        <button className="btn primary" disabled={busy || !text.trim()}>Send</button>
      </form>
    </main>
  );
}
