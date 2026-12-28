// Billed- og rubrikberegneren fra ugearket (fanen Tekster).
export const BILLEDFORMATER = [
  { navn: "Standard (4:3)", faktor: 0.75 },
  { navn: "Landskab (3:2)", faktor: 0.6667 },
  { navn: "Kvadratisk (1:1)", faktor: 1 },
  { navn: "Portræt (3:4)", faktor: 1.333 },
  { navn: "Højformat (2:3)", faktor: 1.5 },
  { navn: "Panorama (16:9)", faktor: 0.5625 },
];
/** Bredde i mm for 1–8 spalter (41 mm spalter, 4 mm mellemrum, som i arket) */
export const SPALTEBREDDE = [41, 86, 131, 176, 221, 266, 311, 356];
/** Et billede i spalte-cm: bredde × formatets højde/bredde × spalter / 10 (afrundet) */
export function billedeCm(format: string, spalter: number) {
  const f = BILLEDFORMATER.find((x) => x.navn === format)?.faktor;
  if (!f || spalter < 1 || spalter > 8) return 0;
  return Math.round((SPALTEBREDDE[spalter - 1] * f * spalter) / 10);
}

export const RUBRIKSTOERRELSER = [
  { navn: "Meget lille", pkt: 24, tegn3: 34, hoejde1: 6.2 },
  { navn: "Lille", pkt: 28, tegn3: 29, hoejde1: 7.25 },
  { navn: "Normal", pkt: 34, tegn3: 24, hoejde1: 8.8 },
  { navn: "Vigtig", pkt: 38, tegn3: 21, hoejde1: 9.9 },
  { navn: "Stor", pkt: 44, tegn3: 18, hoejde1: 11.4 },
  { navn: "Kæmpe", pkt: 50, tegn3: 16, hoejde1: 13.0 },
];
export const UNDERRUBRIK = { tegn3: 52, hoejde1: 8.0 };
/** Hvor mange "3-spalter-bredder" 1–8 spalter svarer til (fra arket) */
const SPALTEFAKTOR = [0.313, 0.656, 1, 1.344, 1.687, 2.031, 2.374, 2.717];

/** Rubrik: antal linjer, højde i mm (+7 mm med trompet) og spalte-cm */
export function rubrik(anslag: number, spalter: number, pkt: number, trompet = false) {
  const s = RUBRIKSTOERRELSER.find((x) => x.pkt === pkt);
  if (!s || !anslag || spalter < 1 || spalter > 8) return null;
  const linjer = Math.ceil(anslag / (s.tegn3 * SPALTEFAKTOR[spalter - 1]));
  const hoejde = Math.round((s.hoejde1 * linjer + (trompet ? 7 : 0)) * 10) / 10;
  return { linjer, hoejde, cm: Math.round((hoejde * spalter) / 10 * 10) / 10 };
}
export function underrubrik(anslag: number, spalter: number) {
  if (!anslag || spalter < 1 || spalter > 8) return null;
  const linjer = Math.ceil(anslag / (UNDERRUBRIK.tegn3 * SPALTEFAKTOR[spalter - 1]));
  const hoejde = Math.round(UNDERRUBRIK.hoejde1 * linjer * 10) / 10;
  return { linjer, hoejde, cm: Math.round((hoejde * spalter) / 10 * 10) / 10 };
}
