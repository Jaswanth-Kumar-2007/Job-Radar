import { CORS, options } from "@/lib/api";
export const OPTIONS = options;

const q = (name: string, description: string, schema: object = { type: "string" }) => ({ name, in: "query", description, schema });
const jobFilters = [
  q("q", "Search words (all must match title, company or location)"), q("company", "Company key, e.g. stripe"),
  q("category", "maang | hft | big-tech | ai | fintech | india"), q("location", "Location contains"), q("source", "greenhouse | lever | ashby | workday | browser | ..."),
  q("remote", "1 = remote only"), q("skill", "Skill, e.g. Python (see /api/v1/skills)"), q("level", "internship | entry | mid | senior | lead"), q("hasDeadline", "1 = only jobs with a published closing date"),
  q("closingWithinDays", "Closing within N days", { type: "integer" }), q("postedWithinDays", "Posted within N days", { type: "integer" }),
  q("status", "open (default) | closed"), q("sort", "newest (default) | closing | company"),
  q("page", "Page number", { type: "integer", default: 1 }), q("limit", "Page size (max 100)", { type: "integer", default: 30 }),
];
const ok = (d: string) => ({ "200": { description: d, content: { "application/json": { schema: { type: "object" } } } } });

export function GET(req: Request) {
  const origin = new URL(req.url).origin;
  return Response.json({
    openapi: "3.0.3",
    info: { title: "Job Radar API", version: "1.0.0", description: "Open, read-only API of jobs aggregated from company career sites. No key required; ~120 requests/min per IP. Deadlines are only present when the source publishes one." },
    servers: [{ url: origin }],
    paths: {
      "/api/v1/jobs": { get: { summary: "Search jobs", parameters: jobFilters, responses: ok("{data: Job[], meta: {total,page,limit,pages,stale}}") } },
      "/api/v1/jobs/{id}": { get: { summary: "Job detail incl. full description", parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: ok("{data: Job}") } },
      "/api/v1/companies": { get: { summary: "List companies", parameters: [q("q", "Name contains"), q("category", "Category"), q("page", "Page", { type: "integer" }), q("limit", "Page size", { type: "integer" })], responses: ok("{data: Company[], meta}") } },
      "/api/v1/companies/{key}": { get: { summary: "Company profile", parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" } }], responses: ok("{data: Company}") } },
      "/api/v1/skills": { get: { summary: "Top skills across open jobs", responses: ok("{data: {name,n}[]}") } },
      "/api/v1/stats": { get: { summary: "Aggregate counts", responses: ok("{data: Stats}") } },
      "/api/v1/feed": { get: { summary: "RSS feed of newest jobs (accepts job filters)", parameters: jobFilters.slice(0, 7), responses: { "200": { description: "RSS 2.0" } } } },
      "/api/health": { get: { summary: "Health probe", responses: ok("{status, db, worker}") } },
    },
  }, { headers: { ...CORS, "Cache-Control": "public, s-maxage=3600" } });
}
