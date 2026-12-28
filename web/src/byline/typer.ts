// Byline: tekster til avisen. Fælles typer og hjælpere.
export const STATUSSER = [
  { kode: "ide", navn: "Idé", farve: "#8a8f98" },
  { kode: "journalist", navn: "Journalist", farve: "#1d5bd8" },
  { kode: "redaktoer", navn: "Redaktør", farve: "#7a3fd1" },
  { kode: "korrektur", navn: "Korrektur", farve: "#b54708" },
  { kode: "retur", navn: "Retur til journalist", farve: "#c1272d" },
  { kode: "xml", navn: "XML", farve: "#0f7d72" },
  { kode: "klar", navn: "Klar til tryk", farve: "#27824f" },
] as const;
export type Status = (typeof STATUSSER)[number]["kode"];
export const statusNavn = (s: string) => STATUSSER.find((x) => x.kode === s)?.navn ?? s;
export const statusFarve = (s: string) => STATUSSER.find((x) => x.kode === s)?.farve ?? "#8a8f98";

export type Tekst = {
  id: string; publikation_id: string; titel: string; journalist_id: string | null; prioritet: "A" | "B" | "C" | null; status: Status;
  udgave_id: string | null; sidenummer: number | null; nummer: number | null;
  broedtekst_cm: number | null; andet_cm: number | null; rigtig_cm: number | null; vent: boolean; kommentar: string;
  saet_op_som: string | null; saet_op_udgave_id: string | null;
  cms_id: string | null; cms_url: string | null; cms_status: string | null; cms_planlagt: string | null; cms_udgivet: string | null; cms_visninger: number | null;
  oprettet: string; opdateret: string;
};
export const TEKST_FELTER = "id, publikation_id, titel, journalist_id, prioritet, status, udgave_id, sidenummer, nummer, broedtekst_cm, andet_cm, rigtig_cm, vent, kommentar, saet_op_som, saet_op_udgave_id, cms_id, cms_url, cms_status, cms_planlagt, cms_udgivet, cms_visninger, oprettet, opdateret";

const n = (v: number | string | null | undefined) => (v == null || v === "" ? null : Number(v));
/** Estimeret = brødtekst + andet */
export const estimeret = (t: Pick<Tekst, "broedtekst_cm" | "andet_cm">) => {
  const b = n(t.broedtekst_cm), a = n(t.andet_cm);
  return b == null && a == null ? null : (b ?? 0) + (a ?? 0);
};
/** Den størrelse, der regnes med: rigtig, ellers estimeret */
export const brugtCm = (t: Pick<Tekst, "broedtekst_cm" | "andet_cm" | "rigtig_cm">) => n(t.rigtig_cm) ?? estimeret(t) ?? 0;
export const cm = (v: number | null | undefined) => (v == null ? "" : v.toLocaleString("da-DK", { maximumFractionDigits: 1 }));
/** Tekstnummeret som i arket: nr. 10 i uge 37 = 1037 */
export const tekstnr = (nr: number | null, uge: number | null) => (nr == null || uge == null ? "" : `${String(nr).padStart(2, "0")}${String(uge).padStart(2, "0")}`);

export type BylineIndstillinger = { avishoved_cm: number; plan_url: string; cms_url: string };
export const STANDARD_INDSTILLINGER: BylineIndstillinger = { avishoved_cm: 38.4, plan_url: "", cms_url: "" };
