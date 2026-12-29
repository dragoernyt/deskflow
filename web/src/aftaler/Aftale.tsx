import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "../supabase";
import { SALG_ROLLER, useMe } from "../me";
import { datoKort } from "../format";
import GemBar from "../GemBar";
import UgeMaerke, { langDato } from "../UgeMaerke";
import OnlineLinjer from "../online/OnlineLinjer";
import Fordeling from "../Fordeling";
import { NoteDialog, hentNoter, type Note } from "./Noter";
import MailVindue from "./MailVindue";
import { materialeFlag } from "./status";
import StatusIkoner from "./StatusIkoner";
import { medUdgaveSider, sideFor, sideListe, tilladteSider } from "./typer";
import { useUdgaveSider } from "../udgaveSider";
import {
  FAKTURAPLANER, MOENSTRE, STATUSSER, TYPER, annoncenr, isoUge, kr, passerMoenster, typeFraPeriode,
  type Aftale as AftaleT, type Indrykning, type Oekonomi, type Placering, type Pris, type UdgaveMini,
} from "./typer";

type KundeMini = { id: string; navn: string; kundenummer: number | null; status: string; fast_side_id: string | null };
type KundeBoks = { telefon: string; email: string; materialenoter: string; saelger_id: string | null;
  kontaktpersoner: { navn: string; telefon: string; email: string; hovedkontakt: boolean }[] };
type Forslag = { trin_id: string; navn: string; procent: number; antal: number; gyldig_fra: string };
type Beregning = { netto: number; brutto: number; samlet_rabat: number; andel_af_side: number; kvantum_navn: string | null; kunde_rabat: number };

const idag = () => new Date().toISOString().slice(0, 10);
const lig = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const AFTALE_FELTER = ["kunde_id", "titel", "type", "status", "egenannonce", "redaktionelt", "print", "fra_dato", "til_dato", "moenster", "spalter", "hoejde_mm", "placering_id", "side_id", "note", "saelger_id"] as const;
const IND_FELTER = ["tillaeg_id", "afvigende", "spalter", "hoejde_mm", "placering_id", "side_id", "sidenummer", "status", "annoncetype", "aflyst", "note"] as const;

let sikretUdgaver = false;

