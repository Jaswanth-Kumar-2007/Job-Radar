import { redirect } from "next/navigation";
import RadarLanding from "@/components/RadarLanding";
import { currentUser } from "@/lib/auth";
export const dynamic = "force-dynamic";
export const metadata = { title: "Job Radar — every job, one radar" };

export default async function Landing() {
  if (await currentUser()) redirect("/dashboard"); // logged-in users skip the intro
  return <RadarLanding />;
}
