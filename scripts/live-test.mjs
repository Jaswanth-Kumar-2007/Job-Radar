// Proof: subscribe to the live feed, insert a row, show the subscriber receiving it. Secrets are never printed.
import pg from "pg";
import { createRealtime, rawSql } from "@neon/realtime/server";
const realtime = createRealtime({ url: process.env.NEON_REALTIME_URL, secret: process.env.NEON_REALTIME_SECRET, db: "neondb" });
const q = rawSql(`SELECT id, company, title, url, created_at FROM live_events ORDER BY created_at DESC, id DESC LIMIT 20`, []);
const sub = await realtime.subscribe(q);
let got = null;
sub.onStateChange((s) => console.log("state:", s.status));
sub.onChange((snap) => { console.log("subscriber sees", snap.rows?.length ?? snap.data?.length, "row(s)"); const rows = snap.rows ?? snap.data ?? []; if (rows.some((r) => (r.row ?? r).title === "realtime-proof")) got = true; });
await new Promise((r) => setTimeout(r, 4000));
const c = new pg.Client({ connectionString: (process.env.DATABASE_URL_UNPOOLED ?? process.env.NEON_DATABASE_URL).replace(/[?&](sslmode|channel_binding)=[^&]*/g, ""), ssl: { rejectUnauthorized: false } });
await c.connect();
const ins = await c.query("INSERT INTO live_events(company,title,url) VALUES('Job Radar','realtime-proof','https://example.com') RETURNING id");
console.log("inserted id", ins.rows[0].id);
for (let i = 0; i < 20 && !got; i++) await new Promise((r) => setTimeout(r, 500));
console.log(got ? "PASS: subscriber received the new row" : "FAIL: row not received");
await c.end(); realtime.close(); process.exit(got ? 0 : 1);
