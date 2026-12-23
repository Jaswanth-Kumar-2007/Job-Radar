"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { IconButton } from "./Icons";
import Icon from "./Icons";
import { useUser } from "./UserProvider";

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden>
      <defs><linearGradient id="bgm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#2563eb" /><stop offset="1" stopColor="#7c3aed" /></linearGradient></defs>
      <rect width="64" height="64" rx="15" fill="url(#bgm)" />
      <g fill="none" stroke="#fff" strokeOpacity=".6" strokeWidth="2.4"><circle cx="32" cy="32" r="21" /><circle cx="32" cy="32" r="12" /></g>
      <line x1="32" y1="32" x2="49.5" y2="20.5" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" />
      <circle cx="44" cy="40" r="4.2" fill="#fde047" /><circle cx="32" cy="32" r="3.2" fill="#fff" />
    </svg>
  );
}

export default function SiteHeader() {
  const path = usePathname(), router = useRouter();
  const { user, ready, unread, logout } = useUser();
  if (path === "/") return null; // the landing screen has its own full-screen chrome
  const nav = user ? [["/dashboard", "Dashboard"], ["/jobs", "Jobs"], ["/watchlist", "Watchlist"], ["/insights", "Salaries"], ["/companies", "Companies"], ["/docs", "API"]] : [["/jobs", "Jobs"], ["/insights", "Salaries"], ["/companies", "Companies"], ["/docs", "API"], ["/status", "Status"]];
  return (
    <header className="top">
      <div className="wrap nav">
        <Link href={user ? "/dashboard" : "/"} className="brand"><BrandMark /><span>Job Radar</span></Link>
        <nav>{nav.map(([h, t]) => <Link key={h} href={h} className={path.startsWith(h) ? "cur" : ""}>{t}</Link>)}</nav>
        <div className="acct">
          {!ready ? null : user ? (
            <>
              <IconButton icon="bell" label={unread ? `${unread} new matching jobs` : "Job alerts"} href="/alerts" badge={unread} size={38} />
              <details className="menu">
                <summary aria-label="Account"><span className="avatar">{(user.name || user.email)[0].toUpperCase()}</span></summary>
                <div className="pop">
                  <div className="who"><b>{user.name || "Account"}</b><span className="muted small">{user.email}</span></div>
                  <Link href="/jobs?saved=1"><Icon name="star" size={16} /> Saved jobs</Link>
                  <Link href="/alerts"><Icon name="bell" size={16} /> Alerts &amp; preferences</Link>
                  {user.isAdmin && <Link href="/admin"><Icon name="spark" size={16} /> Admin</Link>}
                  <button onClick={async () => { await logout(); router.push("/"); }}><Icon name="logout" size={16} /> Log out</button>
                </div>
              </details>
            </>
          ) : (<><Link href="/login" className="btn">Log in</Link><Link href="/signup" className="btn primary">Sign up</Link></>)}
        </div>
      </div>
    </header>
  );
}
