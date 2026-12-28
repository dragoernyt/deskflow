// Kald til billedtjenesten (Studio) på serveren: /api/studio/…
// Brugerens login sendes med. Billedtjenesten tjekker selv rollerne i Deskflows database.
import { supabase } from "../supabase";

export const STUDIO_API = "/api/studio";

async function token() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? "";
}

export async function studio<T>(sti: string, init?: { metode?: "GET" | "POST" | "DELETE"; form?: FormData | Record<string, string> }): Promise<T> {
  let body: FormData | undefined;
  if (init?.form instanceof FormData) body = init.form;
  else if (init?.form) { body = new FormData(); for (const [k, v] of Object.entries(init.form)) body.append(k, v); }
  let r: Response;
  try {
    r = await fetch(`${STUDIO_API}${sti}`, {
      method: init?.metode ?? (body ? "POST" : "GET"),
      headers: { Authorization: `Bearer ${await token()}` },
      body,
    });
  } catch {
    throw new Error("Ingen forbindelse til billedtjenesten. Tjek din internetforbindelse.");
  }
  let d: unknown = null;
  try { d = await r.json(); } catch { /* ikke json */ }
  if (!r.ok) {
    const detail = (d as { detail?: unknown } | null)?.detail;
    throw new Error(typeof detail === "string" ? detail
      : r.status === 404 || r.status === 502 ? "Billedtjenesten svarer ikke. Er den sat op på serveren?" : `Fejl ${r.status}`);
  }
  return d as T;
}

export type StudioBruger = { id: string; email: string; confirmed_at: string | null; created_at: string };
