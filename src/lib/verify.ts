import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** Stateless email-verification token: userId.expiry.hmac(userId.expiry.email). Changing the email invalidates old links. */
const key = () => process.env.AUTH_SECRET || createHash("sha256").update(`jr-verify:${process.env.DATABASE_URL ?? ""}`).digest("hex");
const mac = (uid: number, exp: number, email: string) => createHmac("sha256", key()).update(`${uid}.${exp}.${email.toLowerCase()}`).digest("base64url");

export const makeVerifyToken = (uid: number, email: string, days = 3) => { const exp = Date.now() + days * 86400_000; return `${uid}.${exp}.${mac(uid, exp, email)}`; };

export function checkVerifyToken(token: string, emailOf: (uid: number) => string | undefined): number | null {
  const [u, e, m] = token.split(".");
  const uid = Number(u), exp = Number(e);
  if (!Number.isInteger(uid) || !Number.isFinite(exp) || !m || exp < Date.now()) return null;
  const email = emailOf(uid);
  if (!email) return null;
  const want = Buffer.from(mac(uid, exp, email)), got = Buffer.from(m);
  return want.length === got.length && timingSafeEqual(want, got) ? uid : null;
}
