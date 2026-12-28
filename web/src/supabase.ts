import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const configOk = Boolean(url && key);

// Kommer man fra et link i en mail (invitation eller ny adgangskode), skal man vælge en adgangskode.
// Læses, før Supabase selv fjerner oplysningerne fra adressen.
export const NY_KODE = "deskflow-ny-adgangskode";
export let linkFejl: string | null = null;
try {
  const p = new URLSearchParams(window.location.hash.replace(/^#/, "") + "&" + window.location.search.replace(/^\?/, ""));
  const type = p.get("type");
  if (type === "invite" || type === "recovery") sessionStorage.setItem(NY_KODE, type);
  if (p.get("error_code") || p.get("error")) {
    linkFejl = p.get("error_code") === "otp_expired"
      ? "Linket i mailen er udløbet eller allerede brugt. Bed en administrator om en ny invitation, eller brug Glemt adgangskode."
      : "Linket i mailen virkede ikke. Bed en administrator om en ny invitation, eller brug Glemt adgangskode.";
    history.replaceState(null, "", window.location.pathname);
  }
} catch { /* ingen adresse at læse (test) */ }

export const supabase = createClient(url || "http://invalid.local", key || "missing", {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

export const deskflowEnv = import.meta.env.VITE_DESKFLOW_ENV || "prod";
