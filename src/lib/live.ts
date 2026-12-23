import { createRealtime, rawSql } from "@neon/realtime/server";

/** Live "discovery feed": the newest jobs the scrapers found. Lives in the Neon database (see scripts/live-setup.mjs). */
export type LiveEvent = { id: string; company: string; title: string; url: string | null; created_at: Date };

/** Created on first use: building it needs NEON_REALTIME_SECRET, which must not be required at build time. */
let rt: ReturnType<typeof createRealtime> | undefined;
export const getRealtime = () => (rt ??= createRealtime({ url: process.env.NEON_REALTIME_URL ?? "", secret: process.env.NEON_REALTIME_SECRET ?? "", db: "neondb" }));

// Fixed, read-only query with no user input: safe to expose to every visitor.
export const liveFeedQuery = () =>
  rawSql<LiveEvent>(`SELECT id, company, title, url, created_at FROM live_events ORDER BY created_at DESC, id DESC LIMIT 20`, []);
