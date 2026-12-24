export type Aftale = {
  id: string; ordrenummer: number | null; kunde_id: string; publikation_id: string; titel: string;
  type: "loebende" | "kampagne" | "engang"; status: "tilbud" | "accepteret" | "aktiv" | "afsluttet" | "aflyst";
  egenannonce: boolean; redaktionelt: boolean; fra_dato: string; til_dato: string | null;
  moenster: "hver" | "lige" | "ulige" | "hver2" | "hver3" | "hver4" | "valgte";
  spalter: number; hoejde_mm: number; placering_id: string; side_id: string | null; note: string;
};
export type Oekonomi = { pakkepris: number | null; fakturaplan: "samlet_start" | "delt" | "maanedlig" | "efter_tryk" | null };
export type Indrykning = {
  id: string; aftale_id?: string; udgave_id: string; tillaeg_id: string | null; loebenummer: number | null;
  afvigende: boolean; spalter: number; hoejde_mm: number; placering_id: string; side_id: string | null;
  aflyst: boolean; note: string; ny?: boolean;
};
export type Placering = { id: string; navn: string; type: "prisklasse" | "sidenavn"; foelger_id: string | null; raekkefoelge: number; aktiv: boolean };
export type UdgaveMini = { id: string; udgivelsesdato: string; aflyst: boolean; note: string; antal_sider: number | null; tillaeg: { id: string; navn: string; aflyst: boolean }[] };
export type Pris = { indrykning_id: string; brutto: number | null; samlet_rabat: number | null; netto: number | null; pris_info: string };

export const TYPER = [
  { v: "loebende", t: "Løbende aftale" }, { v: "kampagne", t: "Kampagne" }, { v: "engang", t: "Engangsannonce" },
] as const;
export const STATUSSER = [
  { v: "tilbud", t: "Tilbud" }, { v: "accepteret", t: "Accepteret" }, { v: "aktiv", t: "Aktiv" },
  { v: "afsluttet", t: "Afsluttet" }, { v: "aflyst", t: "Aflyst" },
] as const;
export const MOENSTRE = [
  { v: "hver", t: "Hver uge" }, { v: "lige", t: "Lige uger" }, { v: "ulige", t: "Ulige uger" },
  { v: "hver2", t: "Hver 2. uge" }, { v: "hver3", t: "Hver 3. uge" }, { v: "hver4", t: "Hver 4. uge" },
  { v: "valgte", t: "Valgte uger" },
] as const;
export const FAKTURAPLANER = [
  { v: "samlet_start", t: "Samlet ved start" }, { v: "delt", t: "Delt ligeligt over indrykningerne" },
  { v: "maanedlig", t: "Månedligt" }, { v: "efter_tryk", t: "Efter hver trykt annonce" },
] as const;
export const STATUS_TEKST: Record<string, string> = Object.fromEntries(STATUSSER.map((s) => [s.v, s.t]));
export const TYPE_TEKST: Record<string, string> = Object.fromEntries(TYPER.map((s) => [s.v, s.t]));

export function isoUge(dato: string) {
  const d = new Date(dato + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3);
  const f = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d.getTime() - f.getTime()) / 864e5 - 3 + ((f.getUTCDay() + 6) % 7)) / 7);
}
const mandag = (dato: string) => { const d = new Date(dato + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d; };

/** Samme regel som databasens passer_moenster() */
export function passerMoenster(m: Aftale["moenster"], fra: string, dato: string) {
  const uger = Math.round((mandag(dato).getTime() - mandag(fra).getTime()) / (7 * 864e5));
  switch (m) {
    case "hver": return true;
    case "lige": return isoUge(dato) % 2 === 0;
    case "ulige": return isoUge(dato) % 2 === 1;
    case "hver2": return uger % 2 === 0;
    case "hver3": return uger % 3 === 0;
    case "hver4": return uger % 4 === 0;
    default: return false;
  }
}

export const kr = (n: number | null | undefined) => n === null || n === undefined ? "–" : n.toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const annoncenr = (ordre: number | null, loeb: number | null) => (ordre && loeb ? `${ordre}-${String(loeb).padStart(2, "0")}` : "ny");
