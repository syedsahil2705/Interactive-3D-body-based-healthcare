import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

process.env.DB_PATH = ":memory:";
process.env.NODE_ENV = "test";
process.env.OTP_DEV_MODE = "true";
delete process.env.ANTHROPIC_API_KEY;

let server: Server, base: string;
beforeAll(async () => {
  const { createApp } = await import("./app");
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(() => { server.close(); });

class Client {
  cookie = "";
  async call(method: string, path: string, body?: unknown) {
    const r = await fetch(base + path, { method, headers: { "content-type": "application/json", cookie: this.cookie }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    return { status: r.status, data: (await r.json()) as any };
  }
  async signIn(phone: string, name: string) {
    const otp = await this.call("POST", "/auth/request-otp", { phone });
    return this.call("POST", "/auth/verify", { phone, code: otp.data.devCode, name });
  }
}
// Time slots that the built-in busy pattern leaves open for a doctor on a day.
import { isSlotTaken, slotTimes } from "../client/src/data/care";
const slotTimesFor = (hospitalId: string, doctorId: string, date: string) => slotTimes.filter((t) => !isSlotTaken(`${hospitalId}|${doctorId}`, date, t));
const future = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const booking = { specialty: "Cardiology", hospitalId: "h2", doctorId: "d1-0", date: future(2), time: "10:00" };

describe("auth", () => {
  it("rejects bad phone numbers and wrong codes", async () => {
    const c = new Client();
    expect((await c.call("POST", "/auth/request-otp", { phone: "123" })).status).toBe(400);
    await c.call("POST", "/auth/request-otp", { phone: "9000000001" });
    const bad = await c.call("POST", "/auth/verify", { phone: "9000000001", code: "000000", name: "Test" });
    expect(bad.status).toBe(400);
  });
  it("signs in with a valid code and keeps the session", async () => {
    const c = new Client();
    const r = await c.signIn("9000000002", "Asha Verma");
    expect(r.status).toBe(200);
    expect((await c.call("GET", "/me")).data.user.name).toBe("Asha Verma");
    await c.call("POST", "/auth/logout");
    c.cookie = "";
    expect((await c.call("GET", "/me")).data.user).toBeNull();
  });
  it("blocks protected routes without a session", async () => {
    expect((await new Client().call("GET", "/appointments")).status).toBe(401);
  });
});

describe("demo code", () => {
  it("signs in any number with the fixed code and still rejects other codes", async () => {
    const c = new Client();
    const req = await c.call("POST", "/auth/request-otp", { phone: "9000000010" });
    expect(req.data.devCode).toBe("123456");
    expect((await c.call("POST", "/auth/verify", { phone: "9000000010", code: "654321", name: "Demo" })).status).toBe(400);
    expect((await c.call("POST", "/auth/verify", { phone: "9000000010", code: "123456", name: "Demo" })).status).toBe(200);
    const other = new Client();
    expect((await other.call("POST", "/auth/verify", { phone: "9000000011", code: "123456", name: "Other" })).status).toBe(200);
  });
});

describe("appointments", () => {
  it("books, lists, prevents double-booking, and frees the slot on cancel", async () => {
    const a = new Client(), b = new Client();
    await a.signIn("9000000003", "User A");
    await b.signIn("9000000004", "User B");
    const first = await a.call("POST", "/appointments", booking);
    expect(first.status === 201 || first.status === 409).toBe(true);
    // pick a time the baseline pattern doesn't block
    const times = ["09:00", "09:30", "10:30", "11:00", "11:30", "14:00", "14:30", "15:00"];
    let booked: any = null, time = "";
    for (const t of times) {
      const r = await a.call("POST", "/appointments", { ...booking, time: t });
      if (r.status === 201) { booked = r.data.appointment; time = t; break; }
    }
    expect(booked.doctor).toBeTruthy();
    expect((await a.call("GET", "/appointments")).data.appointments.some((x: any) => x.id === booked.id)).toBe(true);
    const dup = await b.call("POST", "/appointments", { ...booking, time });
    expect(dup.status).toBe(409);
    expect((await b.call("GET", "/appointments")).data.appointments).toHaveLength(0);
    expect((await b.call("DELETE", `/appointments/${booked.id}`)).status).toBe(404);
    expect((await a.call("DELETE", `/appointments/${booked.id}`)).status).toBe(200);
    expect((await b.call("POST", "/appointments", { ...booking, time })).status).toBe(201);
  });
  it("validates doctor/hospital pairing and dates", async () => {
    const c = new Client();
    await c.signIn("9000000005", "User C");
    expect((await c.call("POST", "/appointments", { ...booking, hospitalId: "h1" })).status).toBe(400);
    expect((await c.call("POST", "/appointments", { ...booking, date: future(60) })).status).toBe(400);
    expect((await c.call("POST", "/appointments", { specialty: "Diagnostics & Lab Tests", hospitalId: "h4", test: "Nonexistent", date: future(2), time: "10:00" })).status).toBe(400);
  });
  it("reports taken slots", async () => {
    const c = new Client();
    const r = await c.call("GET", `/slots?hospitalId=h2&resource=d1-0&date=${future(2)}`);
    expect(Array.isArray(r.data.taken)).toBe(true);
  });
});

describe("insights", () => {
  it("returns rule-based suggestions without an AI key", async () => {
    const c = new Client();
    await c.signIn("9000000006", "User D");
    const r = await c.call("POST", "/insights");
    expect(r.data.source).toBe("rules");
    expect(r.data.items.length).toBeGreaterThan(1);
  });
});

describe("catalog, profile and records", () => {
  it("serves hospitals and doctors from the database", async () => {
    const r = await new Client().call("GET", "/catalog");
    expect(r.data.hospitals.length).toBeGreaterThanOrEqual(4);
    expect(r.data.doctors.length).toBe(32);
    expect(r.data.hospitals[0].name).toContain("YSRCP");
  });
  it("updates and validates a profile", async () => {
    const c = new Client();
    await c.signIn("9000000020", "Profile User");
    const ok = await c.call("PATCH", "/me", { email: "a@b.co", bloodGroup: "O+", heightCm: 170, weightKg: 65 });
    expect(ok.data.user.bloodGroup).toBe("O+");
    expect((await c.call("GET", "/me")).data.user.heightCm).toBe(170);
    expect((await c.call("PATCH", "/me", { email: "not-an-email" })).status).toBe(400);
  });
  it("keeps records private to each user", async () => {
    const a = new Client(), b = new Client();
    await a.signIn("9000000021", "A User"); await b.signIn("9000000022", "B User");
    const v = await a.call("POST", "/vitals", { systolic: 120, diastolic: 80, heartRate: 70 });
    expect(v.status).toBe(201);
    expect((await a.call("POST", "/vitals", { systolic: 120 })).status).toBe(400);
    const r = await a.call("POST", "/records", { kind: "report", title: "Blood test", notes: "Routine" });
    expect(r.status).toBe(201);
    expect((await a.call("GET", "/records")).data.vitals).toHaveLength(1);
    expect((await b.call("GET", "/records")).data.reports).toHaveLength(0);
    expect((await b.call("DELETE", `/records/${r.data.record.id}`)).status).toBe(404);
    expect((await a.call("DELETE", `/records/${r.data.record.id}`)).status).toBe(200);
  });
});

describe("rescheduling", () => {
  it("moves a booking, blocks taken slots and other users", async () => {
    const a = new Client(), b = new Client();
    await a.signIn("9000000023", "Re A"); await b.signIn("9000000024", "Re B");
    const freeTimes = slotTimesFor("h2", "d1-0", future(3));
    const first = await a.call("POST", "/appointments", { ...booking, date: future(3), time: freeTimes[0] });
    expect(first.status).toBe(201);
    const moved = await a.call("PATCH", `/appointments/${first.data.appointment.id}`, { date: future(3), time: freeTimes[1] });
    expect(moved.status).toBe(200);
    expect(moved.data.appointment.time).toBe(freeTimes[1]);
    const other = await b.call("POST", "/appointments", { ...booking, date: future(3), time: freeTimes[0] });
    expect(other.status).toBe(201); // old slot was freed
    const clash = await a.call("PATCH", `/appointments/${first.data.appointment.id}`, { date: future(3), time: freeTimes[0] });
    expect(clash.status).toBe(409);
    expect((await b.call("PATCH", `/appointments/${first.data.appointment.id}`, { date: future(4), time: freeTimes[0] })).status).toBe(404);
  });
});

describe("admin", () => {
  const login = async () => { const c = new Client(); await c.call("POST", "/admin/login", { password: "admin123" }); return c; };
  it("blocks everything until the admin signs in", async () => {
    const c = new Client();
    expect((await c.call("GET", "/admin/stats")).status).toBe(401);
    expect((await c.call("POST", "/admin/login", { password: "wrong" })).status).toBe(401);
    const p = new Client(); await p.signIn("9000000030", "Patient Only");
    expect((await p.call("GET", "/admin/users")).status).toBe(401); // a patient session is not admin
  });
  it("manages doctors and hospitals, and the site follows", async () => {
    const c = await login();
    const h = await c.call("POST", "/admin/hospitals", { name: "YSRCP Test Clinic", area: "1 Test Road, Delhi", hours: "9 AM – 5 PM" });
    expect(h.status).toBe(201);
    const d = await c.call("POST", "/admin/doctors", { name: "Dr. Test Person", specialty: "Dermatology", hospitalId: h.data.hospital.id, years: 7, focus: "Skin" });
    expect(d.status).toBe(201);
    expect((await c.call("POST", "/admin/doctors", { name: "Dr. Bad", specialty: "Dermatology", hospitalId: "nope", years: 1, focus: "x" })).status).toBe(400);
    let cat = (await new Client().call("GET", "/catalog")).data;
    expect(cat.doctors.some((x: any) => x.id === d.data.doctor.id)).toBe(true);
    await c.call("DELETE", `/admin/doctors/${d.data.doctor.id}`);
    cat = (await new Client().call("GET", "/catalog")).data;
    expect(cat.doctors.some((x: any) => x.id === d.data.doctor.id)).toBe(false);
  });
  it("lists bookings and lets staff complete them", async () => {
    const p = new Client(); await p.signIn("9000000031", "Booked Patient");
    const times = slotTimesFor("h4", "d1-1", future(5));
    const bk = await p.call("POST", "/appointments", { specialty: "Cardiology", hospitalId: "h4", doctorId: "d1-1", date: future(5), time: times[0] });
    expect(bk.status).toBe(201);
    const c = await login();
    const all = await c.call("GET", "/admin/appointments?status=booked");
    expect(all.data.appointments.some((a: any) => a.id === bk.data.appointment.id)).toBe(true);
    expect((await c.call("PATCH", `/admin/appointments/${bk.data.appointment.id}`, { status: "completed" })).status).toBe(200);
    expect((await p.call("GET", "/appointments")).data.appointments.find((a: any) => a.id === bk.data.appointment.id).status).toBe("completed");
    expect((await c.call("GET", "/admin/stats")).data.completed).toBeGreaterThanOrEqual(1);
  });
});
