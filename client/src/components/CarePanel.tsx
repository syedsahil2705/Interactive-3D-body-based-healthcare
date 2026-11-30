import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, BookOpen, CalendarCheck, Check, ChevronRight, FlaskConical, Hospital as HospitalIcon, Stethoscope, UserRound, X } from "lucide-react";
import AuthForm from "@/components/AuthForm";
import { useCatalog } from "@/lib-catalog";
import { api, type User } from "@/lib-api";
import {
  type Appointment, type Specialty,
  isSlotTaken, nextDays, regionCare, slotTimes, specialtyInfo,
} from "@/data/care";

type View = "need" | "learn" | "services" | "find" | "tests" | "visits" | "b-specialty" | "b-hospital" | "b-doctor" | "b-when" | "b-confirm" | "b-done";
type Draft = { specialty?: Specialty; test?: string; hospitalId?: string; doctorId?: string; date?: string; time?: string };

const titles: Record<View, string> = {
  need: "What would you like to do?", learn: "Learn about this area", services: "Explore services", find: "Doctors & hospitals",
  tests: "Diagnostics & lab tests", visits: "Your appointments", "b-specialty": "Choose a specialty", "b-hospital": "Choose a hospital",
  "b-doctor": "Choose a doctor", "b-when": "Pick date & time", "b-confirm": "Confirm appointment", "b-done": "Appointment booked",
};

type Props = {
  region: { key: string; eyebrow: string; title: string; description: string };
  appointments: Appointment[];
  onBook: (a: Appointment) => void;
  onClose: () => void;
  startView?: "need" | "visits" | "book";
  startSpecialty?: Specialty;
  startHospitalId?: string;
  startDoctorId?: string;
  user: User | null;
  onAuth: (u: User) => void;
  reschedule?: Appointment;
  onRescheduled?: (a: Appointment) => void;
};

