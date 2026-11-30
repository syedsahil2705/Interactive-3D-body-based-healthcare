import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { ArrowUpRight, CalendarCheck, Cross, LocateFixed, Move3d } from "lucide-react";
import CarePanel from "@/components/CarePanel";
import { api, type User } from "@/lib-api";
import Hub, { type BookStart, type HubTab } from "@/components/Hub";
import type { Appointment } from "@/data/care";

type Region = {
  key: string;
  eyebrow: string;
  title: string;
  description: string;
  focus: number;
  side?: "front" | "back";
};

const regions: Region[] = [
  { key: "head", eyebrow: "HEAD", title: "Head & Brain", description: "Headaches, dizziness, migraines, memory concerns and other neurological symptoms.", focus: 18.2 },
  { key: "chest", eyebrow: "CHEST", title: "Chest & Heart", description: "Chest pain, breathing difficulties, palpitations and other cardiopulmonary concerns.", focus: 14.5 },
  { key: "abdomen", eyebrow: "ABDOMEN", title: "Abdomen", description: "Stomach pain, digestive problems, abdominal discomfort and related concerns.", focus: 10.7 },
  { key: "pelvis", eyebrow: "PELVIS", title: "Pelvis", description: "Pelvic discomfort and concerns affecting the lower abdominal and pelvic region.", focus: 7.7 },
  { key: "thighs", eyebrow: "THIGHS", title: "Thighs & Knees", description: "Thigh and knee pain, muscle strains, swelling and stiffness when walking or climbing stairs.", focus: 5.6 },
  { key: "legs", eyebrow: "LEGS", title: "Legs & Joints", description: "Joint pain, injuries, swelling, stiffness and mobility problems.", focus: 3.3 },
  { key: "feet", eyebrow: "FEET", title: "Feet & Ankles", description: "Heel and arch pain, ankle sprains, swelling, numbness and trouble walking comfortably.", focus: 0.9 },
  { key: "upperback", eyebrow: "UPPER BACK", title: "Upper Back & Shoulders", description: "Neck and shoulder-blade pain, stiffness, poor posture and tingling that travels down the arms.", focus: 13.8, side: "back" },
  { key: "lowerback", eyebrow: "LOWER BACK", title: "Lower Back & Spine", description: "Lower back pain, pain spreading to the legs, stiffness and trouble bending or lifting.", focus: 9.2, side: "back" },
  { key: "backlegs", eyebrow: "BACK OF LEGS", title: "Back of Legs", description: "Calf cramps, hamstring pain, swelling and pain or tingling that runs down the back of the leg.", focus: 4.6, side: "back" },
];

