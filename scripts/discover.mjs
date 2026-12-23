// Probes the public board-slug lists in data/lists/*.json and writes the live ones (with >=3 jobs) to data/discovered.json.
// Resumable: results are cached in data/probe-cache.json. Usage: node scripts/discover.mjs
import fs from "node:fs";

const CAPS = { greenhouse: 1100, lever: 450, ashby: 350, workday: 350 };
const MIN_JOBS = 3;
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const cache = read("data/probe-cache.json", {});
const existing = new Set([...read("data/companies.json", []), ...read("data/curated.json", [])].map((c) => `${c.ats}:${c.slug}`.toLowerCase()));
const title = (s) => s.replace(/[-_]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
const ua = { "User-Agent": "JobRadar/1.0 (board discovery)" };

async function count(ats, id) {
  const t = AbortSignal.timeout(15000);
  if (ats === "greenhouse") { const r = await fetch(`https://boards-api.greenhouse.io/v1/boards/${id}/jobs`, { signal: t, headers: ua }); return r.ok ? (await r.json()).jobs.length : -1; }
  if (ats === "lever") { const r = await fetch(`https://api.lever.co/v0/postings/${id}?mode=json`, { signal: t, headers: ua }); return r.ok ? (await r.json()).length : -1; }
  if (ats === "ashby") { const r = await fetch(`https://api.ashbyhq.com/posting-api/job-board/${id}`, { signal: t, headers: ua }); return r.ok ? (await r.json()).jobs.length : -1; }
  if (ats === "workday") {
    const [tenant, wd, site] = id.split("|");
    const r = await fetch(`https://${tenant}.${wd}.myworkdayjobs.com/wday/cxs/${tenant}/${site}/jobs`, { method: "POST", signal: t, headers: { ...ua, "Content-Type": "application/json" }, body: JSON.stringify({ appliedFacets: {}, limit: 1, offset: 0, searchText: "" }) });
    return r.ok ? (await r.json()).total ?? 0 : -1;
  }
}

const found = [];
for (const ats of Object.keys(CAPS)) {
  const ids = read(`data/lists/${ats}.json`, []).filter((id) => !existing.has(`${ats}:${id.split("|")[0]}`.toLowerCase()) || ats === "workday");
  const todo = ids.filter((id) => cache[`${ats}:${id}`] === undefined);
  console.log(`${ats}: ${ids.length} candidates, ${todo.length} to probe`);
  let i = 0, done = 0;
  await Promise.all(Array.from({ length: 25 }, async () => {
    while (i < todo.length) {
      const id = todo[i++];
      try { cache[`${ats}:${id}`] = await count(ats, id); } catch { cache[`${ats}:${id}`] = -1; }
      if (++done % 500 === 0) { console.log(`  ${ats} ${done}/${todo.length}`); fs.writeFileSync("data/probe-cache.json", JSON.stringify(cache)); }
    }
  }));
  fs.writeFileSync("data/probe-cache.json", JSON.stringify(cache));
  const live = ids.map((id) => ({ id, n: cache[`${ats}:${id}`] })).filter((x) => x.n >= MIN_JOBS).sort((a, b) => b.n - a.n).slice(0, CAPS[ats]);
  console.log(`  ${ats}: ${live.length} live boards kept`);
  for (const { id } of live) {
    if (ats === "workday") { const [tenant, wd, site] = id.split("|"); found.push({ name: title(tenant), slug: `${tenant}-${site}`.toLowerCase(), ats, tenant, wd, site }); }
    else found.push({ name: title(id), slug: id, ats });
  }
}
fs.writeFileSync("data/discovered.json", JSON.stringify(found, null, 0));
console.log("discovered.json:", found.length, "companies");
