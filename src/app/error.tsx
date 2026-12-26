"use client";
import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => { Sentry.captureException(error); }, [error]); // no-op until a Sentry DSN is configured
  return (
    <div className="empty" style={{ padding: "64px 0", textAlign: "center" }}>
      <h1>Something went wrong</h1>
      <p className="muted">The page failed to load — usually a brief server or database hiccup. It recovers on its own.</p>
      <button className="primary" onClick={reset}>Try again</button>
    </div>
  );
}
