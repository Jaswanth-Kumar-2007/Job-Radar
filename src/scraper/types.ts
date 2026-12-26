export type Ats =
  | "greenhouse" | "lever" | "ashby" | "smartrecruiters" | "workday" | "eightfold"
  | "amazon" | "janestreet" | "feed" | "web" | "browser" | "rss"
  | "workable" | "oraclehcm" | "remotive" | "arbeitnow" | "themuse" | "adzuna" | "jooble";
/** Aggregators list jobs of many employers; each job names its real company. */
export const AGGREGATORS = ["remotive", "arbeitnow", "themuse", "adzuna", "jooble"] as const;

export interface RawJob {
  externalId: string;
  title: string;
  location?: string | null;
  remote?: boolean;
  url: string;
  description?: string | null; // plain text
  postedAt?: Date | null;
  deadline?: Date | null; // only if the source exposes a real one
  company?: string;       // aggregators only: the employer
  salary?: { min: number; max: number; currency: string; period: "year" | "month" | "hour" | "week" | "day" } | null; // only if the source states a real (not predicted) salary
}

/** Static definition of a company (data/*.json). */
export interface CompanyDef {
  name: string;
  slug: string;
  ats: Ats;
  categories?: string[];
  website?: string;
  description?: string;
  // adapter-specific options
  url?: string;          // feed json url / careers page / listing template with {page}
  sitemap?: string;
  linkPattern?: string;  // regex job URLs must match
  excludePattern?: string;
  maxJobs?: number;
  maxPages?: number;
  pageSize?: number;     // browser: items per page for {offset} templates
  scroll?: boolean;      // browser: scroll to load more
  profile?: string;      // browser: site-specific profile (e.g. "google")
  host?: string;         // workday / eightfold host
  refreshMinutes?: number;                  // per-source interval (default REFRESH_MINUTES)
  requiresEnv?: string;                     // disabled unless this env var is set (API keys)
  countries?: string[]; queries?: string[]; locations?: string[]; // aggregator search options
  tenant?: string; site?: string; wd?: string; domain?: string;
}

/** A company as stored in the DB (config = the adapter options above). */
export interface CompanyRow {
  key: string; name: string; slug: string; ats: Ats; categories: string[];
  config: Omit<CompanyDef, "name" | "slug" | "ats" | "categories">;
  job_count: number; consecutive_failures: number;
}

export interface FetchCtx {
  /** externalIds that already have a full description in the DB (skip re-fetching details). */
  known: Set<string>;
}
export interface FetchResult {
  jobs: RawJob[];
  /** false when the fetch was capped/truncated, so missing jobs must not be treated as closed. */
  complete: boolean;
}
export interface Adapter {
  fetchJobs(c: CompanyRow, ctx: FetchCtx): Promise<FetchResult>;
}
