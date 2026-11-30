import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib-api";
import { allSpecialties, type Specialty } from "@/data/care";

type Tab = "overview" | "bookings" | "doctors" | "hospitals" | "patients";
type Stats = { users: number; upcoming: number; completed: number; cancelled: number; doctors: number; hospitals: number; bySpecialty: { specialty: string; count: number }[] };
type Booking = { id: string; specialty: string; test: string | null; doctor: string | null; hospital: string; date: string; time: string; status: string; patient: string; phone: string };
type Doc = { id: string; name: string; specialty: Specialty; hospitalId: string; years: number; focus: string; active: boolean };
type Hosp = { id: string; name: string; area: string; hours: string; active: boolean };
type Patient = { id: number; name: string; phone: string; email: string | null; createdAt: string; bookings: number };

const tabs: [Tab, string][] = [["overview", "Overview"], ["bookings", "Bookings"], ["doctors", "Doctors"], ["hospitals", "Hospitals"], ["patients", "Patients"]];
const fmt = (iso: string) => new Date(iso + "T00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default function Admin() {
  const [session, setSession] = useState<null | { admin: boolean; enabled: boolean; defaultPassword: boolean }>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const check = useCallback(() => api<{ admin: boolean; enabled: boolean; defaultPassword: boolean }>("/admin/me").then(setSession).catch(() => setSession({ admin: false, enabled: false, defaultPassword: false })), []);
  useEffect(() => { check(); }, [check]);
  useEffect(() => { document.querySelector(".hub-tabs button.on")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [tab, session?.admin]);

  const login = async () => {
    setError("");
    try { await api("/admin/login", { body: { password } }); setPassword(""); await check(); }
    catch (e) { setError((e as Error).message); }
  };
  const logout = async () => { await api("/admin/logout", { method: "POST", body: {} }).catch(() => {}); await check(); };

  if (!session) return <div className="hub-overlay admin-page" />;

  if (!session.admin) {
    return (
      <div className="hub-overlay admin-page">
        <div className="hub-shell"><div className="hub-body">
          <div className="hub-signin">
            <h2 className="hub-title">Admin sign in</h2>
            <p className="hub-sub">For hospital staff. Patients sign in from the main site.</p>
            {!session.enabled ? <p className="auth-error">Admin access isn't set up on this server. Set ADMIN_PASSWORD and restart.</p> : (
              <>
                <label className="care-field">Password<input type="password" value={password} autoFocus onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && password && login()} /></label>
                <button className="care-primary" disabled={!password} onClick={login}>Sign in</button>
                {session.defaultPassword && <p className="care-note">Local mode: the password is <b>admin123</b> unless ADMIN_PASSWORD is set.</p>}
              </>
            )}
            {error && <p className="auth-error" role="alert">{error}</p>}
            <p className="care-note"><a href="/" className="admin-link">Back to the site</a></p>
          </div>
        </div></div>
      </div>
    );
  }

  return (
    <div className="hub-overlay admin-page">
      <div className="hub-shell">
        <header className="hub-head">
          <div className="hub-tabs" role="tablist">
            {tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{label}</button>)}
          </div>
          <div className="admin-head-actions"><a href="/" className="admin-link">View site</a><button className="hub-link" onClick={logout}>Sign out</button></div>
        </header>
        <div className="hub-body" key={tab}>
          {tab === "overview" && <Overview />}
          {tab === "bookings" && <Bookings />}
          {tab === "doctors" && <Doctors />}
          {tab === "hospitals" && <Hospitals />}
          {tab === "patients" && <Patients />}
        </div>
      </div>
    </div>
  );
}

function Overview() {
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => { api<Stats>("/admin/stats").then(setS).catch(() => {}); }, []);
  if (!s) return <p className="hub-empty">Loading…</p>;
  const max = Math.max(1, ...s.bySpecialty.map((x) => x.count));
  return (
    <>
      <h2 className="hub-title">Overview</h2>
      <p className="hub-sub">A snapshot of activity across all locations.</p>
      <div className="hub-vitals">
        {([["Patients", s.users], ["Upcoming", s.upcoming], ["Completed", s.completed], ["Cancelled", s.cancelled], ["Doctors", s.doctors], ["Hospitals", s.hospitals]] as const).map(([l, v]) => (
          <div key={l}><small>{l}</small><b>{v}</b></div>
        ))}
      </div>
      <h3 className="care-h">Most booked departments</h3>
      {s.bySpecialty.length === 0 ? <p className="hub-empty">No bookings yet.</p> : (
        <div className="admin-bars">
          {s.bySpecialty.map((x) => (
            <div key={x.specialty}><span>{x.specialty}</span><i><u style={{ width: `${(x.count / max) * 100}%` }} /></i><b>{x.count}</b></div>
          ))}
        </div>
      )}
    </>
  );
}

