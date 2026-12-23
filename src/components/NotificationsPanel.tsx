"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Icon, { IconButton } from "./Icons";
import { useUser } from "./UserProvider";
import { ago } from "@/lib/format";

type N = { id: number; kind: "watch" | "deadline"; title: string; body: string | null; url: string | null; createdAt: string; read: boolean };

/** Watchlist activity and deadline reminders for the signed-in user. */
export default function NotificationsPanel() {
  const { refreshAlerts } = useUser();
  const [items, setItems] = useState<N[] | null>(null);
  const [err, setErr] = useState(false);
  const load = useCallback(() => fetch("/api/me/notifications").then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => { setItems(j.data); setErr(false); }).catch(() => setErr(true)), []);
  useEffect(() => { load(); }, [load]);
  const markAll = () => fetch("/api/me/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then(() => { setItems((x) => x && x.map((n) => ({ ...n, read: true }))); refreshAlerts(); });

  return (
    <div className="card notif">
      <div className="row between"><h3 style={{ margin: 0 }}>Reminders &amp; watchlist activity</h3>
        {items?.some((n) => !n.read) && <IconButton icon="check" label="Mark all as read" size={32} onClick={markAll} />}</div>
      {err && <p className="muted small">Couldn’t load notifications. <button className="link" onClick={load}>Retry</button></p>}
      {items && !items.length && <p className="muted small">Nothing yet. Follow companies and save jobs that have closing dates — updates land here.</p>}
      <ul className="nlist">{items?.map((n) => (
        <li key={n.id} className={n.read ? "" : "unread"}>
          <span className={`nico ${n.kind}`}><Icon name={n.kind === "deadline" ? "clock" : "bell"} size={16} /></span>
          <div className="grow"><Link href={n.url ?? "/jobs"}>{n.title}</Link><div className="muted small">{n.body} · {ago(n.createdAt)}</div></div>
        </li>))}</ul>
    </div>
  );
}
