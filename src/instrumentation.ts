import * as Sentry from "@sentry/nextjs";

/** Server-side error reporting to Sentry. Does nothing until SENTRY_DSN is set. */
export async function register() {
  const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) return;
  Sentry.init({ dsn, tracesSampleRate: 0, environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV });
}
export const onRequestError = Sentry.captureRequestError;
