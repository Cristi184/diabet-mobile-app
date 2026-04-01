/**
 * Builds an HTML document from exported user data for PDF generation (expo-print).
 * Inline styles for compatibility with PDF renderer.
 */

import type { ExportedUserData } from "@/lib/api";

const fontFamily = "'Segoe UI', system-ui, sans-serif";

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("ro-RO", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return iso.slice(0, 10);
  }
}

function fmtDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("ro-RO", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function sectionTitle(title: string): string {
  return `
    <h2 style="font-family:${fontFamily};font-size:16px;font-weight:700;color:#0a5a7a;margin:20px 0 10px 0;padding-bottom:4px;border-bottom:2px solid #0a5a7a;">
      ${escapeHtml(title)}
    </h2>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function row(cells: string[]): string {
  return `<tr>${cells.map((c) => `<td style="padding:6px 10px;border-bottom:1px solid #eee;">${c}</td>`).join("")}</tr>`;
}

export function exportedDataToHtml(data: ExportedUserData): string {
  const {
    profile,
    glucose_readings,
    meals,
    lab_results,
    treatment_logs,
    treatment_plans,
    treatment_items,
    consents,
    invite_codes,
  } = data;

  const profileRows = Object.entries(profile || {})
    .filter(([, v]) => v != null && v !== "")
    .map(([k, v]) => {
      const val = typeof v === "object" ? JSON.stringify(v) : String(v);
      return row([escapeHtml(String(k)), escapeHtml(val)]);
    })
    .join("");

  const glucoseRows = glucose_readings.length
    ? glucose_readings
        .slice(0, 500)
        .map((r) =>
          row([
            fmtDate(r.date),
            String(r.value),
            (r.meal_tag ?? "—") as string,
            (r.notes ?? "—") as string,
          ]),
        )
        .join("")
    : row(["—", "—", "—", "Nicio înregistrare"]);

  const mealRows = meals.length
    ? meals
        .slice(0, 300)
        .map((m) =>
          row([
            fmtDate(m.date),
            escapeHtml(m.name),
            String(m.carbs),
            [m.protein, m.fat, m.calories].filter(Boolean).join(" / ") || "—",
          ]),
        )
        .join("")
    : row(["—", "—", "—", "Nicio înregistrare"]);

  const labRows = lab_results.length
    ? lab_results
        .slice(0, 300)
        .map((r) =>
          row([
            fmtDate(r.date),
            escapeHtml(r.test_name),
            escapeHtml(r.value),
            (r.notes ?? "—") as string,
          ]),
        )
        .join("")
    : row(["—", "—", "—", "Nicio înregistrare"]);

  const treatmentRows = treatment_logs.length
    ? treatment_logs
        .slice(0, 300)
        .map((t) =>
          row([
            fmtDateTime(t.timestamp),
            t.treatment_type,
            (t.insulin_type ?? t.medication_name ?? "—") as string,
            `${t.dose} ${t.dose_unit}`,
            (t.notes ?? "—") as string,
          ]),
        )
        .join("")
    : row(["—", "—", "—", "—", "Nicio înregistrare"]);

  const planRows = treatment_plans.length
    ? treatment_plans
        .map((p) =>
          row([
            escapeHtml(p.title),
            fmtDate(p.start_date),
            p.end_date ? fmtDate(p.end_date) : "—",
            p.is_active ? "Da" : "Nu",
          ]),
        )
        .join("")
    : row(["—", "—", "—", "Niciun plan"]);

  const itemRows = treatment_items.length
    ? treatment_items
        .slice(0, 200)
        .map((i) =>
          row([
            i.type,
            escapeHtml(i.name),
            escapeHtml(i.dosage),
            escapeHtml(i.frequency),
            (i.time_of_day ?? "—") as string,
          ]),
        )
        .join("")
    : row(["—", "—", "—", "—", "Niciun element"]);

  const consentRows = consents.length
    ? consents
        .map((c) =>
          row([
            c.consent_type,
            c.version,
            fmtDateTime(c.granted_at),
            c.withdrawn_at ? fmtDateTime(c.withdrawn_at) : "Activ",
          ]),
        )
        .join("")
    : row(["—", "—", "—", "—"]);

  const inviteRows = invite_codes.length
    ? invite_codes
        .slice(0, 50)
        .map((c) => row([c.code, fmtDate(c.expires_at), c.used ? "Da" : "Nu"]))
        .join("")
    : row(["—", "—", "Niciun cod"]);

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Export date personale – Glucontrol</title>
</head>
<body style="font-family:${fontFamily};font-size:13px;line-height:1.4;color:#222;max-width:800px;margin:0 auto;padding:24px;">
  <h1 style="font-size:22px;font-weight:800;color:#0a5a7a;margin:0 0 8px 0;">Export date personale</h1>
  <p style="color:#666;margin:0 0 24px 0;">Glucontrol · Generat: ${fmtDateTime(data.exported_at)} · ID utilizator: ${escapeHtml(data.user_id.slice(0, 8))}…</p>

  ${sectionTitle("Profil")}
  <table style="width:100%;border-collapse:collapse;">
    <thead><tr><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Câmp</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Valoare</th></tr></thead>
    <tbody>${profileRows}</tbody>
  </table>

  ${sectionTitle("Măsurători glucoză")}
  <table style="width:100%;border-collapse:collapse;">
    <thead><tr><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Data</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Valoare</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Context</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Note</th></tr></thead>
    <tbody>${glucoseRows}</tbody>
  </table>
  ${glucose_readings.length > 500 ? `<p style="font-size:11px;color:#666;">Afișate primele 500 din ${glucose_readings.length}.</p>` : ""}

  ${sectionTitle("Mese")}
  <table style="width:100%;border-collapse:collapse;">
    <thead><tr><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Data</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Denumire</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Glucide (g)</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Altele</th></tr></thead>
    <tbody>${mealRows}</tbody>
  </table>
  ${meals.length > 300 ? `<p style="font-size:11px;color:#666;">Afișate primele 300 din ${meals.length}.</p>` : ""}

  ${sectionTitle("Rezultate analize")}
  <table style="width:100%;border-collapse:collapse;">
    <thead><tr><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Data</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Analiză</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Valoare</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Note</th></tr></thead>
    <tbody>${labRows}</tbody>
  </table>
  ${lab_results.length > 300 ? `<p style="font-size:11px;color:#666;">Afișate primele 300 din ${lab_results.length}.</p>` : ""}

  ${sectionTitle("Jurnal tratament (insulină / medicamente)")}
  <table style="width:100%;border-collapse:collapse;">
    <thead><tr><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Data & oră</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Tip</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Medicament / tip insulină</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Doză</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Note</th></tr></thead>
    <tbody>${treatmentRows}</tbody>
  </table>
  ${treatment_logs.length > 300 ? `<p style="font-size:11px;color:#666;">Afișate primele 300 din ${treatment_logs.length}.</p>` : ""}

  ${sectionTitle("Planuri de tratament")}
  <table style="width:100%;border-collapse:collapse;">
    <thead><tr><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Titlu</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Început</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Sfârșit</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Activ</th></tr></thead>
    <tbody>${planRows}</tbody>
  </table>

  ${sectionTitle("Elemente plan tratament")}
  <table style="width:100%;border-collapse:collapse;">
    <thead><tr><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Tip</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Nume</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Dozaj</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Frecvență</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Oră</th></tr></thead>
    <tbody>${itemRows}</tbody>
  </table>
  ${treatment_items.length > 200 ? `<p style="font-size:11px;color:#666;">Afișate primele 200 din ${treatment_items.length}.</p>` : ""}

  ${sectionTitle("Consimțământ")}
  <table style="width:100%;border-collapse:collapse;">
    <thead><tr><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Tip</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Versiune</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Acordat la</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Retras la</th></tr></thead>
    <tbody>${consentRows}</tbody>
  </table>

  ${sectionTitle("Coduri invitație")}
  <table style="width:100%;border-collapse:collapse;">
    <thead><tr><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Cod</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Expiră</th><th style="text-align:left;padding:6px 10px;background:#f0f7fa;">Folosit</th></tr></thead>
    <tbody>${inviteRows}</tbody>
  </table>

  <p style="margin-top:32px;font-size:11px;color:#888;">Acest document a fost generat la cererea ta (export date personale, GDPR). Glucontrol · glucocontrol.ro</p>
</body>
</html>`;
}
