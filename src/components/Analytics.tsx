"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * PostHog product analytics. Does nothing unless NEXT_PUBLIC_POSTHOG_KEY is set. Privacy-first defaults:
 * no session recording, no autocapture of typed text, honours the browser's Do Not Track setting, no cookies until the visitor is identified
 * (memory persistence), and nothing from the admin pages. Page views are sent on every route change.
 */
const KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY;
const HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://eu.i.posthog.com";
let ready = false;

export default function Analytics() {
  const path = usePathname();
  useEffect(() => {
    if (!KEY || path?.startsWith("/admin")) return;
    (async () => {
      const { default: posthog } = await import("posthog-js");
      if (!ready) {
        posthog.init(KEY, { api_host: HOST, capture_pageview: false, autocapture: false, capture_exceptions: true, disable_session_recording: true, respect_dnt: true, persistence: "memory", person_profiles: "identified_only" });
        ready = true;
      }
      posthog.capture("$pageview", { $current_url: window.location.href });
    })().catch(() => {});
  }, [path]);
  return null;
}
