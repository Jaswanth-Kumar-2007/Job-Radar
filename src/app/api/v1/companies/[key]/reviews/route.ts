import { pool } from "@/lib/db";
import { adminUser, currentUser, sameOrigin } from "@/lib/auth";
import { options } from "@/lib/api";
export const dynamic = "force-dynamic";
export const OPTIONS = options;
const H = { "Cache-Control": "no-store" };
const keyOk = (k: string) => /^[A-Za-z0-9._:-]{1,120}$/.test(k);

/** Public: rating summary and the latest reviews. Reviewer names are first names only. */
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!keyOk(key)) return Response.json({ error: { code: "bad_request", message: "Bad company key." } }, { status: 400 });
  try {
    const [sum, rows, mine] = await Promise.all([
      pool.query(`SELECT count(*)::int n, round(avg(rating)::numeric, 1)::float avg, count(*) FILTER (WHERE rating=5)::int s5, count(*) FILTER (WHERE rating=4)::int s4, count(*) FILTER (WHERE rating=3)::int s3, count(*) FILTER (WHERE rating=2)::int s2, count(*) FILTER (WHERE rating=1)::int s1 FROM company_reviews WHERE company_key=$1`, [key]),
      pool.query(`SELECT r.id, r.rating, r.title, r.body, r.created_at, split_part(COALESCE(NULLIF(u.name,''), 'Anonymous'), ' ', 1) AS author FROM company_reviews r JOIN users u ON u.id=r.user_id WHERE r.company_key=$1 ORDER BY r.created_at DESC LIMIT 50`, [key]),
      currentUser().then((u) => (u ? pool.query(`SELECT id, rating, title, body FROM company_reviews WHERE company_key=$1 AND user_id=$2`, [key, u.id]) : null)),
    ]);
    const s = sum.rows[0];
    return Response.json({ data: { count: s.n, average: s.n ? s.avg : null, stars: { 5: s.s5, 4: s.s4, 3: s.s3, 2: s.s2, 1: s.s1 }, reviews: rows.rows, mine: mine?.rows[0] ?? null } }, { headers: H });
  } catch { return Response.json({ error: { code: "unavailable", message: "Reviews are temporarily unavailable." } }, { status: 503 }); }
}

/** Logged-in users: add or change your review. Body: { rating: 1-5, title?, body? }. One review per user and company. */
export async function POST(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!keyOk(key)) return Response.json({ error: { code: "bad_request", message: "Bad company key." } }, { status: 400 });
  if (!sameOrigin(req)) return Response.json({ error: { code: "forbidden", message: "Bad origin." } }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: { code: "unauthorized", message: "Log in to write a review." } }, { status: 401 });
  const b = await req.json().catch(() => null) as { rating?: unknown; title?: unknown; body?: unknown } | null;
  const rating = Number(b?.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return Response.json({ error: { code: "bad_request", message: "Rating must be 1 to 5." } }, { status: 400 });
  const title = typeof b?.title === "string" ? b.title.trim().slice(0, 120) : "", body = typeof b?.body === "string" ? b.body.trim().slice(0, 1500) : "";
  try {
    const known = await pool.query(`SELECT 1 FROM companies WHERE key=$1`, [key]);
    if (!known.rowCount) return Response.json({ error: { code: "not_found", message: "Company not found." } }, { status: 404 });
    await pool.query(
      `INSERT INTO company_reviews (company_key,user_id,rating,title,body) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (company_key,user_id) DO UPDATE SET rating=$3, title=$4, body=$5, updated_at=now()`, [key, user.id, rating, title, body]);
    return Response.json({ ok: true }, { headers: H });
  } catch { return Response.json({ error: { code: "unavailable", message: "Could not save right now." } }, { status: 503 }); }
}

/** Delete your own review; admins can remove any review with ?id=. */
export async function DELETE(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!keyOk(key)) return Response.json({ error: { code: "bad_request", message: "Bad company key." } }, { status: 400 });
  if (!sameOrigin(req)) return Response.json({ error: { code: "forbidden", message: "Bad origin." } }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: { code: "unauthorized", message: "Log in first." } }, { status: 401 });
  const id = Number(new URL(req.url).searchParams.get("id"));
  try {
    if (Number.isInteger(id) && id > 0) { if (!(await adminUser())) return Response.json({ error: { code: "forbidden", message: "Admins only." } }, { status: 403 }); await pool.query(`DELETE FROM company_reviews WHERE id=$1 AND company_key=$2`, [id, key]); }
    else await pool.query(`DELETE FROM company_reviews WHERE company_key=$1 AND user_id=$2`, [key, user.id]);
    return Response.json({ ok: true }, { headers: H });
  } catch { return Response.json({ error: { code: "unavailable", message: "Could not delete right now." } }, { status: 503 }); }
}
