import express from "express";
import crypto from "node:crypto";
import { z } from "zod";
import { db } from "./db";
import {
  canDeliverOtp, clearSession, currentUser, demoCode, hashCode, issueSession, normalizePhone,
  rateLimited, requireUser, sendOtp, type User,
} from "./auth";
import { aiInsights } from "./insights";
import { getDoctor, getHospital, listDoctors, listHospitals } from "./catalog";
import { adminRouter } from "./admin";
import { allSpecialties, isSlotTaken, regionCare, slotTimes, type Specialty } from "../client/src/data/care";

const testNames = new Set(Object.values(regionCare).flatMap((r) => r.tests.map((t) => t.name)));
const DAY = 86400000;
const isoDate = (t: number) => new Date(t).toISOString().slice(0, 10);
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const nameSchema = z.string().trim().min(2).max(60);
const phoneSchema = z.string().transform(normalizePhone).refine((p) => p.length === 10, "Enter a valid 10-digit mobile number");
const specialtySchema = z.enum(allSpecialties as [Specialty, ...Specialty[]]);

type Row = {
  id: string; specialty: string; test: string | null; doctor: string | null; resource: string; hospital_id: string;
  hospital: string; area: string; date: string; time: string; status: string;
};
export const toAppointment = (r: Row, patient: string) => ({
  id: r.id, specialty: r.specialty, test: r.test ?? undefined, doctor: r.doctor ?? undefined,
  doctorId: r.resource.startsWith("test:") ? undefined : r.resource, hospitalId: r.hospital_id,
  hospital: r.hospital, area: r.area, date: r.date, time: r.time, status: r.status, patient,
});

type ProfileRow = User & { email: string | null; dob: string | null; gender: string | null; blood_group: string | null; height_cm: number | null; weight_kg: number | null };
const publicUser = (u: ProfileRow) => ({
  name: u.name, phone: u.phone, email: u.email ?? "", dob: u.dob ?? "", gender: u.gender ?? "",
  bloodGroup: u.blood_group ?? "", heightCm: u.height_cm ?? null, weightKg: u.weight_kg ?? null,
});
const loadProfile = (id: number) => db.prepare("SELECT id, name, phone, email, dob, gender, blood_group, height_cm, weight_kg FROM users WHERE id = ?").get(id) as ProfileRow;

