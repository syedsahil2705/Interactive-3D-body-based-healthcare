import { useEffect, useState } from "react";
import { Activity, CalendarCheck, FileText, HeartPulse, Pill, Sparkles, UserRound } from "lucide-react";
import { api, type User } from "@/lib-api";
import type { Appointment, Specialty } from "@/data/care";
import type { BookStart } from "@/components/Hub";

type Vital = { id: number; date: string; systolic: number | null; diastolic: number | null; heartRate: number | null; spo2: number | null; weightKg: number | null };
type Rec = { id: number; title: string; notes: string; date: string };
type Suggestion = { title: string; text: string; action?: { label: string; specialty: Specialty } };

const today = () => new Date().toISOString().slice(0, 10);
const fmt = (iso: string, long = false) => new Date(iso + "T00:00").toLocaleDateString("en-IN", long ? { weekday: "short", day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
const num = (v: string) => (v.trim() === "" ? null : Number(v));

type Props = {
  user: User; appointments: Appointment[];
  onUserChange: (u: User) => void; onSignOut: () => void;
  onCancel: (id: string) => void; onReschedule: (a: Appointment) => void; onBookStart: (s: BookStart) => void;
};

export default function MyHealth({ user, appointments, onUserChange, onSignOut, onCancel, onReschedule, onBookStart }: Props) {
  const [vitals, setVitals] = useState<Vital[]>([]);
  const [reports, setReports] = useState<Rec[]>([]);
  const [prescriptions, setPrescriptions] = useState<Rec[]>([]);
  const [suggestions, setSuggestions] = useState<{ source: "ai" | "rules"; items: Suggestion[] } | null>(null);
  const [suggestError, setSuggestError] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<null | "profile" | "vital" | "report" | "prescription">(null);

  const loadRecords = () => api<{ vitals: Vital[]; reports: Rec[]; prescriptions: Rec[] }>("/records")
    .then((r) => { setVitals(r.vitals); setReports(r.reports); setPrescriptions(r.prescriptions); }).catch(() => {});
  useEffect(() => { loadRecords(); }, [user.phone]);

  const bookingKey = appointments.map((a) => a.id + a.date + a.time).join(",");
  useEffect(() => {
    let live = true;
    setSuggestError(false);
    api<{ source: "ai" | "rules"; items: Suggestion[] }>("/insights", { method: "POST", body: {} })
      .then((r) => live && setSuggestions(r)).catch(() => live && setSuggestError(true));
    return () => { live = false; };
  }, [user.phone, bookingKey]);

  const run = async (fn: () => Promise<void>) => { setError(""); try { await fn(); } catch (e) { setError((e as Error).message); } };

  // ----- profile form -----
  const [pf, setPf] = useState({ name: user.name, email: user.email, dob: user.dob, gender: user.gender, bloodGroup: user.bloodGroup, heightCm: user.heightCm?.toString() ?? "", weightKg: user.weightKg?.toString() ?? "" });
  const saveProfile = () => run(async () => {
    const r = await api<{ user: User }>("/me", { method: "PATCH", body: { name: pf.name, email: pf.email, dob: pf.dob, gender: pf.gender, bloodGroup: pf.bloodGroup, heightCm: num(pf.heightCm), weightKg: num(pf.weightKg) } });
    onUserChange(r.user); setOpen(null);
  });
  const bmi = user.heightCm && user.weightKg ? user.weightKg / Math.pow(user.heightCm / 100, 2) : null;

  // ----- vitals form -----
  const [vf, setVf] = useState({ date: today(), systolic: "", diastolic: "", heartRate: "", spo2: "", weightKg: "" });
  const addVital = () => run(async () => {
    await api("/vitals", { body: { date: vf.date, systolic: num(vf.systolic), diastolic: num(vf.diastolic), heartRate: num(vf.heartRate), spo2: num(vf.spo2), weightKg: num(vf.weightKg) } });
    setVf({ date: today(), systolic: "", diastolic: "", heartRate: "", spo2: "", weightKg: "" }); setOpen(null); await loadRecords();
  });
  const latest = <K extends keyof Vital>(k: K) => vitals.find((v) => v[k] != null);
  const bp = vitals.find((v) => v.systolic != null);

  // ----- report / prescription forms -----
  const [rf, setRf] = useState({ title: "", notes: "", date: today() });
  const addRecord = (kind: "report" | "prescription") => run(async () => {
    await api("/records", { body: { kind, title: rf.title, notes: rf.notes, date: rf.date } });
    setRf({ title: "", notes: "", date: today() }); setOpen(null); await loadRecords();
  });
  const removeRecord = (id: number) => run(async () => { await api(`/records/${id}`, { method: "DELETE" }); await loadRecords(); });
  const removeVital = (id: number) => run(async () => { await api(`/vitals/${id}`, { method: "DELETE" }); await loadRecords(); });

  const upcoming = appointments.filter((a) => a.status === "booked");
  const past = appointments.filter((a) => a.status === "completed");

  const recordList = (list: Rec[], empty: string) => list.length === 0 ? <p className="hub-empty">{empty}</p> : (
    <div className="hub-grid">
      {list.map((r) => (
        <div className="hub-card hub-static" key={r.id}>
          <b>{r.title}</b>{r.notes && <small>{r.notes}</small>}<small>{fmt(r.date)}</small>
          <button className="hub-link" onClick={() => removeRecord(r.id)}>Remove</button>
        </div>
      ))}
    </div>
  );

  const recordForm = (kind: "report" | "prescription", label: string) => open === kind && (
    <div className="mh-form">
      <div className="mh-grid2">
        <label className="care-field">{label} name<input value={rf.title} onChange={(e) => setRf({ ...rf, title: e.target.value })} /></label>
        <label className="care-field">Date<input type="date" max={today()} value={rf.date} onChange={(e) => setRf({ ...rf, date: e.target.value })} /></label>
      </div>
      <label className="care-field">Notes (optional)<input value={rf.notes} onChange={(e) => setRf({ ...rf, notes: e.target.value })} /></label>
      <button className="care-primary mh-save" disabled={rf.title.trim().length < 2} onClick={() => addRecord(kind)}>Save</button>
    </div>
  );

  return (
    <>
      <h2 className="hub-title">Hello, {user.name.split(" ")[0]}</h2>
      <p className="hub-sub">Your appointments and health records are saved to your account.<button className="hub-link hub-signout" onClick={onSignOut}>Sign out</button></p>
      {error && <p className="auth-error" role="alert">{error}</p>}

      <h3 className="care-h"><CalendarCheck size={11} /> Appointments</h3>
      {upcoming.length === 0 ? <p className="hub-empty">No upcoming appointments. Book one from the body selector or Departments.</p> : (
        <div className="hub-grid">
          {upcoming.map((a) => (
            <div className="hub-card hub-static" key={a.id}>
              <b>{a.test ?? a.doctor}</b>
              <small>{a.specialty} · {a.hospital}</small>
              <small>{fmt(a.date, true)} · {a.time}</small>
              <span>Ref {a.id}</span>
              <div className="mh-actions">
                <button className="hub-link" onClick={() => onReschedule(a)}>Reschedule</button>
                <button className="hub-link" onClick={() => onCancel(a.id)}>Cancel</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {past.length > 0 && (
        <>
          <h3 className="care-h">Past visits</h3>
          <div className="hub-grid">
            {past.map((a) => <div className="hub-card hub-static" key={a.id}><b>{a.test ?? a.doctor}</b><small>{a.specialty} · {a.hospital}</small><small>{fmt(a.date)}</small></div>)}
          </div>
        </>
      )}

      <h3 className="care-h"><UserRound size={11} /> Profile</h3>
      <div className="hub-card hub-static mh-profile">
        <b>{user.name}</b>
        <small>+91 {user.phone}{user.email ? ` · ${user.email}` : ""}</small>
        <small>{[user.gender, user.bloodGroup && `Blood group ${user.bloodGroup}`, user.dob && `Born ${fmt(user.dob)}`, user.heightCm && `${user.heightCm} cm`, user.weightKg && `${user.weightKg} kg`, bmi && `BMI ${bmi.toFixed(1)}`].filter(Boolean).join(" · ") || "Add your details so they're ready for visits."}</small>
        <button className="hub-link" onClick={() => setOpen(open === "profile" ? null : "profile")}>{open === "profile" ? "Close" : "Edit profile"}</button>
      </div>
      {open === "profile" && (
        <div className="mh-form">
          <div className="mh-grid2">
            <label className="care-field">Full name<input value={pf.name} onChange={(e) => setPf({ ...pf, name: e.target.value })} /></label>
            <label className="care-field">Email<input type="email" value={pf.email} onChange={(e) => setPf({ ...pf, email: e.target.value })} /></label>
            <label className="care-field">Date of birth<input type="date" max={today()} value={pf.dob} onChange={(e) => setPf({ ...pf, dob: e.target.value })} /></label>
            <label className="care-field">Gender
              <select value={pf.gender} onChange={(e) => setPf({ ...pf, gender: e.target.value })}>{["", "Female", "Male", "Other"].map((g) => <option key={g} value={g}>{g || "Select"}</option>)}</select>
            </label>
            <label className="care-field">Blood group
              <select value={pf.bloodGroup} onChange={(e) => setPf({ ...pf, bloodGroup: e.target.value })}>{["", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((g) => <option key={g} value={g}>{g || "Select"}</option>)}</select>
            </label>
            <label className="care-field">Height (cm)<input inputMode="decimal" value={pf.heightCm} onChange={(e) => setPf({ ...pf, heightCm: e.target.value })} /></label>
            <label className="care-field">Weight (kg)<input inputMode="decimal" value={pf.weightKg} onChange={(e) => setPf({ ...pf, weightKg: e.target.value })} /></label>
          </div>
          <button className="care-primary mh-save" disabled={pf.name.trim().length < 2} onClick={saveProfile}>Save profile</button>
        </div>
      )}

      <h3 className="care-h"><Activity size={11} /> Vitals</h3>
      {vitals.length === 0 ? <p className="hub-empty">No readings yet. Log your first one below.</p> : (
        <div className="hub-vitals">
          <div><small>Blood pressure</small><b>{bp ? `${bp.systolic} / ${bp.diastolic}` : "–"}</b><i>mmHg</i></div>
          <div><small>Heart rate</small><b>{latest("heartRate")?.heartRate ?? "–"}</b><i>bpm</i></div>
          <div><small>Oxygen</small><b>{latest("spo2")?.spo2 ?? "–"}</b><i>%</i></div>
          <div><small>Weight</small><b>{latest("weightKg")?.weightKg ?? "–"}</b><i>kg</i></div>
        </div>
      )}
      <button className="hub-link mh-add" onClick={() => setOpen(open === "vital" ? null : "vital")}>{open === "vital" ? "Close" : "Log a reading"}</button>
      {open === "vital" && (
        <div className="mh-form">
          <div className="mh-grid2">
            <label className="care-field">Date<input type="date" max={today()} value={vf.date} onChange={(e) => setVf({ ...vf, date: e.target.value })} /></label>
            <label className="care-field">Systolic (top)<input inputMode="numeric" value={vf.systolic} onChange={(e) => setVf({ ...vf, systolic: e.target.value })} /></label>
            <label className="care-field">Diastolic (bottom)<input inputMode="numeric" value={vf.diastolic} onChange={(e) => setVf({ ...vf, diastolic: e.target.value })} /></label>
            <label className="care-field">Heart rate (bpm)<input inputMode="numeric" value={vf.heartRate} onChange={(e) => setVf({ ...vf, heartRate: e.target.value })} /></label>
            <label className="care-field">Oxygen (%)<input inputMode="numeric" value={vf.spo2} onChange={(e) => setVf({ ...vf, spo2: e.target.value })} /></label>
            <label className="care-field">Weight (kg)<input inputMode="decimal" value={vf.weightKg} onChange={(e) => setVf({ ...vf, weightKg: e.target.value })} /></label>
          </div>
          <button className="care-primary mh-save" onClick={addVital}>Save reading</button>
        </div>
      )}
      {vitals.length > 0 && (
        <div className="mh-history">
          {vitals.slice(0, 6).map((v) => (
            <div key={v.id}>
              <span>{fmt(v.date)}</span>
              <span>{[v.systolic != null && `${v.systolic}/${v.diastolic} mmHg`, v.heartRate != null && `${v.heartRate} bpm`, v.spo2 != null && `${v.spo2}%`, v.weightKg != null && `${v.weightKg} kg`].filter(Boolean).join(" · ")}</span>
              <button onClick={() => removeVital(v.id)} aria-label="Remove reading">Remove</button>
            </div>
          ))}
        </div>
      )}

      <h3 className="care-h"><FileText size={11} /> Reports</h3>
      {recordList(reports, "No reports added yet.")}
      <button className="hub-link mh-add" onClick={() => { setRf({ title: "", notes: "", date: today() }); setOpen(open === "report" ? null : "report"); }}>{open === "report" ? "Close" : "Add a report"}</button>
      {recordForm("report", "Report")}

      <h3 className="care-h"><Pill size={11} /> Prescriptions</h3>
      {recordList(prescriptions, "No prescriptions added yet.")}
      <button className="hub-link mh-add" onClick={() => { setRf({ title: "", notes: "", date: today() }); setOpen(open === "prescription" ? null : "prescription"); }}>{open === "prescription" ? "Close" : "Add a prescription"}</button>
      {recordForm("prescription", "Medicine")}

      <h3 className="care-h"><Sparkles size={11} /> Health suggestions</h3>
      {suggestError && <p className="hub-empty">Suggestions are unavailable right now.</p>}
      {!suggestions && !suggestError && <p className="hub-empty">Preparing suggestions…</p>}
      {suggestions && (
        <div className="hub-grid">
          {suggestions.items.map((i) => (
            <div className="hub-card hub-static hub-ai" key={i.title}>
              <b><HeartPulse size={13} /> {i.title}</b>
              <small>{i.text}</small>
              {i.action && <button className="hub-link" onClick={() => onBookStart({ specialty: i.action!.specialty })}>{i.action.label}</button>}
            </div>
          ))}
        </div>
      )}
      <p className="care-note">{suggestions?.source === "ai" ? "Suggestions are written by an AI assistant. " : ""}These suggestions are general and do not diagnose any condition. They are not medical advice.</p>
    </>
  );
}
