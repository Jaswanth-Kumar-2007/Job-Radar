"use client";
import { useCallback, useEffect, useState } from "react";
import { useUser } from "./UserProvider";

type Review = { id: number; rating: number; title: string; body: string; created_at: string; author: string };
type Data = { count: number; average: number | null; stars: Record<string, number>; reviews: Review[]; mine: { rating: number; title: string; body: string } | null };
const Stars = ({ n }: { n: number }) => <span aria-label={`${n} out of 5`} style={{ color: "#f5a623", letterSpacing: 1 }}>{"★".repeat(Math.round(n))}<span style={{ color: "#c9ccd1" }}>{"★".repeat(5 - Math.round(n))}</span></span>;

/** Ratings and reviews for one company. Anyone can read; logged-in users write one review each (can edit or delete it). */
export default function CompanyReviews({ companyKey, name }: { companyKey: string; name: string }) {
  const { user } = useUser();
  const [d, setD] = useState<Data | null>(null), [err, setErr] = useState(""), [msg, setMsg] = useState("");
  const [rating, setRating] = useState(0), [title, setTitle] = useState(""), [body, setBody] = useState(""), [busy, setBusy] = useState(false);
  const url = `/api/v1/companies/${encodeURIComponent(companyKey)}/reviews`;
  const load = useCallback(() => fetch(url, { cache: "no-store" }).then((r) => r.json()).then((j) => {
    if (j.error) throw new Error(j.error.message); setD(j.data); setErr("");
    if (j.data.mine) { setRating(j.data.mine.rating); setTitle(j.data.mine.title); setBody(j.data.mine.body); }
  }).catch((e) => setErr(e.message || "Reviews are unavailable right now.")), [url]);
  useEffect(() => { void load(); }, [load, user?.id]);
  async function save() {
    if (!rating) { setMsg("Pick a star rating first."); return; }
    setBusy(true); setMsg("");
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rating, title, body }) }).then((x) => x.json()).catch(() => ({ error: { message: "Network problem." } }));
    setBusy(false); setMsg(r.ok ? "Saved. Thank you!" : r.error?.message ?? "Could not save."); if (r.ok) void load();
  }
  async function remove() {
    setBusy(true); await fetch(url, { method: "DELETE" }).catch(() => null); setBusy(false); setRating(0); setTitle(""); setBody(""); setMsg("Your review was deleted."); void load();
  }
  const max = Math.max(1, ...Object.values(d?.stars ?? {}));
  return (
    <section className="card" id="reviews">
      <h3>Ratings &amp; reviews</h3>
      {err && <p className="muted small">{err}</p>}
      {d && (d.count === 0 ? <p className="muted">No reviews yet. Be the first to rate {name}.</p> : (
        <div className="row" style={{ gap: 24, flexWrap: "wrap", alignItems: "center" }}>
          <div><div style={{ fontSize: 34, fontWeight: 700 }}>{d.average?.toFixed(1)}</div><Stars n={d.average ?? 0} /><div className="muted small">{d.count} review{d.count === 1 ? "" : "s"}</div></div>
          <div style={{ minWidth: 180, flex: 1, maxWidth: 320 }}>{[5, 4, 3, 2, 1].map((s) => (
            <div key={s} className="row small" style={{ gap: 6, alignItems: "center" }}><span style={{ width: 14 }}>{s}</span>
              <div style={{ flex: 1, height: 6, background: "#e6e8ec", borderRadius: 3 }}><div style={{ width: `${((d.stars[s] ?? 0) / max) * 100}%`, height: 6, background: "#f5a623", borderRadius: 3 }} /></div><span style={{ width: 24 }}>{d.stars[s] ?? 0}</span></div>))}</div>
        </div>))}
      {d?.reviews.map((r) => (
        <div key={r.id} style={{ borderTop: "1px solid #e6e8ec", marginTop: 12, paddingTop: 10 }}>
          <Stars n={r.rating} /> <b>{r.title}</b>
          {r.body && <p style={{ margin: "4px 0", whiteSpace: "pre-wrap" }}>{r.body}</p>}
          <div className="muted small">{r.author} · {new Date(r.created_at).toLocaleDateString()}{user?.isAdmin && <> · <button className="link" onClick={async () => { await fetch(`${url}?id=${r.id}`, { method: "DELETE" }); void load(); }}>remove (admin)</button></>}</div>
        </div>))}
      <div style={{ borderTop: "1px solid #e6e8ec", marginTop: 14, paddingTop: 12 }}>
        {!user ? <p className="small">Reviews are written by people who work or have worked with the company or interviewed there. <a href="/login">Log in</a> to add yours.</p> : (
          <>
            <b>{d?.mine ? "Your review" : `Rate ${name}`}</b>
            <div role="radiogroup" aria-label="Your rating" style={{ fontSize: 26, cursor: "pointer", margin: "4px 0" }}>
              {[1, 2, 3, 4, 5].map((n) => <span key={n} role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} tabIndex={0} onClick={() => setRating(n)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setRating(n); }} style={{ color: n <= rating ? "#f5a623" : "#c9ccd1" }}>★</span>)}
            </div>
            <input className="input" placeholder="Headline (optional)" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} style={{ width: "100%", marginBottom: 6 }} />
            <textarea className="input" placeholder="What was it like? Keep it honest and respectful. No personal data." maxLength={1500} rows={4} value={body} onChange={(e) => setBody(e.target.value)} style={{ width: "100%" }} />
            <div className="row" style={{ gap: 10, marginTop: 6 }}>
              <button className="btn primary" disabled={busy} onClick={save}>{d?.mine ? "Update review" : "Post review"}</button>
              {d?.mine && <button className="btn" disabled={busy} onClick={remove}>Delete</button>}
              {msg && <span className="small">{msg}</span>}
            </div>
          </>)}
      </div>
    </section>
  );
}
