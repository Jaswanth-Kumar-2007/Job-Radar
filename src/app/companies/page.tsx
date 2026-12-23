import Link from "next/link";
import { listCompanies } from "@/lib/query";
import { CATEGORY_LABEL } from "@/lib/format";
import Logo from "@/components/Logo";
export const dynamic = "force-dynamic";
export const metadata = { title: "Companies" };

export default async function Companies({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  let res: Awaited<ReturnType<typeof listCompanies>> | null = null;
  try { res = await listCompanies({ q: sp.q, category: sp.category, page: Number(sp.page ?? 1) }); } catch { /* DB down: show friendly state below */ }
  const page = Number(sp.page ?? 1);
  const qs = (p: number) => new URLSearchParams({ ...sp, page: String(p) }).toString();
  return (
    <>
      <h1>Companies</h1>
      <form className="filters"><input name="q" defaultValue={sp.q} placeholder="Search companies" />
        <select name="category" defaultValue={sp.category ?? ""}><option value="">All categories</option>{Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button>Search</button></form>
      {!res ? <div className="banner warn">The company directory is temporarily unavailable. Please try again in a moment.</div> : (
        <>
          <p className="muted">{res.meta.total.toLocaleString()} companies hiring now</p>
          <div className="grid">{res.data.map((c) => (
            <Link key={c.key} href={`/companies/${c.key}`} className="card company">
              <Logo name={c.name} src={c.logo} size={48} />
              <div><b>{c.name}</b><div className="muted small">{c.openJobs ? `${c.openJobs} open jobs` : "Tracked · fetching jobs"}</div>
                <div className="badges">{c.categories.slice(0, 3).map((x: string) => <span key={x} className={`chip tag ${x}`}>{CATEGORY_LABEL[x] ?? x}</span>)}</div></div>
              <p className="muted small clamp">{c.description ?? `${c.name} is hiring for ${c.openJobs} open role${c.openJobs === 1 ? "" : "s"}. Open the profile to see locations, skills and positions.`}</p>
            </Link>))}</div>
          <nav className="pager">{page > 1 && <Link href={`?${qs(page - 1)}`}>← Prev</Link>}<span>Page {page} of {res.meta.pages}</span>{page < res.meta.pages && <Link href={`?${qs(page + 1)}`}>Next →</Link>}</nav>
        </>)}
    </>
  );
}
