"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Icon, { IconButton } from "./Icons";
import { useUser } from "./UserProvider";
import { ago } from "@/lib/format";

type Item = { key: string; kind: "job" | "watch" | "deadline"; title: string; sub: string; url: string; at: string };
const SHORT = 5; // how many show before "Show all"
const ICON = { job: "spark", watch: "bell", deadline: "clock" } as const;

/**
 * The bell. Click it for a short popup of what is new (the latest few). "Mark all as read" clears it; if you do not, "Show all"
 * opens the whole list in a scrolling box. The settings for what counts as new live on the profile page.
 */
export default function BellMenu() {
  const { unread, refreshAlerts } = useUser();
  const [open, setOpen] = useState(false), [all, setAll] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null), [configured, setConfigured] = useState(true);
  const [err, setErr] = useState(false), [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(() => fetch("/api/me/alerts?bell=1", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then((j) => { setItems(j.items); setConfigured(j.configured); setErr(false); })
    .catch(() => setErr(true)), []);

  useEffect(() => { if (open) { setAll(false); load(); } }, [open, load]);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);

  async function markRead() {
    setBusy(true);
    const ok = await fetch("/api/me/alerts", { method: "POST" }).then((r) => r.ok).catch(() => false);
    setBusy(false);
    if (!ok) return setErr(true);
    setItems([]); setAll(false); setErr(false); refreshAlerts();
  }

  const shown = items ? (all ? items : items.slice(0, SHORT)) : [];
  const more = (items?.length ?? 0) - SHORT;
  return (
    <div className="bell" ref={box}>
      <IconButton icon="bell" label={unread ? `${unread} new, open alerts` : "Job alerts"} badge={unread} size={38} onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={open} />
      {open && (
        <div className="bellpop" role="dialog" aria-label="New jobs for you">
          <div className="bellhead"><b>New for you</b>{!!items?.length && <span className="muted small">{items.length} unread</span>}</div>
          {err && <p className="muted small bellmsg">Couldn’t reach the server. <button type="button" className="link" onClick={load}>Try again</button></p>}
          {!items && !err && <p className="muted small bellmsg">Loading…</p>}
          {items && !items.length && !err && (configured
            ? <p className="muted small bellmsg">You’re all caught up. New jobs that match your alerts will show up here.</p>
            : <p className="muted small bellmsg">Tell us the roles, skills or companies you care about and new jobs will show up here. <Link href="/profile" onClick={() => setOpen(false)}>Set up alerts</Link></p>)}
          {!!shown.length && (
            <ul className={`bellist${all ? " scroll" : ""}`}>{shown.map((i) => (
              <li key={i.key}>
                <Link href={i.url} onClick={() => setOpen(false)}>
                  <span className={`nico ${i.kind}`}><Icon name={ICON[i.kind]} size={15} /></span>
                  <span className="grow"><span className="btitle">{i.title}</span><span className="muted small bsub">{i.sub ? `${i.sub} · ` : ""}{ago(i.at)}</span></span>
                </Link>
              </li>))}</ul>)}
          {!!items?.length && (
            <div className="bellfoot">
              {more > 0 && <button type="button" className="link" onClick={() => setAll((a) => !a)}>{all ? "Show less" : `Show all (${items.length})`}</button>}
              <button type="button" className="btn primary" disabled={busy} onClick={markRead}>{busy ? "Saving…" : "Mark all as read"}</button>
            </div>)}
          <div className="bellsettings"><Link href="/profile" onClick={() => setOpen(false)}>Alert settings</Link></div>
        </div>)}
    </div>
  );
}
