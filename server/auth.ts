import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { db } from "./db";

const COOKIE = "sx_session";
const TTL_MS = 1000 * 60 * 60 * 24 * 14;
const isProd = process.env.NODE_ENV === "production";

let secret = process.env.SESSION_SECRET ?? "";
if (!secret) {
  secret = crypto.randomBytes(32).toString("hex");
  if (isProd) console.warn("SESSION_SECRET is not set: sessions will reset on every restart.");
}

const sign = (v: string) => crypto.createHmac("sha256", secret).update(v).digest("base64url");

export type User = { id: number; name: string; phone: string };

export function issueSession(res: Response, uid: number) {
  const payload = Buffer.from(JSON.stringify({ uid, exp: Date.now() + TTL_MS })).toString("base64url");
  res.cookie(COOKIE, `${payload}.${sign(payload)}`, { httpOnly: true, sameSite: "lax", secure: res.req.secure, maxAge: TTL_MS, path: "/" });
}
export const clearSession = (res: Response) => res.clearCookie(COOKIE, { path: "/" });

function readCookie(req: Request, name: string) {
  const raw = req.headers.cookie ?? "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

export function currentUser(req: Request): User | null {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = sign(payload);
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const { uid, exp } = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (typeof exp !== "number" || exp < Date.now()) return null;
    const row = db.prepare("SELECT id, name, phone FROM users WHERE id = ?").get(uid) as User | undefined;
    return row ?? null;
  } catch { return null; }
}

export function requireUser(req: Request, res: Response, next: NextFunction) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: "Please sign in first." });
  (req as Request & { user: User }).user = user;
  next();
}

export const normalizePhone = (raw: string) => {
  const d = raw.replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : "";
};
export const hashCode = (phone: string, code: string) => crypto.createHmac("sha256", secret).update(`${phone}:${code}`).digest("hex");

// ---- OTP delivery ----
export const otpDevMode = process.env.OTP_DEV_MODE ? process.env.OTP_DEV_MODE === "true" : !isProd;
// A fixed code that signs in any phone number. On by default in local dev (123456);
// in production it only exists if DEMO_OTP is set to a 6-digit value. Never set it for real users.
export const demoCode = /^\d{6}$/.test(process.env.DEMO_OTP ?? "") ? process.env.DEMO_OTP! : otpDevMode ? "123456" : "";
const twilioReady = !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM);

export const canDeliverOtp = () => twilioReady || otpDevMode || !!demoCode;

export async function sendOtp(phone: string, code: string): Promise<{ devCode?: string }> {
  if (twilioReady) {
    const sid = process.env.TWILIO_ACCOUNT_SID!;
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64"),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ To: `+91${phone}`, From: process.env.TWILIO_FROM!, Body: `Your YSRCP code is ${code}. It expires in 5 minutes.` }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error("SMS provider rejected the request");
    return {};
  }
  if (otpDevMode) console.log(`[otp:dev] ${phone} -> ${code}`);
  return {};
}

// ---- tiny in-memory rate limiter ----
const hits = new Map<string, number[]>();
export function rateLimited(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) { hits.set(key, list); return true; }
  list.push(now); hits.set(key, list); return false;
}

// ---- admin session (separate cookie and password from patient sign-in) ----
const ADMIN_COOKIE = "sx_admin";
const adminPassword = process.env.ADMIN_PASSWORD ?? (otpDevMode ? "admin123" : "");
export const adminEnabled = () => !!adminPassword;
export const adminPasswordIsDefault = () => !process.env.ADMIN_PASSWORD && otpDevMode;

export function checkAdminPassword(given: string) {
  if (!adminPassword) return false;
  const a = crypto.createHash("sha256").update(given).digest(), b = crypto.createHash("sha256").update(adminPassword).digest();
  return crypto.timingSafeEqual(a, b);
}
export function issueAdmin(res: Response) {
  const payload = Buffer.from(JSON.stringify({ admin: true, exp: Date.now() + 1000 * 60 * 60 * 8 })).toString("base64url");
  res.cookie(ADMIN_COOKIE, `${payload}.${sign(payload)}`, { httpOnly: true, sameSite: "lax", secure: res.req.secure, maxAge: 1000 * 60 * 60 * 8, path: "/" });
}
export const clearAdmin = (res: Response) => res.clearCookie(ADMIN_COOKIE, { path: "/" });
export function isAdmin(req: Request) {
  const token = readCookie(req, ADMIN_COOKIE);
  if (!token) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return false;
  const a = Buffer.from(sig), b = Buffer.from(sign(payload));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try { return JSON.parse(Buffer.from(payload, "base64url").toString()).exp > Date.now(); } catch { return false; }
}
export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!isAdmin(req)) return res.status(401).json({ error: "Admin sign-in required." });
  next();
}