function ThreeMannequin({ active, onRegion }: { active: number; onRegion: (index: number) => void }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(active);
  const onRegionRef = useRef(onRegion);
  activeRef.current = active;
  onRegionRef.current = onRegion;

  useEffect(() => {
    if (!mountRef.current) return;
    const mount = mountRef.current;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(31, mount.clientWidth / mount.clientHeight, 0.1, 100);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.55));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.setAttribute("aria-label", "Interactive 3D medical mannequin");
    mount.appendChild(renderer.domElement);

    const ambient = new THREE.AmbientLight(0x9fb3bf, 1.45);
    const key = new THREE.DirectionalLight(0xdde9ef, 2.8);
    key.position.set(4, 13, 9);
    const fill = new THREE.DirectionalLight(0x72889a, 1.6);
    fill.position.set(-6, 9, 5);
    const rim = new THREE.PointLight(0x91c4d1, 3.4, 22);
    rim.position.set(0, 12, -5);
    scene.add(ambient, key, fill, rim);

    const mannequin = new THREE.Group();
    scene.add(mannequin);
    const loader = new OBJLoader();
    let loadedObject: THREE.Object3D | null = null;
    let loading = true;

    loader.load(
      "/models/FinalBaseMesh.obj",
      (object) => {
        const box = new THREE.Box3().setFromObject(object);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const scale = 20.5 / size.y;
        object.scale.setScalar(scale);
        object.position.x = -center.x * scale;
        object.position.z = -center.z * scale;
        object.position.y = 0;
        object.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.geometry.computeVertexNormals();
            child.material = new THREE.MeshStandardMaterial({ color: 0xb9c4ca, roughness: 0.48, metalness: 0.28 });
          }
        });
        loadedObject = object;
        mannequin.add(object);
        (mount as HTMLElement).dataset.loaded = "true";
      },
      undefined,
      (error) => {
        console.error("OBJ model failed to load", error);
        (mount as HTMLElement).dataset.error = "true";
      },
    );

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDown = false;
    let dragged = false;
    let startX = 0;
    let currentRotation = 0;
    let currentSide = 0; // 0 = front facing the camera, PI = back facing the camera
    let targetRotation = 0;
    let targetFocus = regions[activeRef.current].focus;
    let currentFocus = targetFocus;
    let targetZoom = 27;
    let currentZoom = targetZoom;

    const pickRegion = (event: PointerEvent) => {
      if (!loadedObject || dragged) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObject(loadedObject, true)[0];
      if (!hit) return;
      const y = hit.point.y;
      // Only regions on the side currently facing the camera can be picked.
      const viewingBack = currentSide > Math.PI / 2;
      const index = regions.reduce((closest, region, i) => {
        if ((region.side === "back") !== viewingBack) return closest;
        return closest < 0 || Math.abs(region.focus - y) < Math.abs(regions[closest].focus - y) ? i : closest;
      }, -1);
      if (index >= 0) onRegionRef.current(index);
    };
    const down = (event: PointerEvent) => { pointerDown = true; dragged = false; startX = event.clientX; renderer.domElement.setPointerCapture(event.pointerId); };
    const move = (event: PointerEvent) => { if (!pointerDown) return; const delta = event.clientX - startX; if (Math.abs(delta) > 4) dragged = true; targetRotation = currentRotation + delta * 0.007; };
    const up = (event: PointerEvent) => { if (!pointerDown) return; pointerDown = false; currentRotation = targetRotation; pickRegion(event); };
    const wheel = (event: WheelEvent) => { targetZoom = THREE.MathUtils.clamp(targetZoom + event.deltaY * 0.018, 22, 33); };
    renderer.domElement.addEventListener("pointerdown", down);
    renderer.domElement.addEventListener("pointermove", move);
    renderer.domElement.addEventListener("pointerup", up);
    renderer.domElement.addEventListener("pointercancel", up);
    renderer.domElement.addEventListener("wheel", wheel, { passive: true });

    const resize = () => { if (!mount.clientWidth || !mount.clientHeight) return; camera.aspect = mount.clientWidth / mount.clientHeight; camera.updateProjectionMatrix(); renderer.setSize(mount.clientWidth, mount.clientHeight); };
    window.addEventListener("resize", resize);
    let frame = 0;
    const animate = () => {
      frame = requestAnimationFrame(animate);
      targetFocus = regions[activeRef.current].focus;
      currentFocus = THREE.MathUtils.lerp(currentFocus, targetFocus, 0.075);
      currentZoom = THREE.MathUtils.lerp(currentZoom, targetZoom, 0.075);
      currentRotation = THREE.MathUtils.lerp(currentRotation, targetRotation, 0.08);
      camera.position.set(Math.sin(currentRotation) * 0.9, currentFocus, currentZoom);
      camera.lookAt(0, currentFocus, 0);
      currentSide = THREE.MathUtils.lerp(currentSide, regions[activeRef.current].side === "back" ? Math.PI : 0, 0.07);
      mannequin.rotation.y = currentRotation * 0.22 + currentSide;
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      renderer.domElement.removeEventListener("pointerdown", down);
      renderer.domElement.removeEventListener("pointermove", move);
      renderer.domElement.removeEventListener("pointerup", up);
      renderer.domElement.removeEventListener("pointercancel", up);
      renderer.domElement.removeEventListener("wheel", wheel);
      renderer.dispose();
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement);
    };
  }, []);

  return (
    <div className="model-stage" ref={mountRef}>
      <div className="model-loading">LOADING MODEL</div>
      <div className="model-error">MODEL UNAVAILABLE</div>
      <div className="model-help"><Move3d size={12} /> Drag to rotate <span>·</span> Scroll to zoom</div>
    </div>
  );
}

