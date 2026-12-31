import type { Annoncetype, Status } from "./status";
export type Aftale = {
  id: string; ordrenummer: number | null; kunde_id: string; publikation_id: string; titel: string; importeret_fra?: string | null;
  type: "loebende" | "kampagne" | "engang"; status: "tilbud" | "accepteret" | "aktiv" | "afsluttet" | "aflyst";
  egenannonce: boolean; fyldannonce?: boolean; rubrik_linjer?: number | null; redaktionelt: boolean; print: boolean; saelger_id: string | null; fra_dato: string; til_dato: string | null;
  moenster: "hver" | "lige" | "ulige" | "hver2" | "hver3" | "hver4" | "foerste_md" | "sidste_md" | "foerste_sidste_md" | "valgte";
  spalter: number; hoejde_mm: number; placering_id: string; side_id: string | null; note: string;
};
export type Oekonomi = { pakkepris: number | null; fakturaplan: "samlet_start" | "delt" | "maanedlig" | "efter_tryk" | null };
export type Indrykning = {
  id: string; aftale_id?: string; udgave_id: string; tillaeg_id: string | null; loebenummer: number | null;
  afvigende: boolean; spalter: number; hoejde_mm: number; placering_id: string; side_id: string | null;
  sidenummer: number | null; status: Status; annoncetype: Annoncetype; aflyst: boolean; note: string; ny?: boolean;
};
export type Placering = { id: string; navn: string; type: "prisklasse" | "sidenavn"; foelger_id: string | null; raekkefoelge: number; aktiv: boolean;
  position_type: "fast" | "fra_bagside" | "midt" | "ingen"; position: number };

/** Sidenummer for en placering i en avis med et bestemt antal sider (samme regel som i databasen) */
export function sideFor(p: Pick<Placering, "position_type" | "position">, antal: number): number | null {
  if (p.position_type === "fast") return p.position;
  if (p.position_type === "fra_bagside") return antal + 1 - p.position;
  if (p.position_type === "midt") return Math.floor(antal / 2) + p.position;
  return null;
}

export type UdgaveSide = { udgave_id: string; placering_id: string; sidenummer: number };
/** Navngivne sider, der er flyttet i en bestemt udgave (Indstilles i Avisen), bliver faste sider i den udgave */
export function medUdgaveSider<T extends Pick<Placering, "id" | "position_type" | "position">>(placeringer: T[], sider: UdgaveSide[] | undefined, udgaveId?: string): T[] {
  const egne = (sider ?? []).filter((s) => !udgaveId || s.udgave_id === udgaveId);
  if (!egne.length) return placeringer;
  return placeringer.map((p) => { const o = egne.find((s) => s.placering_id === p.id); return o ? { ...p, position_type: "fast" as const, position: o.sidenummer } : p; });
}
/** Siden, Det sker-siden står på i avisen. Sider før den er nyhedssider, den og resten er bløde sider */
export function detSkerSide(placeringer: Placering[], antal: number): number | null {
  const p = placeringer.find((x) => x.aktiv && /^det sker/i.test(x.navn));
  return p ? sideFor(p, antal) : null;
}

/** Alle sider i en avis med navn, fx "Side 10 · Kommunesiden" */
export function sideListe(placeringer: Placering[], antal: number) {
  const navne = new Map<number, string>();
  for (const p of placeringer.filter((x) => x.aktiv)) {
    const n = sideFor(p, antal);
    if (n && n >= 1 && n <= antal && p.navn !== `Side ${n}` && !navne.has(n)) navne.set(n, p.navn);
  }
  return Array.from({ length: antal }, (_, i) => ({ nr: i + 1, tekst: `Side ${i + 1}${navne.has(i + 1) ? ` · ${navne.get(i + 1)}` : ""}` }));
}

/** De sider, en sælger må vælge ud fra den købte placering. Fri placering: alle. Højreside: ulige fra side 3. Fast side: kun den. */
export function tilladteSider(koebt: Placering | undefined, antal: number): number[] {
  const alle = Array.from({ length: antal }, (_, i) => i + 1);
  if (!koebt) return alle;
  const fast = sideFor(koebt, antal);
  if (fast) return [fast];
  if (koebt.navn === "Højreside") return alle.filter((n) => n % 2 === 1 && n >= 3);
  return alle;
}
export type UdgaveMini = { id: string; udgivelsesdato: string; aflyst: boolean; note: string; antal_sider: number | null; deadline: string | null; tillaeg: { id: string; navn: string; aflyst: boolean }[] };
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
  { v: "foerste_md", t: "Første uge i måneden" }, { v: "sidste_md", t: "Sidste uge i måneden" },
  { v: "foerste_sidste_md", t: "Første og sidste uge i måneden" },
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

/** Avisens nummer: uge og år, fx "0127" for uge 1 i 2027 (undgår forvirring om årstal) */
export function avisNr(dato: string) {
  if (!dato) return "";
  const d = new Date(dato + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3);
  return String(isoUge(dato)).padStart(2, "0") + String(d.getUTCFullYear()).slice(2);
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
    case "foerste_md": return foersteIMd(dato);
    case "sidste_md": return sidsteIMd(dato);
    case "foerste_sidste_md": return foersteIMd(dato) || sidsteIMd(dato);
    default: return false;
  }
}

export const kr = (n: number | null | undefined) => n === null || n === undefined ? "–" : n.toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const annoncenr = (ordre: number | null, loeb: number | null) => (ordre && loeb ? `${ordre}-${String(loeb).padStart(2, "0")}` : "ny");

const foersteIMd = (dato: string) => Number(dato.slice(8, 10)) <= 7;
const sidsteIMd = (dato: string) => { const d = new Date(dato + "T12:00:00Z"); const e = new Date(d.getTime() + 7 * 864e5); return e.getUTCMonth() !== d.getUTCMonth(); };

/** Typen følger perioden (som i databasen): ingen slut = løbende, samme uge = engangsannonce, ellers kampagne */
export function typeFraPeriode(fra: string, til: string | null): Aftale["type"] {
  if (!til) return "loebende";
  const m = (x: string) => { const d = new Date(x + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
  return m(fra) === m(til) ? "engang" : "kampagne";
}
