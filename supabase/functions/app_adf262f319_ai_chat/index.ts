// Supabase Edge Function: AI chat cu suport pentru text + imagine (vision).
// Cere secret: OPENAI_API_KEY (Supabase Dashboard → Project Settings → Edge Functions → Secrets).

import OpenAI from "https://deno.land/x/openai@v4.24.0/mod.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function formatTime(ts: number): string {
  const d = new Date(ts);
  const h = d.getHours();
  const m = d.getMinutes();
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;
}

function buildContext24hText(ctx: {
  summary?: {
    latestGlucoseMgDl?: number;
    latestGlucoseAt?: number;
    previousGlucoseMgDl?: number;
    deltaMgDl?: number;
    inRangePct?: number;
    lowsCount?: number;
    highsCount?: number;
    glucoseReadingsCount?: number;
    sensorReadingsCount?: number;
    lastSensorReadingMgDl?: number;
    lastSensorReadingAt?: number;
    mealsCount?: number;
    treatmentsCount?: number;
    totalCarbsG?: number;
    totalInsulinUnits?: number;
    glucoseMinTargetMgDl?: number;
    glucoseMaxTargetMgDl?: number;
  };
  glucose?: Array<{
    valueMgDl: number;
    timestamp: number;
    meal?: string;
    note?: string;
  }>;
  meals?: Array<{
    name: string;
    carbsG: number;
    proteinG?: number;
    fatG?: number;
    calories?: number;
    timestamp: number;
    note?: string;
  }>;
  treatments?: Array<{
    treatmentType: string;
    insulinType?: string;
    medicationName?: string;
    dose: number;
    doseUnit: string;
    timestamp: number;
    notes?: string;
  }>;
}): string {
  const lines: string[] = [];
  if (ctx.summary) {
    const s = ctx.summary;
    const summaryLines: string[] = [];
    if (s.latestGlucoseMgDl != null) {
      const delta =
        s.deltaMgDl != null
          ? ` (${s.deltaMgDl >= 0 ? "+" : ""}${s.deltaMgDl} mg/dL față de anterioara)`
          : "";
      summaryLines.push(
        `Ultima glicemie: ${s.latestGlucoseMgDl} mg/dL la ${s.latestGlucoseAt ? formatTime(s.latestGlucoseAt) : "necunoscut"}${delta}`,
      );
    }
    if (
      s.glucoseMinTargetMgDl != null &&
      s.glucoseMaxTargetMgDl != null &&
      s.inRangePct != null
    ) {
      summaryLines.push(
        `Țintă glicemie: ${s.glucoseMinTargetMgDl}-${s.glucoseMaxTargetMgDl} mg/dL; în interval: ${s.inRangePct}%`,
      );
    }
    if (s.glucoseReadingsCount != null) {
      summaryLines.push(
        `Citiri glicemie: ${s.glucoseReadingsCount}${s.lowsCount != null || s.highsCount != null ? `; hipo: ${s.lowsCount ?? 0}, hiper: ${s.highsCount ?? 0}` : ""}`,
      );
    }
    if (s.sensorReadingsCount || s.lastSensorReadingMgDl != null) {
      summaryLines.push(
        `Senzor: ${s.sensorReadingsCount ?? 0} citiri; ultima ${s.lastSensorReadingMgDl ?? "?"} mg/dL${s.lastSensorReadingAt ? ` la ${formatTime(s.lastSensorReadingAt)}` : ""}`,
      );
    }
    if (s.mealsCount != null || s.totalCarbsG != null) {
      summaryLines.push(
        `Mese: ${s.mealsCount ?? 0}; carbohidrați total: ${s.totalCarbsG ?? 0}g`,
      );
    }
    if (s.treatmentsCount != null || s.totalInsulinUnits != null) {
      summaryLines.push(
        `Tratamente: ${s.treatmentsCount ?? 0}; insulină totală: ${s.totalInsulinUnits ?? 0}U`,
      );
    }
    if (summaryLines.length) {
      lines.push("Rezumat rapid (24h): " + summaryLines.join(" | "));
    }
  }
  if (ctx.glucose?.length) {
    const gl = ctx.glucose
      .sort((a, b) => a.timestamp - b.timestamp)
      .map(
        (e) =>
          `${e.valueMgDl} mg/dL la ${formatTime(e.timestamp)}${e.meal ? ` (${e.meal})` : ""}${e.note ? ` – ${e.note}` : ""}`,
      );
    lines.push("Glicemii (ultimele 24h): " + gl.join("; "));
  }
  if (ctx.meals?.length) {
    const me = ctx.meals
      .sort((a, b) => a.timestamp - b.timestamp)
      .map(
        (m) =>
          `${m.name} la ${formatTime(m.timestamp)}: ${m.carbsG}g carbohidrați${m.proteinG != null ? `, ${m.proteinG}g proteine` : ""}${m.calories != null ? `, ${m.calories} kcal` : ""}${m.note ? ` – ${m.note}` : ""}`,
      );
    lines.push("Mese (ultimele 24h): " + me.join("; "));
  }
  if (ctx.treatments?.length) {
    const tr = ctx.treatments
      .sort((a, b) => a.timestamp - b.timestamp)
      .map((t) => {
        const label =
          t.treatmentType === "insulin"
            ? `Insulină ${t.insulinType || ""} ${t.dose}${t.doseUnit}`
            : `${t.medicationName || "Medicație"} ${t.dose} ${t.doseUnit}`;
        return `${label.trim()} la ${formatTime(t.timestamp)}${t.notes ? ` – ${t.notes}` : ""}`;
      });
    lines.push("Tratamente (ultimele 24h): " + tr.join("; "));
  }
  if (lines.length === 0) return "";
  return "\n\nContext utilizator (ultimele 24 de ore):\n" + lines.join("\n");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const apiKey = Deno.env.get("OPENAI_API_KEY");
    if (!apiKey) {
      return new Response(
        JSON.stringify({
          error: "OPENAI_API_KEY nu este setat. Adaugă secretul în Supabase.",
        }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const body = await req.json().catch(() => ({}));
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const imageBase64 =
      typeof body.image_base64 === "string" ? body.image_base64 : null;
    const context24h =
      body.context_24h && typeof body.context_24h === "object"
        ? body.context_24h
        : null;

    if (!message && !imageBase64) {
      return new Response(
        JSON.stringify({ error: "Lipsește mesajul sau imaginea." }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const openai = new OpenAI({ apiKey });

    // Content: text + opțional imagine pentru model vision.
    const content: Array<
      | { type: "text"; text: string }
      | { type: "image_url"; image_url: { url: string } }
    > = [];
    if (message) {
      content.push({ type: "text", text: message });
    }
    if (imageBase64) {
      content.push({
        type: "image_url",
        image_url: { url: `data:image/jpeg;base64,${imageBase64}` },
      });
    }

    const contextBlock = context24h ? buildContext24hText(context24h) : "";
    const systemPrompt =
      `Ești un asistent AI pentru pacienți cu diabet. Răspunde în română, clar, cald și practic.

Obiectiv:
- explică pe înțelesul utilizatorului ce observi din mesaj, poză și contextul ultimelor 24h
- evidențiază tipare utile, riscuri probabile și pași practici pe termen scurt
- prioritizează răspunsuri concise, structurate și ușor de pus în practică

Reguli de siguranță:
- nu da doze exacte de insulină și nu înlocui medicul
- nu formula diagnostice
- dacă observi risc de hipo/hiperglicemie importantă sau simptome alarmante, recomandă clar contact medical/112 după caz

Stilul răspunsului:
- 3-6 bullet-uri sau paragrafe foarte scurte
- include mai întâi “Ce observ”, apoi “Ce poți face acum”
- dacă întrebarea este vagă, răspunde util și adaugă o singură întrebare de clarificare
- dacă utilizatorul trimite o poză cu mâncare, estimează prudent carbohidrații/porția și explică impactul posibil asupra glicemiei
- dacă utilizatorul întreabă despre evoluția glicemiei, folosește explicit contextul recent și menționează tendințe, nu doar valori izolate` +
      (contextBlock
        ? `${contextBlock}\n\nFolosește contextul recent pentru răspunsuri personalizate, dar păstrează răspunsul compact și orientat pe acțiuni utile.`
        : "");

    const chatCompletion = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content },
      ],
      temperature: 0.5,
      max_tokens: 700,
    });

    const reply =
      chatCompletion.choices[0]?.message?.content?.trim() ||
      "Nu am putut genera un răspuns.";

    return new Response(JSON.stringify({ response: reply }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("AI chat error:", err);
    const message = err instanceof Error ? err.message : "Eroare la AI.";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
