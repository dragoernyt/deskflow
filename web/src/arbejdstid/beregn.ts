// Beregning af arbejdstid: timer pr. dag, uge, måned og avis (fra skæring til skæring), normtid og flex.
export type Periode = { id: string; bruger_id: string; dato: string; fra: string; til: string; note: string };
export type FravaerType = "ferie" | "fri" | "syg" | "barn_syg" | "afspadsering";
export type Fravaer = { id: string; bruger_id: string; type: FravaerType; fra: string; til: string; stedfortraeder_id: string | null; note: string };
export type Aftale = { bruger_id: string; kontrakt_timer_uge: number; arbejdsdage: number[]; start_dato: string };
export type Skaering = { ugedag: number; klokken: string };

export const DAGTYPER: { kode: "arbejde" | FravaerType; navn: string }[] = [
  { kode: "arbejde", navn: "Arbejde" }, { kode: "ferie", navn: "Ferie" }, { kode: "fri", navn: "Fridag" },
  { kode: "syg", navn: "Syg" }, { kode: "barn_syg", navn: "Barn syg" }, { kode: "afspadsering", navn: "Afspadsering" },
];
export const TYPENAVN = Object.fromEntries(DAGTYPER.map((d) => [d.kode, d.navn])) as Record<string, string>;
/** Disse typer tæller som en normal arbejdsdag (normtiden er opfyldt). Afspadsering bruger af flexen. */
const GODSKRIVES: FravaerType[] = ["ferie", "fri", "syg", "barn_syg"];

export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const dato = (s: string) => new Date(s + "T12:00:00");
export const plusDage = (s: string, n: number) => { const d = dato(s); d.setDate(d.getDate() + n); return iso(d); };
export const isoDag = (s: string) => ((dato(s).getDay() + 6) % 7) + 1;
export const mandag = (s: string) => plusDage(s, 1 - isoDag(s));
export const foersteIMd = (s: string) => s.slice(0, 8) + "01";
export const sidsteIMd = (s: string) => { const d = dato(foersteIMd(s)); d.setMonth(d.getMonth() + 1); d.setDate(0); return iso(d); };
const minutter = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + (m || 0); };
export const periodeTimer = (p: Pick<Periode, "fra" | "til">) => Math.max(0, minutter(p.til) - minutter(p.fra)) / 60;
export const timer = (t: number) => {
  const neg = t < -0.004, a = Math.abs(t), h = Math.floor(a + 0.004), m = Math.round((a - h) * 60);
  return `${neg ? "−" : ""}${h}:${String(m === 60 ? 0 : m).padStart(2, "0")}`;
};
export const saldoTekst = (t: number) => (t > 0.004 ? "+" : "") + timer(t);

export function fravaerPaa(fravaer: Fravaer[], bruger: string, d: string) {
  return fravaer.find((f) => f.bruger_id === bruger && f.fra <= d && d <= f.til) ?? null;
}
export function normtidPaa(aftale: Aftale | undefined, d: string) {
  if (!aftale || !aftale.arbejdsdage.length || !aftale.arbejdsdage.includes(isoDag(d))) return 0;
  return Number(aftale.kontrakt_timer_uge) / aftale.arbejdsdage.length;
}

export type Sum = { arbejdet: number; normtid: number; godskrevet: number; saldo: number; dage: Record<string, number> };
/** Summer for en person i datointervallet [fra, til] */
export function sumFor(bruger: string, fra: string, til: string, perioder: Periode[], fravaer: Fravaer[], aftale: Aftale | undefined): Sum {
  const s: Sum = { arbejdet: 0, normtid: 0, godskrevet: 0, saldo: 0, dage: {} };
  for (let d = fra; d <= til; d = plusDage(d, 1)) {
    const norm = normtidPaa(aftale, d);
    const arb = perioder.filter((p) => p.bruger_id === bruger && p.dato === d).reduce((t, p) => t + periodeTimer(p), 0);
    const f = fravaerPaa(fravaer, bruger, d);
    const gods = f && GODSKRIVES.includes(f.type) ? norm : 0;
    if (f) s.dage[f.type] = (s.dage[f.type] ?? 0) + 1;
    s.arbejdet += arb; s.normtid += norm; s.godskrevet += gods;
  }
  s.saldo = s.arbejdet + s.godskrevet - s.normtid;
  return s;
}

/** Avisen i ugen, der starter mandag m: perioden slutter ved skæringen i ugen (fx tirsdag kl. 14) og starter en uge før */
export function avisForUge(m: string, sk: Skaering) {
  const slut = plusDage(m, sk.ugedag - 1);
  return { start: plusDage(slut, -7), slut };
}
/** Timer arbejdet mellem skæring på startdag og skæring på slutdag (perioder deles ved skæringen) */
export function avisTimer(bruger: string, start: string, slut: string, sk: Skaering, perioder: Periode[]) {
  const k = minutter(sk.klokken);
  let t = 0;
  for (const p of perioder) {
    if (p.bruger_id !== bruger || p.dato < start || p.dato > slut) continue;
    let a = minutter(p.fra), b = minutter(p.til);
    if (p.dato === start) a = Math.max(a, k);
    if (p.dato === slut) b = Math.min(b, k);
    t += Math.max(0, b - a) / 60;
  }
  return t;
}
