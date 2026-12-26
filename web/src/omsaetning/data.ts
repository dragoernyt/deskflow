// Omsætning: hent linjer fra databasen og læg dem sammen.
import { supabase } from "../supabase";

export type OLinje = { dato: string; kilde: "faktureret" | "booket" | "egen"; kunde_id: string | null; kunde: string | null;
  saelger_id: string | null; saelger: string; medie: string; produkt: string; beloeb: number };
export async function hentOmsaetning(fra: string, til: string, kunde?: string) {
  const { data, error } = await supabase.rpc("omsaetning_linjer", { p_fra: fra, p_til: til, p_kunde_id: kunde ?? null });
  if (error) throw new Error(error.message);
  return ((data ?? []) as OLinje[]).map((l) => ({ ...l, beloeb: Number(l.beloeb) }));
}
export const kr = (n: number) => Math.round(n).toLocaleString("da-DK");
export const sum = (l: OLinje[], kilde?: OLinje["kilde"]) => l.filter((x) => (kilde ? x.kilde === kilde : x.kilde !== "egen")).reduce((t, x) => t + x.beloeb, 0);
