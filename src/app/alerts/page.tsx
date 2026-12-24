import { redirect } from "next/navigation";
/** The alert setup now lives on the profile page. Old links and bookmarks keep working. */
export default function Alerts() { redirect("/profile"); }
