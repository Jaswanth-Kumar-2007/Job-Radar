import Link from "next/link";
export default function NotFound() {
  return (<div style={{ padding: "64px 0", textAlign: "center" }}><h1>Page not found</h1><p className="muted">That page doesn’t exist (or the job was removed).</p><Link href="/">← Back to jobs</Link></div>);
}
