import { pool } from "./db";

/**
 * Salary insights computed ONLY from salaries stated in job postings ("disclosed"). Nothing is estimated or invented.
 * Amounts are annualised (hour x2080, month x12, week x52, day x260) and never converted between currencies: pick one currency.
 */
const ANNUAL = "CASE j.salary_period WHEN 'hour' THEN 2080 WHEN 'month' THEN 12 WHEN 'week' THEN 52 WHEN 'day' THEN 260 ELSE 1 END";
const GROUPS: Record<string, string> = {
  company: "j.company",
  title: "initcap(trim(regexp_replace(regexp_replace(lower(j.title), '\\(.*?\\)|\\[.*?\\]', ' ', 'g'), '[^a-z0-9+# ]+', ' ', 'g')))",
  location: "nullif(trim(regexp_replace(split_part(j.location, ',', 1), '\\(.*\\)', '', 'g')), '')",
  level: "j.level",
  category: "(SELECT x FROM unnest(c.categories) x WHERE x <> 'aggregator' LIMIT 1)",
  country: "CASE WHEN j.location LIKE '%,%' THEN nullif(trim(regexp_replace(j.location, '^.*,', '')), '') END",
};

export async function salaryInsights(opts: { by?: string; currency?: string; q?: string; minN?: number; category?: string; limit?: number }) {
  const by = GROUPS[opts.by ?? "company"] ? (opts.by ?? "company") : "company";
  const currency = (opts.currency ?? "USD").toUpperCase().slice(0, 3);
  const minN = Math.min(Math.max(opts.minN ?? 3, 1), 50), limit = Math.min(Math.max(opts.limit ?? 40, 1), 100);
  const p: unknown[] = [currency];
  const w = ["j.status='open'", "j.salary_max IS NOT NULL", "j.salary_currency = $1",
    // sanity bounds so a mis-parsed figure (commission, funding amount...) can't distort a group
    `j.salary_max * ${ANNUAL} <= CASE WHEN j.salary_currency IN ('INR','JPY') THEN 5e8 ELSE 8e5 END`, `j.salary_min * ${ANNUAL} >= CASE WHEN j.salary_currency IN ('INR','JPY') THEN 1e5 ELSE 8e3 END`];
  if (opts.q) { p.push(`%${opts.q.replace(/[%_\\]/g, "\\$&")}%`); w.push(`(j.title ILIKE $${p.length} OR j.company ILIKE $${p.length})`); }
  if (opts.category) { p.push(opts.category); w.push(`c.categories @> ARRAY[$${p.length}]::text[]`); }
  const base = `FROM jobs j JOIN companies c ON c.key = j.company_key WHERE ${w.join(" AND ")}`;
  const mid = `((j.salary_min + j.salary_max) / 2 * ${ANNUAL})`;
  const [groups, overall, currencies] = await Promise.all([
    pool.query(`SELECT g AS label, count(*)::int n, round(min(lo))::bigint lo, round(max(hi))::bigint hi,
                       round(avg(m))::bigint avg, round(percentile_cont(0.5) WITHIN GROUP (ORDER BY m))::bigint median,
                       round(percentile_cont(0.25) WITHIN GROUP (ORDER BY m))::bigint p25, round(percentile_cont(0.75) WITHIN GROUP (ORDER BY m))::bigint p75
                FROM (SELECT ${GROUPS[by]} AS g, ${mid} m, j.salary_min * ${ANNUAL} lo, j.salary_max * ${ANNUAL} hi ${base}) t
                WHERE g IS NOT NULL GROUP BY g HAVING count(*) >= ${minN} ORDER BY median DESC LIMIT ${limit}`, p),
    pool.query(`SELECT count(*)::int n, round(avg(m))::bigint avg, round(percentile_cont(0.5) WITHIN GROUP (ORDER BY m))::bigint median
                FROM (SELECT ${mid} m ${base}) t`, p),
    pool.query(`SELECT salary_currency c, count(*)::int n FROM jobs WHERE status='open' AND salary_max IS NOT NULL GROUP BY 1 ORDER BY 2 DESC`),
  ]);
  const num = (x: unknown) => (x == null ? null : Number(x));
  return {
    basis: "disclosed", estimated: false, period: "year", currency, by, minSamples: minN,
    note: "Computed only from pay ranges stated in job postings; each job counts as the midpoint of its stated range, annualised. Amounts are not converted between currencies. Groups with fewer samples are hidden.",
    overall: { n: overall.rows[0].n, avg: num(overall.rows[0].avg), median: num(overall.rows[0].median) },
    currencies: currencies.rows,
    data: groups.rows.map((r) => ({ label: r.label, n: r.n, min: num(r.lo), p25: num(r.p25), median: num(r.median), avg: num(r.avg), p75: num(r.p75), max: num(r.hi) })),
  };
}
