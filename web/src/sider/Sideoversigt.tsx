// Sideoversigt: én kasse pr. side i avisen. Annoncer fylder siden nedefra.
// Genbrugelig: bruges i Aftaler nu og i Byline senere (artikler bliver en ekstra farve).
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../supabase";
import { SALG_ROLLER, useMe } from "../me";
import { annoncenr, detSkerSide, medUdgaveSider, sideFor, sideListe, tilladteSider, type Placering, type UdgaveSide } from "../aftaler/typer";
import { KATEGORIER, brugtCm, cmPaaSide, kategoriNavn, sideTekst } from "../byline/typer";
import { hentIndstillinger } from "../byline/plads";
import TekstVindue from "../byline/TekstVindue";
import { RubrikUge } from "../kunder/Rubrik";

type Pub = { id: string; navn: string; spalter: number; sidehoejde_mm: number; standard_antal_sider: number };
type Udgave = { id: string; udgivelsesdato: string; antal_sider: number | null };
export type SideAnnonce = {
  id: string; loebenummer: number | null; spalter: number; hoejde_mm: number; placering_id: string; side_id: string | null; sidenummer: number | null;
  aftaler: { id: string; ordrenummer: number | null; titel: string; status: string; redaktionelt: boolean; fyld: boolean; fyldannonce?: boolean; rubrik_blok?: boolean; kunder: { navn: string } | null };
  saelger_navn?: string | null;
};
export type SideplanRaekke = { id: string; udgave_id: string; loebenummer: number | null; spalter: number; hoejde_mm: number | string; placering_id: string; side_id: string | null; sidenummer: number | null;
  aftale_id: string; ordrenummer: number | null; titel: string; aftalestatus: string; redaktionelt: boolean; fyld: boolean; kunde_navn: string | null; saelger_navn: string | null; fyldannonce?: boolean; rubrik_blok?: boolean };
export const fraSideplan = (r: SideplanRaekke): SideAnnonce & { udgave_id: string } => ({
  id: r.id, udgave_id: r.udgave_id, loebenummer: r.loebenummer, spalter: r.spalter, hoejde_mm: Number(r.hoejde_mm), placering_id: r.placering_id, side_id: r.side_id, sidenummer: r.sidenummer,
  aftaler: { id: r.aftale_id, ordrenummer: r.ordrenummer, titel: r.titel, status: r.aftalestatus, redaktionelt: r.redaktionelt, fyld: r.fyld, fyldannonce: !!r.fyldannonce, rubrik_blok: !!r.rubrik_blok, kunder: r.kunde_navn ? { navn: r.kunde_navn } : null },
  saelger_navn: r.saelger_navn });
/** Siden, annoncen står på: ugens eget sidenummer, ellers den navngivne/købte side */
export function sideNrFor(a: SideAnnonce, placeringer: Placering[], antal: number) {
  if (a.sidenummer) return a.sidenummer;
  const pl = a.side_id ? placeringer.find((p) => p.id === a.side_id) : undefined;
  return pl ? sideFor(pl, antal) : null;
}
/** Datatype, når en tekst fra Byline trækkes ud på en side */
export const TEKST_TYPE = "application/x-deskflow-tekst";
type SideTekst = { id: string; titel: string; sidenummer: number | null; sideplads?: string | null; til_side: number | null; cm_til_side: number | null; broedtekst_cm: number | null; andet_cm: number | null; rigtig_cm: number | null; vent: boolean; kategori: string | null; nummer: number | null; bogstav: string | null };
/** De navngivne sider, der kan flyttes i den enkelte udgave */
const FLYTBARE = /håndværk|kommune|det sker|kirke/i;
/** Datatype, når en annonce trækkes (bruges af Avisen til at flytte til en anden uge) */
export const ANNONCE_TYPE = "application/x-deskflow-annonce";

type Blok = SideAnnonce & { x: number; y: number; luft: number };

export const LUFT = 2;             // mm luft over hver annonce
export const MODUL1 = 54;          // side 1: et modul er 2 spalter × 54 mm
export const HUL2 = 132;           // side 2: hullet over kolofonen er 132 mm (annoncer op til 130 mm + 2 mm luft)
export const MAKS_I_HUL2 = 4;
export const MIN_FYLD = 10;        // mindste fyld (mm), der laves i et hul
export const luftFor = (a: { hoejde_mm: number }, sidehoejde: number) => (a.hoejde_mm >= sidehoejde ? 0 : LUFT);
export const erKolofon = (a: SideAnnonce) => a.aftaler.redaktionelt && /kolofon/i.test(a.aftaler.titel);
export const erFyld = (a: SideAnnonce) => !!a.aftaler.fyld;
/** Side 1: bredde 2, 4, 6 eller 8 spalter og højde 54, 110, 166 … mm (moduler à 54 mm + 2 mm luft) */
export const passerModul1 = (a: { spalter: number; hoejde_mm: number }) =>
  a.spalter % 2 === 0 && a.hoejde_mm >= MODUL1 && Math.abs(((a.hoejde_mm + LUFT) / (MODUL1 + LUFT)) - Math.round((a.hoejde_mm + LUFT) / (MODUL1 + LUFT))) < 1e-9;
export const passerHul2 = (a: { hoejde_mm: number }) => a.hoejde_mm + LUFT <= HUL2;
const annNavn = (a: SideAnnonce) => a.aftaler.kunder?.navn ?? a.aftaler.titel;
const mm = (n: number) => n.toLocaleString("da-DK");

/**
 * Stabling langs venstre kant: de bredeste annoncer nederst, og ved samme bredde den højeste først.
 * Hver annonce lægges så langt til venstre som muligt – gerne oven på en anden, hvis der er plads i højden.
 * En annonce må kun stå oven på andre, hvis de flugter (fx en 4-spaltet på to lige høje 2-spaltede), så der aldrig er huller under.
 * Placeringer, der giver et højt 1-spaltet hul, undgås. Fyldannoncer lægges til sidst.
 */
function stabl(annoncer: SideAnnonce[], spalter: number, sidehoejde: number, y0 = 0): Blok[] {
  const sky = Array.from({ length: spalter }, () => y0);
  const orden = (l: SideAnnonce[]) => [...l].sort((a, b) => Math.min(b.spalter, spalter) - Math.min(a.spalter, spalter) || b.hoejde_mm - a.hoejde_mm);
  const ud: Blok[] = [];
  const hul1 = (h: number[]) => {
    let straf = 0;
    for (let i = 0; i < spalter; i++) {
      const v = i > 0 ? h[i - 1] : Infinity, hh = i < spalter - 1 ? h[i + 1] : Infinity;
      if (h[i] < v && h[i] < hh) { const dybde = Math.min(v, hh, sidehoejde) - h[i]; if (dybde > 20) straf += dybde; }
    }
    return straf;
  };
  const laeg = (a: SideAnnonce) => {
    const s = Math.min(a.spalter, spalter), luft = luftFor(a, sidehoejde), top = a.hoejde_mm + luft;
    let bedst: { x: number; y: number; noegle: number[] } | null = null;
    for (let x = 0; x + s <= spalter; x++) {
      const under = sky.slice(x, x + s), y = Math.max(...under);
      const flugter = under.every((v) => Math.abs(v - y) < 0.01);
      const passer = y + a.hoejde_mm <= sidehoejde + 0.01;
      const ny = [...sky]; for (let i = x; i < x + s; i++) ny[i] = y + top;
      // Gyldige placeringer først (flugter og passer), så færrest høje 1-spaltede huller, så længst til venstre, så lavest
      const noegle = [flugter && passer ? 0 : passer ? 1 : 2, hul1(ny), x, y];
      const foerst = (p: number[], q: number[]) => { const i = p.findIndex((v, j) => Math.abs(v - q[j]) > 1e-6); return i >= 0 && p[i] < q[i]; };
      if (!bedst || foerst(noegle, bedst.noegle)) bedst = { x, y, noegle };
    }
    const { x, y } = bedst!;
    ud.push({ ...a, x, y, luft });
    for (let i = x; i < x + s; i++) sky[i] = y + top;
  };
  orden(annoncer.filter((a) => !a.aftaler.fyldannonce)).forEach(laeg);
  orden(annoncer.filter((a) => a.aftaler.fyldannonce)).forEach(laeg);
  return ud;
}

