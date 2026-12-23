"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

export interface Prefs { roles: string[]; skills: string[]; companies: string[]; categories: string[]; levels: string[]; remoteOnly: boolean;
  locations: string[]; employment: string[]; remindDays: number[]; remindInapp: boolean; remindEmail: boolean; watchInapp: boolean; watchEmail: boolean }
export const EMPTY_PREFS: Prefs = { roles: [], skills: [], companies: [], categories: [], levels: [], remoteOnly: false,
  locations: [], employment: [], remindDays: [7, 3, 1], remindInapp: true, remindEmail: false, watchInapp: true, watchEmail: false };
type Kind = "saved" | "applied";
interface Ctx {
  user: { id: number; email: string; name: string | null; isAdmin?: boolean } | null; ready: boolean;
  marks: Record<Kind, Set<string>>; toggle: (kind: Kind, id: string) => void;
  prefs: Prefs; savePrefs: (p: Prefs) => Promise<boolean>; unread: number; refreshAlerts: () => void;
  refresh: () => Promise<void>; logout: () => Promise<void>;
  follows: Set<string>; toggleFollow: (companyKey: string) => Promise<boolean>;
}
const C = createContext<Ctx | null>(null);
export const useUser = () => { const c = useContext(C); if (!c) throw new Error("UserProvider missing"); return c; };
/** [Set of ids, toggle(id)] for "saved" / "applied" — stored on the server when logged in, in this browser otherwise. */
export const useMarks = (kind: Kind): [Set<string>, (id: string) => void] => { const c = useUser(); return [c.marks[kind], (id: string) => c.toggle(kind, id)]; };

const readLocal = (k: string): string[] => { try { return JSON.parse(localStorage.getItem(k) ?? "[]"); } catch { return []; } };
const writeLocal = (k: string, v: string[]) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* quota */ } };

export default function UserProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<Ctx["user"]>(null);
  const [ready, setReady] = useState(false);
  const [marks, setMarks] = useState<Record<Kind, Set<string>>>({ saved: new Set(), applied: new Set() });
  const [prefs, setPrefs] = useState<Prefs>(EMPTY_PREFS);
  const [unread, setUnread] = useState(0);
  const [follows, setFollows] = useState<Set<string>>(new Set());
  const userRef = useRef<Ctx["user"]>(null); userRef.current = user;

  const refreshAlerts = useCallback(() => {
    if (!userRef.current) { setUnread(0); return; }
    fetch("/api/me/alerts?count=1").then((r) => (r.ok ? r.json() : null)).then((j) => j && setUnread(j.unread ?? 0)).catch(() => {});
  }, []);

  const refresh = useCallback(async () => {
    try {
      const j = await (await fetch("/api/me", { cache: "no-store" })).json();
      if (j.user) {
        // merge anything the user marked as a guest into their account, once
        const local = (["saved", "applied"] as Kind[]).flatMap((k) => readLocal(`jr:${k}`).map((jobId) => ({ jobId, kind: k })));
        if (local.length) {
          const ok = await fetch("/api/me/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bulk: local }) }).then((r) => r.ok).catch(() => false);
          if (ok) { writeLocal("jr:saved", []); writeLocal("jr:applied", []); j.saved = [...new Set([...j.saved, ...local.filter((x) => x.kind === "saved").map((x) => x.jobId)])]; j.applied = [...new Set([...j.applied, ...local.filter((x) => x.kind === "applied").map((x) => x.jobId)])]; }
        }
        setUser(j.user); setMarks({ saved: new Set(j.saved), applied: new Set(j.applied) }); setPrefs(j.prefs ? { ...EMPTY_PREFS, ...j.prefs } : EMPTY_PREFS); setFollows(new Set(j.follows ?? []));
      } else { setUser(null); setFollows(new Set()); setMarks({ saved: new Set(readLocal("jr:saved")), applied: new Set(readLocal("jr:applied")) }); setPrefs(EMPTY_PREFS); }
    } catch { // server unreachable: fall back to this browser's guest data
      setMarks((m) => (m.saved.size || m.applied.size ? m : { saved: new Set(readLocal("jr:saved")), applied: new Set(readLocal("jr:applied")) }));
    } finally { setReady(true); }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { refreshAlerts(); const t = setInterval(refreshAlerts, 120_000); return () => clearInterval(t); }, [user, refreshAlerts]);

  const toggle = useCallback((kind: Kind, id: string) => {
    const on = !marks[kind].has(id);
    setMarks((m) => { const s = new Set(m[kind]); on ? s.add(id) : s.delete(id); return { ...m, [kind]: s }; }); // optimistic
    if (!userRef.current) { const cur = readLocal(`jr:${kind}`); writeLocal(`jr:${kind}`, on ? [id, ...cur.filter((x) => x !== id)].slice(0, 500) : cur.filter((x) => x !== id)); return; }
    fetch("/api/me/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId: id, kind, on }) })
      .then((r) => { if (!r.ok) throw new Error(); })
      .catch(() => setMarks((m) => { const s = new Set(m[kind]); on ? s.delete(id) : s.add(id); return { ...m, [kind]: s }; })); // revert on failure
  }, [marks]);

  const savePrefs = useCallback(async (p: Prefs) => {
    try { const r = await fetch("/api/me/prefs", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) }); if (!r.ok) return false; setPrefs(p); refreshAlerts(); return true; } catch { return false; }
  }, [refreshAlerts]);

  const toggleFollow = useCallback(async (companyKey: string) => {
    if (!userRef.current) return false;
    const on = !follows.has(companyKey);
    setFollows((f) => { const n = new Set(f); on ? n.add(companyKey) : n.delete(companyKey); return n; });
    const ok = await fetch("/api/me/follows", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ company: companyKey, follow: on }) }).then((r) => r.ok).catch(() => false);
    if (!ok) setFollows((f) => { const n = new Set(f); on ? n.delete(companyKey) : n.add(companyKey); return n; });
    return ok;
  }, [follows]);

  const logout = useCallback(async () => { await fetch("/api/auth/logout", { method: "POST" }).catch(() => {}); await refresh(); }, [refresh]);

  const value = useMemo<Ctx>(() => ({ user, ready, marks, toggle, prefs, savePrefs, unread, refreshAlerts, refresh, logout, follows, toggleFollow }), [user, ready, marks, toggle, prefs, savePrefs, unread, refreshAlerts, refresh, logout, follows, toggleFollow]);
  return <C.Provider value={value}>{children}</C.Provider>;
}
