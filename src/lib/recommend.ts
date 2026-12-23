import { pool } from "./db";
import { DOMAINS, mapJob } from "./query";

/**
 * Rule-based recommendations. Every point comes from an explicit signal in the user's preferences, follows or saved jobs,
 * and each match lists the reasons, so the score is explainable. (Embeddings could replace the skill/title matching later.)
 */
const W = { role: 30, skill: 8, skillCap: 40, company: 20, followed: 15, category: 10, level: 10, employment: 8, location: 10, remote: 6, similarSkill: 4, similarCap: 16, sameCompanyAsSaved: 6, fresh: 6 };

export async function recommend(userId: number, limit = 20) {
  const [pr, fol, hist] = await Promise.all([
    pool.query(`SELECT * FROM user_prefs WHERE user_id=$1`, [userId]),
    pool.query(`SELECT company_key FROM user_follows WHERE user_id=$1`, [userId]),
    pool.query(`SELECT job_id FROM user_jobs WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50`, [userId]),
  ]);
  // saved/applied jobs live in the user database, the jobs themselves in the jobs database: two steps
  const ids = hist.rows.map((r) => r.job_id as string);
  const jr = ids.length ? await pool.query(`SELECT id, company_key, skills FROM jobs WHERE id = ANY($1::text[])`, [ids]) : { rows: [] as { id: string; company_key: string; skills: string[] }[] };
  hist.rows = jr.rows;
  const p = pr.rows[0] ?? { roles: [], skills: [], companies: [], categories: [], levels: [], remote_only: false, locations: [], employment: [] };
  const followed = new Set<string>(fol.rows.map((r) => r.company_key));
  const seenIds = new Set<string>(hist.rows.map((r) => r.id));
  const savedCompanies = new Set<string>(hist.rows.map((r) => r.company_key));
  const freq = new Map<string, number>();
  for (const r of hist.rows) for (const s of r.skills ?? []) freq.set(s, (freq.get(s) ?? 0) + 1);
  const similar = new Set<string>([...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map((x) => x[0]));
  const signals = p.roles.length + p.skills.length + p.companies.length + p.categories.length + p.locations.length + followed.size + similar.size;
  if (!signals) return { needsPreferences: true, data: [] as ReturnType<typeof mapJob>[] };

  // candidate pool: broad OR of the user's signals, newest first
  const args: unknown[] = [], or: string[] = [];
  const add = (v: unknown) => `$${args.push(v)}`;
  if (p.roles.length) or.push(`(${p.roles.map((r: string) => `j.title ILIKE ${add(`%${r.replace(/[%_\\]/g, "\\$&")}%`)}`).join(" OR ")})`);
  const skillSet = [...new Set<string>([...p.skills, ...similar])];
  if (skillSet.length) or.push(`j.skills && ${add(skillSet)}::text[]`);
  const cos = [...new Set<string>([...p.companies, ...followed])];
  if (cos.length) or.push(`j.company_key = ANY(${add(cos)})`);
  if (p.categories.length) or.push(`c.categories && ${add(p.categories)}::text[]`);
  const w = [`j.status='open'`, `(${or.join(" OR ")})`];
  if (p.levels.length) w.push(`j.level = ANY(${add(p.levels)})`);
  if (p.employment.length) w.push(`j.employment_type = ANY(${add(p.employment)})`);
  if (p.remote_only) w.push("(j.remote OR j.work_mode = 'remote')");
  if (p.locations.length) w.push(`(${p.locations.map((l: string) => `j.location ILIKE ${add(`%${l.replace(/[%_\\]/g, "\\$&")}%`)}`).join(" OR ")})`);
  const { rows } = await pool.query(
    `SELECT j.id,j.title,j.company,j.company_key,j.location,j.remote,j.url,j.source,j.posted_at,j.deadline,j.deadline_origin,j.first_seen,j.last_seen,j.status,j.skills,j.level,
            j.updated_at,j.employment_type,j.work_mode,j.salary_min,j.salary_max,j.salary_currency,j.salary_period, c.categories, c.website
     FROM jobs j JOIN companies c ON c.key=j.company_key WHERE ${w.join(" AND ")} ORDER BY COALESCE(j.posted_at, j.first_seen) DESC LIMIT 600`, args);

  const roles = (p.roles as string[]).map((r) => r.toLowerCase());
  const scored = rows.filter((r) => !seenIds.has(r.id)).map((r) => {
    let score = 0; const why: string[] = [];
    const title = String(r.title).toLowerCase();
    const role = roles.find((x) => title.includes(x));
    if (role) { score += W.role; why.push(`Title matches your role "${role}"`); }
    const mine = (r.skills as string[]).filter((s) => p.skills.includes(s));
    if (mine.length) { score += Math.min(W.skillCap, mine.length * W.skill); why.push(`Uses your skills: ${mine.slice(0, 4).join(", ")}`); }
    if (p.companies.includes(r.company_key)) { score += W.company; why.push(`${r.company} is one of your preferred companies`); }
    if (followed.has(r.company_key)) { score += W.followed; why.push(`You follow ${r.company}`); }
    if ((r.categories as string[]).some((c) => p.categories.includes(c))) { score += W.category; why.push("In a company category you picked"); }
    if (p.levels.includes(r.level)) { score += W.level; why.push("Matches your experience level"); }
    if (p.employment.includes(r.employment_type)) { score += W.employment; why.push(`Job type: ${String(r.employment_type).replace("_", "-")}`); }
    const loc = (p.locations as string[]).find((l) => (r.location ?? "").toLowerCase().includes(l.toLowerCase()));
    if (loc) { score += W.location; why.push(`Located in ${loc}`); }
    if (p.remote_only && (r.remote || r.work_mode === "remote")) { score += W.remote; why.push("Remote"); }
    const sim = (r.skills as string[]).filter((s) => similar.has(s) && !p.skills.includes(s));
    if (sim.length) { score += Math.min(W.similarCap, sim.length * W.similarSkill); why.push(`Similar to jobs you saved (${sim.slice(0, 3).join(", ")})`); }
    if (savedCompanies.has(r.company_key)) { score += W.sameCompanyAsSaved; why.push(`You saved another ${r.company} job`); }
    if (Date.now() - +new Date(r.first_seen) < 2 * 864e5) score += W.fresh;
    return { r, score, why };
  }).filter((x) => x.why.length).sort((a, b) => b.score - a.score || +new Date(b.r.first_seen) - +new Date(a.r.first_seen));

  // relevance 0-100 relative to the best realistic score for this user's signals (capped)
  return {
    needsPreferences: false,
    data: scored.slice(0, limit).map(({ r, score, why }) => ({ ...mapJob(r), relevance: Math.min(100, Math.round(score)), reasons: why.slice(0, 4) })),
  };
}

export async function dashboardData() {
  const cols = `j.id,j.title,j.company,j.company_key,j.location,j.remote,j.url,j.source,j.posted_at,j.deadline,j.deadline_origin,j.first_seen,j.last_seen,j.status,j.skills,j.level,j.updated_at,j.employment_type,j.work_mode,j.salary_min,j.salary_max,j.salary_currency,j.salary_period,c.categories,c.website`;
  const IS_NEW = "(j.first_seen > now() - interval '24 hours' AND j.first_seen > COALESCE(c.first_scraped_at, '-infinity') + interval '2 hours')";
  // at most 2 jobs per company per section, so one company with a big batch can't fill a row
  const q = (where: string, order: string, n = 8) => pool.query(
    `SELECT * FROM (SELECT ${cols}, ${IS_NEW} AS is_new, row_number() OVER (PARTITION BY j.company_key ORDER BY ${order}) AS rn
       FROM jobs j JOIN companies c ON c.key=j.company_key WHERE j.status='open' AND ${where}) t WHERE rn <= 2 ORDER BY ${order.replace(/j\./g, "t.")} LIMIT ${n}`).then((r) => r.rows.map((x) => mapJob(x)));
  const recent = "COALESCE(j.posted_at, j.first_seen) DESC";
  const [latest, discovered, closing, internships, hft, ai, hardware, trending, trend, stats] = await Promise.all([
    q("TRUE", recent), q(IS_NEW, "j.first_seen DESC"), q("j.deadline BETWEEN now() AND now() + interval '7 days'", "j.deadline ASC"),
    q("j.employment_type='internship'", recent), q("c.categories @> ARRAY['hft']::text[]", recent),
    q(DOMAINS["ai-ml"], recent), q(DOMAINS.hardware, recent),
    pool.query(`SELECT c.key, c.name, c.website, c.categories, count(*)::int new_jobs, (SELECT count(*)::int FROM jobs x WHERE x.company_key=c.key AND x.status='open') open_jobs
                FROM jobs j JOIN companies c ON c.key=j.company_key
                WHERE j.first_seen > now() - interval '7 days' AND j.first_seen > COALESCE(c.first_scraped_at, '-infinity') + interval '2 hours' AND NOT (c.categories @> ARRAY['aggregator']::text[])
                GROUP BY c.key ORDER BY new_jobs DESC LIMIT 10`),
    pool.query(`SELECT d::date AS day, coalesce(n, 0)::int n FROM generate_series(current_date - 29, current_date, '1 day') d
                LEFT JOIN (SELECT date_trunc('day', j.first_seen)::date AS day, count(*) n FROM jobs j JOIN companies c ON c.key=j.company_key
                           WHERE j.first_seen > now() - interval '30 days' AND j.first_seen > COALESCE(c.first_scraped_at, '-infinity') + interval '2 hours' GROUP BY 1) x ON x.day = d::date ORDER BY d`),
    pool.query(`SELECT count(*)::int open_jobs, count(DISTINCT company_key)::int companies, count(*) FILTER (WHERE employment_type='internship')::int internships, count(*) FILTER (WHERE salary_max IS NOT NULL)::int with_salary, count(*) FILTER (WHERE deadline > now())::int with_deadline FROM jobs WHERE status='open'`),
  ]);
  return {
    stats: stats.rows[0], trends: { newJobsPerDay: trend.rows.map((r) => ({ day: new Date(r.day).toISOString().slice(0, 10), n: r.n })), note: "Jobs first discovered per day (a company's initial backlog is excluded)." },
    trendingCompanies: trending.rows.map((r) => ({ key: r.key, name: r.name, categories: r.categories, website: r.website, newJobs: r.new_jobs, openJobs: r.open_jobs })),
    sections: { latest, discovered, closing, internships, hft, ai, hardware },
  };
}
