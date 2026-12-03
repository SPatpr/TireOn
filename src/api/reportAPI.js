// =============================================================
// Ütemezhető jelentések adat-rétege.
//
// Három dolgot fed le:
//   1) elkészült jelentések listázása/olvasása (reports tábla, RLS)
//   2) jelentés készítése kézzel (generate_report RPC)
//   3) az ütemezés beállítása (report_schedules, csak tulajdonos)
//      + a jelentés kiküldése e-mailben (send-report-email Edge Function)
//
// A jelentés TARTALMA szerveroldalon áll össze (build_report_payload),
// itt csak megjelenítjük – így a mobil és a webes felület garantáltan
// UGYANAZT a jelentést mutatja, és az e-mail is ebből készül.
// =============================================================

import { t as i18nT } from "i18next";
import { supabase } from "../lib/supabase";
import { appLanguage, isMissingLanguageColumn } from "../lib/appLanguage";

// A címke és a leírás megjelenítéskor fordul (nyelvváltáskor is friss)
export const REPORT_CADENCES = [
  { key: "daily", label: "reports.daily", desc: "reports.dailyDesc" },
  { key: "weekly", label: "reports.weekly", desc: "reports.weeklyDesc" },
  { key: "monthly", label: "reports.monthly", desc: "reports.monthlyDesc" },
];

export const cadenceLabel = (key) =>
  i18nT(REPORT_CADENCES.find((c) => c.key === key)?.label ?? "reports.periodic");

// Az Edge Functionből jövő magyar hibaüzenet kibontása. A supabase-js
// csak egy általános szöveget ad ("non-2xx status code"), a valódi üzenet
// a válasz-törzsben van.
async function edgeErrorMessage(error, fallback) {
  try {
    const parsed = await error?.context?.json?.();
    if (parsed?.error) return parsed.error;
  } catch {
    // a törzs nem JSON – marad a fallback
  }
  return error?.message || fallback;
}

// ── ELKÉSZÜLT JELENTÉSEK ────────────────────────────────────
// A payload-ot szándékosan NEM hozzuk a listához (nagy lehet); a
// részletes nézet külön kéri le.
export async function listReports(limit = 30) {
  const { data, error } = await supabase
    .from("reports")
    .select("id, cadence, period_from, period_to, source, generated_at, emailed_at, emailed_to")
    .order("generated_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message || "A jelentések lekérése sikertelen.");
  return data ?? [];
}

export async function countReports() {
  const { count, error } = await supabase
    .from("reports")
    .select("id", { count: "exact", head: true });
  if (error) throw new Error(error.message || "A jelentések lekérése sikertelen.");
  return count ?? 0;
}

// Az összes jelentés lapozva, mert a szerver korlátozza az egy lekérésben kapott sorok számát.
export async function listAllReports() {
  const PAGE_SIZE = 500;
  const all = [];
  for (;;) {
    const { data, error } = await supabase
      .from("reports")
      .select("id, cadence, period_from, period_to, source, generated_at, emailed_at, emailed_to")
      .order("generated_at", { ascending: false })
      .order("id", { ascending: false })
      .range(all.length, all.length + PAGE_SIZE - 1);
    if (error) throw new Error(error.message || "A jelentések lekérése sikertelen.");
    all.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return all;
  }
}

export async function getReport(id) {
  const { data, error } = await supabase
    .from("reports")
    .select("id, cadence, period_from, period_to, source, generated_at, emailed_at, emailed_to, payload")
    .eq("id", id)
    .single();
  if (error) throw new Error(error.message || "A jelentés lekérése sikertelen.");
  return data;
}

// ── JELENTÉS KÉSZÍTÉSE (kézi) ───────────────────────────────
export async function generateReport(cadence = "weekly") {
  const { data, error } = await supabase.rpc("generate_report", { p_cadence: cadence });
  if (error) throw new Error(error.message || "A jelentés készítése sikertelen.");
  return data; // az új jelentés id-ja
}

// ── E-MAIL KIKÜLDÉS ─────────────────────────────────────────
// recipients: opcionális felülbírálás; üresen hagyva az ütemezésnél
// beállított címzettek kapják meg.
export async function emailReport(reportId, recipients = null) {
  const { data, error } = await supabase.functions.invoke("send-report-email", {
    // lang: a levél a küldő app-nyelvén megy (FIX-67)
    body: { report_id: reportId, lang: appLanguage(), ...(recipients ? { recipients } : {}) },
  });
  if (error) {
    throw new Error(await edgeErrorMessage(error, "Az e-mail küldés sikertelen."));
  }
  return data;
}

// ── ÜTEMEZÉS ────────────────────────────────────────────────
export async function getReportSchedule() {
  const { data, error } = await supabase
    .from("report_schedules")
    .select("company_id, cadence, enabled, email_recipients, last_run_at")
    .maybeSingle();
  if (error) throw new Error(error.message || "Az ütemezés lekérése sikertelen.");
  return (
    data ?? { cadence: "weekly", enabled: false, email_recipients: [], last_run_at: null }
  );
}

// Mentés – az RLS engedi csak a tulajdonosnak. A company_id-t a profilból
// vesszük, mert az upsertnek szüksége van rá (a policy is ezt ellenőrzi).
export async function saveReportSchedule(patch) {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) throw new Error("Nem vagy bejelentkezve!");

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("company_id, role")
    .eq("id", user.id)
    .single();
  if (profileError || !profile) throw new Error("Profil nem található!");
  if (profile.role !== "owner")
    throw new Error("Az ütemezést csak a tulajdonos módosíthatja!");

  // language: az ütemezett levél az utoljára mentő nyelvén megy (FIX-67)
  const row = { company_id: profile.company_id, ...patch, language: appLanguage(), updated_at: new Date().toISOString() };
  const upsert = (r) =>
    supabase
      .from("report_schedules")
      .upsert(r, { onConflict: "company_id" })
      .select("company_id, cadence, enabled, email_recipients, last_run_at")
      .single();
  let { data, error } = await upsert(row);
  if (isMissingLanguageColumn(error)) {
    const { language: _lang, ...legacy } = row;
    ({ data, error } = await upsert(legacy));
  }
  if (error) throw new Error(error.message || "Az ütemezés mentése sikertelen.");
  return data;
}

// "a@b.hu, c@d.hu" → ["a@b.hu", "c@d.hu"] (duplikáció- és üres-szűréssel)
export const parseRecipients = (text) => [
  ...new Set(
    String(text ?? "")
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean),
  ),
];

export const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
