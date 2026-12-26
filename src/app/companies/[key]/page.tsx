import Link from "next/link";
import { getCompany, searchJobs } from "@/lib/query";
import { CATEGORY_LABEL, ago, daysLeft } from "@/lib/format";
import Logo from "@/components/Logo";
import FollowButton from "@/components/FollowButton";
import CompanyReviews from "@/components/CompanyReviews";
export const dynamic = "force-dynamic";

export default async function CompanyPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  let c: Awaited<ReturnType<typeof getCompany>> = null, jobs: Awaited<ReturnType<typeof searchJobs>> | null = null, down = false;
  try { [c, jobs] = await Promise.all([getCompany(key), searchJobs({ company: key, limit: 100 })]); } catch { down = true; }
  if (down) return <div className="banner warn">This page is temporarily unavailable (database unreachable). <Link href="/companies">Back to companies</Link></div>;
  if (!c || !jobs) return <><h1>Company not found</h1><Link href="/companies">← All companies</Link></>;
  const wiki = c.descriptionSource?.startsWith("wikipedia:") ? c.descriptionSource.slice(10) : null;
  return (
    <>
      <p><Link href="/companies">← Companies</Link></p>
      <div className="company-head">
        <Logo name={c.name} src={c.logo} size={72} />
        <div><h1>{c.name}</h1>
          <div className="badges">{c.categories.map((x: string) => <span key={x} className={`chip tag ${x}`}>{CATEGORY_LABEL[x] ?? x}</span>)}</div>
          <div style={{ margin: "8px 0" }}><FollowButton companyKey={c.key} name={c.name} /></div>
          {c.website && <a href={c.website} target="_blank" rel="noopener noreferrer">{c.website.replace(/^https?:\/\//, "")} ↗</a>}</div>
      </div>
      <section className="card">
        <h3>About</h3>
        <p>{c.description ?? `${c.name} is currently hiring for ${c.openJobs} open position${c.openJobs === 1 ? "" : "s"}${c.topLocations.length ? `, mostly in ${c.topLocations.slice(0, 3).map((l: { location: string }) => l.location).join(", ")}` : ""}.${c.sampleTitles.length ? ` Recent roles include ${c.sampleTitles.join("; ")}.` : ""}${c.topSkills.length ? ` Skills in demand: ${c.topSkills.slice(0, 6).join(", ")}.` : ""}`}</p>
        {!c.description && <p className="muted small">An official company description hasn’t been collected yet — this summary is generated from its current job postings.</p>}
        {c.descriptionSource?.startsWith("website:") && <p className="muted small">Source: <a href={c.website ?? "#"} target="_blank" rel="noopener noreferrer">company website</a></p>}
        {wiki && <p className="muted small">Source: <a href={`https://en.wikipedia.org/wiki/${encodeURIComponent(wiki)}`} target="_blank" rel="noopener noreferrer">Wikipedia</a> (CC BY-SA)</p>}
        <ul className="facts-inline"><li><b>{c.openJobs}</b> open jobs</li><li><b>{c.remoteJobs}</b> remote-friendly</li><li><b>{c.jobsWithDeadline}</b> with closing date</li>
          {c.topLocations.length > 0 && <li>Top locations: {c.topLocations.map((l: { location: string }) => l.location).join(" · ")}</li>}
          <li className="muted">Updated {ago(c.lastUpdated)}</li></ul>
      </section>
      {c.topSkills.length > 0 && <section className="card"><h3>Skills in demand</h3><div className="skills">{c.topSkills.map((k: string) => <a key={k} className="chip skill" href={`/jobs?company=${c.key}&skill=${encodeURIComponent(k)}`}>{k}</a>)}</div></section>}
      <CompanyReviews companyKey={c.key} name={c.name} />
      <h2>Open positions</h2>
      <div className="list plain">{jobs.data.length === 0 && <p className="muted">No open jobs right now.</p>}
        {jobs.data.map((j) => { const left = daysLeft(j.deadline); return (
          <Link key={j.id} href={`/jobs/${encodeURIComponent(j.id)}`} className="job">
            <div className="grow"><div className="title">{j.title}</div><div className="muted small">{j.location ?? "Location n/a"}</div></div>
            <div className="right small">{left !== null && <span className={left <= 7 ? "urgent" : ""}>Closes in {left}d · </span>}<span className="muted">{ago(j.postedAt ?? j.firstSeen)}</span></div>
          </Link>); })}</div>
    </>
  );
}
