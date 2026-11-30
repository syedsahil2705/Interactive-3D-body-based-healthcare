import { useEffect, useState } from "react";
import { X } from "lucide-react";
import AuthForm from "@/components/AuthForm";
import MyHealth from "@/components/MyHealth";
import { useCatalog } from "@/lib-catalog";
import type { User } from "@/lib-api";
import { type Appointment, type Specialty, allSpecialties, specialtyInfo } from "@/data/care";

export type HubTab = "about" | "departments" | "doctors" | "hospitals" | "health";
export type BookStart = { specialty?: Specialty; hospitalId?: string; doctorId?: string };

const tabs: { id: HubTab; label: string }[] = [
  { id: "about", label: "Our Care" },
  { id: "departments", label: "Departments" },
  { id: "doctors", label: "Doctors" },
  { id: "hospitals", label: "Hospitals" },
  { id: "health", label: "My Health" },
];

type Props = {
  tab: HubTab;
  onTab: (t: HubTab) => void;
  onClose: () => void;
  onBookStart: (s: BookStart) => void;
  appointments: Appointment[];
  user: User | null;
  onAuth: (u: User) => void;
  onUserChange: (u: User) => void;
  onSignOut: () => void;
  onCancel: (id: string) => void;
  onReschedule: (a: Appointment) => void;
};

export default function Hub({ tab, onTab, onClose, onBookStart, appointments, user, onAuth, onUserChange, onSignOut, onCancel, onReschedule }: Props) {
  const { hospitals, doctors } = useCatalog();
  const [filter, setFilter] = useState<Specialty | "All">("All");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  useEffect(() => { document.querySelector(".hub-tabs button.on")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [tab]);

  const switchTab = (t: HubTab) => { setQuery(""); onTab(t); };
  const q = query.trim().toLowerCase();
  const hospitalName = (id: string) => hospitals.find((h) => h.id === id)?.name ?? "";

  const departments = allSpecialties.filter((s) => !q || s.toLowerCase().includes(q) || specialtyInfo[s].toLowerCase().includes(q));
  const doctorList = doctors.filter((d) =>
    (filter === "All" || d.specialty === filter) &&
    (!q || [d.name, d.specialty, d.focus, hospitalName(d.hospitalId)].some((t) => t.toLowerCase().includes(q))));
  const hospitalList = hospitals.filter((h) => !q || h.name.toLowerCase().includes(q) || h.area.toLowerCase().includes(q));

  const search = (placeholder: string) => (
    <input className="hub-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
  );

  return (
    <div className="hub-overlay" role="dialog" aria-modal="true" aria-label="YSRCP care hub">
      <div className="hub-shell">
        <header className="hub-head">
          <div className="hub-tabs" role="tablist">
            {tabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => switchTab(t.id)}>{t.label}</button>
            ))}
          </div>
          <button className="care-icon-btn" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </header>

        <div className="hub-body" key={tab}>
          {tab === "about" && (
            <>
              <h2 className="hub-title">All-in-one healthcare</h2>
              <p className="hub-sub">YSRCP brings five parts of care together, so you can go from understanding your body to being seen by the right doctor.</p>
              <div className="hub-grid">
                {([
                  ["Hospital", "Round-the-clock inpatient and day-care services across our locations.", "hospitals", "See hospitals"],
                  ["Doctors & clinics", "Specialists in 16 departments, plus neighbourhood family clinics.", "doctors", "Meet the doctors"],
                  ["Diagnostics", "Blood tests, imaging and function tests booked in a few taps.", "departments", "Book a test"],
                  ["Personalised healthcare", "A personal space for appointments, vitals, reports and prescriptions.", "health", "Open My Health"],
                  ["Healthcare technology", "An interactive body model and smart suggestions to guide your next step.", "departments", "Explore departments"],
                ] as const).map(([t, d, to, cta]) => (
                  <button key={t} className="hub-card" onClick={() => switchTab(to)}>
                    <b>{t}</b><small>{d}</small><span>{cta}</span>
                  </button>
                ))}
              </div>
            </>
          )}

          {tab === "departments" && (
            <>
              <h2 className="hub-title">16 departments, one place</h2>
              <p className="hub-sub">Pick a department to see where it's available and book a doctor.</p>
              {search("Search departments")}
              {departments.length === 0 && <p className="hub-empty">No department matches "{query}".</p>}
              <div className="hub-grid">
                {departments.map((s) => (
                  <button key={s} className="hub-card" onClick={() => onBookStart({ specialty: s })}>
                    <b>{s}</b><small>{specialtyInfo[s]}</small>
                    <span>{doctors.filter((d) => d.specialty === s).length} doctors</span>
                  </button>
                ))}
              </div>
            </>
          )}

          {tab === "doctors" && (
            <>
              <h2 className="hub-title">Our doctors</h2>
              <p className="hub-sub">Fictional profiles for this prototype.</p>
              {search("Search by name, department or hospital")}
              <div className="hub-chips">
                {(["All", ...allSpecialties] as const).map((s) => (
                  <button key={s} className={filter === s ? "on" : ""} onClick={() => setFilter(s)}>{s}</button>
                ))}
              </div>
              {doctorList.length === 0 && <p className="hub-empty">No doctors match your search.</p>}
              <div className="hub-grid">
                {doctorList.map((d) => (
                  <button key={d.id} className="hub-card" onClick={() => onBookStart({ specialty: d.specialty, doctorId: d.id, hospitalId: d.hospitalId })}>
                    <b>{d.name}</b>
                    <small>{d.specialty} · {d.focus}</small>
                    <small>{d.years} years · {hospitalName(d.hospitalId)}</small>
                    <span>Book appointment</span>
                  </button>
                ))}
              </div>
            </>
          )}

          {tab === "hospitals" && (
            <>
              <h2 className="hub-title">Hospitals & clinics</h2>
              <p className="hub-sub">Fictional locations across the Delhi NCR region.</p>
              {search("Search hospitals or areas")}
              {hospitalList.length === 0 && <p className="hub-empty">No hospital matches your search.</p>}
              <div className="hub-grid hub-grid-wide">
                {hospitalList.map((h) => {
                  const specs = Array.from(new Set(doctors.filter((d) => d.hospitalId === h.id).map((d) => d.specialty)));
                  return (
                    <div key={h.id} className="hub-card hub-static">
                      <b>{h.name}</b>
                      <small>{h.area}</small>
                      <small>{h.hours}</small>
                      <div className="hub-chips hub-chips-inline">
                        {specs.map((s) => <button key={s} onClick={() => onBookStart({ specialty: s, hospitalId: h.id })}>{s}</button>)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {tab === "health" && !user && (
            <div className="hub-signin">
              <h2 className="hub-title">My Health</h2>
              <p className="hub-sub">Browsing needs no account. Sign in with a one-time code to see your appointments and health records.</p>
              <AuthForm onDone={onAuth} cta="Send code" />
            </div>
          )}

          {tab === "health" && user && (
            <MyHealth user={user} appointments={appointments} onUserChange={onUserChange} onSignOut={onSignOut}
              onCancel={onCancel} onReschedule={onReschedule} onBookStart={onBookStart} />
          )}
        </div>
      </div>
    </div>
  );
}
