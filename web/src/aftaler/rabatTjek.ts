import { supabase } from "../supabase";
import { datoKort } from "../format";

type Forslag = { trin_id: string; navn: string; procent: number; antal: number | null; gyldig_fra: string; nuvaerende_procent: number | null; nuvaerende: string | null };
const pct = (n: number) => `${String(Number(n)).replace(".", ",")} %`;
const FLAG_INGEN = "Kunden har ingen rabataftale";
const FLAG_HOEJERE = "Kunden kan få højere rabat";

/** Efter gem: giver aftalerne kunden en (højere) rabat? Spørg, og giv/opgradér rabatten, eller sæt et flag.
 *  Returnerer true, hvis kundens rabat blev ændret. */
export async function tjekRabat(aftaleId: string, kundeId: string): Promise<boolean> {
  const { data } = await supabase.rpc("foreslaa_rabattrin", { p_aftale_id: aftaleId });
  const f = ((data ?? []) as Forslag[])[0];
  if (!f) return false;
  const opgradering = f.nuvaerende !== null;
  const overskrift = opgradering ? FLAG_HOEJERE : FLAG_INGEN;
  const { data: aabne } = await supabase.from("aftale_noter").select("id").eq("aftale_id", aftaleId).eq("type", "flag").eq("loest", false).eq("overskrift", overskrift);
  if ((aabne ?? []).length) return false;
  const grundlag = f.antal === null ? "Aftalen er løbende hver uge"
    : `Aftalen giver ${f.antal} ${f.antal === 1 ? "annonce" : "annoncer"} i perioden`;
  const fra = datoKort(f.gyldig_fra).replace(/\.$/, "");
  const tekst = opgradering
    ? `Kunden har ${f.nuvaerende} (${pct(f.nuvaerende_procent ?? 0)}).\n\n${grundlag}, så kunden kan få "${f.navn}" (${pct(f.procent)}) fra ${fra}.\n\nVil du opgradere rabatten? Den nuværende rabat slutter dagen før.\n\nTryk Annuller for at sætte et flag i stedet.`
    : `${FLAG_INGEN}.\n\n${grundlag}, så kunden kan få "${f.navn}" (${pct(f.procent)}) fra ${fra}.\n\nVil du give kunden den rabat nu?\n\nTryk Annuller for at sætte et flag i stedet.`;
  if (window.confirm(tekst)) {
    const { error } = await supabase.rpc("opgrader_rabat", { p_kunde_id: kundeId, p_trin_id: f.trin_id, p_fra: f.gyldig_fra });
    return !error;
  }
  await supabase.from("aftale_noter").insert({ aftale_id: aftaleId, type: "flag", overskrift,
    tekst: `${grundlag}. Forslag: ${f.navn} (${pct(f.procent)})${opgradering ? ` i stedet for ${f.nuvaerende} (${pct(f.nuvaerende_procent ?? 0)})` : ""}.` });
  return false;
}
