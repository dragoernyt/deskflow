import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const configOk = Boolean(url && key);

export const supabase = createClient(url || "http://invalid.local", key || "missing", {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

export const deskflowEnv = import.meta.env.VITE_DESKFLOW_ENV || "prod";
export const studioUrl = import.meta.env.VITE_STUDIO_URL || "/studio/";
