import { db } from "./db";
import { doctors as seedDoctors, hospitals as seedHospitals } from "../client/src/data/care";

export type HospitalRow = { id: string; name: string; area: string; hours: string; active: number };
export type DoctorRow = { id: string; name: string; specialty: string; hospital_id: string; years: number; focus: string; active: number };

// First run: copy the starting hospitals and doctors into the database. After that the database is the source of truth.
if (!(db.prepare("SELECT COUNT(*) AS c FROM hospitals").get() as { c: number }).c) {
  const h = db.prepare("INSERT INTO hospitals (id, name, area, hours) VALUES (?, ?, ?, ?)");
  const d = db.prepare("INSERT INTO doctors (id, name, specialty, hospital_id, years, focus) VALUES (?, ?, ?, ?, ?, ?)");
  db.exec("BEGIN");
  for (const x of seedHospitals) h.run(x.id, x.name, x.area, x.hours);
  for (const x of seedDoctors) d.run(x.id, x.name, x.specialty, x.hospitalId, x.years, x.focus);
  db.exec("COMMIT");
}

export const publicHospital = (h: HospitalRow) => ({ id: h.id, name: h.name, area: h.area, hours: h.hours, active: !!h.active });
export const publicDoctor = (d: DoctorRow) => ({ id: d.id, name: d.name, specialty: d.specialty, hospitalId: d.hospital_id, years: d.years, focus: d.focus, active: !!d.active });

export const getHospital = (id: string) => db.prepare("SELECT * FROM hospitals WHERE id = ?").get(id) as HospitalRow | undefined;
export const getDoctor = (id: string) => db.prepare("SELECT * FROM doctors WHERE id = ?").get(id) as DoctorRow | undefined;
export const listHospitals = (all = false) => (db.prepare(`SELECT * FROM hospitals ${all ? "" : "WHERE active = 1"} ORDER BY name`).all() as HospitalRow[]).map(publicHospital);
export const listDoctors = (all = false) => (db.prepare(`SELECT * FROM doctors ${all ? "" : "WHERE active = 1 AND hospital_id IN (SELECT id FROM hospitals WHERE active = 1)"} ORDER BY specialty, name`).all() as DoctorRow[]).map(publicDoctor);
