export type Status = "mangler_materiale" | "kunde_rykket" | "materiale_modtaget" | "egen_korrektur" | "korrektur_sendt" | "kunde_godkendt";
export type Annoncetype = "skal_laves" | "gentager" | "faerdigt_materiale";

export const STATUSSER: { v: Status; t: string }[] = [
  { v: "mangler_materiale", t: "Mangler materiale" },
  { v: "kunde_rykket", t: "Kunde rykket" },
  { v: "materiale_modtaget", t: "Materiale modtaget" },
  { v: "egen_korrektur", t: "Egen korrektur" },
  { v: "korrektur_sendt", t: "Korrektur sendt" },
  { v: "kunde_godkendt", t: "Kunde godkendt" },
];
export const STATUS_NAVN = Object.fromEntries(STATUSSER.map((s) => [s.v, s.t])) as Record<Status, string>;
export const ANNONCETYPER: { v: Annoncetype; t: string }[] = [
  { v: "skal_laves", t: "Skal laves" },
  { v: "gentager", t: "Gentager" },
  { v: "faerdigt_materiale", t: "Færdigt materiale" },
];

/** Flag for en annonce: gul 24 timer før deadline, rød ved deadline (kun annoncer, der skal laves og mangler materiale) */
export function materialeFlag(x: { annoncetype: Annoncetype; status: Status; aflyst?: boolean }, deadline: string | null, egen = false): "gul" | "roed" | null {
  if (!deadline || egen || x.aflyst || x.annoncetype === "gentager") return null;
  if (x.status !== "mangler_materiale" && x.status !== "kunde_rykket") return null;
  const d = new Date(deadline).getTime(), nu = Date.now();
  if (nu >= d) return "roed";
  if (nu >= d - 24 * 3600e3) return "gul";
  return null;
}

/** "torsdag 31. dec. kl. 12.00" */
export function deadlineTekst(d: string) {
  const x = new Date(d);
  return `${x.toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "short", timeZone: "Europe/Copenhagen" })} kl. ${x.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Copenhagen" })}`;
}
