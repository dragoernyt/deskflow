// Byline: tekster til avisen. Fælles typer og hjælpere.
export const STATUSSER = [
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

export const KATEGORIER = [
  { kode: "nyhed", navn: "Nyhed", side: "nyhed" },
  { kode: "erhverv", navn: "Erhverv", side: "bloed" },
  { kode: "kultur", navn: "Kultur", side: "bloed" },
  { kode: "sport", navn: "Sport", side: "bloed" },
  { kode: "portraet", navn: "Portræt", side: "bloed" },
  { kode: "bloed", navn: "Blød", side: "bloed" },
  { kode: "nyhed_bloed", navn: "Nyhed/blød", side: "begge" },
  { kode: "debat", navn: "Dragørdebatten", side: "begge" },
] as const;
export type Kategori = (typeof KATEGORIER)[number]["kode"];
export const kategoriNavn = (k: string | null) => KATEGORIER.find((x) => x.kode === k)?.navn ?? "";

export type Tekst = {
  id: string; publikation_id: string; titel: string; journalist_id: string | null; kategori: Kategori | null; status: Status;
  hoved_id: string | null; bogstav: string | null;
  udgave_id: string | null; sidenummer: number | null; sideplads?: "venstre" | "hoejre" | null; til_side: number | null; cm_til_side: number | null; nummer: number | null;
  broedtekst_cm: number | null; andet_cm: number | null; rigtig_cm: number | null; vent: boolean; kommentar: string;
  saet_op_som: string | null; saet_op_udgave_id: string | null;
  cms_id: string | null; cms_url: string | null; cms_status: string | null; cms_planlagt: string | null; cms_udgivet: string | null; cms_visninger: number | null;
  oprettet: string; opdateret: string;
};
export const TEKST_FELTER = "id, publikation_id, titel, journalist_id, kategori, status, hoved_id, bogstav, udgave_id, sidenummer, sideplads, til_side, cm_til_side, nummer, broedtekst_cm, andet_cm, rigtig_cm, vent, kommentar, saet_op_som, saet_op_udgave_id, cms_id, cms_url, cms_status, cms_planlagt, cms_udgivet, cms_visninger, oprettet, opdateret";

const n = (v: number | string | null | undefined) => (v == null || v === "" ? null : Number(v));
/** Estimeret = brødtekst + andet */
export const estimeret = (t: Pick<Tekst, "broedtekst_cm" | "andet_cm">) => {
  const b = n(t.broedtekst_cm), a = n(t.andet_cm);
  return b == null && a == null ? null : (b ?? 0) + (a ?? 0);
};
/** Den størrelse, der regnes med: rigtig, ellers estimeret */
export const brugtCm = (t: Pick<Tekst, "broedtekst_cm" | "andet_cm" | "rigtig_cm">) => n(t.rigtig_cm) ?? estimeret(t) ?? 0;
export const cm = (v: number | null | undefined) => (v == null ? "" : Math.round(v).toLocaleString("da-DK"));
/** Med én decimal (beregnerne) */
export const cm1 = (v: number | null | undefined) => (v == null ? "" : v.toLocaleString("da-DK", { maximumFractionDigits: 1 }));
/** Hvor mange cm af teksten der står på side n. En tekst over et opslag (fx 4–5) deles: højre side får det, man har skrevet, ellers halvdelen. */
export function cmPaaSide(t: Pick<Tekst, "broedtekst_cm" | "andet_cm" | "rigtig_cm" | "sidenummer" | "til_side" | "cm_til_side">, side: number) {
  const alt = brugtCm(t);
  if (!t.til_side) return t.sidenummer === side ? alt : 0;
  const hoejre = Math.min(alt, n(t.cm_til_side) ?? alt / 2);
  return t.sidenummer === side ? alt - hoejre : t.til_side === side ? hoejre : 0;
}
/** Siden som tekst: "4" eller "4–5" */
export const sideTekst = (t: Pick<Tekst, "sidenummer" | "til_side">) => (t.sidenummer ? (t.til_side ? `${t.sidenummer}–${t.til_side}` : String(t.sidenummer)) : "");
/** Tekstnummeret som i arket: nr. 10 i uge 37 = 1037. I en serie med bogstav: 1037A, 1037B … */
export const tekstnr = (nr: number | null, uge: number | null, bogstav?: string | null) => (nr == null || uge == null ? "" : `${String(nr).padStart(2, "0")}${String(uge).padStart(2, "0")}${bogstav ?? ""}`);

/** Opslaget, en side hører til: side 1 alene, så 2–3, 4–5 … */
export const opslagFor = (side: number) => (side === 1 ? 0 : Math.floor(side / 2));

/** Advarsler for en tekst (orange): forkert slags side og en serie, der er delt over flere uger eller opslag */
export function advarsler(t: Tekst, alle: Tekst[], detSker: number | null): string[] {
  const a: string[] = [];
  const k = KATEGORIER.find((x) => x.kode === t.kategori);
  if (k && t.sidenummer && detSker) {
    if (k.side === "nyhed" && t.sidenummer >= detSker) a.push(`Nyhed på en blød side (side ${t.sidenummer}; de bløde sider starter ved Det sker, side ${detSker})`);
    if (k.side === "bloed" && t.sidenummer < detSker) a.push(`${k.navn} på en nyhedsside (side ${t.sidenummer}; de bløde sider starter ved Det sker, side ${detSker})`);
  }
  const hoved = t.hoved_id ? alle.find((x) => x.id === t.hoved_id) : t.bogstav ? t : null;
  if (hoved) {
    const serie = alle.filter((x) => x.id === hoved.id || x.hoved_id === hoved.id);
    if (t.hoved_id && hoved.udgave_id !== t.udgave_id) a.push(`Serien er delt: ${hoved.bogstav ?? "A"}-teksten står i en anden uge`);
    if (!t.hoved_id && serie.some((x) => x.udgave_id !== t.udgave_id)) a.push("Serien er delt: en B- eller C-tekst står i en anden uge");
    const sider = serie.filter((x) => x.udgave_id === t.udgave_id && x.sidenummer).map((x) => opslagFor(x.sidenummer!));
    if (t.sidenummer && new Set(sider).size > 1) a.push("Serien står ikke på samme opslag");
  }
  return a;
}

export type BylineIndstillinger = { avishoved_cm: number; plan_url: string; cms_url: string };
export const STANDARD_INDSTILLINGER: BylineIndstillinger = { avishoved_cm: 38.4, plan_url: "", cms_url: "" };
