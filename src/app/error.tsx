"use client";
export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="empty" style={{ padding: "64px 0", textAlign: "center" }}>
      <h1>Something went wrong</h1>
      <p className="muted">The page failed to load — usually a brief server or database hiccup. It recovers on its own.</p>
      <button className="primary" onClick={reset}>Try again</button>
    </div>
  );
}
