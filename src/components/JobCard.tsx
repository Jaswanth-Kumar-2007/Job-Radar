"use client";
import Link from "next/link";
import Icon, { IconButton } from "./Icons";
import Logo from "./Logo";
import { useMarks } from "./UserProvider";
import { CATEGORY_LABEL, ago, daysLeft, hue } from "@/lib/format";
import { LEVEL_LABEL } from "@/lib/skills";
import type { MiniJob } from "./JobRow";

type Full = MiniJob & { level?: string | null; workMode?: string | null; skills?: string[]; source?: string; company: MiniJob["company"] & { categories?: string[] } };
const money = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(n % 1000 ? 1 : 0)}k` : String(n));

/** Pastel job card (same look as the jobs page). Opens the job in the jobs page drawer. */
export default function JobCard({ j }: { j: Full }) {
  const [saved, toggle] = useMarks("saved");
  const left = daysLeft(j.deadline ?? undefined);
  const sal = j.salary ? `${j.salary.currency} ${money(j.salary.min)}–${money(j.salary.max)} / ${j.salary.period}` : null;
  const tags = [j.employmentType === "internship" ? "Internship" : j.level ? LEVEL_LABEL[j.level] : null, j.workMode && j.workMode !== "onsite" ? j.workMode[0].toUpperCase() + j.workMode.slice(1) : null, ...(j.skills ?? []).slice(0, 2)].filter(Boolean).slice(0, 3) as string[];
  const badge = (j.company.categories ?? []).find((c) => c === "maang" || c === "hft");
  return (
    <article className={`jcard pc${hue(j.company.name) % 6}`}>
      <Link href={`/jobs?job=${encodeURIComponent(j.id)}`} className="cardlink" aria-label={`${j.title} at ${j.company.name}`} />
      <div className="jtop">
        {left !== null && left >= 0 ? <div className={`big ${left <= 7 ? "urgent" : ""}`}>Closes in {left}<small> {left === 1 ? "day" : "days"}</small></div> : <div className="big">{sal ?? ago(j.postedAt ?? j.firstSeen)}</div>}
        {j.isNew ? <span className="newdot">NEW</span> : j.relevance != null ? <span className="newdot rel" title="Relevance to your preferences">{j.relevance}% match</span> : null}
      </div>
      <div className="jmid"><div className="grow"><h3 className="jtitle">{j.title}</h3><div className="jco">{j.company.name}</div></div><Logo name={j.company.name} src={j.company.logo} size={58} /></div>
      <div className="jmeta"><div><Icon name="pin" size={17} /> <span>{j.location || "Location n/a"}</span></div><div><Icon name="clock" size={17} /> <span>Found {ago(j.firstSeen)}</span></div></div>
      {j.reasons && j.reasons.length > 0 ? <div className="why small">{j.reasons.slice(0, 2).join(" · ")}</div>
        : <div className="jtags">{tags.map((t) => <span key={t} className="otag">{t}</span>)}{badge && <span className="otag strong">{CATEGORY_LABEL[badge]}</span>}</div>}
      <div className="jact">
        <a className="applynow" href={j.url} target="_blank" rel="noopener noreferrer">Apply now</a>
        <IconButton icon="heart" label={saved.has(j.id) ? "Saved — click to remove" : "Save job"} active={saved.has(j.id)} onClick={() => toggle(j.id)} size={48} className="heartbtn" />
      </div>
    </article>
  );
}