function Bookings() {
  const [status, setStatus] = useState<"all" | "booked" | "completed" | "cancelled">("all");
  const [rows, setRows] = useState<Booking[]>([]);
  const [error, setError] = useState("");
  const load = useCallback(() => api<{ appointments: Booking[] }>(`/admin/appointments?status=${status}`).then((r) => setRows(r.appointments)).catch(() => {}), [status]);
  useEffect(() => { load(); }, [load]);
  const set = async (id: string, next: string) => {
    setError("");
    try { await api(`/admin/appointments/${id}`, { method: "PATCH", body: { status: next } }); await load(); } catch (e) { setError((e as Error).message); }
  };
  return (
    <>
      <h2 className="hub-title">Bookings</h2>
      <div className="hub-chips">{(["all", "booked", "completed", "cancelled"] as const).map((s) => <button key={s} className={status === s ? "on" : ""} onClick={() => setStatus(s)}>{s[0].toUpperCase() + s.slice(1)}</button>)}</div>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {rows.length === 0 ? <p className="hub-empty">No bookings found.</p> : (
        <div className="admin-scroll"><table className="admin-table">
          <thead><tr><th>Ref</th><th>Patient</th><th>Service</th><th>Hospital</th><th>When</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td>{r.id}</td><td>{r.patient}<small>+91 {r.phone}</small></td>
              <td>{r.test ?? r.doctor}<small>{r.specialty}</small></td><td>{r.hospital}</td>
              <td>{fmt(r.date)}<small>{r.time}</small></td><td><span className={`admin-pill ${r.status}`}>{r.status}</span></td>
              <td className="admin-actions">
                {r.status === "booked" && <><button onClick={() => set(r.id, "completed")}>Mark done</button><button onClick={() => set(r.id, "cancelled")}>Cancel</button></>}
                {r.status !== "booked" && <button onClick={() => set(r.id, "booked")}>Reopen</button>}
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}

function Doctors() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [hosps, setHosps] = useState<Hosp[]>([]);
  const blank = { id: "", name: "", specialty: "General Medicine" as Specialty, hospitalId: "", years: "5", focus: "" };
  const [form, setForm] = useState(blank);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const [d, h] = await Promise.all([api<{ doctors: Doc[] }>("/admin/doctors"), api<{ hospitals: Hosp[] }>("/admin/hospitals")]);
    setDocs(d.doctors); setHosps(h.hospitals);
  }, []);
  useEffect(() => { load().catch(() => {}); }, [load]);
  const hn = (id: string) => hosps.find((h) => h.id === id)?.name ?? "";
  const save = async () => {
    setError("");
    const body = { name: form.name, specialty: form.specialty, hospitalId: form.hospitalId || hosps.find((h) => h.active)?.id, years: Number(form.years), focus: form.focus, active: true };
    try { await api(form.id ? `/admin/doctors/${form.id}` : "/admin/doctors", { method: form.id ? "PUT" : "POST", body }); setOpen(false); await load(); }
    catch (e) { setError((e as Error).message); }
  };
  const toggle = async (d: Doc) => {
    await api(`/admin/doctors/${d.id}`, { method: "PUT", body: { name: d.name, specialty: d.specialty, hospitalId: d.hospitalId, years: d.years, focus: d.focus, active: !d.active } }).catch(() => {});
    await load();
  };
  return (
    <>
      <h2 className="hub-title">Doctors</h2>
      <p className="hub-sub">Changes show on the site straight away. Deactivated doctors can't be booked but past bookings stay.</p>
      <button className="hub-link mh-add" onClick={() => { setForm({ ...blank, hospitalId: hosps.find((h) => h.active)?.id ?? "" }); setOpen(true); }}>Add a doctor</button>
      {open && (
        <div className="mh-form">
          <div className="mh-grid2">
            <label className="care-field">Name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Dr. Full Name" /></label>
            <label className="care-field">Department<select value={form.specialty} onChange={(e) => setForm({ ...form, specialty: e.target.value as Specialty })}>{allSpecialties.map((s) => <option key={s}>{s}</option>)}</select></label>
            <label className="care-field">Hospital<select value={form.hospitalId} onChange={(e) => setForm({ ...form, hospitalId: e.target.value })}>{hosps.filter((h) => h.active || h.id === form.hospitalId).map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></label>
            <label className="care-field">Years of experience<input inputMode="numeric" value={form.years} onChange={(e) => setForm({ ...form, years: e.target.value })} /></label>
          </div>
          <label className="care-field">Focus area<input value={form.focus} onChange={(e) => setForm({ ...form, focus: e.target.value })} /></label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="care-primary mh-save" disabled={form.name.trim().length < 3 || form.focus.trim().length < 2} onClick={save}>{form.id ? "Save changes" : "Add doctor"}</button>
        </div>
      )}
      <div className="admin-scroll"><table className="admin-table">
        <thead><tr><th>Name</th><th>Department</th><th>Hospital</th><th>Years</th><th>Status</th><th /></tr></thead>
        <tbody>{docs.map((d) => (
          <tr key={d.id} className={d.active ? "" : "off"}>
            <td>{d.name}<small>{d.focus}</small></td><td>{d.specialty}</td><td>{hn(d.hospitalId)}</td><td>{d.years}</td>
            <td><span className={`admin-pill ${d.active ? "booked" : "cancelled"}`}>{d.active ? "active" : "inactive"}</span></td>
            <td className="admin-actions"><button onClick={() => { setForm({ id: d.id, name: d.name, specialty: d.specialty, hospitalId: d.hospitalId, years: String(d.years), focus: d.focus }); setOpen(true); }}>Edit</button><button onClick={() => toggle(d)}>{d.active ? "Deactivate" : "Activate"}</button></td>
          </tr>
        ))}</tbody>
      </table></div>
    </>
  );
}

function Hospitals() {
  const [rows, setRows] = useState<Hosp[]>([]);
  const blank = { id: "", name: "", area: "", hours: "" };
  const [form, setForm] = useState(blank);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => api<{ hospitals: Hosp[] }>("/admin/hospitals").then((r) => setRows(r.hospitals)), []);
  useEffect(() => { load().catch(() => {}); }, [load]);
  const save = async () => {
    setError("");
    try { await api(form.id ? `/admin/hospitals/${form.id}` : "/admin/hospitals", { method: form.id ? "PUT" : "POST", body: { name: form.name, area: form.area, hours: form.hours, active: true } }); setOpen(false); await load(); }
    catch (e) { setError((e as Error).message); }
  };
  const toggle = async (h: Hosp) => {
    await api(`/admin/hospitals/${h.id}`, { method: "PUT", body: { name: h.name, area: h.area, hours: h.hours, active: !h.active } }).catch(() => {});
    await load();
  };
  return (
    <>
      <h2 className="hub-title">Hospitals</h2>
      <button className="hub-link mh-add" onClick={() => { setForm(blank); setOpen(true); }}>Add a hospital</button>
      {open && (
        <div className="mh-form">
          <label className="care-field">Name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="care-field">Address<input value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} /></label>
          <label className="care-field">Opening hours<input value={form.hours} onChange={(e) => setForm({ ...form, hours: e.target.value })} placeholder="8 AM – 8 PM" /></label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="care-primary mh-save" disabled={form.name.trim().length < 3 || form.area.trim().length < 3 || form.hours.trim().length < 3} onClick={save}>{form.id ? "Save changes" : "Add hospital"}</button>
        </div>
      )}
      <div className="admin-scroll"><table className="admin-table">
        <thead><tr><th>Name</th><th>Address</th><th>Hours</th><th>Status</th><th /></tr></thead>
        <tbody>{rows.map((h) => (
          <tr key={h.id} className={h.active ? "" : "off"}>
            <td>{h.name}</td><td>{h.area}</td><td>{h.hours}</td>
            <td><span className={`admin-pill ${h.active ? "booked" : "cancelled"}`}>{h.active ? "active" : "inactive"}</span></td>
            <td className="admin-actions"><button onClick={() => { setForm({ id: h.id, name: h.name, area: h.area, hours: h.hours }); setOpen(true); }}>Edit</button><button onClick={() => toggle(h)}>{h.active ? "Deactivate" : "Activate"}</button></td>
          </tr>
        ))}</tbody>
      </table></div>
    </>
  );
}

function Patients() {
  const [rows, setRows] = useState<Patient[]>([]);
  useEffect(() => { api<{ users: Patient[] }>("/admin/users").then((r) => setRows(r.users)).catch(() => {}); }, []);
  return (
    <>
      <h2 className="hub-title">Patients</h2>
      {rows.length === 0 ? <p className="hub-empty">Nobody has signed up yet.</p> : (
        <div className="admin-scroll"><table className="admin-table">
          <thead><tr><th>Name</th><th>Mobile</th><th>Email</th><th>Joined</th><th>Bookings</th></tr></thead>
          <tbody>{rows.map((u) => <tr key={u.id}><td>{u.name}</td><td>+91 {u.phone}</td><td>{u.email || "–"}</td><td>{u.createdAt.slice(0, 10)}</td><td>{u.bookings}</td></tr>)}</tbody>
        </table></div>
      )}
    </>
  );
}