export default function Aftale() {
  const { id } = useParams();
  const ny = id === "ny";
  const [sp] = useSearchParams();
  const navigate = useNavigate();
  const { har, profil } = useMe();
  const seSalg = har(...SALG_ROLLER);

  const [pub, setPub] = useState<{ id: string; spalter: number; sidehoejde_mm: number; standard_antal_sider: number } | null>(null);
  const [placeringer, setPlaceringer] = useState<Placering[]>([]);
  const udgSider = useUdgaveSider();
  const [udgaver, setUdgaver] = useState<UdgaveMini[]>([]);
  const [kunde, setKunde] = useState<KundeMini | null>(null);
  const [orig, setOrig] = useState<{ a: AftaleT; o: Oekonomi; ind: Indrykning[] } | null>(null);
  const [a, setA] = useState<AftaleT | null>(null);
  const [o, setO] = useState<Oekonomi>({ pakkepris: null, fakturaplan: null });
  const [ind, setInd] = useState<Indrykning[]>([]);
  const [slet, setSlet] = useState<Set<string>>(new Set());
  const [priser, setPriser] = useState<Map<string, Pris>>(new Map());
  const [forslag, setForslag] = useState<Beregning | null>(null);
  const [forslagFejl, setForslagFejl] = useState<string | null>(null);
  const [kundeSoeg, setKundeSoeg] = useState("");
  const [boks, setBoks] = useState<KundeBoks | null>(null);
  const [saelger, setSaelger] = useState("");
  const [rabatIdag, setRabatIdag] = useState<number | null>(null);
  const [rabatStart, setRabatStart] = useState<number | null>(null);
  const [noter, setNoter] = useState<Note[]>([]);
  const [navne, setNavne] = useState(new Map<string, string>());
  const [saelgerListe, setSaelgerListe] = useState<{ id: string; navn: string }[]>([]);
  useEffect(() => { supabase.rpc("saelgere").then(({ data }) => setSaelgerListe(((data ?? []) as { id: string; fulde_navn: string; initialer: string }[]).map((x) => ({ id: x.id, navn: x.fulde_navn || x.initialer })))); }, []);
  const [noteDialog, setNoteDialog] = useState<"flag" | "note" | null>(null);
  const [boksNr, setBoksNr] = useState(0);
  const [ordreMail, setOrdreMail] = useState(false);
  const [udenPris, setUdenPris] = useState(false);
  const [kundeHits, setKundeHits] = useState<KundeMini[]>([]);
  const [gemmer, setGemmer] = useState(false);
  const [besked, setBesked] = useState<{ tekst: string; fejl: boolean } | null>(null);
  const [ikkeFundet, setIkkeFundet] = useState(false);

  const hent = useCallback(async () => {
    const { data: pubs } = await supabase.from("publikationer").select("id, spalter, sidehoejde_mm, standard_antal_sider, har_print, kode").order("navn");
    const p = ((pubs ?? []) as { id: string; spalter: number; sidehoejde_mm: number; standard_antal_sider: number; har_print: boolean }[]).find((x) => x.har_print);
    if (!p) return;
    setPub(p);
    // Udgaverne skal findes 2 år frem, så der kan bookes langt ud i fremtiden
    if (!sikretUdgaver) { sikretUdgaver = true; await supabase.rpc("sikr_udgaver"); }
    const [pl, ud] = await Promise.all([
      supabase.from("placeringer").select("id, navn, type, foelger_id, raekkefoelge, aktiv, position_type, position").eq("publikation_id", p.id).order("raekkefoelge"),
      supabase.from("udgaver").select("id, udgivelsesdato, aflyst, note, antal_sider, deadline, tillaeg(id, navn, aflyst)").eq("publikation_id", p.id).order("udgivelsesdato"),
    ]);
    const pls = (pl.data ?? []) as Placering[];
    setPlaceringer(pls);
    setUdgaver((ud.data ?? []) as UdgaveMini[]);

    if (ny) {
      const kid = sp.get("kunde");
      let k: KundeMini | null = null;
      if (kid) {
        const { data } = await supabase.from("kunder").select("id, navn, kundenummer, status, fast_side_id").eq("id", kid).maybeSingle();
        k = (data as KundeMini) ?? null;
      }
      setKunde(k);
      const naeste = ((ud.data ?? []) as UdgaveMini[]).find((u) => u.udgivelsesdato >= idag() && !u.aflyst);
      const start: AftaleT = {
        id: "", ordrenummer: null, kunde_id: k?.id ?? "", publikation_id: p.id, titel: "", type: "engang",
        status: "aktiv", egenannonce: false, redaktionelt: false, print: true, saelger_id: null, fra_dato: naeste?.udgivelsesdato ?? idag(), til_dato: naeste?.udgivelsesdato ?? idag(), moenster: "hver",
        spalter: 2, hoejde_mm: 100, placering_id: pls.find((x) => x.navn === "Fri placering")?.id ?? pls[0]?.id ?? "",
        side_id: k?.fast_side_id ?? null, note: "",
      };
      // Genaktivér: kopi af kundens sidste aftale (størrelse, placering, side og titel)
      const kopiId = sp.get("kopi");
      if (kopiId) {
        const { data: kopi } = await supabase.from("aftaler").select("titel, spalter, hoejde_mm, placering_id, side_id").eq("id", kopiId).maybeSingle();
        if (kopi) Object.assign(start, { titel: (kopi as { titel: string }).titel, spalter: (kopi as { spalter: number }).spalter, hoejde_mm: Number((kopi as { hoejde_mm: number }).hoejde_mm),
          placering_id: (kopi as { placering_id: string }).placering_id, side_id: (kopi as { side_id: string | null }).side_id });
      }
      // Ugerne udfyldes efter standardmønsteret (hver uge fra første kommende udgave)
      const alle = (ud.data ?? []) as UdgaveMini[];
      // Kun ugerne i aftalens periode (en ny aftale starter med én uge)
      const slut = start.til_dato ?? alle[alle.length - 1]?.udgivelsesdato ?? start.fra_dato;
      const uger: Indrykning[] = alle.filter((u) => !u.aflyst && u.udgivelsesdato >= start.fra_dato && u.udgivelsesdato <= slut
        && passerMoenster(start.moenster, start.fra_dato, u.udgivelsesdato)).map((u) => ({
          id: "ny-" + crypto.randomUUID(), udgave_id: u.id, tillaeg_id: null, loebenummer: null, afvigende: false,
          spalter: start.spalter, hoejde_mm: start.hoejde_mm, placering_id: start.placering_id, side_id: start.side_id,  sidenummer: null, status: "mangler_materiale", annoncetype: "skal_laves", aflyst: false, note: "", ny: true }));
      setOrig({ a: start, o: { pakkepris: null, fakturaplan: null }, ind: [] });
      setA(start); setO({ pakkepris: null, fakturaplan: null }); setInd(uger); setSlet(new Set()); setPriser(new Map());
      return;
    }
    const [ar, oe, ir, pr] = await Promise.all([
      supabase.from("aftaler").select("*").eq("id", id!).maybeSingle(),
      seSalg ? supabase.from("aftale_oekonomi").select("pakkepris, fakturaplan").eq("aftale_id", id!).maybeSingle() : Promise.resolve({ data: null }),
      supabase.from("indrykninger").select("*").eq("aftale_id", id!),
      seSalg ? supabase.rpc("aftale_priser", { p_aftale_id: id }) : Promise.resolve({ data: [] }),
    ]);
    if (!ar.data) { setIkkeFundet(true); return; }
    const af = { ...(ar.data as AftaleT), hoejde_mm: Number((ar.data as AftaleT).hoejde_mm) };
    const oek = (oe.data as Oekonomi) ?? { pakkepris: null, fakturaplan: null };
    const indr = ((ir.data ?? []) as Indrykning[]).map((x) => ({ ...x, hoejde_mm: Number(x.hoejde_mm) }));
    setOrig({ a: af, o: { ...oek, pakkepris: oek.pakkepris === null ? null : Number(oek.pakkepris) }, ind: indr });
    setA(af); setO({ ...oek, pakkepris: oek.pakkepris === null ? null : Number(oek.pakkepris) }); setInd(indr); setSlet(new Set());
    setPriser(new Map(((pr.data ?? []) as Pris[]).map((x) => [x.indrykning_id, x])));
    const { data: kd } = await supabase.from("kunder").select("id, navn, kundenummer, status, fast_side_id").eq("id", af.kunde_id).maybeSingle();
    setKunde((kd as KundeMini) ?? null);
  }, [id, ny, sp, seSalg]);
  useEffect(() => { hent(); }, [hent]);

  // Kundeboks: kontakt, sælger og rabat i dag
  const kid = kunde?.id;
  useEffect(() => {
    if (!kid) { setBoks(null); return; }
    (async () => {
      const start = a?.fra_dato && a.fra_dato > idag() ? a.fra_dato : null;
      const [k, s, r, r2] = await Promise.all([
        supabase.from("kunder").select("telefon, email, materialenoter, saelger_id, kontaktpersoner(navn, telefon, email, hovedkontakt)").eq("id", kid).maybeSingle(),
        supabase.rpc("saelgere"),
        seSalg ? supabase.rpc("gaeldende_rabat", { p_kunde_id: kid, p_dato: idag() }) : Promise.resolve({ data: null }),
        seSalg && start ? supabase.rpc("gaeldende_rabat", { p_kunde_id: kid, p_dato: start }) : Promise.resolve({ data: null }),
      ]);
      setRabatStart(r2.data === null || r2.data === undefined ? null : Number(r2.data));
      const kb = k.data as KundeBoks | null;
      setBoks(kb);
      const sl = ((s.data ?? []) as { id: string; fulde_navn: string; initialer: string }[]).find((x) => x.id === kb?.saelger_id);
      setSaelger(sl ? sl.fulde_navn || sl.initialer : "");
      setRabatIdag(r.data === null || r.data === undefined ? null : Number(r.data));
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kid, seSalg, boksNr, a?.fra_dato]);

  // Flag og noter
  const hentNoterNu = useCallback(async () => {
    if (ny || !id) return;
    setNoter((await hentNoter([id])).get(id) ?? []);
  }, [id, ny]);
  useEffect(() => {
    hentNoterNu();
    supabase.from("profiler").select("id, fulde_navn, initialer").then(({ data }) =>
      setNavne(new Map(((data ?? []) as { id: string; fulde_navn: string; initialer: string }[]).map((x) => [x.id, x.fulde_navn || x.initialer]))));
  }, [hentNoterNu]);

  // Efter gem: har kunden en rabataftale? Ellers spørg, eller sæt et flag.
  async function tjekRabat(aid: string) {
    if (!seSalg) return;
    const { data } = await supabase.rpc("foreslaa_rabattrin", { p_aftale_id: aid });
    const f = ((data ?? []) as Forslag[])[0];
    if (!f) return;
    const { data: aabne } = await supabase.from("aftale_noter").select("id").eq("aftale_id", aid).eq("type", "flag").eq("loest", false).eq("overskrift", "Kunden har ingen rabataftale");
    if ((aabne ?? []).length) return;
    const grundlag = f.antal == null ? "Aftalen er løbende hver uge" : `Aftalen giver ${f.antal} ${f.antal === 1 ? "annonce" : "annoncer"} i perioden`;
    const ja = window.confirm(`Kunden har ingen rabataftale.\n\n${grundlag}, så kunden kan få "${f.navn}" (${String(f.procent).replace(".", ",")} %) fra ${datoKort(f.gyldig_fra).replace(/\.$/, "")}.\n\nVil du give kunden den rabat nu?\n\nTryk Annuller for at sætte et flag i stedet.`);
    if (ja) {
      await supabase.from("kunde_rabatter").insert({ kunde_id: kunde!.id, trin_id: f.trin_id, gyldig_fra: f.gyldig_fra, betegnelse: f.navn });
      setBoksNr((n) => n + 1);
    } else {
      await supabase.from("aftale_noter").insert({ aftale_id: aid, type: "flag", overskrift: "Kunden har ingen rabataftale",
        tekst: `${grundlag}. Forslag: ${f.navn} (${String(f.procent).replace(".", ",")} %).` });
    }
  }

  async function sletAftale() {
    const uger = orig!.ind.length;
    if (!window.confirm(`Er du helt sikker?\n\nAftale ${orig!.a.ordrenummer}${orig!.a.titel ? ` (${orig!.a.titel})` : ""} og ${uger} ${uger === 1 ? "uge" : "uger"} bliver slettet. ${orig!.a.importeret_fra ? "Aftalen er fra annoncesystem.dk, så ugerne forsvinder også fra omsætningen. " : ""}Det kan ikke fortrydes.`)) return;
    const { data, error } = await supabase.rpc("slet_aftaler", { p_ids: [orig!.a.id] });
    const r = ((data ?? []) as { slettet: boolean; grund: string | null }[])[0];
    if (error || !r) setBesked({ tekst: "Aftalen kunne ikke slettes.", fejl: true });
    else if (!r.slettet) setBesked({ tekst: `Aftalen er ikke slettet: ${r.grund}.`, fejl: true });
    else { setA(orig!.a); setO(orig!.o); setInd(orig!.ind); setSlet(new Set()); setTimeout(() => navigate("/backbone/aftaler", { replace: true }), 0); }
  }

  // Pris pr. indrykning for aftalens standard (vises, mens man ændrer)
  const fKunde = a?.kunde_id, fPl = a?.placering_id, fSp = a?.spalter, fH = a?.hoejde_mm, fDato = a?.fra_dato;
  useEffect(() => {
    if (!seSalg || !fPl || !fSp || !fH) return;
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc("beregn_pris", {
        p_placering_id: fPl, p_spalter: fSp, p_hoejde_mm: fH, p_dato: fDato && fDato > idag() ? fDato : idag(), p_kunde_id: fKunde || null,
      });
      if (error) { setForslag(null); setForslagFejl(error.message.includes("ingen pris") ? "Der er ingen pris for placeringen." : error.message.includes("bredere") ? "Annoncen er bredere end siden." : "Prisen kan ikke beregnes."); }
      else { setForslag((data as Beregning[])[0]); setForslagFejl(null); }
    }, 300);
    return () => clearTimeout(t);
  }, [seSalg, fKunde, fPl, fSp, fH, fDato, boksNr]); // boksNr: hent igen, når kunden har fået rabat

  // Kundesøgning for en ny aftale uden kunde
  useEffect(() => {
    if (!ny || kunde || kundeSoeg.trim().length < 2) { setKundeHits([]); return; }
    const t = setTimeout(async () => {
      const q = kundeSoeg.trim();
      const { data } = await supabase.from("kunder").select("id, navn, kundenummer, status, fast_side_id")
        .or(`navn.ilike.%${q.replace(/[%,()]/g, "")}%${/^\d+$/.test(q) ? `,kundenummer.eq.${q}` : ""}`).neq("status", "lukket").limit(8);
      setKundeHits((data ?? []) as KundeMini[]);
    }, 250);
    return () => clearTimeout(t);
  }, [kundeSoeg, ny, kunde]);

  const plNavn = useMemo(() => new Map(placeringer.map((p) => [p.id, p.navn])), [placeringer]);
  const udgaveMap = useMemo(() => new Map(udgaver.map((u) => [u.id, u])), [udgaver]);

  if (ikkeFundet) return <><p className="error">Aftalen findes ikke, eller du har ikke adgang til den.</p><Link to="/backbone/aftaler">← Aftaler</Link></>;
  if (!a || !orig || !pub) return <p className="muted">Indlæser …</p>;

  const kanRette = seSalg;
  const slutVisning = a.til_dato ?? udgaver[udgaver.length - 1]?.udgivelsesdato ?? a.fra_dato;
  const synligeUdgaver = udgaver.filter((u) => u.udgivelsesdato >= a.fra_dato && u.udgivelsesdato <= slutVisning);
  const bookede = new Map(ind.filter((x) => !x.tillaeg_id).map((x) => [x.udgave_id, x]));
  const tillaegBookede = ind.filter((x) => x.tillaeg_id);

  // ── Ændringer ──
  const aendretAftale = AFTALE_FELTER.some((f) => !lig(a[f], orig.a[f]));
  const aendretO = seSalg && !lig(o, orig.o);
  const oi = new Map(orig.ind.map((x) => [x.id, x]));
  // Nye uger tæller kun, hvis de ligger i aftalens periode (sikring mod uger uden for perioden)
  const iPerioden = (x: Indrykning) => { const d = udgaveMap.get(x.udgave_id)?.udgivelsesdato ?? ""; return d >= a.fra_dato && (!a.til_dato || d <= a.til_dato); };
  const nyeInd = ind.filter((x) => x.ny && iPerioden(x));
  const sletInd = ind.filter((x) => !x.ny && slet.has(x.id));
  const rettedeInd = ind.filter((x) => !x.ny && !slet.has(x.id) && oi.has(x.id) && IND_FELTER.some((f) => !lig(x[f], oi.get(x.id)![f])));
  const antal = (aendretAftale ? 1 : 0) + (aendretO ? 1 : 0) + nyeInd.length + sletInd.length + rettedeInd.length;

  const standard = (x: Indrykning): Indrykning => ({ ...x, spalter: a.spalter, hoejde_mm: a.hoejde_mm, placering_id: a.placering_id });
  const visRaekke = (x: Indrykning) => (x.afvigende ? x : standard(x));

  /** Ændrer aftalen. Ændres mønster eller periode, lægges ugerne om (dog aldrig afvigende eller udkomne uger). */
  function setAftale(ae: Partial<AftaleT>) {
    setBesked(null);
    const n = { ...a!, ...ae };
    // Én uge: flytter man fra-datoen, følger til-datoen med
    if ("fra_dato" in ae && !("til_dato" in ae) && a!.til_dato === a!.fra_dato) n.til_dato = n.fra_dato;
    if (n.til_dato && n.til_dato < n.fra_dato) n.til_dato = n.fra_dato;
    n.type = typeFraPeriode(n.fra_dato, n.til_dato);
    // Købt som en bestemt side (forside, side 2/3, bagside, navngiven side): den står altid dér
    if ("placering_id" in ae) {
      const koebt = placeringer.find((p) => p.id === n.placering_id);
      if (koebt && koebt.position_type !== "ingen") n.side_id = koebt.id;
      else if (a!.side_id === a!.placering_id) n.side_id = null;
    }
    // Uger, der fulgte aftalens side, følger med
    if (n.side_id !== a!.side_id && !("moenster" in ae)) {
      setInd((l) => l.map((x) => (!x.afvigende && x.side_id === a!.side_id && !x.sidenummer ? { ...x, side_id: n.side_id } : x)));
    }
    setA(n);
    if (("moenster" in ae || "fra_dato" in ae || "til_dato" in ae) && n.moenster !== "valgte") {
      const slut = n.til_dato ?? udgaver[udgaver.length - 1]?.udgivelsesdato ?? n.fra_dato;
      const skal = new Set(udgaver.filter((u) => !u.aflyst && u.udgivelsesdato >= n.fra_dato && u.udgivelsesdato <= slut
        && passerMoenster(n.moenster, n.fra_dato, u.udgivelsesdato)).map((u) => u.id));
      const nySlet = new Set(slet);
      const beholdt = ind.filter((x) => {
        if (x.tillaeg_id) return true;
        const u = udgaveMap.get(x.udgave_id);
        const laast = x.afvigende || (u && u.udgivelsesdato < idag());
        if (skal.has(x.udgave_id) || laast) { nySlet.delete(x.id); return true; }
        if (x.ny) return false;
        nySlet.add(x.id); return true;
      });
      const har = new Set(beholdt.filter((x) => !x.tillaeg_id).map((x) => x.udgave_id));
      const tilfoej = [...skal].filter((uid) => !har.has(uid)).map((uid) => nyRaekke(uid, n));
      setInd([...beholdt, ...tilfoej]); setSlet(nySlet);
    }
  }
  function nyRaekke(udgaveId: string, af: AftaleT, tillaegId: string | null = null): Indrykning {
    return { id: "ny-" + crypto.randomUUID(), udgave_id: udgaveId, tillaeg_id: tillaegId, loebenummer: null, afvigende: false,
      spalter: af.spalter, hoejde_mm: af.hoejde_mm, placering_id: af.placering_id, side_id: af.side_id,  sidenummer: null, status: "mangler_materiale", annoncetype: "skal_laves", aflyst: false, note: "", ny: true };
  }
  function skiftUge(u: UdgaveMini, til: boolean) {
    setBesked(null);
    const x = bookede.get(u.id);
    if (a!.moenster !== "valgte") setA({ ...a!, moenster: "valgte" });
    if (til) {
      if (x && slet.has(x.id)) setSlet((s) => { const z = new Set(s); z.delete(x.id); return z; });
      else if (!x) setInd((l) => [...l, nyRaekke(u.id, a!)]);
    } else if (x) {
      if (x.ny) setInd((l) => l.filter((y) => y.id !== x.id));
      else setSlet((s) => new Set(s).add(x.id));
    }
  }
  const retRaekke = (rid: string, ae: Partial<Indrykning>) => { setBesked(null); setInd((l) => l.map((x) => (x.id === rid ? { ...x, ...ae } : x))); };
  const goerAfvigende = (x: Indrykning, ae: Partial<Indrykning>) => retRaekke(x.id, { ...visRaekke(x), ...ae, afvigende: true });

  async function gem() {
    if (!a!.kunde_id) { setBesked({ tekst: "Vælg en kunde.", fejl: true }); return; }
    if (a!.print && (!(a!.spalter >= 1) || !(a!.hoejde_mm > 0))) { setBesked({ tekst: "Udfyld annoncens størrelse.", fejl: true }); return; }
    if (a!.print && a!.spalter > pub!.spalter) { setBesked({ tekst: `Annoncen kan højst være ${pub!.spalter} spalter bred.`, fejl: true }); return; }
    if (seSalg && o.pakkepris !== null && !o.fakturaplan) { setBesked({ tekst: "Vælg en fakturaplan for pakkeprisen.", fejl: true }); return; }
    if (sletInd.some((x) => (udgaveMap.get(x.udgave_id)?.udgivelsesdato ?? "") < idag())
        && !window.confirm("Du fjerner en uge, der allerede er udkommet. Er du helt sikker?")) return;
    setGemmer(true);
    let fejl: string | null = null;
    let aid = a!.id;
    const data = Object.fromEntries(AFTALE_FELTER.map((f) => [f, a![f]]));
    if (ny) {
      const r = await supabase.from("aftaler").insert({ ...data, publikation_id: pub!.id }).select("id").single();
      if (r.error) fejl = r.error.message; else aid = r.data.id;
    } else if (aendretAftale) {
      const r = await supabase.from("aftaler").update(data).eq("id", aid);
      if (r.error) fejl = r.error.message;
    }
    if (!fejl && seSalg && (ny ? o.pakkepris !== null : aendretO)) {
      const r = o.pakkepris === null
        ? await supabase.from("aftale_oekonomi").delete().eq("aftale_id", aid)
        : await supabase.from("aftale_oekonomi").upsert({ aftale_id: aid, pakkepris: o.pakkepris, fakturaplan: o.fakturaplan });
      if (r.error) fejl = r.error.message;
    }
    if (!fejl && sletInd.length) {
      const r = await supabase.from("indrykninger").delete().in("id", sletInd.map((x) => x.id));
      if (r.error) fejl = r.error.message;
    }
    for (const x of fejl ? [] : rettedeInd) {
      const v = visRaekke(x);
      const r = await supabase.from("indrykninger").update(seSalg
        ? { tillaeg_id: x.tillaeg_id, afvigende: x.afvigende, spalter: v.spalter, hoejde_mm: v.hoejde_mm, placering_id: v.placering_id, side_id: x.side_id, sidenummer: x.sidenummer, status: x.status, annoncetype: x.annoncetype, aflyst: x.aflyst, note: x.note }
        : { side_id: x.side_id, sidenummer: x.sidenummer, status: x.status, annoncetype: x.annoncetype, note: x.note }).eq("id", x.id);
      if (r.error) { fejl = r.error.message; break; }
    }
    if (!fejl && a!.print && nyeInd.length) {
      // Løbenumre i datoorden
      const sorteret = [...nyeInd].sort((p, q) => (udgaveMap.get(p.udgave_id)?.udgivelsesdato ?? "").localeCompare(udgaveMap.get(q.udgave_id)?.udgivelsesdato ?? ""));
      for (const x of sorteret) {
        const v = visRaekke(x);
        const r = await supabase.from("indrykninger").insert({ aftale_id: aid, udgave_id: x.udgave_id, tillaeg_id: x.tillaeg_id, afvigende: x.afvigende,
          spalter: v.spalter, hoejde_mm: v.hoejde_mm, placering_id: v.placering_id, side_id: x.side_id, sidenummer: x.sidenummer, status: x.status, annoncetype: x.annoncetype, aflyst: x.aflyst, note: x.note });
        if (r.error) { fejl = r.error.message; break; }
      }
    }
    setGemmer(false);
    const tekst = fejl ? (fejl.includes("indrykning_en_pr_udgave") ? "Kunden har allerede en annonce i en af udgaverne på denne aftale." : "Noget kunne ikke gemmes. Siden er genindlæst, så du kan se, hvad der faktisk er gemt.") : "Alle ændringer er gemt.";
    if (!fejl && aid) await tjekRabat(aid);
    if (ny && aid) {
      setOrig({ a: a!, o, ind }); setSlet(new Set());
      setTimeout(() => navigate(`/backbone/aftaler/${aid}`, { replace: true, state: { gemt: true } }), 0);
      if (fejl) setTimeout(() => alert(tekst), 300);
      return;
    }
    await hent();
    await hentNoterNu();
    setBesked({ tekst, fejl: !!fejl });
  }

  const prisklasser = placeringer.filter((p) => p.type === "prisklasse" && p.aktiv);
  const friSide = har("administrator", "redaktor", "layouter");
  const sidevalg = placeringer.filter((p) => p.aktiv && (p.type === "sidenavn" || ["Forside", "Side 2", "Side 3", "Bagside"].includes(p.navn)));
  const aktiveRaekker = ind.filter((x) => !slet.has(x.id) && !x.aflyst);
  const sum = [...priser.values()].reduce((s, p) => s + (p.netto ?? 0), 0);
  const ugeNr = (u: UdgaveMini) => {
    const samme = udgaver.filter((x) => !x.aflyst && isoUge(x.udgivelsesdato) === isoUge(u.udgivelsesdato) && x.udgivelsesdato.slice(0, 4) === u.udgivelsesdato.slice(0, 4));
    return samme.length > 1 ? `${isoUge(u.udgivelsesdato)}-${samme.indexOf(u) + 1}` : String(isoUge(u.udgivelsesdato));
  };

  return (
    <div className="aftale">
      <p className="kun-stor"><Link to={kunde ? `/backbone/kunder/${kunde.id}?fane=aftaler` : "/backbone/aftaler"}>← {kunde ? kunde.navn : "Aftaler"}</Link></p>
      <div className="row wrap kundehoved">
        <h1>{ny ? "Ny aftale" : `Aftale ${orig.a.ordrenummer}`}{orig.a.titel && !ny && <span className="muted"> · {orig.a.titel}</span>}</h1>
        <span className={`maerke ${a.status === "tilbud" ? "gul" : a.status === "aktiv" ? "blaa" : ""}`}>{STATUSSER.find((s) => s.v === a.status)?.t}</span>
        {a.egenannonce && <span className="maerke">{a.redaktionelt ? "Redaktionelt" : "Egenannonce"}</span>}
        <div className="spacer" />
        {!ny && (() => {
          const aabne = noter.filter((n) => n.type === "flag" && !n.loest).length;
          const antalNoter = noter.filter((n) => n.type === "note").length;
          return <span className="row" style={{ gap: "0.4rem" }}>
            {seSalg && !a.egenannonce && <button className="btn-link noteknap" onClick={() => setOrdreMail(true)}>✉ Send ordrebekræftelse</button>}
            <button className={`btn-link noteknap ${aabne ? "flag-aktiv" : ""}`} onClick={() => setNoteDialog("flag")}>⚑ {aabne ? `${aabne} flag` : "Flag"}</button>
            <button className="btn-link noteknap" onClick={() => setNoteDialog("note")}>✎ {antalNoter ? `${antalNoter} noter` : "Note"}</button>
          </span>;
        })()}
      </div>
      {ordreMail && kunde && (() => {
        const linjer = ind.filter((x) => !x.ny && !slet.has(x.id) && !x.aflyst && !x.tillaeg_id)
          .map((x) => ({ x, u: udgaveMap.get(x.udgave_id)! })).filter((r) => r.u).sort((p, q) => p.u.udgivelsesdato.localeCompare(q.u.udgivelsesdato));
        const total = linjer.reduce((s2, r) => s2 + Number(priser.get(r.x.id)?.netto ?? 0), 0);
        const pl = (id: string) => placeringer.find((p) => p.id === id)?.navn ?? "";
        const ugeTekst = (d: string) => `uge ${isoUge(d)} (${langDato(d)})`;
        const linjeTekst = (x: Indrykning) => { const v = visRaekke(x); return `${v.spalter} × ${String(v.hoejde_mm).replace(".", ",")} mm, ${pl(v.placering_id).toLowerCase()}`; };
        const prisTekst = (x: Indrykning, efter = "") => { const pr = priser.get(x.id)?.netto; return !udenPris && o.pakkepris === null && pr != null ? ` – ${kr(Number(pr))} kr.${efter}` : ""; };
        const normale = linjer.filter((r) => !r.x.afvigende);
        const afvigende = linjer.filter((r) => r.x.afvigende);
        const aflyste = ind.filter((x) => !x.ny && !slet.has(x.id) && x.aflyst && !x.tillaeg_id).map((x) => udgaveMap.get(x.udgave_id)).filter(Boolean) as UdgaveMini[];
        // Løbende aftaler og kampagner med mønster skrives som én linje; valgte uger og engangsannoncer pr. uge
        const samlet = a.moenster !== "valgte" && normale.length > 1;
        const moensterTekst = MOENSTRE.find((m) => m.v === a.moenster)?.t ?? "";
        const aftaleTekst = [
          `Ordre ${orig.a.ordrenummer}${a.titel ? ` · ${a.titel}` : ""}`,
          ...(samlet
            ? [`· ${moensterTekst} fra ${ugeTekst(normale[0].u.udgivelsesdato)} ${a.til_dato ? `til ${ugeTekst(normale[normale.length - 1].u.udgivelsesdato)}` : "– løbende"}: ${linjeTekst(normale[0].x)}${prisTekst(normale[0].x, " pr. annonce")}`]
            : normale.map(({ x, u }) => `· ${ugeTekst(u.udgivelsesdato).replace(/^u/, "U")}: ${linjeTekst(x)}${prisTekst(x)}`)),
          ...(afvigende.length ? [``, `Uger med en anden størrelse eller placering:`, ...afvigende.map(({ x, u }) => `· ${ugeTekst(u.udgivelsesdato).replace(/^u/, "U")}: ${linjeTekst(x)}${prisTekst(x)}`)] : []),
          ...(aflyste.length ? [``, `Ingen annonce i: ${aflyste.map((u) => `uge ${isoUge(u.udgivelsesdato)}`).join(", ")}`] : []),
          ...(udenPris ? [] : o.pakkepris !== null ? [``, `Samlet pris: ${kr(o.pakkepris)} kr. ekskl. moms`]
            : a.til_dato && linjer.length > 1 ? [``, `I alt: ${kr(total)} kr. ekskl. moms`] : []),
        ].join("\n");
        return <MailVindue type="ordrebekraeftelse" kundeId={kunde.id} kundeNavn={kunde.navn} kundeEmail={boks?.email ?? ""} aftaleId={id!}
          felter={{ ordrenummer: String(orig.a.ordrenummer ?? ""), aftale: aftaleTekst }} onLuk={() => setOrdreMail(false)}
          ekstra={<label className="inline" style={{ marginTop: "0.6rem" }}><input type="checkbox" checked={udenPris} onChange={(e) => setUdenPris(e.target.checked)} /> Uden pris</label>} />;
      })()}
      {noteDialog && (
        <NoteDialog aftaleId={id!} titel={`Aftale ${orig.a.ordrenummer} · ${kunde?.navn ?? ""}`} noter={noter} navne={navne} startType={noteDialog}
          migId={profil?.id ?? ""} erAdmin={har("administrator")} onLuk={() => setNoteDialog(null)} onAendret={hentNoterNu} />
      )}

      {/* Kunde */}
      <section className="panel">
        {kunde ? (
          <div className="kundeboks">
            <p style={{ margin: 0 }}>Kunde: <Link to={`/backbone/kunder/${kunde.id}`}><strong>{kunde.navn}</strong></Link>
              <span className="muted"> · {kunde.kundenummer ?? "Emne"}</span>
              {ny && <button className="btn-link small" onClick={() => { setKunde(null); setA({ ...a, kunde_id: "" }); }}>Skift</button>}</p>
            {boks && (() => {
              const hk = boks.kontaktpersoner.find((c) => c.hovedkontakt) ?? boks.kontaktpersoner[0];
              const tlf = hk?.telefon || boks.telefon, mail = hk?.email || boks.email;
              return <dl className="kundeboks-felter">
                {hk && <><dt>Kontakt</dt><dd>{hk.navn}</dd></>}
                {tlf && <><dt>Telefon</dt><dd><a href={`tel:${tlf.replace(/\s/g, "")}`}>{tlf}</a></dd></>}
                {mail && <><dt>E-mail</dt><dd><a href={`mailto:${mail}`}>{mail}</a></dd></>}
                <dt>Sælger</dt><dd>{saelger || <span className="muted">Ingen</span>}</dd>
                {seSalg && <><dt>Rabat i dag</dt><dd>{rabatIdag ? `${String(rabatIdag).replace(".", ",")} %` : <span className="muted">Ingen rabataftale</span>}</dd></>}
                {seSalg && a.fra_dato > idag() && rabatStart !== null && rabatStart !== (rabatIdag ?? 0) && <><dt>Ved start</dt>
                  <dd>Uge <UgeMaerke dato={a.fra_dato} lille />: {rabatStart ? `${String(rabatStart).replace(".", ",")} %` : "ingen rabat"}</dd></>}
                {boks.materialenoter && <><dt>Faste noter</dt><dd className="journaltekst">{boks.materialenoter}</dd></>}
              </dl>;
            })()}
          </div>
        ) : (
          <div>
            <label className="feltnavn">Vælg kunde</label>
            <input className="soeg" placeholder="Søg på navn eller kundenummer" value={kundeSoeg} onChange={(e) => setKundeSoeg(e.target.value)} autoFocus aria-label="Søg kunde" />
            <ul className="enkel hits">{kundeHits.map((k) => (
              <li key={k.id}><button className="btn-link" onClick={() => { setKunde(k); setA({ ...a, kunde_id: k.id, side_id: a.side_id ?? k.fast_side_id }); }}>{k.navn}</button> <span className="muted small">{k.kundenummer ?? "Emne"}</span></li>
            ))}</ul>
          </div>
        )}
      </section>

      <div className="kort-gitter">
        <section className="panel form-gitter">
          <h2>Aftalen</h2>
          <label className="bred">Titel<input value={a.titel} placeholder="fx Årsaftale 2027 eller Julekampagne" disabled={!kanRette} onChange={(e) => setAftale({ titel: e.target.value })} /></label>
          <div><span className="feltnavn">Type</span><div className="type-felt"><span className="maerke type-maerke">{TYPER.find((t) => t.v === a.type)?.t}</span>
            <span className="muted small">Følger perioden</span></div></div>
          <label>Status<select value={a.status} disabled={!kanRette} onChange={(e) => setAftale({ status: e.target.value as AftaleT["status"] })}>{STATUSSER.map((t) => <option key={t.v} value={t.v}>{t.t}</option>)}</select></label>
          {(() => {
            // Uger med en avis: fra 8 uger tilbage og frem (plus aftalens egne datoer)
            const graense = new Date(Date.now() - 56 * 864e5).toISOString().slice(0, 10);
            const valg = udgaver.filter((u) => u.udgivelsesdato >= graense || u.udgivelsesdato === a.fra_dato || u.udgivelsesdato === a.til_dato);
            const flere = new Set(valg.filter((u, i) => valg.findIndex((v) => isoUge(v.udgivelsesdato) === isoUge(u.udgivelsesdato) && v.udgivelsesdato.slice(0, 4) === u.udgivelsesdato.slice(0, 4)) !== i).map((u) => isoUge(u.udgivelsesdato)));
            const tekst = (u: UdgaveMini) => `Uge ${isoUge(u.udgivelsesdato)}${flere.has(isoUge(u.udgivelsesdato)) ? ` (${datoKort(u.udgivelsesdato)})` : ""} · ${u.udgivelsesdato.slice(0, 4)}${u.aflyst ? " – aflyst" : ""}`;
            const ugeFelt = (vaerdi: string | null, tom: string, onVaelg: (d: string | null) => void, navn: string) => (
              <select className="uge-valg" value={vaerdi && valg.some((u) => u.udgivelsesdato === vaerdi) ? vaerdi : ""} disabled={!kanRette} aria-label={`${navn}: uge`}
                onChange={(e) => onVaelg(e.target.value || null)}>
                <option value="">{vaerdi && !valg.some((u) => u.udgivelsesdato === vaerdi) ? `Uge ${isoUge(vaerdi)}` : tom}</option>
                {valg.map((u) => <option key={u.id} value={u.udgivelsesdato}>{tekst(u)}</option>)}
              </select>
            );
            return <>
              <div className="bred datorække"><span className="feltnavn">Fra</span>
                <div className="row">{ugeFelt(a.fra_dato, "Vælg uge", (d) => d && setAftale({ fra_dato: d }), "Fra")}
                  <input type="date" value={a.fra_dato} disabled={!kanRette} aria-label="Fra: dato" onChange={(e) => e.target.value && setAftale({ fra_dato: e.target.value })} /></div></div>
              <div className="bred datorække"><span className="feltnavn">Til <span className="muted">(tom = løbende)</span></span>
                <div className="row">{ugeFelt(a.til_dato, "Løbende", (d) => setAftale({ til_dato: d }), "Til")}
                  <input type="date" value={a.til_dato ?? ""} disabled={!kanRette} aria-label="Til: dato" onChange={(e) => setAftale({ til_dato: e.target.value || null })} /></div></div>
            </>;
          })()}
          {seSalg && <label className="bred">Sælger (får omsætningen)<select value={a.saelger_id ?? ""} disabled={!kanRette} onChange={(e) => setAftale({ saelger_id: e.target.value || null })}>
            <option value="">{ny ? `Kundens sælger${saelger ? ` (${saelger})` : ""}` : "Ingen"}</option>
            {saelgerListe.map((x) => <option key={x.id} value={x.id}>{x.navn}</option>)}</select></label>}
          <label className="bred">Medie<select value={a.print ? "print" : "online"} disabled={!kanRette || (a.print && !ny && orig.ind.length > 0)}
            onChange={(e) => setAftale({ print: e.target.value === "print" })}>
            <option value="print">Print (evt. med online og SoMe)</option><option value="online">Kun online og SoMe</option></select>
            {a.print && !ny && orig.ind.length > 0 && <span className="small muted">Har uger i avisen, så den kan ikke laves om til kun online</span>}</label>
          {a.print && <label className="bred">Hvilke uger<select value={a.moenster} disabled={!kanRette} onChange={(e) => setAftale({ moenster: e.target.value as AftaleT["moenster"] })}>{MOENSTRE.map((t) => <option key={t.v} value={t.v}>{t.t}</option>)}</select></label>}
          <label className="bred inline"><input type="checkbox" checked={a.egenannonce} disabled={!kanRette} onChange={(e) => setAftale(e.target.checked ? { egenannonce: true } : { egenannonce: false, redaktionelt: false })} /> Egenannonce (faktureres ikke)</label>
          {a.egenannonce && <label className="bred inline indrykket"><input type="checkbox" checked={a.redaktionelt} disabled={!kanRette} onChange={(e) => setAftale({ redaktionelt: e.target.checked })} /> Regnes som redaktionelt (fx kolofonen)</label>}
          <label className="bred">Note<textarea rows={2} value={a.note} disabled={!kanRette} onChange={(e) => setAftale({ note: e.target.value })} /></label>
        </section>

        <div>
          {a.print && <section className="panel form-gitter">
            <h2>Annoncen</h2>
            <label className="bred">Størrelse<span className="row"><input type="number" min={1} max={pub.spalter} value={a.spalter} disabled={!kanRette} aria-label="Spalter" style={{ width: "5rem" }} onChange={(e) => setAftale({ spalter: Number(e.target.value) })} /> sp. ×
              <input type="number" min={1} step="0.5" value={a.hoejde_mm} disabled={!kanRette} aria-label="Højde i mm" style={{ width: "7rem" }} onChange={(e) => setAftale({ hoejde_mm: Number(e.target.value) })} /> mm</span></label>
            <label className="bred">Købt placering (pris)<select value={a.placering_id} disabled={!kanRette} onChange={(e) => setAftale({ placering_id: e.target.value })}>
              {prisklasser.map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}</select></label>
            {(() => {
              const koebt = placeringer.find((p) => p.id === a.placering_id);
              const fast = !!koebt && koebt.position_type !== "ingen";
              // Sælger: højreside kan kun ønske højresider; fri placering kan ønske alle
              const valg = fast ? sidevalg.filter((p) => p.id === koebt!.id)
                : friSide || koebt?.navn !== "Højreside" ? sidevalg
                : sidevalg.filter((p) => { const n = sideFor(p, pub.standard_antal_sider); return n !== null && n % 2 === 1 && n >= 3; });
              return <label className="bred">Hvor den skal stå<select value={fast ? koebt!.id : a.side_id ?? ""} disabled={!kanRette || fast} onChange={(e) => setAftale({ side_id: e.target.value || null })}>
                {!fast && <option value="">Hvor der er plads</option>}{valg.map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}</select>
                {fast && <span className="small muted">Følger den købte placering</span>}</label>;
            })()}
            {seSalg && (
              <p className="bred muted small">{forslagFejl ?? (forslag ? <>Pris pr. uge: <strong>{kr(Number(forslag.netto))} kr.</strong> ({Number(forslag.andel_af_side).toLocaleString("da-DK")} % af en side{Number(forslag.samlet_rabat) > 0 ? `, rabat ${Number(forslag.samlet_rabat).toLocaleString("da-DK")} %` : ""}){o.pakkepris !== null && " – men pakkeprisen gælder"}{a.egenannonce && " – men egne annoncer faktureres ikke og tæller 0 kr."}</> : "")}</p>
            )}
          </section>}
          {seSalg && (
            <section className="panel form-gitter">
              <h2>Pakkepris</h2>
              <label className="bred inline"><input type="checkbox" checked={o.pakkepris !== null} onChange={(e) => { setBesked(null); setO(e.target.checked ? { pakkepris: 0, fakturaplan: "delt" } : { pakkepris: null, fakturaplan: null }); }} /> Aftalen har en samlet pakkepris (ingen rabat oveni)</label>
              {o.pakkepris !== null && (
                <>
                  <label>Pakkepris i alt<span className="row"><input inputMode="decimal" value={o.pakkepris} aria-label="Pakkepris" onChange={(e) => { setBesked(null); setO({ ...o, pakkepris: Number(e.target.value.replace(",", ".")) || 0 }); }} /> kr.</span></label>
                  <label>Fakturaplan<select value={o.fakturaplan ?? ""} onChange={(e) => { setBesked(null); setO({ ...o, fakturaplan: e.target.value as Oekonomi["fakturaplan"] }); }}>
                    {FAKTURAPLANER.map((f) => <option key={f.v} value={f.v}>{f.t}</option>)}</select></label>
                </>
              )}
            </section>
          )}
          {seSalg && !a.egenannonce && kunde && (ny ? <section className="panel"><h2>Hvem betaler</h2><p className="muted small">Gem aftalen først. Så kan du dele regningen.</p></section>
            : <Fordeling aftaleId={id!} ejer={{ id: kunde.id, navn: kunde.navn, kundenummer: kunde.kundenummer }} />)}
        </div>
      </div>

      {ny ? <section className="panel"><h2>Online og SoMe</h2><p className="muted small">Gem aftalen først. Så kan du tilføje perioder på hjemmesiderne og Facebook.</p></section>
        : seSalg ? <OnlineLinjer aftaleId={id!} fra={a.fra_dato} til={a.til_dato} kanRette={kanRette} seSalg={seSalg} egenannonce={a.egenannonce} />
        : <section className="panel"><h2>Online og SoMe</h2><p className="muted small">Onlineannoncerne står under Annoncer → Onlineannoncer.</p></section>}

      {a.print && <section className="panel">
        <div className="row wrap"><h2 style={{ margin: 0 }}>Uger</h2>
          <span className="muted small">{aktiveRaekker.length} annoncer{seSalg && !ny && priser.size > 0 && ` · i alt ${kr(sum)} kr.`}</span>
          {a.moenster !== "valgte" && kanRette && <span className="muted small">· Sæt eller fjern et flueben for at vælge uger selv</span>}
        </div>
        <div className="table-wrap scroll">
          <table className="table kort uger">
            <thead><tr><th className="c">Med</th><th>Nr.</th><th>Uge</th><th>Størrelse</th><th>Købt</th><th>Side</th><th>Status</th>{seSalg && <th>Pris</th>}<th className="c">Aflyst</th><th>Note</th></tr></thead>
            <tbody>
              {synligeUdgaver.map((u) => {
                const x = bookede.get(u.id);
                const med = !!x && !slet.has(x.id);
                const v = x ? visRaekke(x) : null;
                const pris = x ? priser.get(x.id) : undefined;
                const aendret = x && (x.ny || (oi.has(x.id) && IND_FELTER.some((f) => !lig(x[f], oi.get(x.id)![f]))));
                const fortid = u.udgivelsesdato < idag();
                const tillaeg = tillaegBookede.filter((t) => t.udgave_id === u.id);
                return [
                  <tr key={u.id} className={!med ? (x ? "slettes" : "ikke-med") : aendret ? (x!.ny ? "ny" : "aendret") : x!.aflyst ? "inaktiv" : x!.afvigende ? "afviger" : ""}>
                    <td className="c" data-label="Med"><input type="checkbox" checked={med} disabled={!kanRette || (u.aflyst && !x)} aria-label={`Med i uge ${ugeNr(u)}`} onChange={(e) => skiftUge(u, e.target.checked)} /></td>
                    <td className="kort-titel nowrap">{x ? annoncenr(orig.a.ordrenummer, x.loebenummer) : ""}{x?.afvigende && <span className="maerke gul">Afvigende</span>}</td>
                    <td data-label="Uge" className="nowrap"><Link className="ugelink" to={`/backbone/aftaler?uge=${u.udgivelsesdato}`} data-tip="Se alle annoncer i ugen"><UgeMaerke dato={u.udgivelsesdato} nr={ugeNr(u)} /> <span className="muted small">{datoKort(u.udgivelsesdato)}</span></Link><span className="muted small">{u.aflyst ? " · aflyst udgave" : ""}{fortid ? " · udkommet" : ""}</span></td>
                    {med && v ? (
                      <>
                        <td data-label="Størrelse" className="nowrap">
                          <input type="number" min={1} max={pub.spalter} className="lille" value={v.spalter} disabled={!kanRette} aria-label="Spalter i ugen" onChange={(e) => goerAfvigende(x!, { spalter: Number(e.target.value) })} /> ×
                          <input type="number" min={1} step="0.5" className="lille" value={v.hoejde_mm} disabled={!kanRette} aria-label="Højde i ugen" onChange={(e) => goerAfvigende(x!, { hoejde_mm: Number(e.target.value) })} />
                        </td>
                        <td data-label="Købt"><select value={v.placering_id} disabled={!kanRette} aria-label="Købt placering i ugen" onChange={(e) => goerAfvigende(x!, { placering_id: e.target.value })}>
                          {prisklasser.map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}</select>
                          {x!.afvigende && kanRette && <button className="btn-link small" onClick={() => retRaekke(x!.id, { afvigende: false, spalter: a.spalter, hoejde_mm: a.hoejde_mm, placering_id: a.placering_id })}>Som aftalen</button>}</td>
                        <td data-label="Side">{(() => {
                          const antal = u.antal_sider ?? pub!.standard_antal_sider;
                          const plU = medUdgaveSider(placeringer, udgSider, u.id);
                          const liste = sideListe(plU, antal);
                          const koebt = plU.find((p) => p.id === v.placering_id);
                          const tilladt = new Set(friSide ? liste.map((l) => l.nr) : tilladteSider(koebt, antal));
                          const ønsket = x!.side_id ? plU.find((p) => p.id === x!.side_id) : koebt && koebt.position_type !== "ingen" ? koebt : undefined;
                          const auto = ønsket ? sideFor(ønsket, antal) : null;
                          const forsvundet = x!.sidenummer !== null && x!.sidenummer > antal;
                          return <>
                            <select value={x!.sidenummer ?? ""} aria-label="Side i avisen" onChange={(e) => retRaekke(x!.id, { sidenummer: e.target.value ? Number(e.target.value) : null })}>
                              <option value="">{auto ? `Som aftalen (${liste[auto - 1]?.tekst ?? "side " + auto})` : ønsket ? `Som aftalen (${ønsket.navn})` : "Hvor der er plads"}</option>
                              {forsvundet && <option value={x!.sidenummer!}>Side {x!.sidenummer} (findes ikke)</option>}
                              {liste.filter((l) => tilladt.has(l.nr) || l.nr === x!.sidenummer).map((l) => <option key={l.nr} value={l.nr}>{l.tekst}</option>)}
                            </select>
                            {forsvundet && <div className="small error">Avisen har kun {antal} sider</div>}
                            {(() => { const n = x!.sidenummer ?? auto; const pn = n ? liste[n - 1]?.tekst.split(" · ")[1] : undefined;
                              return n && koebt && pn !== koebt.navn && sideFor(koebt, antal) !== n && koebt.navn !== "Fri placering" && !(koebt.navn === "Højreside" && n % 2 === 1)
                                ? <div className="small muted">Pris som {koebt.navn}</div> : null; })()}
                          </>;
                        })()}</td>
                        <td data-label="Status"><span className="status-celle">
                          <StatusIkoner type={x!.annoncetype} status={x!.status} medTekst
                            onType={(t, st) => retRaekke(x!.id, st ? { annoncetype: t, status: st } : { annoncetype: t })} onStatus={(st) => retRaekke(x!.id, { status: st })} />
                          {(() => { const f = materialeFlag(x!, u.deadline, a.egenannonce); return f ? <span className={`materialeflag ${f}`} data-tip={f === "roed" ? "Deadline er overskredet" : "Under 24 timer til deadline"} /> : null; })()}
                        </span></td>
                        {seSalg && <td data-label="Pris" className="nowrap">{aendret ? <span className="muted small">gem for pris</span> : a.egenannonce ? <span className="muted small">{a.redaktionelt ? "Redaktionelt" : "Egen"}</span> : pris ? (pris.netto === null ? <span className="error small">{pris.pris_info.includes("ingen pris") ? "Ingen pris" : "Fejl"}</span> : `${kr(Number(pris.netto))} kr.`) : "–"}</td>}
                        <td className="c" data-label="Aflyst"><input type="checkbox" checked={x!.aflyst} disabled={!kanRette} aria-label="Aflyst" onChange={(e) => retRaekke(x!.id, { aflyst: e.target.checked })} /></td>
                        <td data-label="Note"><input value={x!.note} aria-label="Note til ugen" onChange={(e) => retRaekke(x!.id, { note: e.target.value })} />
                          {kanRette && u.tillaeg.filter((t) => !t.aflyst && !tillaeg.some((y) => y.tillaeg_id === t.id)).map((t) => (
                            <button key={t.id} className="btn-link small" onClick={() => setInd((l) => [...l, nyRaekke(u.id, a, t.id)])}>+ {t.navn}</button>))}</td>
                      </>
                    ) : <td colSpan={seSalg ? 7 : 6} className="kort-skjul" />}
                  </tr>,
                  ...tillaeg.filter((t) => !slet.has(t.id) || !t.ny).map((t) => (
                    <tr key={t.id} className={`tillaeg ${slet.has(t.id) ? "slettes" : t.ny ? "ny" : ""}`}>
                      <td className="c"><input type="checkbox" checked={!slet.has(t.id)} disabled={!kanRette} aria-label="Med i tillæg" onChange={(e) => {
                        if (t.ny && !e.target.checked) setInd((l) => l.filter((y) => y.id !== t.id));
                        else setSlet((s) => { const z = new Set(s); if (e.target.checked) z.delete(t.id); else z.add(t.id); return z; });
                      }} /></td>
                      <td className="kort-titel nowrap">{annoncenr(orig.a.ordrenummer, t.loebenummer)}</td>
                      <td data-label="Tillæg" colSpan={2}>I tillægget <strong>{u.tillaeg.find((y) => y.id === t.tillaeg_id)?.navn}</strong></td>
                      <td data-label="Købt">{plNavn.get(visRaekke(t).placering_id)}</td><td />
                      {seSalg && <td data-label="Pris">{priser.get(t.id)?.netto != null ? `${kr(Number(priser.get(t.id)!.netto))} kr.` : "–"}</td>}
                      <td className="c"><input type="checkbox" checked={t.aflyst} disabled={!kanRette} aria-label="Aflyst" onChange={(e) => retRaekke(t.id, { aflyst: e.target.checked })} /></td>
                      <td><input value={t.note} aria-label="Note" onChange={(e) => retRaekke(t.id, { note: e.target.value })} /></td>
                    </tr>
                  )),
                ];
              })}
            </tbody>
          </table>
        </div>
        {synligeUdgaver.length === 0 && <p className="muted">Der er ingen udgaver i perioden. Opret udgaver under Indstillinger → Publikationer og udgaver.</p>}
      </section>}

      {!ny && seSalg && (
        <p className="small" style={{ textAlign: "right" }}><button className="btn-link danger" onClick={sletAftale} data-testid="slet-aftale">Slet aftale</button></p>
      )}

      <GemBar antal={antal} gemmer={gemmer} besked={besked?.tekst ?? null} fejl={!!besked?.fejl}
        onGem={gem} onFortryd={() => { setA(orig.a); setO(orig.o); setInd(orig.ind); setSlet(new Set()); setBesked(null); }} />
    </div>
  );
}
