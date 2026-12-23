"use client";
import { useEffect } from "react";

/** Tells the server a visitor is here, once per browser session. The server restarts the scraper if it is overdue. */
export default function Keepalive() {
  useEffect(() => {
    try {
      if (sessionStorage.getItem("jr_tick")) return;
      sessionStorage.setItem("jr_tick", "1");
    } catch { /* private mode: still ping */ }
    const t = setTimeout(() => { fetch("/api/tick", { method: "POST", keepalive: true }).catch(() => {}); }, 4000);
    return () => clearTimeout(t);
  }, []);
  return null;
}