// Checks a date/time against the open slots of one doctor (or test) at one hospital.
function slotProblem(hospitalId: string, resource: string, date: string, time: string, key: string): string | null {
  if (!slotTimes.includes(time)) return "Unknown time slot.";
  const now = Date.now();
  if (date < isoDate(now - DAY) || date > isoDate(now + 15 * DAY)) return "Pick a date within the next two weeks.";
  if (isSlotTaken(`${hospitalId}|${key}`, date, time)) return "That slot isn't available. Please pick another time.";
  return null;
}

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "10kb" }));

  const api = express.Router();
  const me = (req: express.Request) => (req as express.Request & { user: User }).user;

  api.get("/health", (_req, res) => res.json({ ok: true }));
  api.get("/catalog", (_req, res) => res.json({ hospitals: listHospitals(), doctors: listDoctors() }));

  // ---------- auth ----------
  api.post("/auth/request-otp", async (req, res) => {
    const parsed = z.object({ phone: phoneSchema }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Enter a valid 10-digit mobile number." });
    const { phone } = parsed.data;
    if (!canDeliverOtp()) return res.status(503).json({ error: "SMS sign-in isn't configured on this server yet." });
    if (rateLimited(`otp:${phone}`, 5, 10 * 60 * 1000) || rateLimited(`otp-ip:${req.ip}`, 20, 10 * 60 * 1000))
      return res.status(429).json({ error: "Too many codes requested. Try again in a few minutes." });
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    try {
      const delivery = await sendOtp(phone, code);
      db.prepare("INSERT INTO otps (phone, code_hash, expires_at, attempts) VALUES (?, ?, ?, 0) ON CONFLICT(phone) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0")
        .run(phone, hashCode(phone, code), Date.now() + 5 * 60 * 1000);
      res.json({ sent: true, ...delivery, ...(demoCode ? { devCode: demoCode } : {}) });
    } catch (e) {
      console.error("OTP delivery failed:", (e as Error).message);
      res.status(502).json({ error: "Couldn't send the code. Please try again." });
    }
  });

  api.post("/auth/verify", (req, res) => {
    const parsed = z.object({ phone: phoneSchema, code: z.string().regex(/^\d{6}$/), name: nameSchema.optional() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Enter the 6-digit code." });
    const { phone, code, name } = parsed.data;
    const isDemo = !!demoCode && code === demoCode;
    if (!isDemo) {
      const otp = db.prepare("SELECT code_hash, expires_at, attempts FROM otps WHERE phone = ?").get(phone) as { code_hash: string; expires_at: number; attempts: number } | undefined;
      if (!otp || otp.expires_at < Date.now()) return res.status(400).json({ error: "That code has expired. Request a new one." });
      if (otp.attempts >= 5) return res.status(429).json({ error: "Too many wrong attempts. Request a new code." });
      const a = Buffer.from(otp.code_hash), b = Buffer.from(hashCode(phone, code));
      if (!crypto.timingSafeEqual(a, b)) {
        db.prepare("UPDATE otps SET attempts = attempts + 1 WHERE phone = ?").run(phone);
        return res.status(400).json({ error: "Incorrect code." });
      }
      db.prepare("DELETE FROM otps WHERE phone = ?").run(phone);
    }
    let user = db.prepare("SELECT id FROM users WHERE phone = ?").get(phone) as { id: number } | undefined;
    if (!user) {
      if (!name) return res.status(400).json({ error: "Please enter your name." });
      const info = db.prepare("INSERT INTO users (phone, name) VALUES (?, ?)").run(phone, name);
      user = { id: Number(info.lastInsertRowid) };
    }
    issueSession(res, user.id);
    res.json({ user: publicUser(loadProfile(user.id)) });
  });

  api.get("/me", (req, res) => {
    const u = currentUser(req);
    res.json({ user: u ? publicUser(loadProfile(u.id)) : null });
  });
  api.post("/auth/logout", (_req, res) => { clearSession(res); res.json({ ok: true }); });

  const profileSchema = z.object({
    name: nameSchema.optional(),
    email: z.union([z.literal(""), z.string().trim().email().max(120)]).optional(),
    dob: z.union([z.literal(""), dateStr]).optional(),
    gender: z.enum(["", "Female", "Male", "Other"]).optional(),
    bloodGroup: z.enum(["", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]).optional(),
    heightCm: z.number().min(30).max(260).nullable().optional(),
    weightKg: z.number().min(2).max(400).nullable().optional(),
  });
  api.patch("/me", requireUser, (req, res) => {
    const p = profileSchema.safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: "Please check the details you entered." });
    const u = me(req), v = p.data;
    if (v.dob && v.dob > isoDate(Date.now())) return res.status(400).json({ error: "Date of birth can't be in the future." });
    db.prepare(`UPDATE users SET name = COALESCE(?, name), email = COALESCE(?, email), dob = COALESCE(?, dob), gender = COALESCE(?, gender),
      blood_group = COALESCE(?, blood_group), height_cm = CASE WHEN ? = 1 THEN ? ELSE height_cm END, weight_kg = CASE WHEN ? = 1 THEN ? ELSE weight_kg END WHERE id = ?`)
      .run(v.name ?? null, v.email ?? null, v.dob ?? null, v.gender ?? null, v.bloodGroup ?? null,
        v.heightCm !== undefined ? 1 : 0, v.heightCm ?? null, v.weightKg !== undefined ? 1 : 0, v.weightKg ?? null, u.id);
    res.json({ user: publicUser(loadProfile(u.id)) });
  });

  // ---------- slots & appointments ----------
  api.get("/slots", (req, res) => {
    const q = z.object({ hospitalId: z.string(), resource: z.string().max(80), date: dateStr }).safeParse(req.query);
    if (!q.success) return res.status(400).json({ error: "Bad request." });
    const rows = db.prepare("SELECT time FROM appointments WHERE hospital_id = ? AND resource = ? AND date = ? AND status = 'booked'")
      .all(q.data.hospitalId, q.data.resource, q.data.date) as { time: string }[];
    res.json({ taken: rows.map((r) => r.time) });
  });

  api.get("/appointments", requireUser, (req, res) => {
    const u = me(req);
    const rows = db.prepare("SELECT * FROM appointments WHERE user_id = ? AND status IN ('booked','completed') ORDER BY date, time").all(u.id) as Row[];
    res.json({ appointments: rows.map((r) => toAppointment(r, u.name)) });
  });

  const bookSchema = z.object({
    specialty: specialtySchema, hospitalId: z.string(), doctorId: z.string().optional(),
    test: z.string().optional(), date: dateStr, time: z.string(),
  });

  api.post("/appointments", requireUser, (req, res) => {
    const u = me(req);
    const p = bookSchema.safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: "Some booking details are missing or invalid." });
    const b = p.data;
    const hospital = getHospital(b.hospitalId);
    if (!hospital || !hospital.active) return res.status(400).json({ error: "Unknown hospital." });

    let resource: string, doctorName: string | null = null, test: string | null = null, key: string;
    if (b.doctorId) {
      const d = getDoctor(b.doctorId);
      if (!d || !d.active || d.hospital_id !== b.hospitalId || d.specialty !== b.specialty) return res.status(400).json({ error: "That doctor isn't available at this hospital." });
      resource = d.id; doctorName = d.name; key = d.id;
    } else if (b.test && b.specialty === "Diagnostics & Lab Tests" && testNames.has(b.test)) {
      resource = `test:${b.test}`; test = b.test; key = b.test;
    } else return res.status(400).json({ error: "Choose a doctor or a test." });

    const problem = slotProblem(hospital.id, resource, b.date, b.time, key);
    if (problem) return res.status(problem.includes("available") ? 409 : 400).json({ error: problem });

    const id = "A" + crypto.randomBytes(3).toString("hex").toUpperCase();
    try {
      db.prepare("INSERT INTO appointments (id, user_id, specialty, test, doctor, resource, hospital_id, hospital, area, date, time) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
        .run(id, u.id, b.specialty, test, doctorName, resource, hospital.id, hospital.name, hospital.area, b.date, b.time);
    } catch {
      return res.status(409).json({ error: "That slot was just taken. Please pick another time." });
    }
    const row = db.prepare("SELECT * FROM appointments WHERE id = ?").get(id) as Row;
    res.status(201).json({ appointment: toAppointment(row, u.name) });
  });

  api.patch("/appointments/:id", requireUser, (req, res) => {
    const u = me(req);
    const p = z.object({ date: dateStr, time: z.string() }).safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: "Pick a new date and time." });
    const row = db.prepare("SELECT * FROM appointments WHERE id = ? AND user_id = ? AND status = 'booked'").get(req.params.id, u.id) as Row | undefined;
    if (!row) return res.status(404).json({ error: "Appointment not found." });
    const key = row.resource.startsWith("test:") ? row.resource.slice(5) : row.resource;
    const problem = slotProblem(row.hospital_id, row.resource, p.data.date, p.data.time, key);
    if (problem) return res.status(problem.includes("available") ? 409 : 400).json({ error: problem });
    try {
      db.prepare("UPDATE appointments SET date = ?, time = ? WHERE id = ?").run(p.data.date, p.data.time, row.id);
    } catch {
      return res.status(409).json({ error: "That slot was just taken. Please pick another time." });
    }
    res.json({ appointment: toAppointment({ ...row, date: p.data.date, time: p.data.time }, u.name) });
  });

  api.delete("/appointments/:id", requireUser, (req, res) => {
    const info = db.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ? AND user_id = ? AND status = 'booked'").run(req.params.id, me(req).id);
    if (!info.changes) return res.status(404).json({ error: "Appointment not found." });
    res.json({ ok: true });
  });

  // ---------- personal health records ----------
  const vitalRow = (v: any) => ({ id: v.id, date: v.date, systolic: v.systolic, diastolic: v.diastolic, heartRate: v.heart_rate, spo2: v.spo2, weightKg: v.weight_kg });
  api.get("/records", requireUser, (req, res) => {
    const id = me(req).id;
    res.json({
      vitals: (db.prepare("SELECT * FROM vitals WHERE user_id = ? ORDER BY date DESC, id DESC LIMIT 30").all(id) as any[]).map(vitalRow),
      reports: db.prepare("SELECT id, title, notes, date FROM records WHERE user_id = ? AND kind = 'report' ORDER BY date DESC, id DESC").all(id),
      prescriptions: db.prepare("SELECT id, title, notes, date FROM records WHERE user_id = ? AND kind = 'prescription' ORDER BY date DESC, id DESC").all(id),
    });
  });

  const vitalSchema = z.object({
    date: dateStr.optional(),
    systolic: z.number().int().min(50).max(260).nullable().optional(),
    diastolic: z.number().int().min(30).max(160).nullable().optional(),
    heartRate: z.number().int().min(20).max(250).nullable().optional(),
    spo2: z.number().int().min(50).max(100).nullable().optional(),
    weightKg: z.number().min(2).max(400).nullable().optional(),
  }).refine((v) => [v.systolic, v.diastolic, v.heartRate, v.spo2, v.weightKg].some((x) => x != null), "Enter at least one reading.")
    .refine((v) => (v.systolic == null) === (v.diastolic == null), "Enter both blood pressure numbers.");
  api.post("/vitals", requireUser, (req, res) => {
    const p = vitalSchema.safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message ?? "Check the readings you entered." });
    const v = p.data;
    const date = v.date ?? isoDate(Date.now());
    if (date > isoDate(Date.now() + DAY)) return res.status(400).json({ error: "Date can't be in the future." });
    const info = db.prepare("INSERT INTO vitals (user_id, date, systolic, diastolic, heart_rate, spo2, weight_kg) VALUES (?,?,?,?,?,?,?)")
      .run(me(req).id, date, v.systolic ?? null, v.diastolic ?? null, v.heartRate ?? null, v.spo2 ?? null, v.weightKg ?? null);
    res.status(201).json({ vital: vitalRow(db.prepare("SELECT * FROM vitals WHERE id = ?").get(info.lastInsertRowid)) });
  });
  api.delete("/vitals/:id", requireUser, (req, res) => {
    const info = db.prepare("DELETE FROM vitals WHERE id = ? AND user_id = ?").run(Number(req.params.id), me(req).id);
    if (!info.changes) return res.status(404).json({ error: "Reading not found." });
    res.json({ ok: true });
  });

  const recordSchema = z.object({ kind: z.enum(["report", "prescription"]), title: z.string().trim().min(2).max(80), notes: z.string().trim().max(400).optional(), date: dateStr.optional() });
  api.post("/records", requireUser, (req, res) => {
    const p = recordSchema.safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: "Enter a title (2 to 80 characters)." });
    const v = p.data, date = v.date ?? isoDate(Date.now());
    const info = db.prepare("INSERT INTO records (user_id, kind, title, notes, date) VALUES (?,?,?,?,?)").run(me(req).id, v.kind, v.title, v.notes ?? "", date);
    res.status(201).json({ record: { id: Number(info.lastInsertRowid), title: v.title, notes: v.notes ?? "", date } });
  });
  api.delete("/records/:id", requireUser, (req, res) => {
    const info = db.prepare("DELETE FROM records WHERE id = ? AND user_id = ?").run(Number(req.params.id), me(req).id);
    if (!info.changes) return res.status(404).json({ error: "Record not found." });
    res.json({ ok: true });
  });

  // ---------- AI suggestions ----------
  api.post("/insights", requireUser, async (req, res) => {
    const u = me(req);
    if (rateLimited(`ai:${u.id}`, 10, 60 * 60 * 1000)) return res.status(429).json({ error: "Too many requests. Try again later." });
    const rows = db.prepare("SELECT DISTINCT specialty FROM appointments WHERE user_id = ? AND status = 'booked'").all(u.id) as { specialty: string }[];
    res.json(await aiInsights(rows.map((r) => r.specialty)));
  });

  api.use("/admin", adminRouter());
  api.use((_req, res) => res.status(404).json({ error: "Not found." }));
  app.use("/api", api);
  return app;
}
