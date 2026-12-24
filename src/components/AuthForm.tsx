"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { BrandMark } from "./SiteHeader";
import { useUser } from "./UserProvider";

function Form({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter(), next = useSearchParams().get("next");
  const { refresh } = useUser();
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const signup = mode === "signup";

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null); setBusy(true);
    try {
      const r = await fetch(`/api/auth/${mode}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password, name }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error ?? "Something went wrong. Please try again."); return; }
      await refresh();
      router.push(next && next.startsWith("/") && !next.startsWith("//") ? next : signup ? "/profile?welcome=1" : "/jobs");
    } catch { setErr("Can’t reach the server. Check your connection and try again."); } finally { setBusy(false); }
  }
  return (
    <div className="authpage">
      <div className="authbg" aria-hidden><div className="ring r1" /><div className="ring r2" /><div className="ring r3" /><div className="sweep" style={{ animationDuration: "9s" }} /></div>
      <form className="authcard" onSubmit={submit}>
        <Link href="/" className="brand big"><BrandMark size={38} /><span>Job Radar</span></Link>
        <h1>{signup ? "Create your account" : "Welcome back"}</h1>
        <p className="muted">{signup ? "Save jobs, track applications and get alerts for the roles, skills and companies you care about." : "Log in to see your saved jobs, applications and alerts."}</p>
        {signup && <label>Name <span className="muted">(optional)</span><input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} /></label>}
        <label>Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
        <label>Password{signup && <span className="muted"> (8+ characters)</span>}
          <input type="password" required minLength={signup ? 8 : 1} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={signup ? "new-password" : "current-password"} /></label>
        {err && <div className="banner warn" role="alert">{err}</div>}
        <button className="btn primary wide" disabled={busy}>{busy ? "Please wait…" : signup ? "Sign up" : "Log in"}</button>
        <p className="muted small center">{signup ? <>Already have an account? <Link href="/login">Log in</Link></> : <>New here? <Link href="/signup">Create an account</Link></>} · <Link href="/jobs">Browse as guest</Link></p>
      </form>
    </div>
  );
}
export default function AuthForm({ mode }: { mode: "login" | "signup" }) { return <Suspense><Form mode={mode} /></Suspense>; }
