export type Kategori = "erhverv" | "privat" | "doedsannonce";

export type Kunde = {
  id: string;
  kundenummer: number | null;
  kategori: Kategori;
  gammelt_kundenummer: string;
  dublet_kundenumre: string;
  navn: string;
  adresse: string; adresse2: string; postnr: string; by: string;
  telefon: string; mobil: string; email: string; hjemmeside: string;
  cvr: string; ean: string; pnummer: string;
  reklamebeskyttet: boolean | null;
  omraade: "Dragør" | "Amager" | "Andet" | null;
  medie: "dragoer-nyt" | "amager-nyt" | "begge";
  kilde_id: string | null;
  saelger_id: string | null;
  ansvarlig_id: string | null;
  status: "emne" | "aaben" | "lukket";
  materialenoter: string;
  kommentar: string;
  faktura_email: string;
  faktureringsinterval: "uge" | "maaned" | "kvartal";
  betalingsbetingelser: string;
  economic_kundenummer: number | null;
  economic_kundegruppe: string;
  anden_betaler_id: string | null;
  fast_side_id: string | null;
  samtykke_markedsfoering: boolean;
  samtykke_dato: string | null;
  oprettet?: string;
  oprettet_af?: string | null;
};

export type Kontakt = {
  id: string; kunde_id?: string; navn: string; rolle: string; email: string; telefon: string;
  hovedkontakt: boolean; faar_rykkere: boolean; godkender_korrektur: boolean; faar_fakturaer: boolean;
  foretrukken_kontakt: "mail" | "telefon" | null; tone: "venlig" | "neutral" | "formel"; note: string; ny?: boolean;
};

export type Betaler = {
  id: string; navn: string; adresse: string; postnr: string; by: string;
  faktura_email: string; cvr: string; ean: string; economic_kundenummer: number | null; ny?: boolean;
};

export type Rabat = {
  id: string; trin_id: string | null; procent: number | null; gyldig_fra: string; gyldig_til: string | null;
  betegnelse: string; ny?: boolean;
};

export type Trin = {
  id: string; navn: string; antal_indrykninger: number | null; periode_maaneder: number; raekkefoelge: number; aktiv: boolean;
  satser: { procent: number; gyldig_fra: string }[];
};

/** Procentsats for et trin på en dato (seneste gyldig-fra før eller på datoen) */
export function trinProcent(t: Trin | undefined, dato: string) {
  if (!t) return 0;
  const s = [...t.satser].filter((x) => x.gyldig_fra <= dato).sort((a, b) => b.gyldig_fra.localeCompare(a.gyldig_fra))[0];
  return s ? Number(s.procent) : 0;
}

/** Samme regel som databasens gaeldende_rabat: manuel rabat går forud for rabataftale */
export function gaeldendeRabat(rabatter: Rabat[], trin: Trin[], dato: string) {
  const aktiv = (r: Rabat) => r.gyldig_fra <= dato && (!r.gyldig_til || r.gyldig_til >= dato);
  const nyest = (a: Rabat, b: Rabat) => b.gyldig_fra.localeCompare(a.gyldig_fra);
  const manuel = rabatter.filter((r) => r.procent !== null && aktiv(r)).sort(nyest)[0];
  if (manuel) return { procent: Number(manuel.procent), kilde: "Manuel rabat" };
  const aftale = rabatter.filter((r) => r.trin_id && aktiv(r)).sort(nyest)[0];
  if (aftale) {
    const t = trin.find((x) => x.id === aftale.trin_id);
    return { procent: trinProcent(t, dato), kilde: t?.navn ?? "Rabataftale" };
  }
  return { procent: 0, kilde: "" };
}

export const STATUS_TEKST: Record<string, string> = { emne: "Emne", aaben: "Kunde", lukket: "Lukket" };

export type Journal = {
  id: string; kunde_id: string; type: "journal" | "salg"; tekst: string; kontaktperson_id: string | null;
  bruger_id: string | null; tidspunkt: string; paamindelse: string | null; paamindelse_klaret: boolean;
};

export type Valg = { id: string; liste: "branche" | "anledning" | "kilde"; navn: string; raekkefoelge: number; aktiv: boolean };
export type Saelger = { id: string; fulde_navn: string; initialer: string };

export const KATEGORIER: { v: Kategori; t: string }[] = [
  { v: "erhverv", t: "Erhverv" }, { v: "privat", t: "Privat (småannoncer)" }, { v: "doedsannonce", t: "Dødsannonce" },
];
export const KATEGORI_KORT: Record<Kategori, string> = { erhverv: "Erhverv", privat: "Privat", doedsannonce: "Dødsannonce" };

export const SALGSSTATUS = [
  { v: "emne", t: "Emne" }, { v: "kontaktet", t: "Kontaktet" }, { v: "tilbud_sendt", t: "Tilbud sendt" },
  { v: "vundet", t: "Vundet" }, { v: "tabt", t: "Tabt" }, { v: "ikke_nu", t: "Ikke nu" },
] as const;
export const SALGSSTATUS_TEKST: Record<string, string> = Object.fromEntries(SALGSSTATUS.map((s) => [s.v, s.t]));

export const MEDIER = [
  { v: "dragoer-nyt", t: "Dragør Nyt" }, { v: "amager-nyt", t: "Amager Nyt" }, { v: "begge", t: "Begge" },
] as const;

export const tomKunde = (): Kunde => ({
  id: "", kundenummer: null, kategori: "erhverv", gammelt_kundenummer: "", dublet_kundenumre: "", navn: "",
  adresse: "", adresse2: "", postnr: "", by: "", telefon: "", mobil: "", email: "", hjemmeside: "",
  cvr: "", ean: "", pnummer: "", reklamebeskyttet: null, omraade: null, medie: "dragoer-nyt",
  kilde_id: null, saelger_id: null, ansvarlig_id: null, status: "aaben", materialenoter: "", kommentar: "",
  faktura_email: "", faktureringsinterval: "maaned", betalingsbetingelser: "",
  economic_kundenummer: null, economic_kundegruppe: "", anden_betaler_id: null, fast_side_id: null,
  samtykke_markedsfoering: false, samtykke_dato: null,
});

export const tomKontakt = (): Kontakt => ({
  id: "ny-" + crypto.randomUUID(), navn: "", rolle: "", email: "", telefon: "",
  hovedkontakt: false, faar_rykkere: false, godkender_korrektur: false, faar_fakturaer: false,
  foretrukken_kontakt: null, tone: "neutral", note: "", ny: true,
});

/** Kolonner der gemmes på kunden (alt undtagen id og systemfelter) */
export const KUNDE_FELTER = [
  "kategori", "gammelt_kundenummer", "dublet_kundenumre", "navn", "adresse", "adresse2", "postnr", "by", "telefon", "mobil", "email",
  "hjemmeside", "cvr", "ean", "pnummer", "reklamebeskyttet", "omraade", "medie", "kilde_id", "saelger_id", "ansvarlig_id", "status",
  "materialenoter", "kommentar", "faktura_email", "faktureringsinterval", "betalingsbetingelser",
  "economic_kundenummer", "economic_kundegruppe", "anden_betaler_id", "fast_side_id", "samtykke_markedsfoering",
] as const;
