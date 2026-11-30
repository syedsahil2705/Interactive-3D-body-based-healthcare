import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/lib-api";
import { doctors as seedDoctors, hospitals as seedHospitals, type Doctor, type Hospital, type Specialty } from "@/data/care";

type Catalog = {
  hospitals: Hospital[];
  doctors: Doctor[];
  hospitalsFor: (s: Specialty) => Hospital[];
  doctorsAt: (s: Specialty, hospitalId: string) => Doctor[];
  reload: () => void;
};

const Ctx = createContext<Catalog | null>(null);

// Hospitals and doctors come from the database. The built-in list is only a fallback if the server can't be reached.
export function CatalogProvider({ children }: { children: ReactNode }) {
  const [hospitals, setHospitals] = useState<Hospital[]>(seedHospitals);
  const [doctors, setDoctors] = useState<Doctor[]>(seedDoctors);
  const reload = useCallback(() => {
    api<{ hospitals: Hospital[]; doctors: Doctor[] }>("/catalog").then((r) => { setHospitals(r.hospitals); setDoctors(r.doctors); }).catch(() => {});
  }, []);
  useEffect(reload, [reload]);
  const value = useMemo<Catalog>(() => ({
    hospitals, doctors, reload,
    hospitalsFor: (s) => hospitals.filter((h) => doctors.some((d) => d.specialty === s && d.hospitalId === h.id)),
    doctorsAt: (s, hid) => doctors.filter((d) => d.specialty === s && d.hospitalId === hid),
  }), [hospitals, doctors, reload]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCatalog() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCatalog must be used inside CatalogProvider");
  return c;
}