export default function CarePanel({ region, appointments, onBook, onClose, startView = "need", startSpecialty, startHospitalId, startDoctorId, user, onAuth, reschedule, onRescheduled }: Props) {
  const { hospitals, doctors, hospitalsFor, doctorsAt } = useCatalog();
  const care = regionCare[region.key];
  const initialView: View = reschedule ? "b-when" : startView !== "book" ? startView
    : startDoctorId && startHospitalId ? "b-when"
    : startSpecialty && startHospitalId ? "b-doctor"
    : startSpecialty ? "b-hospital" : "b-specialty";
  const [view, setView] = useState<View>(initialView);
  const [stack, setStack] = useState<View[]>([]);
  const [draft, setDraft] = useState<Draft>(reschedule
    ? { specialty: reschedule.specialty, hospitalId: reschedule.hospitalId, doctorId: reschedule.doctorId, test: reschedule.test }
    : { specialty: startSpecialty, hospitalId: startHospitalId, doctorId: startDoctorId });
  const [booked, setBooked] = useState<Appointment | null>(null);
  const days = useMemo(() => nextDays(7), []);
  const [taken, setTaken] = useState<string[]>([]);
  const [bookError, setBookError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  const go = (next: View) => { setStack((s) => [...s, view]); setView(next); };
  const back = () => { if (!stack.length) return; setView(stack[stack.length - 1]); setStack(stack.slice(0, -1)); };
  const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));

  const startBooking = (p: Partial<Draft>) => {
    setDraft((d) => ({ ...d, date: undefined, time: undefined, test: undefined, doctorId: undefined, hospitalId: undefined, specialty: undefined, ...p }));
    if (!p.specialty) go("b-specialty");
    else if (p.doctorId && p.hospitalId) go("b-when");
    else go("b-hospital");
  };

  const doctor = doctors.find((d) => d.id === draft.doctorId);
  const hospital = hospitals.find((h) => h.id === draft.hospitalId);
  const doctorLabel = doctor?.name ?? reschedule?.doctor;
  const hospitalLabel = hospital?.name ?? reschedule?.hospital;
  const slotKey = `${draft.hospitalId}|${draft.doctorId ?? draft.test}`;
  const resource = draft.doctorId ?? (draft.test ? `test:${draft.test}` : "");
  const canConfirm = !!user && !!draft.date && !!draft.time && !busy;

  useEffect(() => {
    if (!draft.date || !draft.hospitalId || !resource) { setTaken([]); return; }
    let live = true;
    api<{ taken: string[] }>(`/slots?hospitalId=${draft.hospitalId}&resource=${encodeURIComponent(resource)}&date=${draft.date}`)
      .then((r) => live && setTaken(r.taken)).catch(() => live && setTaken([]));
    return () => { live = false; };
  }, [draft.date, draft.hospitalId, resource]);

  const confirm = async () => {
    if (!canConfirm || !draft.specialty || !draft.date || !draft.time) return;
    setBusy(true); setBookError("");
    try {
      let a: Appointment;
      if (reschedule) {
        a = (await api<{ appointment: Appointment }>(`/appointments/${reschedule.id}`, { method: "PATCH", body: { date: draft.date, time: draft.time } })).appointment;
        onRescheduled?.(a);
      } else {
        a = (await api<{ appointment: Appointment }>("/appointments", {
          body: { specialty: draft.specialty, hospitalId: draft.hospitalId, doctorId: draft.doctorId, test: draft.test, date: draft.date, time: draft.time },
        })).appointment;
        onBook(a);
      }
      setBooked(a); setStack([]); setView("b-done");
    } catch (e) {
      const err = e as Error & { status?: number };
      setBookError(err.message);
      if (err.status === 409) { patch({ time: undefined }); setView("b-when"); }
    } finally { setBusy(false); }
  };

  const fmtDate = (iso: string) => new Date(iso + "T00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });

  const Row = ({ icon, title, sub, onClick }: { icon?: React.ReactNode; title: string; sub?: string; onClick: () => void }) => (
    <button className="care-row" onClick={onClick}>
      {icon && <span className="care-row-icon">{icon}</span>}
      <span className="care-row-text"><b>{title}</b>{sub && <small>{sub}</small>}</span>
      <ChevronRight size={14} />
    </button>
  );

  return (
    <div className="care-overlay" role="dialog" aria-modal="true" aria-label={`${region.title} care options`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="care-panel">
        <header className="care-head">
          {stack.length > 0 && view !== "b-done"
            ? <button className="care-icon-btn" onClick={back} aria-label="Back"><ArrowLeft size={15} /></button>
            : <span className="care-icon-spacer" />}
          <div className="care-head-title"><span>{region.eyebrow}</span><h2>{view === "b-done" && reschedule ? "Appointment updated" : titles[view]}</h2></div>
          <button className="care-icon-btn" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </header>

        <div className="care-body" key={view}>
          {view === "need" && (
            <>
              <p className="care-lead"><b>{region.title}</b> — choose how you'd like to continue.</p>
              <Row icon={<BookOpen size={15} />} title="Learn about this area" sub="Common concerns and when to see a doctor" onClick={() => go("learn")} />
              <Row icon={<Stethoscope size={15} />} title="Explore services" sub={`${care.specialties.length} specialties for this region`} onClick={() => go("services")} />
              <Row icon={<UserRound size={15} />} title="Find a doctor or hospital" sub="Browse specialists and locations" onClick={() => go("find")} />
              <Row icon={<FlaskConical size={15} />} title="Diagnostics & lab tests" sub="Imaging and blood tests for this area" onClick={() => go("tests")} />
              <Row icon={<CalendarCheck size={15} />} title="Book an appointment" sub="Hospital → doctor → date → time" onClick={() => startBooking(care.specialties.length === 1 ? { specialty: care.specialties[0] } : {})} />
              {appointments.length > 0 && <Row icon={<Check size={15} />} title={`Your appointments (${appointments.length})`} onClick={() => go("visits")} />}
            </>
          )}

          {view === "learn" && (
            <>
              <p className="care-lead">{region.description}</p>
              <h3 className="care-h">Common concerns</h3>
              <ul className="care-list">{care.concerns.map((c) => <li key={c}>{c}</li>)}</ul>
              <h3 className="care-h">When to see a doctor</h3>
              <ul className="care-list">{care.seeDoctor.map((c) => <li key={c}>{c}</li>)}</ul>
              <p className="care-note">General information only. It is not a diagnosis or a substitute for a doctor's advice.</p>
              <button className="care-primary" onClick={() => startBooking({})}>Book an appointment</button>
            </>
          )}

          {view === "services" && care.specialties.map((s) => (
            <Row key={s} title={s} sub={specialtyInfo[s]} onClick={() => startBooking({ specialty: s })} />
          ))}

          {view === "find" && (
            <>
              <h3 className="care-h">Specialists</h3>
              {care.specialties.flatMap((s) => doctors.filter((d) => d.specialty === s)).map((d) => (
                <Row key={d.id} title={d.name} sub={`${d.specialty} · ${d.years} yrs · ${hospitals.find((h) => h.id === d.hospitalId)?.name}`}
                  onClick={() => startBooking({ specialty: d.specialty, doctorId: d.id, hospitalId: d.hospitalId })} />
              ))}
              <h3 className="care-h">Our locations</h3>
              {hospitals.map((h) => (
                <div className="care-card" key={h.id}><b>{h.name}</b><small>{h.area}</small><small>{h.hours}</small></div>
              ))}
            </>
          )}

          {view === "tests" && care.tests.map((t) => (
            <Row key={t.name} icon={<FlaskConical size={15} />} title={t.name} sub={t.note}
              onClick={() => startBooking({ specialty: "Diagnostics & Lab Tests", test: t.name })} />
          ))}

          {view === "visits" && (
            appointments.length === 0 ? <p className="care-lead">No appointments yet.</p> : (
              <>
                {appointments.map((a) => (
                  <div className="care-card" key={a.id}>
                    <b>{a.test ?? a.doctor}</b>
                    <small>{a.specialty} · {a.hospital}</small>
                    <small>{fmtDate(a.date)} · {a.time}</small>
                    <small>Ref {a.id} · {a.patient}</small>
                  </div>
                ))}
                
              </>
            )
          )}

          {view === "b-specialty" && care.specialties.map((s) => (
            <Row key={s} title={s} sub={specialtyInfo[s]} onClick={() => { patch({ specialty: s }); go("b-hospital"); }} />
          ))}

          {view === "b-hospital" && draft.specialty && hospitalsFor(draft.specialty).map((h) => (
            <Row key={h.id} icon={<HospitalIcon size={15} />} title={h.name} sub={`${h.area} · ${h.hours}`}
              onClick={() => { patch({ hospitalId: h.id, doctorId: undefined }); go(draft.test ? "b-when" : "b-doctor"); }} />
          ))}

          {view === "b-doctor" && draft.specialty && draft.hospitalId && doctorsAt(draft.specialty, draft.hospitalId).map((d) => (
            <Row key={d.id} icon={<UserRound size={15} />} title={d.name} sub={`${d.focus} · ${d.years} years experience`}
              onClick={() => { patch({ doctorId: d.id }); go("b-when"); }} />
          ))}

          {view === "b-when" && (
            <>
              <p className="care-lead">{doctorLabel ? `${doctorLabel} · ` : draft.test ? `${draft.test} · ` : ""}{hospitalLabel}</p>
              <h3 className="care-h">Date</h3>
              <div className="care-days">
                {days.map((d) => (
                  <button key={d.iso} className={draft.date === d.iso ? "on" : ""} onClick={() => patch({ date: d.iso, time: undefined })}>
                    <small>{d.day}</small><b>{d.label}</b>
                  </button>
                ))}
              </div>
              {draft.date && (
                <>
                  <h3 className="care-h">Time</h3>
                  <div className="care-slots">
                    {slotTimes.map((t) => {
                      const isTaken = isSlotTaken(slotKey, draft.date!, t) || taken.includes(t);
                      return <button key={t} disabled={isTaken} className={draft.time === t ? "on" : ""} onClick={() => patch({ time: t })}>{t}</button>;
                    })}
                  </div>
                </>
              )}
              {bookError && <p className="auth-error" role="alert">{bookError}</p>}
              <button className="care-primary" disabled={!draft.date || !draft.time} onClick={() => go("b-confirm")}>Continue</button>
            </>
          )}

          {view === "b-confirm" && draft.date && draft.time && (
            <>
              <div className="care-card">
                <b>{draft.test ?? doctorLabel}</b>
                <small>{draft.specialty} · {hospitalLabel}</small>
                <small>{fmtDate(draft.date)} · {draft.time}</small>
              </div>
              {user ? (
                <>
                  <p className="care-lead">Booking as <b>{user.name}</b>.</p>
                  {bookError && <p className="auth-error" role="alert">{bookError}</p>}
                  <button className="care-primary" disabled={!canConfirm} onClick={confirm}>{busy ? "Saving…" : reschedule ? "Confirm new time" : "Confirm appointment"}</button>
                </>
              ) : (
                <>
                  <h3 className="care-h">Sign in to confirm</h3>
                  <p className="care-note" style={{ marginTop: 0 }}>We'll text you a one-time code. Browsing never needs an account.</p>
                  <AuthForm onDone={onAuth} />
                </>
              )}
            </>
          )}

          {view === "b-done" && booked && (
            <>
              <div className="care-success"><Check size={22} /></div>
              <p className="care-lead care-center"><b>{reschedule ? "Your appointment has moved" : `You're booked, ${booked.patient.split(" ")[0]}`}.</b></p>
              <div className="care-card">
                <b>{booked.test ?? booked.doctor}</b>
                <small>{booked.specialty} · {booked.hospital}</small>
                <small>{booked.area}</small>
                <small>{fmtDate(booked.date)} · {booked.time}</small>
                <small>Reference {booked.id}</small>
              </div>
              <p className="care-note">Hospitals and doctors are fictional, so there is no real visit. Your booking is saved to your account.</p>
              <button className="care-primary" onClick={onClose}>Done</button>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
