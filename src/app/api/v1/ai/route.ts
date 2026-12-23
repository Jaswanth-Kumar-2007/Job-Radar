import { err, guarded, json, options } from "@/lib/api";
import { pool } from "@/lib/db";
export const dynamic = "force-dynamic";
export const OPTIONS = options;

const MODEL = process.env.AI_MODEL ?? "gemini-2.5-flash";
const SYSTEM = "You are a concise career assistant inside a job board. Use ONLY the job posting provided; if something is not stated, say so. Never invent salary, deadlines or requirements. Use short bullet points.";

/** POST {jobId, task: "summary" | "fit" | "ask" | "cover", resume?, question?}. Requires GEMINI_API_KEY (Google AI Studio, free tier). */
export async function POST(req: Request) {
  return guarded(req, async () => {
    if (!process.env.GEMINI_API_KEY) return err(503, "ai_not_configured", "AI features are off: set GEMINI_API_KEY on the server.");
    const body = await req.json().catch(() => null) as { jobId?: string; task?: string; resume?: string; question?: string } | null;
    if (!body?.jobId || !["summary", "fit", "ask", "cover"].includes(body.task ?? "")) return err(400, "bad_request", "Provide jobId and task (summary|fit|ask|cover).");
    const { rows } = await pool.query(`SELECT title, company, location, description, ai_summary FROM jobs WHERE id=$1`, [body.jobId]);
    const job = rows[0]; if (!job) return err(404, "not_found", "Job not found.");
    if (body.task === "summary" && job.ai_summary) return json({ data: { text: job.ai_summary, cached: true } });

    const posting = `Title: ${job.title}\nCompany: ${job.company}\nLocation: ${job.location ?? "n/a"}\n\n${(job.description ?? "(no description available)").slice(0, 14000)}`;
    const resume = (body.resume ?? "").slice(0, 8000);
    const prompts: Record<string, string> = {
      summary: `Summarize this job in: 1 line of what the role is, "Key responsibilities" (max 4 bullets), "Requirements" (max 5 bullets), "Good to know" (visa, remote, deadline, pay if stated).\n\n${posting}`,
      fit: `Compare my resume to this job. Give: a fit rating (Strong/Moderate/Weak), "Matches", "Gaps", and 3 concrete tips to improve my chances.\n\nMY RESUME:\n${resume || "(not provided - ask me to paste it)"}\n\nJOB:\n${posting}`,
      cover: `Write a short, specific cover letter (under 200 words) for this job based on my resume. No placeholders.\n\nMY RESUME:\n${resume || "(not provided)"}\n\nJOB:\n${posting}`,
      ask: `Answer my question using only the posting. Question: ${(body.question ?? "").slice(0, 500)}\n\n${posting}`,
    };
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM }] },
          contents: [{ role: "user", parts: [{ text: prompts[body.task!] }] }],
          generationConfig: { maxOutputTokens: 900, temperature: 0.3 },
        }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
      const r = await res.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const text = (r.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("\n").trim();
      if (!text) throw new Error("empty Gemini response");
      if (body.task === "summary" && text) await pool.query(`UPDATE jobs SET ai_summary=$2 WHERE id=$1`, [body.jobId, text]).catch(() => {});
      return json({ data: { text, cached: false } }, 200, { "Cache-Control": "no-store" });
    } catch (e) {
      console.error("[ai]", (e as Error).message);
      return err(502, "ai_unavailable", "The AI service is unavailable right now. The job details are still available - try again in a minute.");
    }
  }, 15);
}
