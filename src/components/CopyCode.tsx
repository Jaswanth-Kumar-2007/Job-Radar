"use client";
import { useEffect, useState } from "react";

/** A code block with a Copy button. {{BASE}} in the code is replaced by this site's address, so the copied example works as it is. */
export default function CopyCode({ code, label }: { code: string; label?: string }) {
  const [done, setDone] = useState(false);
  const [base, setBase] = useState("https://job-radar-lilac.vercel.app");
  useEffect(() => { setBase(window.location.origin); }, []); // show the address of the site you are on (also on a copy of the project)
  const text = code.replaceAll("{{BASE}}", base);
  async function copy() {
    setBase(window.location.origin);
    const t = code.replaceAll("{{BASE}}", window.location.origin);
    try { await navigator.clipboard.writeText(t); } catch {
      const a = document.createElement("textarea"); a.value = t; document.body.appendChild(a); a.select(); document.execCommand("copy"); a.remove();
    }
    setDone(true); setTimeout(() => setDone(false), 1800);
  }
  return (
    <div style={{ position: "relative", margin: "8px 0" }}>
      {label && <div className="small muted" style={{ marginBottom: 2 }}>{label}</div>}
      <button className="btn" onClick={copy} aria-label={`Copy ${label ?? "code"}`} style={{ position: "absolute", right: 6, top: label ? 22 : 6 }}>{done ? "Copied" : "Copy"}</button>
      <pre className="code" style={{ paddingRight: 80, overflowX: "auto" }}>{text}</pre>
    </div>
  );
}
