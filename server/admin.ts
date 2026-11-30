import express from "express";
import crypto from "node:crypto";
import { z } from "zod";
import { db } from "./db";
import { adminEnabled, adminPasswordIsDefault, checkAdminPassword, clearAdmin, isAdmin, issueAdmin, rateLimited, requireAdmin } from "./auth";
import { getDoctor, getHospital, listDoctors, listHospitals } from "./catalog";
import { allSpecialties, type Specialty } from "../client/src/data/care";

const specialtySchema = z.enum(allSpecialties as [Specialty, ...Specialty[]]);

export function adminRouter() {
  const r = express.Router();

  r.get("/me", (req, res) => res.json({ admin: isAdmin(req), enabled: adminEnabled(), defaultPassword: adminPasswordIsDefault() }));

  r.post("/login", (req, res) => {
    if (!adminEnabled()) return res.status(503).json({ error: "Admin access isn't set up. Set ADMIN_PASSWORD on the server." });
    if (rateLimited(`admin:${req.ip}`, 8, 10 * 60 * 1000)) return res.status(429).json({ error: "Too many attempts. Try again in a few minutes." });
    const p = z.object({ password: z.string().min(1).max(200) }).safeParse(req.body);
    if (!p.success || !checkAdminPassword(p.data.password)) return res.status(401).json({ error: "Incorrect password." });
    issueAdmin(res);
    res.json({ admin: true });
  });
  r.post("/logout", (_req, res) => { clearAdmin(res); res.json({ ok: true }); });

  r.use(requireAdmin);

  r.get("/stats", (_req, res) => {
    const count = (sql: string) => (db.prepare(sql).get() as { c: number }).c;
    const today = new Date().toISOString().slice(0, 10);
    res.json({
      users: count("SELECT COUNT(*) c FROM users"),
      upcoming: count(`SELECT COUNT(*) c FROM appointments WHERE status = 'booked' AND date >= '${today}'`),
      completed: count("SELECT COUNT(*) c FROM appointments WHERE status = 'completed'"),
      cancelled: count("SELECT COUNT(*) c FROM appointments WHERE status = 'cancelled'"),
      doctors: count("SELECT COUNT(*) c FROM doctors WHERE active = 1"),
      hospitals: count("SELECT COUNT(*) c FROM hospitals WHERE active = 1"),
      bySpecialty: db.prepare("SELECT specialty, COUNT(*) AS count FROM appointments WHERE status != 'cancelled' GROUP BY specialty ORDER BY count DESC LIMIT 6").all(),
    });
  });

  r.get("/appointments", (req, res) => {
    const status = z.enum(["all", "booked", "completed", "cancelled"]).catch("all").parse(req.query.status);
    const rows = db.prepare(`SELECT a.id, a.specialty, a.test, a.doctor, a.hospital, a.date, a.time, a.status, u.name AS patient, u.phone
      FROM appointments a JOIN users u ON u.id = a.user_id ${status === "all" ? "" : "WHERE a.status = ?"} ORDER BY a.date DESC, a.time DESC LIMIT 300`).all(...(status === "all" ? [] : [status]));
    res.json({ appointments: rows });
  });
  r.patch("/appointments/:id", (req, res) => {
    const p = z.object({ status: z.enum(["booked", "completed", "cancelled"]) }).safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: "Unknown status." });
    try {
      const info = db.prepare("UPDATE appointments SET status = ? WHERE id = ?").run(p.data.status, req.params.id);
      if (!info.changes) return res.status(404).json({ error: "Appointment not found." });
    } catch {
      return res.status(409).json({ error: "That slot has since been booked by someone else." });
    }
    res.json({ ok: true });
  });

  r.get("/users", (_req, res) => {
    res.json({ users: db.prepare(`SELECT u.id, u.name, u.phone, u.email, u.created_at AS createdAt,
      (SELECT COUNT(*) FROM appointments a WHERE a.user_id = u.id AND a.status != 'cancelled') AS bookings FROM users u ORDER BY u.id DESC LIMIT 300`).all() });
  });

  // ----- hospitals -----
  r.get("/hospitals", (_req, res) => res.json({ hospitals: listHospitals(true) }));
  const hospitalSchema = z.object({ name: z.string().trim().min(3).max(80), area: z.string().trim().min(3).max(120), hours: z.string().trim().min(3).max(60), active: z.boolean().optional() });
  r.post("/hospitals", (req, res) => {
    const p = hospitalSchema.safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: "Enter a name, address and opening hours." });
    const id = "h" + crypto.randomBytes(3).toString("hex");
    db.prepare("INSERT INTO hospitals (id, name, area, hours, active) VALUES (?,?,?,?,?)").run(id, p.data.name, p.data.area, p.data.hours, p.data.active === false ? 0 : 1);
    res.status(201).json({ hospital: listHospitals(true).find((h) => h.id === id) });
  });
  r.put("/hospitals/:id", (req, res) => {
    const p = hospitalSchema.safeParse(req.body);
    if (!p.success || !getHospital(req.params.id)) return res.status(400).json({ error: "Check the hospital details." });
    db.prepare("UPDATE hospitals SET name = ?, area = ?, hours = ?, active = ? WHERE id = ?").run(p.data.name, p.data.area, p.data.hours, p.data.active === false ? 0 : 1, req.params.id);
    res.json({ hospital: listHospitals(true).find((h) => h.id === req.params.id) });
  });
  r.delete("/hospitals/:id", (req, res) => {
    if (!getHospital(req.params.id)) return res.status(404).json({ error: "Hospital not found." });
    db.prepare("UPDATE hospitals SET active = 0 WHERE id = ?").run(req.params.id); // kept so past bookings still make sense
    res.json({ ok: true });
  });

  // ----- doctors -----
  r.get("/doctors", (_req, res) => res.json({ doctors: listDoctors(true) }));
  const doctorSchema = z.object({
    name: z.string().trim().min(3).max(60), specialty: specialtySchema, hospitalId: z.string(),
    years: z.number().int().min(0).max(60), focus: z.string().trim().min(2).max(80), active: z.boolean().optional(),
  });
  r.post("/doctors", (req, res) => {
    const p = doctorSchema.safeParse(req.body);
    if (!p.success || !getHospital(p.data.hospitalId)) return res.status(400).json({ error: "Check the doctor details and hospital." });
    const id = "d" + crypto.randomBytes(3).toString("hex");
    db.prepare("INSERT INTO doctors (id, name, specialty, hospital_id, years, focus, active) VALUES (?,?,?,?,?,?,?)")
      .run(id, p.data.name, p.data.specialty, p.data.hospitalId, p.data.years, p.data.focus, p.data.active === false ? 0 : 1);
    res.status(201).json({ doctor: listDoctors(true).find((d) => d.id === id) });
  });
  r.put("/doctors/:id", (req, res) => {
    const p = doctorSchema.safeParse(req.body);
    if (!p.success || !getDoctor(req.params.id) || !getHospital(p.data.hospitalId)) return res.status(400).json({ error: "Check the doctor details and hospital." });
    db.prepare("UPDATE doctors SET name = ?, specialty = ?, hospital_id = ?, years = ?, focus = ?, active = ? WHERE id = ?")
      .run(p.data.name, p.data.specialty, p.data.hospitalId, p.data.years, p.data.focus, p.data.active === false ? 0 : 1, req.params.id);
    res.json({ doctor: listDoctors(true).find((d) => d.id === req.params.id) });
  });
  r.delete("/doctors/:id", (req, res) => {
    if (!getDoctor(req.params.id)) return res.status(404).json({ error: "Doctor not found." });
    db.prepare("UPDATE doctors SET active = 0 WHERE id = ?").run(req.params.id);
    res.json({ ok: true });
  });

  return r;
}
