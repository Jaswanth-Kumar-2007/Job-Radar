"use client";
import RunLoader from "@/components/RunLoader";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Icon, { IconButton } from "./Icons";
import Logo from "./Logo";
import { EMPTY_PREFS, Prefs, useUser } from "./UserProvider";
import { CATEGORY_LABEL, ago } from "@/lib/format";
import NotificationsPanel from "./NotificationsPanel";
import { LEVEL_LABEL } from "@/lib/skills";

type Co = { key: string; name: string; logo?: string | null; openJobs?: number };
type Match = { id: string; title: string; location?: string; url: string; isNew?: boolean; postedAt?: string; firstSeen: string; company: { key: string; name: string; logo?: string | null } };

/** A removable chip: rounded rectangle with a circular × button. */
function Chip({ children, onRemove }: { children: React.ReactNode; onRemove: () => void }) {
  return <span className="pchip">{children}<button type="button" className="cbtn" onClick={onRemove} aria-label="Remove"><Icon name="x" size={11} /></button></span>;
}
const SUGGEST_ROLES = ["Software Engineer", "Data Scientist", "Machine Learning", "Quantitative", "Product Manager", "DevOps", "Intern", "Frontend", "Backend", "Security"];

export default function ProfilePage() {
  const { user, ready, prefs, savePrefs, refreshAlerts, logout } = useUser();
  const [p, setP] = useState<Prefs>(EMPTY_PREFS);
  const [roleInput, setRoleInput] = useState("");
  const [skills, setSkills] = useState<{ name: string }[]>([]);
  const [coQ, setCoQ] = useState(""), [coRes, setCoRes] = useState<Co[]>([]), [coInfo, setCoInfo] = useState<Record<string, Co>>({});
  const [matches, setMatches] = useState<Match[] | null>(null), [configured, setConfigured] = useState(true), [loadErr, setLoadErr] = useState<string | null>(null);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => setP(prefs), [prefs]);
  useEffect(() => { fetch("/api/v1/skills").then((r) => r.json()).then((j) => setSkills(j.data)).catch(() => {}); }, []);
  // names/logos for the selected company keys
  useEffect(() => {
    for (const k of p.companies) if (!coInfo[k]) fetch(`/api/v1/companies/${encodeURIComponent(k)}`).then((r) => r.json()).then((j) => j.data && setCoInfo((m) => ({ ...m, [k]: { key: k, name: j.data.name, logo: j.data.logo } }))).catch(() => {});
  }, [p.companies, coInfo]);
  useEffect(() => {
    if (coQ.trim().length < 2) { setCoRes([]); return; }
    const t = setTimeout(() => fetch(`/api/v1/companies?q=${encodeURIComponent(coQ)}&limit=8`).then((r) => r.json()).then((j) => setCoRes(j.data)).catch(() => setCoRes([])), 250);
    return () => clearTimeout(t);
  }, [coQ]);

  const loadMatches = useCallback(async () => {
    try {
      const r = await fetch("/api/me/alerts"); if (!r.ok) throw new Error();
      const j = await r.json(); setMatches(j.jobs); setConfigured(j.configured); setLoadErr(null); // jobs stay "new" until you mark them as read
    } catch { setLoadErr("Couldn’t load your matches right now. We’ll keep your preferences — try again in a moment."); }
  }, []);
  useEffect(() => { if (user) loadMatches(); }, [user, loadMatches]);

  const upd = (patch: Partial<Prefs>) => { setP((x) => ({ ...x, ...patch })); setSaving("idle"); };
  const toggle = (k: "categories" | "levels", v: string) => upd({ [k]: p[k].includes(v) ? p[k].filter((x) => x !== v) : [...p[k], v] } as Partial<Prefs>);
  const addRole = (r: string) => { const v = r.trim(); if (v && !p.roles.some((x) => x.toLowerCase() === v.toLowerCase())) upd({ roles: [...p.roles, v] }); setRoleInput(""); };

  async function save() {
    setSaving("saving"); const ok = await savePrefs(p); setSaving(ok ? "saved" : "error");
    if (ok) loadMatches();
  }

  if (!ready) return <RunLoader label="Checking your account…" />;
  if (!user) return (
    <div className="empty" style={{ padding: "56px 0" }}>
      <h1>Profile</h1><p className="muted">Log in to see your account and choose the roles, skills and companies you want job alerts for. New matches show in the bell icon.</p>
      <p><Link className="btn primary" href="/login?next=/profile">Log in</Link> <Link className="btn" href="/signup">Create account</Link></p>
    </div>);

  return (
    <div className="alerts">
      <section>
        <h1>Profile</h1>
        <div className="card row between" style={{ alignItems: "center", gap: 12 }}>
          <div className="row" style={{ alignItems: "center", gap: 12 }}>
            <span className="avatar" aria-hidden>{(user.name || user.email)[0].toUpperCase()}</span>
            <div><b>{user.name || "Your account"}</b>{user.isAdmin && <> <span className="chip tag">Admin</span></>}<div className="muted small">{user.email}</div></div>
          </div>
          <button type="button" className="btn" onClick={async () => { await logout(); window.location.href = "/"; }}>Log out</button>
        </div>
        <h2>Job alerts</h2>
        <p className="muted">Pick what you care about. New matching jobs appear in the bell icon at the top, where you can mark them as read, and in the list on the right.</p>

        <div className="card"><h3>Roles</h3>
          <div className="pchips">{p.roles.map((r) => <Chip key={r} onRemove={() => upd({ roles: p.roles.filter((x) => x !== r) })}>{r}</Chip>)}</div>
          <div className="row"><input value={roleInput} placeholder="e.g. quantitative researcher — press Enter" onChange={(e) => setRoleInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addRole(roleInput))} maxLength={60} />
            <IconButton icon="plus" label="Add role" onClick={() => addRole(roleInput)} size={36} primary /></div>
          <div className="suggest">{SUGGEST_ROLES.filter((r) => !p.roles.includes(r)).map((r) => <button key={r} type="button" className="sug" onClick={() => addRole(r)}><span className="cbtn sm"><Icon name="plus" size={10} /></span>{r}</button>)}</div>
        </div>

        <div className="card"><h3>Skills</h3>
          <div className="pchips">{p.skills.map((s) => <Chip key={s} onRemove={() => upd({ skills: p.skills.filter((x) => x !== s) })}>{s}</Chip>)}</div>
          <select value="" onChange={(e) => e.target.value && !p.skills.includes(e.target.value) && upd({ skills: [...p.skills, e.target.value] })} aria-label="Add skill">
            <option value="">+ Add a skill…</option>{skills.filter((s) => !p.skills.includes(s.name)).map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}</select>
        </div>

        <div className="card"><h3>Companies</h3>
          <div className="pchips">{p.companies.map((k) => <Chip key={k} onRemove={() => upd({ companies: p.companies.filter((x) => x !== k) })}><Logo name={coInfo[k]?.name ?? k} src={coInfo[k]?.logo} size={20} /> {coInfo[k]?.name ?? k}</Chip>)}</div>
          <input value={coQ} placeholder="Search companies — Google, Meta, Nvidia, Wipro…" onChange={(e) => setCoQ(e.target.value)} />
          {coRes.length > 0 && <ul className="colist">{coRes.filter((c) => !p.companies.includes(c.key)).map((c) => (
            <li key={c.key}><Logo name={c.name} src={c.logo} size={28} /><span>{c.name} <span className="muted small">{c.openJobs ? `${c.openJobs} jobs` : "tracking"}</span></span>
              <IconButton icon="plus" label={`Follow ${c.name}`} size={30} onClick={() => { upd({ companies: [...p.companies, c.key] }); setCoInfo((m) => ({ ...m, [c.key]: c })); setCoQ(""); setCoRes([]); }} /></li>))}</ul>}
        </div>

        <div className="card"><h3>More filters</h3>
          <div className="toggles">{Object.entries(CATEGORY_LABEL).map(([k, v]) => <button key={k} type="button" className={`tgl ${p.categories.includes(k) ? "on" : ""}`} onClick={() => toggle("categories", k)}>{p.categories.includes(k) && <Icon name="check" size={13} />}{v}</button>)}</div>
          <div className="toggles">{Object.entries(LEVEL_LABEL).map(([k, v]) => <button key={k} type="button" className={`tgl ${p.levels.includes(k) ? "on" : ""}`} onClick={() => toggle("levels", k)}>{p.levels.includes(k) && <Icon name="check" size={13} />}{v}</button>)}
            <button type="button" className={`tgl ${p.remoteOnly ? "on" : ""}`} onClick={() => upd({ remoteOnly: !p.remoteOnly })}>{p.remoteOnly && <Icon name="check" size={13} />}Remote only</button></div>
        </div>

        <div className="card"><h3>Locations &amp; job type</h3>
          <div className="pchips">{p.locations.map((l) => <Chip key={l} onRemove={() => upd({ locations: p.locations.filter((x) => x !== l) })}>{l}</Chip>)}</div>
          <input placeholder="City or country, e.g. Bengaluru — press Enter" maxLength={40} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const v = e.currentTarget.value.trim(); if (v && !p.locations.includes(v)) upd({ locations: [...p.locations, v] }); e.currentTarget.value = ""; } }} />
          <div className="toggles">{[["internship", "Internship"], ["full_time", "Full-time"], ["part_time", "Part-time"], ["contract", "Contract"]].map(([k, v]) => <button key={k} type="button" className={`tgl ${p.employment.includes(k) ? "on" : ""}`} onClick={() => upd({ employment: p.employment.includes(k) ? p.employment.filter((x) => x !== k) : [...p.employment, k] })}>{p.employment.includes(k) && <Icon name="check" size={13} />}{v}</button>)}</div>
        </div>

        <div className="card"><h3>Reminders &amp; notifications</h3>
          <p className="muted small">Deadline reminders are sent for jobs you saved that have a real, published closing date. We never guess a deadline.</p>
          <div className="toggles">{[7, 3, 1].map((d) => <button key={d} type="button" className={`tgl ${p.remindDays.includes(d) ? "on" : ""}`} onClick={() => upd({ remindDays: p.remindDays.includes(d) ? p.remindDays.filter((x) => x !== d) : [...p.remindDays, d].sort((a, b) => b - a) })}>{p.remindDays.includes(d) && <Icon name="check" size={13} />}{d === 1 ? "1 day before" : `${d} days before`}</button>)}</div>
          <div className="toggles">
            <button type="button" className={`tgl ${p.remindInapp ? "on" : ""}`} onClick={() => upd({ remindInapp: !p.remindInapp })}>{p.remindInapp && <Icon name="check" size={13} />}Deadline reminders</button>
            <button type="button" className={`tgl ${p.watchInapp ? "on" : ""}`} onClick={() => upd({ watchInapp: !p.watchInapp })}>{p.watchInapp && <Icon name="check" size={13} />}Followed-company jobs</button>
          </div>
          <EmailStatus />
          <div className="toggles"><button type="button" className={`tgl ${p.watchEmail ? "on" : ""}`} onClick={() => upd({ watchEmail: !p.watchEmail })}>{p.watchEmail && <Icon name="check" size={13} />}Weekly matching jobs by email</button>
            <button type="button" className={`tgl ${p.remindEmail ? "on" : ""}`} onClick={() => upd({ remindEmail: !p.remindEmail })}>{p.remindEmail && <Icon name="check" size={13} />}Deadline reminders by email</button></div>
        </div>

        <div className="row"><button className="btn primary" onClick={save} disabled={saving === "saving"}>{saving === "saving" ? "Saving…" : "Save preferences"}</button>
          {saving === "saved" && <span className="ok">✓ Saved</span>}{saving === "error" && <span className="warn">Couldn’t save — please retry.</span>}</div>
      </section>

      <section>
        <NotificationsPanel />
        <div className="row between"><h2>Matching jobs {matches && <span className="muted small">({matches.length})</span>}</h2>
          <IconButton icon="check" label="Mark all as read" size={34} onClick={() => fetch("/api/me/alerts", { method: "POST" }).then(() => { setMatches((m) => m && m.map((x) => ({ ...x, isNew: false }))); refreshAlerts(); })} /></div>
        {loadErr && <div className="banner warn">{loadErr} <button className="link" onClick={loadMatches}>Retry</button></div>}
        {!loadErr && matches === null && <div className="skeleton" style={{ height: 160 }} />}
        {matches && !configured && <div className="empty"><p>Add at least one role, skill, company or category and press <b>Save preferences</b>.</p></div>}
        {matches && configured && !matches.length && <div className="empty"><p>No matching jobs yet — new ones appear here as the radar finds them.</p></div>}
        <div className="matches">{matches?.map((m) => (
          <div key={m.id} className="match">
            <Logo name={m.company.name} src={m.company.logo} size={42} />
            <div className="grow"><Link href={`/jobs/${encodeURIComponent(m.id)}`} className="title">{m.title}</Link>
              <div className="muted small">{m.company.name} · {m.location || "Location n/a"} · {ago(m.postedAt ?? m.firstSeen)} {m.isNew && <span className="chip tag new">NEW</span>}</div></div>
            <IconButton icon="open" label="Open job details" href={`/jobs/${encodeURIComponent(m.id)}`} size={34} />
            <IconButton icon="out" label="Apply on company site" href={m.url} target="_blank" rel="noopener noreferrer" size={34} primary />
          </div>))}</div>
      </section>
    </div>
  );
}

/** Email status: verified or not, with a button that sends the confirmation link. Emails go out once a week, after the scan round. */
function EmailStatus() {
  const [st, setSt] = useState<{ verified: boolean; configured: boolean } | null>(null), [msg, setMsg] = useState("");
  useEffect(() => { fetch("/api/me/email", { cache: "no-store" }).then((r) => r.json()).then(setSt).catch(() => {}); }, []);
  async function send() {
    setMsg("Sending…");
    const j = await fetch("/api/me/email", { method: "POST" }).then((r) => r.json()).catch(() => ({ error: "Network problem." }));
    setMsg(j.ok ? "Check your inbox for the confirmation link." : j.error ?? "Could not send.");
  }
  if (!st) return null;
  return (
    <p className="muted small">
      {st.verified ? "✓ Your email is confirmed. Matching jobs are emailed once a week, right after the scan, if you switch the options below on."
        : st.configured ? <>Your email is not confirmed yet, so no emails are sent. <button type="button" className="link" onClick={send}>Send the confirmation link</button> {msg}</>
        : "Email delivery is not set up on this server (the site owner needs a Resend key). Alerts appear in the bell meanwhile."}
    </p>
  );
}
