import Link from "next/link";
import type { Metadata } from "next";
import JobDetail from "@/components/JobDetail";
import { getJob } from "@/lib/query";

export const dynamic = "force-dynamic";
const load = async (id: string) => { try { return await getJob(decodeURIComponent(id)); } catch { return null; } };

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const j = await load((await params).id);
  if (!j) return { title: "Job" };
  const desc = (j.description ?? "").replace(/[#*\n]+/g, " ").slice(0, 160);
  return { title: `${j.title} at ${j.company.name}`, description: desc || `${j.title} at ${j.company.name}${j.location ? ` — ${j.location}` : ""}`, openGraph: { title: `${j.title} at ${j.company.name}`, description: desc } };
}

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const j = await load(id);
  const ld = j && {
    "@context": "https://schema.org", "@type": "JobPosting", title: j.title, description: (j.description ?? j.title).slice(0, 5000),
    datePosted: j.postedAt ?? j.firstSeen, ...(j.deadline ? { validThrough: j.deadline } : {}),
    hiringOrganization: { "@type": "Organization", name: j.company.name }, ...(j.location ? { jobLocation: { "@type": "Place", address: j.location } } : {}),
    ...(j.remote ? { jobLocationType: "TELECOMMUTE" } : {}), directApply: false, url: j.url,
  };
  return (
    <>
      {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />}
      <p><Link href="/">← All jobs</Link></p>
      <JobDetail id={decodeURIComponent(id)} standalone />
    </>
  );
}
