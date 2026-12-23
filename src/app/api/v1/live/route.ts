import { NextResponse } from "next/server";
import { liveFeedQuery, getRealtime } from "@/lib/live";

export const dynamic = "force-dynamic";

/** Returns a sealed live query (the SQL is opaque to the client). Also used by the client to renew an expired seal. */
export async function POST() {
  if (!process.env.NEON_REALTIME_SECRET) return NextResponse.json({ error: "realtime_not_configured" }, { status: 503 });
  return NextResponse.json(await getRealtime().seal({ query: liveFeedQuery() }));
}