export type FyldFelt = { spalter: number; hoejde_mm: number; x: number; y: number };
export type SideLayout = { blokke: Blok[]; fejl: string[]; fyld: FyldFelt[] };

/** Side 2: kolofonen nederst. Over den et hul på 8 × 132 mm. Smalle annoncer med samme bredde stables i én spalte
 *  med fyld imellem, og resten af bredden fyldes med én fyld. */
function layoutSide2(annoncer: SideAnnonce[], spalter: number, sidehoejde: number): SideLayout {
  const fejl: string[] = [];
  const kolofon = annoncer.filter(erKolofon);
  const hul = annoncer.filter((a) => !erKolofon(a) && !erFyld(a));
  const blokke: Blok[] = [];
  let y0 = 0;
  for (const k of kolofon) { const luft = luftFor(k, sidehoejde); blokke.push({ ...k, x: 0, y: y0, luft }); y0 += k.hoejde_mm + luft; }
  // Stakke: samme bredde, så mange som kan være i hullets højde
  const stakke: { s: number; a: SideAnnonce[] }[] = [];
  for (const a of [...hul].sort((a, b) => Math.min(b.spalter, spalter) - Math.min(a.spalter, spalter) || b.hoejde_mm - a.hoejde_mm)) {
    const s = Math.min(a.spalter, spalter);
    const st = stakke.find((x) => x.s === s && x.a.reduce((t, b) => t + b.hoejde_mm + LUFT, 0) + a.hoejde_mm + LUFT <= HUL2);
    if (st) st.a.push(a); else stakke.push({ s, a: [a] });
  }
  const fyld: FyldFelt[] = [];
  let x = 0;
  for (const st of stakke) {
    // Nederste annonce i bunden, øverste helt oppe, de øvrige oven på den nederste. Fyld i hullet imellem.
    let y = y0;
    const oeverst = st.a.length > 1 ? st.a[st.a.length - 1] : null;
    for (const a of oeverst ? st.a.slice(0, -1) : st.a) { blokke.push({ ...a, x, y, luft: LUFT }); y += a.hoejde_mm + LUFT; }
    const top = oeverst ? y0 + HUL2 - oeverst.hoejde_mm - LUFT : y0 + HUL2;
    if (oeverst) blokke.push({ ...oeverst, x, y: top, luft: LUFT });
    if (top - y - LUFT >= MIN_FYLD) fyld.push({ spalter: st.s, hoejde_mm: top - y - LUFT, x, y });
    x += st.s;
  }
  if (hul.length > 0 && spalter - x > 0) fyld.push({ spalter: spalter - x, hoejde_mm: HUL2 - LUFT, x, y: y0 });
  // De automatiske fyld-annoncer sættes på felterne (samme størrelse)
  const fri = [...annoncer.filter(erFyld)];
  for (const f of fyld) {
    const i = fri.findIndex((a) => a.spalter === f.spalter && Math.abs(a.hoejde_mm - f.hoejde_mm) < 0.01);
    if (i >= 0) { blokke.push({ ...fri[i], x: f.x, y: f.y, luft: LUFT }); fri.splice(i, 1); }
  }
  for (const a of hul.filter((a) => !passerHul2(a))) fejl.push(`${annNavn(a)} (${a.spalter} × ${mm(a.hoejde_mm)} mm) er højere end modulet på side 2 (højst ${HUL2 - LUFT} mm)`);
  if (hul.length > MAKS_I_HUL2) fejl.push(`Højst ${MAKS_I_HUL2} annoncer over kolofonen`);
  if (x > spalter) fejl.push("Annoncerne over kolofonen er bredere end siden");
  return { blokke, fejl, fyld };
}

/** Læg en sides annoncer efter avisens regler. Side 1 er moduler, side 2 har kolofon og hul, de øvrige stables. */
export function layoutSide(nr: number, annoncer: SideAnnonce[], spalter: number, sidehoejde: number): SideLayout {
  const fejl: string[] = [];
  if (nr === 2) return layoutSide2(annoncer, spalter, sidehoejde);
  if (nr === 1) for (const a of annoncer.filter((a) => !passerModul1(a)))
    fejl.push(`${annNavn(a)} (${a.spalter} × ${mm(a.hoejde_mm)} mm) passer ikke til modulerne på forsiden: 2, 4, 6 eller 8 spalter og 54, 110, 166 … mm`);
  return { blokke: stabl(annoncer, spalter, sidehoejde), fejl, fyld: [] };
}

const pct = (n: number) => `${Math.round(n)} %`;
const scm = (mm: number) => Math.round(mm / 10).toLocaleString("da-DK");

const BYT_NOEGLE = "deskflow.avisen.byt";
const FOERST_NOEGLE = "deskflow.avisen.oversigt";
const SAMMEN_NOEGLE = "deskflow.avisen.oversigt.sammen";
const laesByt = () => { try { return localStorage.getItem(BYT_NOEGLE) === "1"; } catch { return false; } };

