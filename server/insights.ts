import { z } from "zod";
import { allSpecialties, type Specialty } from "../client/src/data/care";

export type Insight = { title: string; text: string; action?: { label: string; specialty: Specialty } };

const insightSchema = z.array(z.object({
  title: z.string().min(1).max(80),
  text: z.string().min(1).max(320),
  specialty: z.enum(allSpecialties as [Specialty, ...Specialty[]]).optional(),
})).min(1).max(4);

export function ruleInsights(specialties: string[]): Insight[] {
  const out: Insight[] = specialties.slice(0, 2).map((s) => ({
    title: `Prepare for your ${s} visit`,
    text: "Note when symptoms started, what makes them better or worse, and any medicines you take. Bring recent reports.",
  }));
  out.push({ title: "Lipid profile follow-up", text: "Your latest lipid report is ready to review. A general medicine visit is a good place to go through it.", action: { label: "Book General Medicine", specialty: "General Medicine" } });
  out.push({ title: "Yearly health check", text: "A routine check-up and blood panel once a year helps you track changes over time.", action: { label: "Book a lab test", specialty: "Diagnostics & Lab Tests" } });
  return out;
}

export async function aiInsights(specialties: string[]): Promise<{ source: "ai" | "rules"; items: Insight[] }> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { source: "rules", items: ruleInsights(specialties) };
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-6",
        max_tokens: 700,
        system:
          "You write short, friendly, practical wellness suggestions for a hospital website's demo dashboard. " +
          "Never diagnose, never name a condition the person might have, never recommend or change medication, never give urgency judgments. " +
          "Suggest only preparation tips, routine check-ups and which hospital department could help. " +
          `Reply with ONLY a JSON array of 3 objects: {"title": string (max 60 chars), "text": string (max 240 chars), "specialty": optional one of ${JSON.stringify(allSpecialties)}}.`,
        messages: [{ role: "user", content: `Departments the patient recently booked: ${specialties.length ? specialties.join(", ") : "none yet"}. Write the suggestions.` }],
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`AI ${r.status}`);
    const data = (await r.json()) as { content?: { type: string; text?: string }[] };
    const text = (data.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("");
    const json = JSON.parse(text.replace(/```json|```/g, "").trim());
    const parsed = insightSchema.parse(json);
    return {
      source: "ai",
      items: parsed.map((p) => ({ title: p.title, text: p.text, action: p.specialty ? { label: `Book ${p.specialty}`, specialty: p.specialty } : undefined })),
    };
  } catch (e) {
    console.warn("AI insights fell back to rules:", (e as Error).message);
    return { source: "rules", items: ruleInsights(specialties) };
  }
}