export default function Home() {
  const [active, setActive] = useState(0);
  type PanelConfig = BookStart & { view: "need" | "visits" | "book"; reschedule?: Appointment };
  const [panel, setPanel] = useState<PanelConfig | null>(null);
  const [hub, setHub] = useState<HubTab | null>(() => (window.location.pathname === "/login" ? "health" : null));
  const [intro, setIntro] = useState(() => window.location.pathname !== "/login");
  const [user, setUser] = useState<User | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  useEffect(() => {
    api<{ user: User | null }>("/me").then((r) => setUser(r.user)).catch(() => {});
  }, []);
  useEffect(() => {
    if (!user) { setAppointments([]); return; }
    api<{ appointments: Appointment[] }>("/appointments").then((r) => setAppointments(r.appointments)).catch(() => {});
  }, [user]);
  const signOut = () => { api("/auth/logout", { method: "POST", body: {} }).catch(() => {}); setUser(null); };
  const cancelAppointment = (id: string) =>
    api(`/appointments/${id}`, { method: "DELETE" }).then(() => setAppointments((l) => l.filter((a) => a.id !== id))).catch(() => {});
  useEffect(() => {
    if (!intro) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [intro]);
  const region = regions[active];

  useEffect(() => {
    let last = -1;
    const updateFromScroll = () => {
      const next = Math.max(0, Math.min(regions.length - 1, Math.round(window.scrollY / Math.max(window.innerHeight, 1))));
      if (next !== last) { last = next; setActive(next); }
    };
    updateFromScroll();
    window.addEventListener("scroll", updateFromScroll, { passive: true });
    return () => window.removeEventListener("scroll", updateFromScroll);
  }, []);

  const goToRegion = (index: number) => {
    setActive(index);
    window.scrollTo({ top: index * window.innerHeight, behavior: "smooth" });
  };
  const selectArea = () => setPanel({ view: "need" });
  const generalRegion = { key: "general", eyebrow: "YSRCP", title: "YSRCP", description: "" };

  return (
    <div className="hospital-selector">
      <div className="cinematic-backdrop" />
      <header className="selector-header">
        <a className="hospital-brand" href="#top"><span className="brand-mark"><Cross size={13} /></span><span>YSRCP <i>MEMORIAL HOSPITAL</i></span></a>
        <nav className="hub-nav" aria-label="Explore">
          {([["about", "Our Care"], ["departments", "Departments"], ["doctors", "Doctors"], ["hospitals", "Hospitals"], ["health", "My Health"]] as const).map(([id, label]) => (
            <button key={id} onClick={() => setHub(id)}>{label}</button>
          ))}
        </nav>
        <div className="hospital-meta"><span>28 Meridian Avenue · New Delhi</span><span>+91 11 4400 2200</span>{appointments.length > 0 && <button className="visits-button" onClick={() => setPanel({ view: "visits" })}><CalendarCheck size={11} /> MY VISITS ({appointments.length})</button>}</div>
      </header>

      <div className="fixed-experience" id="top">
        <div className="ambient-orbit orbit-one" /><div className="ambient-orbit orbit-two" />
        <ThreeMannequin active={active} onRegion={goToRegion} />
        <section className="region-copy" aria-live="polite">
          <div className="region-eyebrow">{region.eyebrow}</div>
          <h1 key={region.key}>{region.title}</h1>
          <p key={`${region.key}-description`}>{region.description}</p>
          <button className="select-button" onClick={selectArea}>SELECT THIS AREA <ArrowUpRight size={14} /></button>
        </section>
        <aside className="progress-nav" aria-label="Body regions">
          {regions.map((item, index) => <button key={item.key} onClick={() => goToRegion(index)} className={index === active ? "active" : ""}><span className="progress-dot" />{item.eyebrow}</button>)}
        </aside>
        <div className="scroll-cue"><span className="scroll-line" /> SCROLL TO EXPLORE <LocateFixed size={12} /></div>
      </div>

      <div className="scroll-sections" aria-hidden="true">
        {regions.map((item) => <section className="scroll-section" key={item.key} />)}
      </div>
      {intro && (
        <div className="intro-overlay">
          <span className="region-eyebrow">YSRCP HEALTHCARE</span>
          <h1>Know your body.<br />Choose your care.</h1>
          <p>Hospital, doctors, diagnostics and personalised care, starting from the part of you that needs attention.</p>
          <button className="select-button" onClick={() => setIntro(false)}>EXPLORE YOUR HEALTH <ArrowUpRight size={14} /></button>
        </div>
      )}
      {hub && (
        <Hub
          tab={hub}
          onTab={setHub}
          onClose={() => setHub(null)}
          onBookStart={(b) => setPanel({ view: "book", ...b })}
          appointments={appointments}
          user={user}
          onAuth={setUser}
          onUserChange={setUser}
          onSignOut={signOut}
          onCancel={cancelAppointment}
          onReschedule={(a) => setPanel({ view: "book", reschedule: a })}
        />
      )}
      {panel && (
        <CarePanel
          region={panel.view === "book" ? generalRegion : region}
          startView={panel.view}
          startSpecialty={panel.specialty}
          startHospitalId={panel.hospitalId}
          startDoctorId={panel.doctorId}
          user={user}
          onAuth={setUser}
          appointments={appointments}
          reschedule={panel.reschedule}
          onRescheduled={(a) => setAppointments((list) => list.map((x) => (x.id === a.id ? a : x)))}
          onBook={(a) => setAppointments((list) => [...list, a])}
          onClose={() => setPanel(null)}
        />
      )}
    </div>
  );
}