export default function Sideoversigt({ udgaver, placeringer: placeringerStd, onAendret, genindlaes = 0, avisLayout = false, print = false }: { udgaver: Udgave[]; placeringer: Placering[]; onAendret?: () => void; genindlaes?: number; avisLayout?: boolean; print?: boolean }) {
  const { har } = useMe();
  const navigate = useNavigate();
  const seSalg = har(...SALG_ROLLER);
  const kanFlytte = har("administrator", "saelger", "redaktor", "layouter");
  const seKunder = kanFlytte;
  const [pub, setPub] = useState<Pub | null>(null);
  const [udgId, setUdgId] = useState(udgaver[0]?.id ?? "");
  const [annoncer, setAnnoncer] = useState<SideAnnonce[]>([]);
  const [valgt, setValgt] = useState<string | null>(null);
  const [traek, setTraek] = useState<string | null>(null);
  const [over, setOver] = useState<number | "kurv" | null>(null);
  const [fejl, setFejl] = useState<string | null>(null);
  const [tekster, setTekster] = useState<SideTekst[]>([]);
  const [avishoved, setAvishoved] = useState(0);
  const [tekstTraek, setTekstTraek] = useState<string | null>(null);
  const [udgSider, setUdgSider] = useState<UdgaveSide[]>([]);
  const [antalLokal, setAntalLokal] = useState<Record<string, number | null>>({});
  const kanRetteSider = har("administrator", "redaktor", "layouter");
  const [fyldForm, setFyldForm] = useState<{ side: number; titel: string; spalter: string; hoejde: string } | null>(null);
  const [visOpsaet, setVisOpsaet] = useState(false);
  const [byt, setByt] = useState(laesByt);
  const [sammen, setSammen] = useState(() => { try { return localStorage.getItem(SAMMEN_NOEGLE) === "1"; } catch { return false; } });
  const foldOversigt = (v: boolean) => { setSammen(v); try { localStorage.setItem(SAMMEN_NOEGLE, v ? "1" : "0"); } catch { /* ingen lager */ } };
  const [aabenTekst, setAabenTekst] = useState<string | null>(null);
  const [fremhaev, setFremhaev] = useState<number | null>(null);
  const [aabneSider, setAabneSider] = useState<Set<number>>(new Set());
  const [tekstFoerst, setTekstFoerst] = useState(() => { try { return localStorage.getItem(FOERST_NOEGLE) !== "annoncer"; } catch { return true; } });
  const skiftFoerst = (t: boolean) => { setTekstFoerst(t); try { localStorage.setItem(FOERST_NOEGLE, t ? "tekster" : "annoncer"); } catch { /* ingen lager */ } };
  function visSide(n: number) {
    setFremhaev(n);
    document.querySelector(`.sideboks[data-side='${n}']`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    window.setTimeout(() => setFremhaev((f) => (f === n ? null : f)), 2500);
  }
  const skiftByt = () => setByt((b) => { try { localStorage.setItem(BYT_NOEGLE, b ? "0" : "1"); } catch { /* ingen lager */ } return !b; });

  useEffect(() => { if (!udgaver.some((u) => u.id === udgId)) setUdgId(udgaver[0]?.id ?? ""); }, [udgaver, udgId]);
  useEffect(() => {
    supabase.from("publikationer").select("id, navn, spalter, sidehoejde_mm, standard_antal_sider").eq("har_print", true).limit(1)
      .then(({ data }) => setPub(((data ?? []) as Pub[])[0] ?? null));
  }, []);
  const hent = useCallback(async () => {
    if (!udgId) { setAnnoncer([]); return; }
    const dato = udgaver.find((u) => u.id === udgId)?.udgivelsesdato;
    if (!dato) return;
    const { data } = await supabase.rpc("sideplan", { p_fra: dato, p_til: dato });
    setAnnoncer(((data ?? []) as SideplanRaekke[]).filter((r) => r.udgave_id === udgId).map(fraSideplan));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [udgId]);
  useEffect(() => { hent(); }, [hent, genindlaes]);
  async function lavFyld(side: number) {
    if (!fyldForm) return;
    const sp = Number(fyldForm.spalter), h = Number(fyldForm.hoejde.replace(",", "."));
    if (!(sp >= 1 && h > 0)) { setFejl("Skriv spalter og højde for fylden."); return; }
    const { error } = await supabase.rpc("fyld_paa_side", { p_udgave_id: udgId, p_sidenummer: side, p_titel: fyldForm.titel || "Fyld", p_spalter: sp, p_hoejde_mm: h });
    if (error) { setFejl("Fylden kunne ikke lægges på siden."); return; }
    setFejl(null); setFyldForm(null); hent(); onAendret?.();
  }
  async function fjernFyld(aftaleId: string, titel: string) {
    if (!confirm(`Fjern "${titel}" fra avisen?`)) return;
    const { error } = await supabase.rpc("fjern_fyld", { p_aftale_id: aftaleId });
    if (error) { setFejl(error.message.includes("Faste") ? "Det er en fast fyldannonce. Åbn den og aflys ugen på aftalen." : "Fylden kunne ikke fjernes."); return; }
    setFejl(null); hent(); onAendret?.();
  }
  // Byline: teksterne på avisen (ventetekster tæller ikke) og avishovedet på side 1
  const hentTekster = useCallback(async () => {
    if (!udgId) { setTekster([]); return; }
    const [{ data }, { data: us }] = await Promise.all([
      supabase.from("tekster").select("id, titel, sidenummer, sideplads, til_side, cm_til_side, broedtekst_cm, andet_cm, rigtig_cm, vent, kategori, nummer, bogstav").eq("udgave_id", udgId).eq("vent", false).order("nummer").order("bogstav"),
      supabase.from("udgave_sider").select("udgave_id, placering_id, sidenummer").eq("udgave_id", udgId),
    ]);
    setTekster((data ?? []) as SideTekst[]);
    setUdgSider((us ?? []) as UdgaveSide[]);
  }, [udgId]);
  useEffect(() => { hentTekster(); }, [hentTekster, genindlaes]);
  useEffect(() => { hentIndstillinger().then((i) => setAvishoved(i.avishoved_cm)); }, []);
  async function saetAntal(v: string) {
    const ny = v ? Number(v) : null;
    const { error } = await supabase.rpc("saet_antal_sider", { p_udgave_id: udgId, p_antal: ny });
    if (error) { setFejl("Antal sider kunne ikke ændres."); return; }
    setFejl(null); setAntalLokal((m) => ({ ...m, [udgId]: ny })); hentTekster(); onAendret?.();
  }
  async function saetSide(placeringId: string, v: string) {
    const { error } = await supabase.rpc("saet_udgave_side", { p_udgave_id: udgId, p_placering_id: placeringId, p_sidenummer: v ? Number(v) : null });
    if (error) { setFejl("Siden kunne ikke flyttes."); return; }
    setFejl(null); hentTekster(); hent(); onAendret?.();
  }
  async function flytTekst(id: string, til: number | null) {
    setTekstTraek(null); setOver(null);
    setTekster((l) => l.map((t) => (t.id === id ? { ...t, sidenummer: til, til_side: til && til % 2 === 0 && t.til_side ? til + 1 : null } : t)));
    const { error } = await supabase.from("tekster").update({ sidenummer: til }).eq("id", id);
    if (error) { setFejl("Kunne ikke flytte teksten."); hentTekster(); } else setFejl(null);
  }
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setValgt(null); };
    window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc);
  }, []);

  const udg = udgaver.find((u) => u.id === udgId);
  const antal = (udgId in antalLokal ? antalLokal[udgId] : udg?.antal_sider) ?? pub?.standard_antal_sider ?? 12;
  // De navngivne sider, som de ligger i netop denne udgave
  const placeringer = useMemo(() => medUdgaveSider(placeringerStd, udgSider, udgId), [placeringerStd, udgSider, udgId]);
  const detSker = detSkerSide(placeringer, antal);
  const spalter = pub?.spalter ?? 8, hoejde = pub?.sidehoejde_mm ?? 516;
  const sideAreal = spalter * hoejde;
  const navne = useMemo(() => sideListe(placeringer, antal), [placeringer, antal]);

  // Siden, annoncen står på: ugens eget sidenummer, ellers den navngivne/købte side
  const sideNr = useCallback((a: SideAnnonce) => sideNrFor(a, placeringer, antal), [placeringer, antal]);
  // Bookingen: købt som fast side (forside, side 2, side 3, bagside, navngiven side) eller som højreside
  const koebt = (a: SideAnnonce) => placeringer.find((p) => p.id === a.placering_id);
  const binding = (a: SideAnnonce): "fast" | "hoejre" | null => {
    const k = koebt(a); if (!k || erFyld(a)) return null;
    if (k.position_type !== "ingen") return "fast";
    return k.navn === "Højreside" ? "hoejre" : null;
  };
  const bookingOk = (a: SideAnnonce, til: number | null) => {
    const b = binding(a); if (!b) return true;
    if (til === null) return b === "hoejre";
    return tilladteSider(koebt(a), antal).includes(til);
  };
  const [advarsel, setAdvarsel] = useState<SideAnnonce | null>(null);

  const paaSide = new Map<number, SideAnnonce[]>();
  const kurv: SideAnnonce[] = [];
  for (const a of annoncer) {
    const n = sideNr(a);
    if (n && n >= 1 && n <= antal) paaSide.set(n, [...(paaSide.get(n) ?? []), a]); else kurv.push(a);
  }
  // Avisens regler: side 1 i moduler, side 2 i hullet over kolofonen (højst 130 mm og 4 annoncer)
  const tilladt = (a: SideAnnonce) => {
    const ok = new Set<number>();
    for (const n of navne.map((x) => x.nr)) {
      if (n === 1 && !passerModul1(a)) continue;
      if (n === 2 && !erKolofon(a)) {
        const andre = (paaSide.get(2) ?? []).filter((x) => x.id !== a.id && !erKolofon(x) && !erFyld(x));
        if (!passerHul2(a) || andre.length >= MAKS_I_HUL2) continue;
      }
      ok.add(n);
    }
    return ok;
  };
  const layouts = new Map<number, SideLayout>();
  for (let n = 1; n <= antal; n++) layouts.set(n, layoutSide(n, paaSide.get(n) ?? [], spalter, hoejde));

  // Optaget plads i spalte-mm: annoncer (inkl. fyld), redaktionelt og luft (2 mm over hver annonce)
  const optaget = (blokke: { spalter: number; hoejde_mm: number; luft: number; aftaler: SideAnnonce["aftaler"] }[]) => blokke.reduce((t, b) => {
    const s = Math.min(b.spalter, spalter), flade = s * b.hoejde_mm, luft = s * b.luft;
    if (b.aftaler.redaktionelt) t.red += flade; else t.ann += flade;
    t.luft += luft; return t;
  }, { ann: 0, red: 0, luft: 0 });
  // Annoncer i kurven fylder også i avisen
  const alle = [...[...layouts.values()].flatMap((l) => l.blokke), ...kurv.map((a) => ({ ...a, luft: luftFor(a, hoejde) }))];
  const total = optaget(alle);
  const annonceAndel = (total.ann / (sideAreal * antal)) * 100;
  // Tekst og avishoved i spalte-mm (1 spalte-cm = 10)
  /** Forsiden: forsidehistorien står i højre spalte. Er der ingen tekst i venstre spalte, vises et billedfelt med samme størrelse */
  const forsideBillede = (n: number) => {
    if (n !== 1) return null;
    const paa = tekster.filter((t) => t.sidenummer === 1 && !t.til_side);
    if (!paa.length || paa.some((t) => t.sideplads === "venstre")) return null;
    const hoejre = paa.find((t) => t.sideplads === "hoejre") ?? [...paa].sort((a, b) => cmPaaSide(b, 1) - cmPaaSide(a, 1))[0];
    return { hoejreId: hoejre.id, cm: cmPaaSide(hoejre, 1) };
  };
  const tekstPaa = (n: number) => tekster.reduce((s, t) => s + cmPaaSide(t, n) * 10, 0) + (forsideBillede(n)?.cm ?? 0) * 10;
  const hovedPaa = (n: number) => (n === 1 ? avishoved * 10 : 0);
  const tekstUdenSide = tekster.filter((t) => !t.sidenummer || t.sidenummer > antal);
  const tekstIAlt = tekster.reduce((s, t) => s + brugtCm(t) * 10, 0);
  const tnavn = (t: SideTekst) => `${t.nummer != null ? String(t.nummer).padStart(2, "0") + (t.bogstav ?? "") + " " : ""}${t.titel || "Uden titel"}`;
  const traekker = !!(traek || tekstTraek);
  /** Orange advarsel: en nyhed på en blød side eller en blød historie på en nyhedsside */
  const katAdvarsel = (t: SideTekst) => {
    const k = KATEGORIER.find((x) => x.kode === t.kategori);
    if (!k || !t.sidenummer || !detSker) return "";
    if (k.side === "nyhed" && t.sidenummer >= detSker) return "Nyhed på en blød side";
    if (k.side === "bloed" && t.sidenummer < detSker) return `${k.navn} på en nyhedsside`;
    return "";
  };
  const fyldte = [...layouts.entries()].filter(([n, l]) => { const o = optaget(l.blokke); return o.ann + o.red + o.luft + tekstPaa(n) + hovedPaa(n) > sideAreal + 0.001; }).length;

  // Fyld side 2 holdes automatisk ajour (oprettes, ændres eller fjernes). Der kan være flere felter.
  const side2 = layouts.get(2);
  const fyldNu = annoncer.filter(erFyld);
  const fyldOensket = side2?.fyld ?? [];
  const noegle = (l: { spalter: number; hoejde_mm: number }[]) => l.map((f) => `${f.spalter}x${Math.round(f.hoejde_mm * 100) / 100}`).sort().join(",");
  const fyldNoegle = `${udgId}|${noegle(fyldOensket)}`;
  const fyldErRigtig = noegle(fyldNu) === noegle(fyldOensket) && fyldNu.every((f) => sideNr(f) === 2);
  const [fyldSendt, setFyldSendt] = useState("");
  useEffect(() => {
    if (!pub || !udgId || !kanFlytte || fyldErRigtig || fyldSendt === fyldNoegle) return;
    setFyldSendt(fyldNoegle);
    supabase.rpc("saet_fyld_side2_felter", { p_udgave_id: udgId, p_felter: fyldOensket.map((f) => ({ spalter: f.spalter, hoejde_mm: Math.round(f.hoejde_mm * 100) / 100 })) })
      .then(({ error }) => { if (error) setFejl("Kunne ikke opdatere Fyld side 2."); else { hent(); onAendret?.(); } });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fyldNoegle, fyldErRigtig, pub, udgId]);

  async function flyt(id: string, til: number | null) {
    const a = annoncer.find((x) => x.id === id);
    setValgt(null); setTraek(null); setOver(null);
    if (!a || erFyld(a) || (til !== null && !tilladt(a).has(til))) return;
    if (sideNr(a) === til && a.sidenummer === til) return;
    if (!bookingOk(a, til)) { setAdvarsel(a); return; }
    const foer = annoncer;
    setAnnoncer((l) => l.map((x) => (x.id === id ? { ...x, sidenummer: til } : x)));
    const { error } = await supabase.from("indrykninger").update({ sidenummer: til }).eq("id", id);
    if (error) { setAnnoncer(foer); setFejl("Kunne ikke flytte annoncen. Prøv igen."); } else { setFejl(null); onAendret?.(); }
  }

  const aktiv = annoncer.find((a) => a.id === (traek ?? valgt));
  const aktivTilladt = aktiv ? tilladt(aktiv) : null;

  const Annonceklods = ({ a, stil, iKurv = false }: { a: SideAnnonce; stil?: CSSProperties; iKurv?: boolean }) => erFyld(a) ? (
    <div className="sideannonce fyld" style={stil} data-tip={`Fyld side 2 · ${a.spalter} × ${a.hoejde_mm.toLocaleString("da-DK")} mm`}><span className="sideannonce-navn">Fyld side 2</span></div>
  ) : (
    <button type="button" draggable={kanFlytte}
      className={`sideannonce ${binding(a) === "fast" ? "fast-side" : binding(a) === "hoejre" ? "hoejre-side" : ""} ${a.aftaler.redaktionelt ? "redaktionel" : ""} ${a.aftaler.status === "tilbud" ? "tilbud" : ""} ${a.aftaler.fyldannonce ? "fyldannonce" : ""} ${a.aftaler.rubrik_blok ? "rubrikblok" : ""} ${valgt === a.id ? "valgt" : ""}`}
      style={stil} data-tip={`${a.aftaler.fyldannonce ? `Fyld: ${a.aftaler.titel}` : a.aftaler.kunder?.navn ?? a.aftaler.titel} · ${a.spalter} × ${a.hoejde_mm.toLocaleString("da-DK")} mm${binding(a) ? ` · købt som ${koebt(a)?.navn}` : ""}${kanFlytte && !iKurv ? " · klik åbner aftalen" : ""}`}
      aria-label={`Annonce ${a.aftaler.kunder?.navn ?? a.aftaler.titel}`}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", a.id);
        e.dataTransfer.setData(ANNONCE_TYPE, JSON.stringify({ id: a.id, navn: a.aftaler.kunder?.navn ?? a.aftaler.titel, fast: !!binding(a) }));
        e.dataTransfer.effectAllowed = "move";
        // Vis kun en lille mærkat med navn og størrelse, mens man trækker (ikke hele siden)
        const m = document.createElement("div");
        m.className = "traek-maerkat";
        m.textContent = `${a.aftaler.kunder?.navn ?? a.aftaler.titel} · ${a.spalter} × ${a.hoejde_mm.toLocaleString("da-DK")} mm`;
        document.body.appendChild(m);
        e.dataTransfer.setDragImage(m, 12, 12);
        setTimeout(() => m.remove(), 0);
        setTraek(a.id);
      }}
      onDragEnd={() => { setTraek(null); setOver(null); }}
      onClick={(e) => {
        e.stopPropagation();
        const mus = (e.nativeEvent as PointerEvent).pointerType === "mouse";
        // På en side, med mus: klik åbner aftalen i en ny fane (træk flytter). I kurven og på telefon: tryk vælger, og så trykker man på en side.
        if (mus && kanFlytte && !iKurv) { window.open(`/backbone/aftaler/${a.aftaler.id}`, "_blank", "noopener"); return; }
        if (kanFlytte) setValgt(valgt === a.id ? null : a.id);
      }}>
      <span className="sideannonce-navn">{a.aftaler.kunder?.navn ?? a.aftaler.titel}</span>
    </button>
  );

  const dropProps = (maal: number | "kurv") => ({
    onDragOver: (e: React.DragEvent) => {
      if (tekstTraek && maal !== "kurv") { e.preventDefault(); setOver(maal); return; }
      if (aktiv && (maal === "kurv" || aktivTilladt?.has(maal))) { e.preventDefault(); setOver(maal); } },
    onDragLeave: () => setOver((o) => (o === maal ? null : o)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const tid = e.dataTransfer.getData(TEKST_TYPE);
      if (tid) { if (maal !== "kurv") flytTekst(tid, maal); return; }
      const id = e.dataTransfer.getData("text/plain"); if (id) flyt(id, maal === "kurv" ? null : maal); },
    onClick: () => { if (valgt) flyt(valgt, maal === "kurv" ? null : maal); },
  });

  // Opslag: side 1 alene, derefter 2–3, 4–5 … og bagsiden til sidst
  const opslag: number[][] = [[1]];
  for (let n = 2; n <= antal; n += 2) opslag.push(n + 1 <= antal ? [n, n + 1] : [n]);

  if (!udgaver.length) return <p className="muted">Ingen udgave denne uge.</p>;
  return (
    <div className={`sideoversigt ${traekker ? "traekker" : ""}`}>
      <div className="sideoversigt-top">
        {udgaver.length > 1 && (
          <select value={udgId} onChange={(e) => setUdgId(e.target.value)} aria-label="Udgave">
            {udgaver.map((u) => <option key={u.id} value={u.id}>{new Date(u.udgivelsesdato + "T12:00:00").toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long" })}</option>)}
          </select>
        )}
        {kanRetteSider && pub && <button type="button" className={`btn-lille ikon-knap ${visOpsaet ? "aktiv" : ""}`} onClick={() => setVisOpsaet((v) => !v)} aria-expanded={visOpsaet} aria-label="Opsætning af udgaven" title="Opsætning af udgaven: antal sider og navngivne sider">⚙</button>}
        {avisLayout && <button type="button" className="btn-lille ikon-knap byt-knap" onClick={skiftByt} aria-label="Byt om på spalterne" title="Byt om på siderne og kurvene">⇄</button>}
        <span className="muted small">{antal} sider · annoncer fylder {pct(annonceAndel)} af avisen · annoncer {scm(total.ann)} · redaktionelt {scm(total.red)} · luft {scm(total.luft)} · tekst {scm(tekstIAlt)} spalte-cm</span>
        <span className="sideforklaring small"><i className="fa-annonce" /> Annonce <i className="fa-redaktionel" /> Redaktionelt <i className="fa-tekst" /> Tekst <i className="fa-luft" /> Luft (2 mm) <i className="fa-fast" /> Fast side <i className="fa-hoejre" /> Højreside <i className="fa-ledig" /> Ledig plads</span>
      </div>
      {kanRetteSider && pub && visOpsaet && (
        <div className="udgave-sider small" data-testid="udgave-sider">
          <label>Antal sider
            <select value={udg && (udgId in antalLokal ? antalLokal[udgId] : udg.antal_sider) != null ? String(antal) : ""} onChange={(e) => saetAntal(e.target.value)} aria-label="Antal sider i udgaven">
              <option value="">Standard ({pub.standard_antal_sider})</option>
              {Array.from({ length: 24 }, (_, i) => (i + 2) * 2).map((n) => <option key={n} value={n}>{n}</option>)}
            </select></label>
          {placeringerStd.filter((p) => p.aktiv && FLYTBARE.test(p.navn) && p.position_type !== "ingen").map((p) => {
            const std = sideFor(p, antal);
            const egen = udgSider.find((x) => x.placering_id === p.id);
            return (
              <label key={p.id}>{p.navn}
                <select value={egen ? String(egen.sidenummer) : ""} onChange={(e) => saetSide(p.id, e.target.value)} aria-label={`${p.navn} i udgaven`}>
                  <option value="">Standard (side {std})</option>
                  {Array.from({ length: antal }, (_, i) => i + 1).map((n) => <option key={n} value={n}>Side {n}</option>)}
                </select></label>
            );
          })}
        </div>
      )}
      {(() => {
        const brugt = new Map<number, string[]>();
        for (const p of placeringer.filter((x) => x.aktiv && FLYTBARE.test(x.navn))) { const n = sideFor(p, antal); if (n) brugt.set(n, [...(brugt.get(n) ?? []), p.navn]); }
        const dobbelt = [...brugt.entries()].filter(([, l]) => l.length > 1);
        return dobbelt.map(([n, l]) => <div key={n} className="advarsel" role="alert">{l.join(" og ")} ligger begge på side {n}.</div>);
      })()}
      {annonceAndel > 50 && <div className="advarsel" role="alert">Annoncerne fylder {pct(annonceAndel)} af avisen. Det er over 50 %.</div>}
      {fyldte > 0 && <div className="fejl-boks" role="alert">{fyldte === 1 ? "Én side" : `${fyldte} sider`} har mere end 100 % optaget.</div>}
      {fejl && <div className="fejl-boks" role="alert">{fejl}</div>}
      {valgt && aktiv && (
        <div className="valgt-bjaelke small">
          Flyt <b>{aktiv.aftaler.kunder?.navn ?? aktiv.aftaler.titel}</b> ({annoncenr(aktiv.aftaler.ordrenummer, aktiv.loebenummer)}): tryk på en side eller kurven.
          <button className="btn-link" onClick={() => navigate(`/backbone/aftaler/${aktiv.aftaler.id}`)}>Åbn aftalen</button>
          <button className="btn-link" onClick={() => setValgt(null)}>Annullér</button>
        </div>
      )}

      {(() => {
        const kurvEl = (
      <div className={`sidekurv ${over === "kurv" ? "over" : ""}`} {...dropProps("kurv")} aria-label="Kurv: annoncer uden side">
        <div className="sidekurv-titel small">Hvor der er plads <span className="muted">· {kurv.length} {kurv.length === 1 ? "annonce" : "annoncer"} · træk ud på en side</span></div>
        <div className="sidekurv-indhold">
          {kurv.length === 0 && <span className="muted small">Alle annoncer har en side.</span>}
          {kurv.map((a) => <Annonceklods key={a.id} a={a} iKurv stil={{ width: `${Math.min(a.spalter, spalter) * 0.9}rem`, height: `${Math.min(7, Math.max(1.6, a.hoejde_mm / 70))}rem` }} />)}
        </div>
      </div>

        );
        const tekstkurvEl = (
          <>
      {(avisLayout || tekster.length > 0) && (
        <div className={`tekstkurv small ${over === "kurv" && tekstTraek ? "over" : ""}`} aria-label="Tekster uden side" data-testid="tekstkurv"
          onDragOver={(e) => { if (tekstTraek) { e.preventDefault(); setOver("kurv"); } }} onDragLeave={() => setOver(null)}
          onDrop={(e) => { e.preventDefault(); const tid = e.dataTransfer.getData(TEKST_TYPE); if (tid) flytTekst(tid, null); }}>
          <b>Tekster uden side</b> <span className="muted">· {tekstUdenSide.length} · træk ud på en side, eller hertil for at fjerne siden</span>
          <div className="sidekurv-indhold">
            {tekstUdenSide.map((t) => (
              <span key={t.id} className={`sidetekst-chip ${katAdvarsel(t) ? "advarsel" : ""}`} draggable data-tekst={t.id} role="button" tabIndex={0} title="Klik for at åbne, træk for at flytte"
                onClick={() => setAabenTekst(t.id)} onKeyDown={(e) => { if (e.key === "Enter") setAabenTekst(t.id); }}
                onDragStart={(e) => { e.dataTransfer.setData(TEKST_TYPE, t.id); e.dataTransfer.effectAllowed = "move"; setTekstTraek(t.id); }}
                onDragEnd={() => { setTekstTraek(null); setOver(null); }}><span className="chip-navn">{tnavn(t)}</span> <b className="chip-str">{Math.round(brugtCm(t))} cm</b></span>
            ))}
          </div>
        </div>
      )}
          </>
        );
        const fyldListe = annoncer.filter((a) => a.aftaler.fyldannonce).sort((x, y) => (sideNr(x) ?? 999) - (sideNr(y) ?? 999) || x.aftaler.titel.localeCompare(y.aftaler.titel, "da"));
        const fyldRubrikEl = seKunder && udgId ? (
          <>
            <div className="fyldkurv small" data-testid="fyld-i-avisen">
              <b>Fyldannoncer i avisen</b> <span className="muted">· {fyldListe.length}</span>
              {fyldListe.length === 0 ? <div className="muted">Ingen fyldannoncer i denne avis.</div> : (
                <ul className="fyldliste">{fyldListe.map((a) => (
                  <li key={a.id} data-testid="fyld-linje"><a href={`/backbone/aftaler/${a.aftaler.id}`} target="_blank" rel="noopener">{a.aftaler.titel}</a>
                    <span className="muted"> · {a.spalter} × {a.hoejde_mm.toLocaleString("da-DK")} mm · {sideNr(a) ? `side ${sideNr(a)}` : "uden side"}</span>
                    {(kanRetteSider || seSalg) && <button type="button" className="btn-link small danger" onClick={() => fjernFyld(a.aftaler.id, a.aftaler.titel)} aria-label={`Fjern ${a.aftaler.titel}`} data-testid="fyld-fjern"> ×</button>}</li>))}</ul>
              )}
            </div>
            <div className="fyldkurv small"><RubrikUge key={udgId} udgaveId={udgId} kompakt onAendret={() => { hent(); onAendret?.(); }} /></div>
          </>
        ) : null;
        const listeEl = (
      <div className="sideopslag-liste">
        {opslag.map((o) => (
          <div key={o[0]} className={`sideopslag ${o.length === 1 && o[0] === 1 ? "opslag-side1" : ""}`}>
            {o.map((n) => {
              const lay = layouts.get(n)!;
              const o = optaget(lay.blokke);
              const tk = tekstPaa(n), hv = hovedPaa(n);
              const fyld = ((o.ann + o.red + o.luft + tk + hv) / sideAreal) * 100;
              const ledig = sideAreal - o.ann - o.red - o.luft - hv - tk;
              // Tekster over et opslag står øverst på begge sider, så de flugter
              const sideTekster = tekster.filter((t) => cmPaaSide(t, n) > 0 || t.sidenummer === n).sort((a, b) => Number(!!b.til_side) - Number(!!a.til_side));
              const navn = navne[n - 1]?.tekst.split(" · ")[1];
              const maaIkke = aktiv && !aktivTilladt?.has(n);
              return (
                <div key={n} className="sideboks-ramme">
                  <div className={`sideboks ${fremhaev === n ? "fremhaevet" : ""} ${fyld > 100.001 ? "overfyldt" : ""} ${lay.fejl.length ? "forkert" : ""} ${over === n ? "over" : ""} ${maaIkke ? "spaerret" : ""}`}
                    {...dropProps(n)} aria-label={`Side ${n}: ${pct(fyld)} optaget`} data-side={n}>
                    {hv > 0 && <div className="sidehoved" style={{ height: `${Math.min(100, (hv / sideAreal) * 100)}%` }} title="Avishoved" />}
                    {(() => {
                      let top = (hv / sideAreal) * 100;
                      const billede = forsideBillede(n);
                      const spalteAf = (t: SideTekst) => t.til_side ? null : (t.sideplads ?? (billede?.hoejreId === t.id ? "hoejre" : null));
                      const klods = (t: SideTekst, stil: CSSProperties, h: number, del = "") => (
                        <div key={t.id} className={`sidetekst ${del} ${katAdvarsel(t) ? "advarsel" : ""}`} style={stil} draggable data-tekst={t.id} role="button" tabIndex={0}
                          onClick={(e) => { e.stopPropagation(); setAabenTekst(t.id); }} onKeyDown={(e) => { if (e.key === "Enter") setAabenTekst(t.id); }}
                          data-tip={`Klik for at åbne · ${tnavn(t)} (${scm(brugtCm(t) * 10)} scm${t.til_side ? `, side ${sideTekst(t)}` : ""})${katAdvarsel(t) ? ` · ⚠ ${katAdvarsel(t)}` : ""}`} aria-label={`Tekst ${tnavn(t)} på side ${n}`}
                          onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData(TEKST_TYPE, t.id); e.dataTransfer.effectAllowed = "move"; setTekstTraek(t.id); }}
                          onDragEnd={() => { setTekstTraek(null); setOver(null); }}>
                          {h > 4 && del !== "opslag-hoejre" && <span className="sidetekst-navn">{t.til_side ? "↔ " : ""}{tnavn(t)}</span>}
                        </div>
                      );
                      const ud: ReactNode[] = [];
                      // Tekster over et opslag først (de flugter), så venstre/højre spalte side om side, så hele bredden
                      for (const t of sideTekster.filter((t) => t.til_side)) {
                        const h = Math.max(0, Math.min(100 - top, ((cmPaaSide(t, n) * 10) / sideAreal) * 100));
                        ud.push(klods(t, { top: `${top}%`, height: `${h}%` }, h, t.sidenummer === n ? "opslag-venstre" : "opslag-hoejre")); top += h;
                      }
                      const venstre = sideTekster.filter((t) => spalteAf(t) === "venstre"), hoejre = sideTekster.filter((t) => spalteAf(t) === "hoejre");
                      const vCm = venstre.reduce((x, t) => x + cmPaaSide(t, n), 0) + (billede?.cm ?? 0), hCm = hoejre.reduce((x, t) => x + cmPaaSide(t, n), 0);
                      if (vCm + hCm > 0) {
                        // Samme højde i begge spalter. Bredden følger, hvor meget hver spalte fylder
                        const bandH = Math.max(0, Math.min(100 - top, (((vCm + hCm) * 10) / sideAreal) * 100));
                        const vB = vCm / (vCm + hCm) * 100;
                        let vy = top, hy = top;
                        if (billede) { const h = bandH * (billede.cm / vCm); ud.push(<div key="billede" className="sidebillede" style={{ top: `${vy}%`, height: `${h}%`, left: 0, width: `${vB}%` }} title="Forsidebillede (samme størrelse som forsidehistorien)" data-testid="forsidebillede">{h > 4 && <span className="sidetekst-navn">Billede</span>}</div>); vy += h; }
                        for (const t of venstre) { const h = bandH * (cmPaaSide(t, n) / vCm); ud.push(klods(t, { top: `${vy}%`, height: `${h}%`, left: 0, width: `${vB}%`, right: "auto" }, h)); vy += h; }
                        for (const t of hoejre) { const h = bandH * (cmPaaSide(t, n) / hCm); ud.push(klods(t, { top: `${hy}%`, height: `${h}%`, left: `${vB}%`, width: `${100 - vB}%`, right: "auto" }, h)); hy += h; }
                        top += bandH;
                      }
                      for (const t of sideTekster.filter((t) => !t.til_side && !spalteAf(t))) {
                        const h = Math.max(0, Math.min(100 - top, ((cmPaaSide(t, n) * 10) / sideAreal) * 100));
                        ud.push(klods(t, { top: `${top}%`, height: `${h}%` }, h)); top += h;
                      }
                      return ud;
                    })()}
                    {lay.blokke.map((p) => (
                      <div key={p.id} className="sideblok" style={{ position: "absolute", left: `${(p.x / spalter) * 100}%`, width: `${(Math.min(p.spalter, spalter) / spalter) * 100}%`,
                        bottom: `${(p.y / hoejde) * 100}%`, height: `${((p.hoejde_mm + p.luft) / hoejde) * 100}%` }}>
                        {p.luft > 0 && <div className="sideluft" style={{ height: `${(p.luft / (p.hoejde_mm + p.luft)) * 100}%` }} />}
                        <Annonceklods a={p} stil={{ position: "absolute", left: 0, right: 0, bottom: 0, height: `${(p.hoejde_mm / (p.hoejde_mm + p.luft)) * 100}%`, width: "100%" }} />
                      </div>
                    ))}
                  </div>
                  <div className="sideboks-tekst small"><b>{n}</b>{navn && <span className="muted"> · {navn}</span>}{lay.fejl.length > 0 && <span className="roed" title={lay.fejl.join(". ")}> ⚠</span>}</div>
                  <div className={`sideboks-tekst sidetal small ${ledig < -0.05 ? "roed" : "muted"}`} data-testid={`tekst-side-${n}`} aria-label={`annoncer ${scm(o.ann)}, tekst ${scm(tk)}, ledig ${scm(ledig)} spalte-cm`}>
                    <span title="Annoncer (spalte-cm)"><i className="fa-annonce" />{scm(o.ann)}</span><span title="Tekst (spalte-cm)"><i className="fa-tekst" />{scm(tk)}</span><span title="Ledig (spalte-cm)"><i className="fa-ledig" />{scm(ledig)}</span></div>
                  <div className="side-detaljer small" role="tooltip" data-testid={`detaljer-side-${n}`}>
                    <b>Side {n}{navn ? ` · ${navn}` : ""}</b>
                    <div className={fyld > 100.001 ? "roed" : ""}>Optaget {pct(fyld)}</div>
                    <dl>
                      <dt>Annoncer</dt><dd>{scm(o.ann)}</dd>
                      {o.red > 0 && <><dt>Redaktionelt</dt><dd>{scm(o.red)}</dd></>}
                      {o.luft > 0 && <><dt>Luft</dt><dd>{scm(o.luft)}</dd></>}
                      {hv > 0 && <><dt>Avishoved</dt><dd>{scm(hv)}</dd></>}
                      <dt>Tekst</dt><dd>{scm(tk)}</dd>
                      <dt>Ledig</dt><dd className={ledig < -0.05 ? "roed" : ""}>{scm(ledig)}</dd>
                    </dl>
                    <span className="muted">spalte-cm</span>
                    {sideTekster.length > 0 && <><div className="detalje-titel">Tekster</div><ul>{sideTekster.map((t) => <li key={t.id}>{tnavn(t)} · {scm(cmPaaSide(t, n) * 10)}{t.til_side ? ` (side ${sideTekst(t)})` : ""}{katAdvarsel(t) && <span className="gul"> · ⚠ {katAdvarsel(t)}</span>}</li>)}</ul></>}
                    {lay.blokke.length > 0 && <><div className="detalje-titel">Annoncer</div><ul>{lay.blokke.map((b) => <li key={b.id}>{b.aftaler.kunder?.navn ?? b.aftaler.titel} · {b.spalter} × {b.hoejde_mm.toLocaleString("da-DK")} mm</li>)}</ul></>}
                    {lay.fejl.map((f) => <div key={f} className="roed">⚠ {f}</div>)}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
        );
        if (print) {
          // Printversion: siderne øverst, derefter annoncer, fyldannoncer og tekster
          const alle = [...layouts.entries()].flatMap(([n, l]) => l.blokke.map((b) => ({ n, b })));
          const ann = alle.filter(({ b }) => !erFyld(b) && !b.aftaler.fyldannonce && !erKolofon(b));
          const fyldL = alle.filter(({ b }) => erFyld(b) || b.aftaler.fyldannonce);
          const udenSide = annoncer.filter((a) => !sideNr(a));
          const tekstL = [...tekster].sort((a, b) => (a.sidenummer ?? 999) - (b.sidenummer ?? 999) || (a.nummer ?? 0) - (b.nummer ?? 0));
          const str = (b: SideAnnonce) => `${b.spalter} × ${b.hoejde_mm.toLocaleString("da-DK")} mm`;
          return (
            <div className="print-avis" data-testid="print-avis">
              {listeEl}
              <h3>Annoncer ({ann.length + udenSide.length})</h3>
              <table className="print-tabel"><thead><tr><th>Side</th><th>Annonce</th><th>Størrelse</th></tr></thead><tbody>
                {ann.map(({ n, b }) => <tr key={b.id}><td>{n}</td><td>{b.aftaler.kunder?.navn ?? b.aftaler.titel}{b.aftaler.redaktionelt ? " (redaktionelt)" : ""}</td><td>{str(b)}</td></tr>)}
                {udenSide.map((b) => <tr key={b.id}><td>–</td><td>{b.aftaler.kunder?.navn ?? b.aftaler.titel} (uden side)</td><td>{str(b)}</td></tr>)}
              </tbody></table>
              <h3>Fyldannoncer ({fyldL.length})</h3>
              {fyldL.length === 0 ? <p className="muted">Ingen.</p> : <table className="print-tabel"><thead><tr><th>Side</th><th>Fyld</th><th>Størrelse</th></tr></thead><tbody>
                {fyldL.map(({ n, b }) => <tr key={b.id}><td>{n}</td><td>{erFyld(b) ? "Fyld side 2" : b.aftaler.titel}</td><td>{str(b)}</td></tr>)}
              </tbody></table>}
              <h3>Tekster ({tekstL.length})</h3>
              {tekstL.length === 0 ? <p className="muted">Ingen.</p> : <table className="print-tabel"><thead><tr><th>Side</th><th>Tekst</th><th>Kategori</th><th>Cm</th></tr></thead><tbody>
                {tekstL.map((t) => <tr key={t.id}><td>{t.til_side ? sideTekst(t) : t.sidenummer ?? "–"}</td><td>{tnavn(t)}{t.sideplads ? ` (${t.sideplads === "venstre" ? "venstre" : "højre"} spalte)` : ""}</td><td>{t.kategori ? kategoriNavn(t.kategori) : ""}</td><td>{Math.round(brugtCm(t))}</td></tr>)}
              </tbody></table>}
            </div>
          );
        }
        if (!avisLayout) return <>{kurvEl}{tekstkurvEl}{listeEl}</>;
        const startAaben = typeof window !== "undefined" && window.matchMedia?.("(min-width: 900px)").matches;
        const alleAabne = aabneSider.size === antal;
        const oversigtEl = (
          <details className="avis-oversigt small" open={startAaben} data-testid="avis-oversigt">
            <summary><b>Alle sider</b><a className="btn-link small print-link" href={`/avisen/print?uge=${udgaver.find((u) => u.id === udgId)?.udgivelsesdato ?? ""}`} target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()} data-testid="print-link" title="Print siderne, annoncerne og teksterne">🖨 Print</a><button type="button" className="btn-link fold-knap" onClick={(e) => { e.preventDefault(); foldOversigt(true); }} aria-label="Fold Alle sider sammen" title="Fold sammen, så siderne får mere plads">«</button></summary>
            <div className="oversigt-top">
              <div className="segment" role="group" aria-label="Øverst">
                <button type="button" className={tekstFoerst ? "aktiv" : ""} aria-pressed={tekstFoerst} onClick={() => skiftFoerst(true)}>Tekster først</button>
                <button type="button" className={!tekstFoerst ? "aktiv" : ""} aria-pressed={!tekstFoerst} onClick={() => skiftFoerst(false)}>Annoncer først</button>
              </div>
              <button type="button" className="btn-link" onClick={() => setAabneSider(alleAabne ? new Set() : new Set(Array.from({ length: antal }, (_, i) => i + 1)))}>{alleAabne ? "Fold alle sammen" : "Fold alle ud"}</button>
            </div>
            <ul className="oversigt-liste">
              {Array.from({ length: antal }, (_, i) => i + 1).map((n) => {
                const lay = layouts.get(n)!; const o = optaget(lay.blokke);
                const tk = tekstPaa(n), hv = hovedPaa(n); const ledig = sideAreal - o.ann - o.red - o.luft - hv - tk;
                const navn = navne[n - 1]?.tekst.split(" · ")[1];
                const sideT = tekster.filter((t) => cmPaaSide(t, n) > 0 || t.sidenummer === n);
                const aaben = aabneSider.has(n);
                const tGruppe = (
                  <div key="t" className="oversigt-gruppe"><div className="detalje-titel">Tekster ({sideT.length})</div>
                    {sideT.length === 0 ? <span className="muted">Ingen</span> : <ul>{sideT.map((t) => (
                      <li key={t.id}><button type="button" className="btn-link" onClick={() => setAabenTekst(t.id)}>{tnavn(t)}</button> <span className="muted">{scm(cmPaaSide(t, n) * 10)}{t.til_side ? ` · ${sideTekst(t)}` : ""}</span>{katAdvarsel(t) && <span className="gul" title={katAdvarsel(t)!}> ⚠</span>}</li>
                    ))}</ul>}
                  </div>
                );
                const aGruppe = (
                  <div key="a" className="oversigt-gruppe"><div className="detalje-titel">Annoncer ({lay.blokke.length})</div>
                    {lay.blokke.length === 0 ? <span className="muted">Ingen</span> : <ul>{lay.blokke.map((b) => {
                      const navnA = erFyld(b) ? "Fyld side 2" : b.aftaler.kunder?.navn ?? b.aftaler.titel;
                      return (
                        <li key={b.id}>{kanFlytte && !erFyld(b) ? <a href={`/backbone/aftaler/${b.aftaler.id}`} target="_blank" rel="noopener" title="Åbn aftalen">{navnA}</a> : navnA} <span className="muted">{b.spalter} × {b.hoejde_mm.toLocaleString("da-DK")} mm</span>
                          {seKunder && !erFyld(b) && b.aftaler.kunder && <> · <a className="small" href={`/backbone/kunde-for-aftale/${b.aftaler.id}`} target="_blank" rel="noopener" data-testid="oversigt-kunde">kunde</a></>}</li>
                      );
                    })}</ul>}
                  </div>
                );
                return (
                  <li key={n} className={aaben ? "aaben" : ""} data-side-oversigt={n}>
                    <button type="button" className="oversigt-side" aria-expanded={aaben}
                      onClick={() => { setAabneSider((s) => { const x = new Set(s); if (x.has(n)) x.delete(n); else x.add(n); return x; }); if (!aaben) visSide(n); }}>
                      <span className="pil">{aaben ? "▾" : "▸"}</span><b>{n}</b>{navn && <span className="muted"> · {navn}</span>}
                      <span className={`oversigt-tal ${ledig < -0.05 ? "roed" : "muted"}`}>{sideT.length} t · {lay.blokke.length} a · {scm(ledig)} ledig</span>
                    </button>
                    {aaben && <div className="oversigt-indhold">{tekstFoerst ? [tGruppe, aGruppe] : [aGruppe, tGruppe]}
                      {kanRetteSider && udgId && (fyldForm?.side === n ? (
                        <div className="fyld-form" data-testid="fyld-side-form">
                          <input value={fyldForm.titel} placeholder="Navn, fx Fyld: Følg os" onChange={(e) => setFyldForm({ ...fyldForm, titel: e.target.value })} aria-label="Navn" data-testid="fyld-side-titel" />
                          <span className="row" style={{ gap: "0.3rem", alignItems: "center" }}>
                            <input type="number" min={1} max={spalter} className="lille" value={fyldForm.spalter} onChange={(e) => setFyldForm({ ...fyldForm, spalter: e.target.value })} aria-label="Spalter" data-testid="fyld-side-spalter" /> ×
                            <input type="number" min={1} className="lille" value={fyldForm.hoejde} onChange={(e) => setFyldForm({ ...fyldForm, hoejde: e.target.value })} aria-label="Højde i mm" data-testid="fyld-side-hoejde" /> mm
                          </span>
                          <span className="row" style={{ gap: "0.5rem" }}>
                            <button type="button" className="btn-lille" onClick={() => lavFyld(n)} data-testid="fyld-side-gem">Læg på side {n}</button>
                            <button type="button" className="btn-link small" onClick={() => setFyldForm(null)}>Annullér</button>
                          </span>
                        </div>
                      ) : <button type="button" className="btn-link small" onClick={() => setFyldForm({ side: n, titel: "", spalter: "1", hoejde: "30" })} data-testid="fyld-side-plus">+ Fyld på side {n}</button>)}
                    </div>}
                  </li>
                );
              })}
            </ul>
          </details>
        );
        return (
          <div className={`avis-spalter ${byt ? "byttet" : ""} ${sammen ? "oversigt-sammen" : ""}`} data-testid="avis-spalter">
            <aside className="avis-oversigt-spalte" aria-label="Gennemgang af alle sider">
              {sammen ? <button type="button" className="oversigt-stribe" onClick={() => foldOversigt(false)} aria-label="Fold Alle sider ud" title="Vis Alle sider">» <span>Alle sider</span></button> : oversigtEl}
            </aside>
            <div className="avis-sider">{listeEl}</div>
            <aside className="avis-panel" aria-label="Annoncer og tekster uden side">{kurvEl}{tekstkurvEl}{fyldRubrikEl}</aside>
          </div>
        );
      })()}
      {aabenTekst && <TekstVindue id={aabenTekst} onLuk={() => setAabenTekst(null)} onAendret={() => { hentTekster(); onAendret?.(); }} />}
      {advarsel && (
        <div className="dialog-baggrund" onClick={() => setAdvarsel(null)}>
          <div className="dialog" role="alertdialog" aria-modal="true" aria-label="Annoncen har en fast placering" onClick={(e) => e.stopPropagation()}>
            <h2>Annoncen er købt som {koebt(advarsel)?.navn}</h2>
            <p><b>{advarsel.aftaler.kunder?.navn ?? advarsel.aftaler.titel}</b> ({annoncenr(advarsel.aftaler.ordrenummer, advarsel.loebenummer)}) er booket til {binding(advarsel) === "hoejre" ? "en højreside" : koebt(advarsel)?.navn.toLowerCase()}.
              Ønsker du at flytte annoncen, skal bookingen ændres.</p>
            {seSalg ? (
              <div className="row">
                <div className="spacer" />
                <button className="btn-link" onClick={() => setAdvarsel(null)}>Annullér</button>
                <button className="btn btn-inline" onClick={() => navigate(`/backbone/aftaler/${advarsel.aftaler.id}`)}>Åbn aftalen og ret bookingen</button>
              </div>
            ) : (
              <>
                <p className="muted">Kontakt sælgeren{advarsel.saelger_navn ? ` (${advarsel.saelger_navn})` : ""}, hvis annoncen skal flyttes.</p>
                <div className="row"><div className="spacer" /><button className="btn btn-inline" onClick={() => setAdvarsel(null)}>OK</button></div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
