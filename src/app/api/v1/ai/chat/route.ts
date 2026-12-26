import { err, guarded, json, options } from "@/lib/api";
import { pool } from "@/lib/db";
export const dynamic = "force-dynamic";
export const OPTIONS = options;

const MODEL = process.env.AI_MODEL ?? "gemini-2.5-flash";
type Msg = { role: "user" | "assistant"; content: string };

async function gemini(system: string, contents: { role: string; parts: { text: string }[] }[], json = false, max = 800): Promise<string> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { maxOutputTokens: max, temperature: 0.3, ...(json ? { responseMimeType: "application/json" } : {}) } }),
    signal: AbortSignal.timeout(40_000),
  });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const r = await res.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = (r.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("\n").trim();
  if (!text) throw new Error("empty Gemini response");
  return text;
}

/** POST {messages:[{role,content}]}. A chat that finds jobs from interests: Gemini turns the conversation into search terms, the database returns real open jobs, and Gemini explains the best ones. Needs GEMINI_API_KEY. */
export async function POST(req: Request) {
  return guarded(req, async () => {
    if (!process.env.GEMINI_API_KEY) return err(503, "ai_not_configured", "AI features are off: set GEMINI_API_KEY on the server.");
    const body = await req.json().catch(() => null) as { messages?: Msg[] } | null;
    const msgs = (body?.messages ?? []).filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string").slice(-10).map((m) => ({ role: m.role, content: m.content.slice(0, 1500) }));
    if (!msgs.length || msgs[msgs.length - 1].role !== "user") return err(400, "bad_request", "Send messages ending with a user message.");
    const convo = msgs.map((m) => ({ role: m.role === "user" ? "user" : "model", parts: [{ text: m.content }] }));
    try {
      // 1. what to search for
      const plan = JSON.parse(await gemini(
        'Turn the conversation into a job search. Reply with JSON only: {"keywords": string[] (2-6 short job title words or skills, e.g. "backend", "python", "data engineer"), "remote": boolean|null, "location": string|null, "level": "internship"|"entry"|"mid"|"senior"|"lead"|null, "needsMoreInfo": boolean}. needsMoreInfo is true only when the user has not said anything about their interests yet.',
        convo, true, 300).catch(() => '{"keywords":[],"needsMoreInfo":true}')) as { keywords?: string[]; remote?: boolean | null; location?: string | null; level?: string | null; needsMoreInfo?: boolean };
      const kw = (plan.keywords ?? []).map((k) => String(k).toLowerCase().trim()).filter((k) => k.length > 1).slice(0, 6);
      let jobs: { id: string; title: string; company: string; location: string | null; remote: boolean; url: string; level: string | null; skills: string[]; score: number }[] = [];
      if (kw.length && !plan.needsMoreInfo) {
        const a: unknown[] = [kw.map((k) => `%${k}%`)], w = ["status='open'"];
        const score = `(SELECT count(*) FROM unnest($1::text[]) k WHERE lower(title) LIKE k OR EXISTS (SELECT 1 FROM unnest(skills) s WHERE lower(s) LIKE k))`;
        if (plan.remote === true) w.push("remote");
        if (plan.level && ["internship", "entry", "mid", "senior", "lead"].includes(plan.level)) { a.push(plan.level); w.push(`level = $${a.length}`); }
        if (plan.location) { a.push(`%${String(plan.location).toLowerCase().slice(0, 60)}%`); w.push(`lower(coalesce(location,'')) LIKE $${a.length}`); }
        jobs = (await pool.query(`SELECT id, title, company, location, remote, url, level, skills, ${score}::int AS score FROM jobs WHERE ${w.join(" AND ")} AND ${score} > 0 ORDER BY score DESC, posted_at DESC NULLS LAST, first_seen DESC LIMIT 8`, a)).rows;
      }
      // 2. the answer, using only those jobs
      const list = jobs.map((j, i) => `${i + 1}. ${j.title} at ${j.company} (${j.location ?? "location n/a"}${j.remote ? ", remote" : ""}${j.level ? `, ${j.level}` : ""}) skills: ${j.skills.slice(0, 6).join(", ") || "n/a"}`).join("\n");
      const system = "You are a friendly career assistant inside a job board. Talk with the user about their interests. If the user has not described their interests yet, ask one or two short questions (field, skills, level, remote or location). If jobs are given, recommend the best ones in 2-4 short lines, saying why each fits. Use ONLY the jobs listed; never invent jobs, salaries or requirements. If the list is empty after a real search, say nothing matched and suggest other keywords. Keep it under 120 words and do not repeat the whole list (the page shows the job cards).";
      const last = convo.slice();
      last.push({ role: "user", parts: [{ text: `[Search results from the database]\n${jobs.length ? list : plan.needsMoreInfo ? "(no search yet)" : "(no matching open jobs)"}` }] });
      const reply = await gemini(system, last, false, 500);
      return json({ data: { reply, jobs: jobs.map(({ score: _s, ...j }) => j), searched: kw } }, 200, { "Cache-Control": "no-store" });
    } catch (e) {
      console.error("[ai-chat]", (e as Error).message);
      return err(502, "ai_unavailable", "The AI service is unavailable right now. Try again in a minute.");
    }
  }, 10);
}
