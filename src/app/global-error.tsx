"use client";
import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

/** Last-resort error page (the root layout itself crashed). Reports to Sentry when it is configured. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { Sentry.captureException(error); }, [error]);
  return (
    <html lang="en"><body style={{ fontFamily: "system-ui, sans-serif", padding: 32 }}>
      <h1>Something went wrong</h1>
      <p>The page crashed. Try again, and if it keeps happening please come back later.</p>
      <button onClick={reset}>Try again</button>
    </body></html>
  );
}
