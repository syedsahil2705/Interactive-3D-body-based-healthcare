import { useState } from "react";
import { api, type User } from "@/lib-api";

export default function AuthForm({ onDone, cta = "Send code" }: { onDone: (u: User) => void; cta?: string }) {
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const phoneOk = phone.replace(/\D/g, "").length >= 10;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const requestCode = () => run(async () => {
    const r = await api<{ devCode?: string }>("/auth/request-otp", { body: { phone } });
    setDevCode(r.devCode ?? null); setStep("code");
  });
  const verify = () => run(async () => {
    const r = await api<{ user: User }>("/auth/verify", { body: { phone, code, name: name.trim() || undefined } });
    onDone(r.user);
  });

  return (
    <div className="auth-form">
      {step === "phone" ? (
        <>
          <label className="care-field">Full name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" autoComplete="name" /></label>
          <label className="care-field">Mobile number<input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit number" inputMode="tel" autoComplete="tel" /></label>
          <button className="care-primary" disabled={busy || name.trim().length < 2 || !phoneOk} onClick={requestCode}>{busy ? "Sending…" : cta}</button>
        </>
      ) : (
        <>
          <p className="care-lead">We sent a 6-digit code to {phone}.</p>
          {devCode && <p className="care-note auth-dev">Demo sign-in: use code <b>{devCode}</b> (works for any number).</p>}
          <label className="care-field">Verification code<input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="123456" inputMode="numeric" autoComplete="one-time-code" /></label>
          <button className="care-primary" disabled={busy || code.length !== 6} onClick={verify}>{busy ? "Checking…" : "Verify"}</button>
          <button className="hub-link" onClick={() => { setStep("phone"); setCode(""); setError(""); }}>Use a different number</button>
        </>
      )}
      {error && <p className="auth-error" role="alert">{error}</p>}
    </div>
  );
}
