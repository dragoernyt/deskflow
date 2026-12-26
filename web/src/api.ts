// Kald til Deskflows eget API på serveren (/api/…). Brugerens login sendes med, så databasen afgør adgangen.
import { supabase } from "./supabase";

export async function api<T>(sti: string, init?: { metode?: "GET" | "POST"; body?: unknown }): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const r = await fetch(sti, {
    method: init?.metode ?? (init?.body ? "POST" : "GET"),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  let d: unknown = null;
  try { d = await r.json(); } catch { /* ikke json */ }
  if (!r.ok) throw new Error((d as { fejl?: string } | null)?.fejl ?? (r.status === 404 || r.status === 502 ? "Serverens API svarer ikke. Er det sat op?" : `Fejl ${r.status}`));
  return d as T;
}
