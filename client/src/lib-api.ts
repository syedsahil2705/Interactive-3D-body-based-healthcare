export type User = {
  name: string; phone: string; email: string; dob: string; gender: string; bloodGroup: string;
  heightCm: number | null; weightKg: number | null;
};

export async function api<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(`/api${path}`, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: opts.body ? { "content-type": "application/json" } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: "same-origin",
  });
  let data: any = null;
  try { data = await r.json(); } catch { /* empty body */ }
  if (!r.ok) throw Object.assign(new Error(data?.error ?? "Something went wrong. Please try again."), { status: r.status });
  return data as T;
}
