import { redirect } from "next/navigation";
import AdminPanel from "@/components/AdminPanel";
import { adminUser } from "@/lib/auth";
export const dynamic = "force-dynamic";
export const metadata = { title: "Admin · Job Radar" };
export default async function Page() {
  if (!(await adminUser())) redirect("/login?next=/admin");
  return <AdminPanel />;
}
