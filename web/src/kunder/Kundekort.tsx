import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import KundeFakturaer from "../faktura/KundeFakturaer";
import KundeOmsaetning from "../omsaetning/KundeOmsaetning";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "../supabase";
import { SALG_ROLLER, useMe } from "../me";
import { tidspunkt } from "../format";
import GemBar from "../GemBar";
import UgeMaerke from "../UgeMaerke";
import HurtigBooking from "./HurtigBooking";
import Fyldannoncer from "./Fyldannoncer";
import KundeSoeg from "./KundeSoeg";
import { RubrikKunde } from "./Rubrik";
import { DelEditor, hentDeling, delingTilLinjer, delingFejl, nyDeling, type Deling } from "../Fordeling";
import {
  KATEGORIER, KUNDE_FELTER, MEDIER, SALGSSTATUS, SALGSSTATUS_TEKST, gaeldendeRabat, tomKontakt, tomKunde, trinProcent,
  type Betaler, type Journal, type Kontakt, type Kunde, type Rabat, type Saelger, type Trin, type Valg,
} from "./typer";
import { STATUS_TEKST as AFTALE_STATUS, TYPE_TEKST } from "../aftaler/typer";

type Fane = "overblik" | "stamdata" | "kontakter" | "annoncer" | "aftaler" | "salg" | "fakturering" | "journal";
const FANER: { id: Fane; navn: string; salg?: boolean; kunEksisterende?: boolean }[] = [
  { id: "overblik", navn: "Overblik", kunEksisterende: true },
  { id: "stamdata", navn: "Stamdata" },
  { id: "kontakter", navn: "Kontakter" },
  { id: "annoncer", navn: "Annoncer" },
  { id: "aftaler", navn: "Aftaler", kunEksisterende: true },
  { id: "salg", navn: "Salg", salg: true },
  { id: "fakturering", navn: "Fakturering" },
  { id: "journal", navn: "Journal", kunEksisterende: true },
];

type Tilstand = {
  kunde: Kunde;
  kontakter: Kontakt[];
  brancher: string[];
  anledninger: string[];
  salgsstatus: string;
  rabatter: Rabat[];
  betaler: Betaler | null;
  deling: Deling | null;
};

const lig = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const idag = () => new Date().toISOString().slice(0, 10);

function fejltekst(msg: string) {
  if (msg.includes("kunder_kundenummer_key")) return "Kundenummeret er allerede i brug. Vælg et andet, eller lad feltet stå tomt.";
  if (msg.includes("en_hovedkontakt")) return "Der kan kun være én hovedkontakt.";
  if (msg.includes("procent")) return "Rabat skal være mellem 0 og 100 %.";
  if (msg.includes("gyldig_til")) return "En rabats til-dato skal ligge efter fra-datoen.";
  return "Noget kunne ikke gemmes. Siden er genindlæst, så du kan se, hvad der faktisk er gemt.";
}

export default function Kundekort() {
  const { id } = useParams();
  const ny = id === "ny";
  const [sp, setSp] = useSearchParams();
  const somEmne = ny && sp.get("emne") === "1";
  const navigate = useNavigate();
  const { profil, har } = useMe();
  const seSalg = har(...SALG_ROLLER);
  const erSaelger = har("saelger");
  const erAdmin = har("administrator");

  const [orig, setOrig] = useState<Tilstand | null>(null);
  const [t, setT] = useState<Tilstand | null>(null);
  const [slet, setSlet] = useState<Set<string>>(new Set());
  const [manueltNr, setManueltNr] = useState("");
  const [valg, setValg] = useState<Valg[]>([]);
  const [trin, setTrin] = useState<Trin[]>([]);
  const [sider, setSider] = useState<{ id: string; navn: string }[]>([]);
  const [bookNr, setBookNr] = useState(0);
  const [aftaler, setAftaler] = useState<{ id: string; ordrenummer: number; titel: string; type: string; status: string; fra_dato: string; til_dato: string | null; antal: number }[]>([]);
  const [rabatStatus, setRabatStatus] = useState<{ trin_navn: string; krav: number; booket: number; periode_fra: string; periode_til: string; mangler: number } | null>(null);
  const [saelgere, setSaelgere] = useState<Saelger[]>([]);
  const [journal, setJournal] = useState<Journal[]>([]);
  const [navne, setNavne] = useState(new Map<string, string>());
  const [gamle, setGamle] = useState(new Set<string>());   // sælgere fra det gamle annoncesystem (uden login)
  const [dubletter, setDubletter] = useState<{ id: string; kundenummer: number; navn: string; grund: string }[]>([]);
  const [gemmer, setGemmer] = useState(false);
  const [besked, setBesked] = useState<{ tekst: string; fejl: boolean } | null>(null);
  const [ikkeFundet, setIkkeFundet] = useState(false);

  const hent = useCallback(async () => {
    const [v, s, p, tr, sd] = await Promise.all([
      supabase.from("valgliste").select("*").order("raekkefoelge"),
      supabase.rpc("saelgere"),
      supabase.from("profiler").select("id, fulde_navn, initialer, gammel_saelger"),
      seSalg ? supabase.from("rabattrin").select("*, satser:rabattrin_satser(procent, gyldig_fra)").order("raekkefoelge") : Promise.resolve({ data: [] }),
      supabase.from("placeringer").select("id, navn, type, aktiv").order("raekkefoelge"),
    ]);
    setSider(((sd.data ?? []) as { id: string; navn: string; type: string; aktiv: boolean }[])
      .filter((x) => x.aktiv && (x.type === "sidenavn" || ["Forside", "Side 2", "Side 3", "Bagside"].includes(x.navn))));
    setTrin(((tr.data ?? []) as Trin[]).map((t) => ({ ...t, satser: t.satser.map((x) => ({ ...x, procent: Number(x.procent) })) })));
    setValg((v.data ?? []) as Valg[]);
    setSaelgere((s.data ?? []) as Saelger[]);
    setNavne(new Map(((p.data ?? []) as { id: string; fulde_navn: string; initialer: string }[]).map((x) => [x.id, x.fulde_navn || x.initialer])));
    setGamle(new Set(((p.data ?? []) as { id: string; gammel_saelger: boolean }[]).filter((x) => x.gammel_saelger).map((x) => x.id)));

    if (ny) {
      const start: Tilstand = {
        kunde: { ...tomKunde(), status: somEmne ? "emne" : "aaben", saelger_id: erSaelger ? profil?.id ?? null : null },
        kontakter: [], brancher: [], anledninger: [], salgsstatus: somEmne ? "emne" : "", rabatter: [], betaler: null, deling: null,
      };
      setOrig(start); setT(start); setSlet(new Set()); setJournal([]);
      return;
    }
    const [k, kp, b, a, j, sa, r] = await Promise.all([
      supabase.from("kunder").select("*").eq("id", id!).maybeSingle(),
      supabase.from("kontaktpersoner").select("*").eq("kunde_id", id!).order("hovedkontakt", { ascending: false }).order("oprettet"),
      supabase.from("kunde_brancher").select("valgliste_id").eq("kunde_id", id!),
      supabase.from("kunde_anledninger").select("valgliste_id").eq("kunde_id", id!),
      supabase.from("kunde_journal").select("*").eq("kunde_id", id!).order("tidspunkt", { ascending: false }),
      seSalg ? supabase.from("kunde_salg").select("salgsstatus").eq("kunde_id", id!).maybeSingle() : Promise.resolve({ data: null }),
      seSalg ? supabase.from("kunde_rabatter").select("*").eq("kunde_id", id!).order("gyldig_fra") : Promise.resolve({ data: [] }),
    ]);
    if (!k.data) { setIkkeFundet(true); return; }
    const kunde = k.data as Kunde;
    let betaler: Betaler | null = null;
    if (kunde.anden_betaler_id) {
      const bt = await supabase.from("betalere").select("*").eq("id", kunde.anden_betaler_id).maybeSingle();
      betaler = (bt.data as Betaler) ?? null;
    }
    const tilstand: Tilstand = {
      kunde,
      kontakter: (kp.data ?? []) as Kontakt[],
      brancher: ((b.data ?? []) as { valgliste_id: string }[]).map((x) => x.valgliste_id).sort(),
      anledninger: ((a.data ?? []) as { valgliste_id: string }[]).map((x) => x.valgliste_id).sort(),
      salgsstatus: (sa.data as { salgsstatus: string } | null)?.salgsstatus ?? "",
      rabatter: ((r.data ?? []) as Rabat[]).map((x) => ({ ...x, procent: x.procent === null ? null : Number(x.procent) })),
      betaler,
      deling: seSalg ? await hentDeling({ kunde_id: kunde.id }, kunde.id) : null,
    };
    setOrig(tilstand); setT(tilstand); setSlet(new Set());
    setJournal((j.data ?? []) as Journal[]);
    const [af, rs] = await Promise.all([
      supabase.from("aftaler").select("id, ordrenummer, titel, type, status, fra_dato, til_dato, indrykninger(aflyst)").eq("kunde_id", id!).order("ordrenummer", { ascending: false }),
      seSalg ? supabase.rpc("rabataftale_status", { p_kunde_id: id }) : Promise.resolve({ data: [] }),
    ]);
    setAftaler(((af.data ?? []) as { id: string; ordrenummer: number; titel: string; type: string; status: string; fra_dato: string; til_dato: string | null; indrykninger: { aflyst: boolean }[] }[])
      .map((x) => ({ ...x, antal: x.indrykninger.filter((i) => !i.aflyst).length })));
    setRabatStatus(((rs.data ?? []) as NonNullable<typeof rabatStatus>[])[0] ?? null);
  }, [id, ny, somEmne, seSalg, erSaelger, profil?.id]);

  useEffect(() => { hent(); }, [hent]);

  const hentJournal = useCallback(async () => {
    if (!id || ny) return;
    const { data } = await supabase.from("kunde_journal").select("*").eq("kunde_id", id).order("tidspunkt", { ascending: false });
    setJournal((data ?? []) as Journal[]);
  }, [id, ny]);

  // Dublettjek, når navn, CVR eller e-mail ændres
  const tjekNavn = t?.kunde.navn ?? "", tjekCvr = t?.kunde.cvr ?? "", tjekMail = t?.kunde.email ?? "";
  useEffect(() => {
    if (!t) return;
    const timer = setTimeout(async () => {
      if (tjekNavn.trim().length < 3 && !tjekCvr && !tjekMail) { setDubletter([]); return; }
      const { data } = await supabase.rpc("mulige_dubletter", {
        p_navn: tjekNavn.trim(), p_cvr: tjekCvr.trim(), p_email: tjekMail.trim(), p_undtagen: ny ? null : id,
      });
      setDubletter((data ?? []) as typeof dubletter);
    }, 500);
    return () => clearTimeout(timer);
  }, [tjekNavn, tjekCvr, tjekMail, ny, id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Ændringer ──
  const aendringer = useMemo(() => {
    if (!t || !orig) return { antal: 0, kunde: false, kontakter: 0, lister: false, salg: false, rabatter: 0, betaler: false };
    const kunde = KUNDE_FELTER.some((f) => !lig(t.kunde[f], orig.kunde[f])) || (ny && manueltNr !== "");
    const ok = new Map(orig.kontakter.map((c) => [c.id, c]));
    const kontakter = t.kontakter.filter((c) => c.ny || slet.has(c.id) || !lig(c, ok.get(c.id))).length;
    const lister = !lig(t.brancher, orig.brancher) || !lig(t.anledninger, orig.anledninger);
    const salg = t.salgsstatus !== orig.salgsstatus;
    const orr = new Map(orig.rabatter.map((r) => [r.id, r]));
    const rabatter = t.rabatter.filter((r) => r.ny || slet.has(r.id) || !lig(r, orr.get(r.id))).length;
    const betaler = !lig(t.betaler, orig.betaler) || !lig(t.deling, orig.deling);
    const antal = (kunde ? 1 : 0) + kontakter + (lister ? 1 : 0) + (salg ? 1 : 0) + rabatter + (betaler ? 1 : 0);
    return { antal, kunde, kontakter, lister, salg, rabatter, betaler };
  }, [t, orig, slet, ny, manueltNr]);

  if (ikkeFundet) return <><p className="error">Kunden findes ikke, eller du har ikke adgang til den.</p><Link to="/backbone/kunder">← Kunder</Link></>;
  if (!t || !orig) return <p className="muted">Indlæser …</p>;

  const k = t.kunde;
  const setK = (ae: Partial<Kunde>) => { setBesked(null); setT({ ...t, kunde: { ...k, ...ae } }); };
  const setKontakt = (cid: string, ae: Partial<Kontakt>) => {
    setBesked(null);
    setT({ ...t, kontakter: t.kontakter.map((c) => {
      if (ae.hovedkontakt && c.id !== cid) return { ...c, hovedkontakt: false };
      return c.id === cid ? { ...c, ...ae } : c;
    }) });
  };
  const setRabat = (rid: string, ae: Partial<Rabat>) => { setBesked(null); setT({ ...t, rabatter: t.rabatter.map((r) => (r.id === rid ? { ...r, ...ae } : r)) }); };
  const skiftSlet = (x: string, spoerg?: string) => {
    if (!slet.has(x) && spoerg && !window.confirm(spoerg)) return;
    setBesked(null);
    setSlet((s) => { const n = new Set(s); if (n.has(x)) n.delete(x); else n.add(x); return n; });
  };
  const skiftListe = (felt: "brancher" | "anledninger", vid: string) => {
    setBesked(null);
    const l = t[felt].includes(vid) ? t[felt].filter((x) => x !== vid) : [...t[felt], vid].sort();
    setT({ ...t, [felt]: l });
  };
  const liste = (navn: Valg["liste"]) => valg.filter((v) => v.liste === navn && (v.aktiv || t.brancher.includes(v.id) || t.anledninger.includes(v.id) || k.kilde_id === v.id));
  const rabatNu = gaeldendeRabat(t.rabatter.filter((x) => !slet.has(x.id)), trin, idag());
  const synligeFaner = FANER.filter((f) => (!f.salg || seSalg) && (!f.kunEksisterende || !ny));
  const fane: Fane = (synligeFaner.find((f) => f.id === sp.get("fane"))?.id) ?? (ny ? "stamdata" : "overblik");
  const visFane = (f: Fane) => setSp((p) => { const n = new URLSearchParams(p); n.set("fane", f); return n; }, { replace: true });
  const goerTilKunde = () => {
    if (!window.confirm("Gør til kunde?\n\nEmnet bliver til en kunde og får et kundenummer, når du trykker \"Gem ændringer\".")) return false;
    setBesked(null);
    return true;
  };
  const aabnePaamindelser = journal.filter((j) => j.paamindelse && !j.paamindelse_klaret)
    .sort((a, b) => (a.paamindelse ?? "").localeCompare(b.paamindelse ?? ""));

  // ── Gem ──
  async function gem() {
    if (!t || !orig) return;
    if (!k.navn.trim()) { setBesked({ tekst: "Kunden skal have et navn.", fejl: true }); return; }
    if (t.kontakter.some((c) => !slet.has(c.id) && !c.navn.trim())) { setBesked({ tekst: "Alle kontaktpersoner skal have et navn.", fejl: true }); return; }
    if (t.rabatter.some((r) => !slet.has(r.id) && !r.trin_id && r.procent === null)) { setBesked({ tekst: "Vælg et trin for rabataftalen.", fejl: true }); return; }
    if (t.betaler && !t.betaler.navn.trim()) { setBesked({ tekst: "Den anden betaler skal have et navn.", fejl: true }); return; }
    if (t.deling && delingFejl(t.deling)) { setBesked({ tekst: delingFejl(t.deling)!, fejl: true }); return; }
    if (ny && manueltNr && !/^\d{1,9}$/.test(manueltNr)) { setBesked({ tekst: "Kundenummeret må kun bestå af tal.", fejl: true }); return; }
    if (ny && dubletter.length && !window.confirm(
      `Der findes måske allerede en kunde:\n\n${dubletter.map((d) => `${d.kundenummer} ${d.navn} (${d.grund})`).join("\n")}\n\nVil du oprette kunden alligevel?`)) return;

    setGemmer(true);
    let fejl: string | null = null;
    let kundeId = k.id;
    const tjek = (e: { message: string } | null) => { if (e && !fejl) fejl = e.message; };

    // 1. Anden betaler
    let betalerId: string | null = t.betaler ? t.betaler.id || null : null;
    if (t.betaler && !lig(t.betaler, orig.betaler)) {
      const { id: bid, ny: _ny, ...felter } = t.betaler;
      void _ny;
      if (bid) { const { error } = await supabase.from("betalere").update(felter).eq("id", bid); tjek(error); }
      else {
        const { data, error } = await supabase.from("betalere").insert(felter).select("id").single();
        tjek(error); betalerId = data?.id ?? null;
      }
    }

    // 1b. Fjern en gammel deling, før kunden får en anden betaler
    const delingAendret = !lig(t.deling, orig.deling);
    if (!fejl && !ny && seSalg && delingAendret && orig.deling) {
      const { error } = await supabase.rpc("gem_fordeling", { p_kunde_id: kundeId, p_aftale_id: null, p_linjer: [] }); tjek(error);
    }
    // 2. Kunden
    const kundeData: Record<string, unknown> = Object.fromEntries(KUNDE_FELTER.map((f) => [f, k[f]]));
    kundeData.navn = k.navn.trim();
    kundeData.anden_betaler_id = t.betaler ? betalerId : null;
    if (!fejl) {
      if (ny) {
        if (manueltNr) kundeData.kundenummer = Number(manueltNr);
        const { data, error } = await supabase.from("kunder").insert(kundeData).select("id").single();
        tjek(error); kundeId = data?.id ?? "";
      } else if (aendringer.kunde || aendringer.betaler) {
        const { error } = await supabase.from("kunder").update(kundeData).eq("id", kundeId); tjek(error);
      }
    }

    // 2b. Ny deling, når kunden er gemt
    if (!fejl && kundeId && seSalg && delingAendret && t.deling && t.deling.betalere.length >= 2) {
      const { error } = await supabase.rpc("gem_fordeling", { p_kunde_id: kundeId, p_aftale_id: null, p_linjer: delingTilLinjer(t.deling, kundeId) }); tjek(error);
    }
    if (!fejl && kundeId) {
      // 3. Kontaktpersoner: slet, så dem uden hovedkontakt, så resten (så der aldrig er to hovedkontakter samtidig)
      const ok = new Map(orig.kontakter.map((c) => [c.id, c]));
      const sletK = t.kontakter.filter((c) => !c.ny && slet.has(c.id)).map((c) => c.id);
      if (sletK.length) { const { error } = await supabase.from("kontaktpersoner").delete().in("id", sletK); tjek(error); }
      const retK = t.kontakter.filter((c) => !c.ny && !slet.has(c.id) && !lig(c, ok.get(c.id)))
        .sort((a, b) => Number(a.hovedkontakt) - Number(b.hovedkontakt));
      for (const c of fejl ? [] : retK) {
        const { id: cid, ny: _n, kunde_id: _k, ...felter } = c; void _n; void _k;
        const { error } = await supabase.from("kontaktpersoner").update(felter).eq("id", cid); tjek(error);
      }
      const nyeK = t.kontakter.filter((c) => c.ny && !slet.has(c.id));
      if (!fejl && nyeK.length) {
        const { error } = await supabase.from("kontaktpersoner").insert(nyeK.map(({ id: _i, ny: _n, ...felter }) => { void _i; void _n; return { ...felter, kunde_id: kundeId }; }));
        tjek(error);
      }
      // 4. Brancher og anledninger
      for (const [felt, tabel] of [["brancher", "kunde_brancher"], ["anledninger", "kunde_anledninger"]] as const) {
        if (fejl) break;
        const til = t[felt].filter((x) => !orig[felt].includes(x));
        const fra = orig[felt].filter((x) => !t[felt].includes(x));
        if (til.length) { const { error } = await supabase.from(tabel).insert(til.map((v) => ({ kunde_id: kundeId, valgliste_id: v }))); tjek(error); }
        if (fra.length) { const { error } = await supabase.from(tabel).delete().eq("kunde_id", kundeId).in("valgliste_id", fra); tjek(error); }
      }
      // 5. Salgsstatus
      if (!fejl && seSalg && (ny ? t.salgsstatus !== "" : t.salgsstatus !== orig.salgsstatus)) {
        const { error } = t.salgsstatus
          ? await supabase.from("kunde_salg").upsert({ kunde_id: kundeId, salgsstatus: t.salgsstatus, opdateret: new Date().toISOString() })
          : await supabase.from("kunde_salg").delete().eq("kunde_id", kundeId);
        tjek(error);
      }
      // 6. Rabatter
      if (!fejl && seSalg) {
        const orr = new Map(orig.rabatter.map((r) => [r.id, r]));
        const sletR = t.rabatter.filter((r) => !r.ny && slet.has(r.id)).map((r) => r.id);
        if (sletR.length) { const { error } = await supabase.from("kunde_rabatter").delete().in("id", sletR); tjek(error); }
        for (const r of fejl ? [] : t.rabatter.filter((r) => !r.ny && !slet.has(r.id) && !lig(r, orr.get(r.id)))) {
          const { error } = await supabase.from("kunde_rabatter").update({
            trin_id: r.trin_id, procent: r.trin_id ? null : r.procent, gyldig_fra: r.gyldig_fra, gyldig_til: r.gyldig_til || null, betegnelse: r.betegnelse,
          }).eq("id", r.id);
          tjek(error);
        }
        const nyeR = t.rabatter.filter((r) => r.ny && !slet.has(r.id));
        if (!fejl && nyeR.length) {
          const { error } = await supabase.from("kunde_rabatter").insert(nyeR.map((r) => ({
            kunde_id: kundeId, trin_id: r.trin_id, procent: r.trin_id ? null : r.procent,
            gyldig_fra: r.gyldig_fra, gyldig_til: r.gyldig_til || null, betegnelse: r.betegnelse,
          })));
          tjek(error);
        }
      }
    }

    setGemmer(false);
    if (ny && kundeId) {
      // Nulstil "ugemte ændringer", før vi skifter til den nye kundes side
      setOrig(t); setManueltNr(""); setSlet(new Set());
      const f = fejl;
      setTimeout(() => {
        navigate(`/backbone/kunder/${kundeId}?fane=overblik`, { replace: true, state: { gemt: true } });
        if (f) setTimeout(() => alert(fejltekst(f)), 300);
      }, 0);
      return;
    }
    await hent();
    setBesked(fejl ? { tekst: fejltekst(fejl), fejl: true } : { tekst: "Alle ændringer er gemt.", fejl: false });
  }

  async function sletKunde() {
    if (!window.confirm(`Er du helt sikker?\n\nKunden "${orig!.kunde.navn}" (${orig!.kunde.kundenummer}) og alle kontaktpersoner, noter og rabatter bliver slettet. Det kan ikke fortrydes.\n\nOvervej i stedet at sætte kunden til "Lukket".`)) return;
    type R = { slettet: boolean; aftaler: number; grund: string | null };
    let { data, error } = await supabase.rpc("slet_kunder", { p_ids: [k.id], p_med_aftaler: false });
    let r = ((data ?? []) as R[])[0];
    if (!error && r && !r.slettet && r.grund === "Har aftaler"
        && window.confirm(`Kunden har ${r.aftaler} ${r.aftaler === 1 ? "aftale" : "aftaler"}.\n\nSlet også aftalerne og deres annoncer? Det kan ikke fortrydes.`)) {
      ({ data, error } = await supabase.rpc("slet_kunder", { p_ids: [k.id], p_med_aftaler: true }));
      r = ((data ?? []) as R[])[0];
    }
    if (error || !r) setBesked({ tekst: "Kunden kunne ikke slettes.", fejl: true });
    else if (!r.slettet) setBesked({ tekst: `Kunden er ikke slettet: ${r.grund}.`, fejl: true });
    else { setOrig(t); setSlet(new Set()); setTimeout(() => navigate("/backbone/kunder", { replace: true }), 0); }
  }

  const felt = (navn: string, el: ReactNode, bred = false) => <label className={bred ? "bred" : ""}>{navn}{el}</label>;
  const tekst = (f: keyof Kunde, type = "text", extra: Record<string, unknown> = {}) => (
    <input type={type} value={(k[f] as string) ?? ""} onChange={(e) => setK({ [f]: e.target.value } as Partial<Kunde>)} {...extra} />
  );

  const kontaktH = t.kontakter.find((c) => c.hovedkontakt) ?? t.kontakter[0];
  const synligJournal = journal;

  // ── Faneindhold ──
  const overblik = (
    <>
    <div className="kunde-overblik" data-testid="kunde-overblik">
      <section className="panel">
        <h2><button className="btn-link h2-link" onClick={() => visFane("kontakter")}>Kontakt</button></h2>
        {kontaktH ? (
          <p><strong>{kontaktH.navn}</strong>{kontaktH.rolle && <span className="muted"> · {kontaktH.rolle}</span>}<br />
            {kontaktH.telefon && <a href={`tel:${kontaktH.telefon.replace(/\s/g, "")}`}>{kontaktH.telefon}</a>}
            {kontaktH.telefon && kontaktH.email && <br />}
            {kontaktH.email && <a href={`mailto:${kontaktH.email}`}>{kontaktH.email}</a>}</p>
        ) : <p className="muted">Ingen kontaktperson.</p>}
        {[k.adresse, [k.postnr, k.by].filter(Boolean).join(" ")].filter(Boolean).length > 0 && <p className="small muted">{[k.adresse, [k.postnr, k.by].filter(Boolean).join(" ")].filter(Boolean).join(", ")}</p>}
        {(k.telefon || k.email) && (k.telefon !== kontaktH?.telefon || k.email !== kontaktH?.email) && <p className="small muted">{k.telefon}{k.telefon && k.email && " · "}{k.email}</p>}
      </section>
      {seSalg && (
        <section className="panel">
          <h2><button className="btn-link h2-link" onClick={() => visFane("salg")}>Salg og rabat</button></h2>
          <div className="stort">{rabatNu.procent} %</div>
          <p className="small muted">{rabatNu.kilde || "Ingen rabataftale"}</p>
          <p className="small">Salgsstatus: <strong>{SALGSSTATUS_TEKST[t.salgsstatus] ?? "–"}</strong></p>
        </section>
      )}
      {!ny && seSalg && <KundeOmsaetning kundeId={k.id} />}
      {k.materialenoter && (
        <section className="panel">
          <h2><button className="btn-link h2-link" onClick={() => visFane("annoncer")}>Faste noter til annoncerne</button></h2>
          <p className="journaltekst">{k.materialenoter}</p>
        </section>
      )}
      {aabnePaamindelser.length > 0 && (
        <section className="panel">
          <h2>Påmindelser</h2>
          <ul className="enkel">{aabnePaamindelser.map((j) => (
            <li key={j.id}><span className={j.paamindelse! <= idag() ? "paamind" : ""}>{j.paamindelse}</span> · {j.tekst}</li>
          ))}</ul>
        </section>
      )}
    </div>
    </>
  );
  const journalBoks = (
    <section className="panel" data-testid="seneste-journal">
      <div className="row"><h2 style={{ margin: 0 }}><button className="btn-link h2-link" onClick={() => visFane("journal")}>Seneste i journalen</button></h2><div className="spacer" />
        <button className="btn-link small" onClick={() => visFane("journal")}>+ Skriv i journalen</button></div>
      {synligJournal.length === 0 ? <p className="muted small">Journalen er tom.</p> : (
        <ul className="journal">{synligJournal.slice(0, 5).map((j) => (
          <li key={j.id} className={j.type === "salg" ? "salg" : ""}>
            <div className="small muted">{tidspunkt(j.tidspunkt)} · {j.bruger_id ? navne.get(j.bruger_id) ?? "?" : ""}{j.type === "salg" && <span className="maerke blaa">Salg</span>}</div>
            <div className="journaltekst">{j.tekst}</div>
          </li>))}</ul>
      )}
    </section>
  );

  const stamdata = (
    <section className="panel form-gitter">
      <h2>Stamdata</h2>
      {felt("Navn", tekst("navn", "text", { autoFocus: ny }), true)}
      {ny ? (
        <>
          {felt("Kategori", <select value={k.kategori} onChange={(e) => setK({ kategori: e.target.value as Kunde["kategori"] })}>
            {KATEGORIER.map((x) => <option key={x.v} value={x.v}>{x.t}</option>)}</select>)}
          {k.status !== "emne"
            ? felt("Kundenummer", <input inputMode="numeric" placeholder="Automatisk" value={manueltNr} onChange={(e) => { setBesked(null); setManueltNr(e.target.value.trim()); }} />)
            : felt("Kundenummer", <input value="Gives, når emnet bliver kunde" disabled />)}
        </>
      ) : felt("Kategori", <input value={KATEGORIER.find((x) => x.v === k.kategori)?.t} disabled />)}
      {felt("Status", <select value={k.status} onChange={(e) => {
        const v = e.target.value as Kunde["status"];
        if (orig.kunde.status === "emne" && v === "aaben" && !ny && !goerTilKunde()) return;
        setK({ status: v });
      }}>
        <option value="emne">Emne (salg i gang)</option><option value="aaben">Kunde</option><option value="lukket">Lukket (har lukket forretningen)</option></select>)}
      {felt("Sælger", <select value={k.saelger_id ?? ""} onChange={(e) => setK({ saelger_id: e.target.value || null })}>
        <option value="">Ingen</option>
        {saelgere.map((s) => <option key={s.id} value={s.id}>{s.fulde_navn || s.initialer}</option>)}
        {k.saelger_id && !saelgere.some((s) => s.id === k.saelger_id) && <option value={k.saelger_id}>{navne.get(k.saelger_id) ?? "Tidligere sælger"}</option>}
      </select>)}
      {felt("Ansvarlig", <select value={k.ansvarlig_id ?? ""} aria-label="Ansvarlig" onChange={(e) => setK({ ansvarlig_id: e.target.value || null })}>
        <option value="">Sælgeren{k.saelger_id ? ` (${navne.get(k.saelger_id) ?? ""})` : ""}</option>
        {[...navne.entries()].filter(([pid]) => pid !== k.saelger_id).map(([pid, n]) => <option key={pid} value={pid}>{n}</option>)}
      </select>)}
      {felt("Adresse", tekst("adresse"), true)}
      {felt("Adresse 2", tekst("adresse2"), true)}
      {felt("Postnr.", tekst("postnr", "text", { inputMode: "numeric" }))}
      {felt("By", tekst("by"))}
      {felt("Telefon", tekst("telefon", "tel"))}
      {felt("Mobil", tekst("mobil", "tel"))}
      {felt("E-mail", tekst("email", "email"), true)}
      {felt("Hjemmeside", tekst("hjemmeside", "url", { placeholder: "https://" }), true)}
      {felt("CVR", <span className="row">
        <input value={k.cvr} inputMode="numeric" onChange={(e) => setK({ cvr: e.target.value.replace(/\s/g, "") })} />
        <a className="btn-link small nowrap" data-testid="virk-link" target="_blank" rel="noopener noreferrer"
          href={/^\d{8}$/.test(k.cvr) ? `https://datacvr.virk.dk/enhed/virksomhed/${k.cvr}`
            : `https://datacvr.virk.dk/soegeresultater?fritekst=${encodeURIComponent(k.cvr || k.navn)}&sideIndex=0&size=10`}
          title="Åbner CVR på Virk i et nyt vindue">Slå op på Virk ↗</a>
      </span>)}
      {felt("Reklamebeskyttet", <select value={k.reklamebeskyttet === null ? "" : String(k.reklamebeskyttet)}
        onChange={(e) => setK({ reklamebeskyttet: e.target.value === "" ? null : e.target.value === "true" })}>
        <option value="">Ukendt</option><option value="false">Nej</option><option value="true">Ja</option></select>)}
      {felt("Gammelt kundenummer", tekst("gammelt_kundenummer"))}
      {felt("Dubletnumre", tekst("dublet_kundenumre"))}
      <div className="bred">
        <span className="feltnavn">Brancher</span>
        <div className="chips">{liste("branche").map((v) => (
          <label key={v.id} className={`chip ${t.brancher.includes(v.id) ? "valgt" : ""}`}>
            <input type="checkbox" checked={t.brancher.includes(v.id)} onChange={() => skiftListe("brancher", v.id)} />{v.navn}</label>
        ))}</div>
      </div>
      {felt("Kommentar", <textarea rows={2} value={k.kommentar} onChange={(e) => setK({ kommentar: e.target.value })} />, true)}
    </section>
  );

  const kontaktFane = (
    <section className="panel">
      <div className="row"><h2>Kontaktpersoner</h2><div className="spacer" />
        <button className="btn-link" onClick={() => { setBesked(null); setT({ ...t, kontakter: [...t.kontakter, { ...tomKontakt(), hovedkontakt: t.kontakter.length === 0 }] }); }}>+ Tilføj</button></div>
      {t.kontakter.length === 0 && <p className="muted small">Ingen kontaktpersoner endnu.</p>}
      {t.kontakter.map((c) => (
        <div key={c.id} className={`kontakt ${slet.has(c.id) ? "slettes" : c.ny ? "ny" : ""}`}>
          <div className="form-gitter">
            <label>Navn<input value={c.navn} onChange={(e) => setKontakt(c.id, { navn: e.target.value })} /></label>
            <label>Rolle<input value={c.rolle} list="kontaktroller" placeholder="fx Ejer" onChange={(e) => setKontakt(c.id, { rolle: e.target.value })} /></label>
            <label>E-mail<input type="email" value={c.email} onChange={(e) => setKontakt(c.id, { email: e.target.value })} /></label>
            <label>Telefon<input type="tel" value={c.telefon} onChange={(e) => setKontakt(c.id, { telefon: e.target.value })} /></label>
          </div>
          <div className="chips">
            {([["hovedkontakt", "Hovedkontakt"], ["faar_rykkere", "Får rykkere"], ["godkender_korrektur", "Godkender korrektur"], ["faar_fakturaer", "Får fakturaer"]] as const).map(([f, navn]) => (
              <label key={f} className={`chip ${c[f] ? "valgt" : ""}`}><input type="checkbox" checked={c[f]} onChange={(e) => setKontakt(c.id, { [f]: e.target.checked })} />{navn}</label>
            ))}
            <select value={c.foretrukken_kontakt ?? ""} aria-label="Foretrukken kontakt" onChange={(e) => setKontakt(c.id, { foretrukken_kontakt: (e.target.value || null) as Kontakt["foretrukken_kontakt"] })}>
              <option value="">Kontakt: ingen præference</option><option value="mail">Foretrækker mail</option><option value="telefon">Foretrækker telefon</option>
            </select>
            <select value={c.tone} aria-label="Tone i mails" onChange={(e) => setKontakt(c.id, { tone: e.target.value as Kontakt["tone"] })}>
              <option value="venlig">Mails: venlig tone</option><option value="neutral">Mails: neutral tone</option><option value="formel">Mails: formel tone</option>
            </select>
          </div>
          <div className="row">
            {c.email && <a className="small" href={`mailto:${c.email}`}>Skriv</a>}
            {c.telefon && <a className="small" href={`tel:${c.telefon.replace(/\s/g, "")}`}>Ring</a>}
            <div className="spacer" />
            {c.ny ? <button className="btn-link small" onClick={() => setT({ ...t, kontakter: t.kontakter.filter((x) => x.id !== c.id) })}>Fjern</button>
              : <button className="btn-link small danger" onClick={() => skiftSlet(c.id, `Er du helt sikker?\n\nKontaktpersonen "${c.navn}" bliver slettet, når du trykker "Gem ændringer".`)}>{slet.has(c.id) ? "Fortryd sletning" : "Slet"}</button>}
          </div>
        </div>
      ))}
      <datalist id="kontaktroller"><option>Ejer</option><option>Direktør</option><option>Marketing</option><option>Bogholderi</option><option>Butikschef</option><option>Formand</option></datalist>
    </section>
  );

  const annoncer = (
    <section className="panel form-gitter">
      <h2>Annoncer</h2>
      {felt("Faste noter til annoncerne", <textarea rows={4} value={k.materialenoter} placeholder="fx Logo ligger hos grafiker. Adresse skal altid med."
        onChange={(e) => setK({ materialenoter: e.target.value })} />, true)}
      {felt("Medie", <select value={k.medie} onChange={(e) => setK({ medie: e.target.value as Kunde["medie"] })}>
        {MEDIER.map((m) => <option key={m.v} value={m.v}>{m.t}</option>)}</select>)}
      {felt("Område", <select value={k.omraade ?? ""} onChange={(e) => setK({ omraade: (e.target.value || null) as Kunde["omraade"] })}>
        <option value="">–</option><option>Dragør</option><option>Amager</option><option>Andet</option></select>)}
      {felt("Fast side (nye aftaler placeres her)", <select value={k.fast_side_id ?? ""} onChange={(e) => setK({ fast_side_id: e.target.value || null })}>
        <option value="">Ingen fast side</option>{sider.map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}</select>, true)}
    </section>
  );

  const aftaleFane = (
    <section className="panel">
      <div className="row"><h2>Aftaler</h2><div className="spacer" />
        {seSalg && k.status !== "lukket" && <Link className="btn-link" to={`/backbone/aftaler/ny?kunde=${k.id}`}>+ Ny aftale</Link>}</div>
      {aftaler.length === 0 ? <p className="muted small">Ingen aftaler endnu.</p> : (
        <ul className="aftaleliste">{aftaler.map((x) => (
          <li key={x.id} className={["afsluttet", "aflyst"].includes(x.status) ? "muted" : ""}>
            <Link to={`/backbone/aftaler/${x.id}`}><strong>{x.ordrenummer}</strong> {x.titel || TYPE_TEKST[x.type]}</Link>
            <span className={`maerke ${x.status === "tilbud" ? "gul" : x.status === "aktiv" ? "blaa" : ""}`}>{AFTALE_STATUS[x.status]}</span>
            <div className="small muted">{TYPE_TEKST[x.type]} · {x.fra_dato}{x.til_dato ? ` – ${x.til_dato}` : " – løbende"} · {x.antal} annoncer</div>
          </li>))}</ul>
      )}
    </section>
  );

  const nyRabat = (trinId: string | null): Rabat => ({ id: "ny-" + crypto.randomUUID(), trin_id: trinId, procent: trinId ? null : 0, gyldig_fra: idag(), gyldig_til: null, betegnelse: "", ny: true });
  const salg = (
    <>
      <section className="panel">
        <h2>Salg</h2>
        <label className="inline">Salgsstatus
          <select value={t.salgsstatus} onChange={(e) => {
            const v = e.target.value;
            setBesked(null);
            if (v === "vundet" && k.status === "emne" && window.confirm("Gør til kunde?\n\nEmnet bliver til en kunde og får et kundenummer, når du trykker \"Gem ændringer\".")) {
              setT({ ...t, salgsstatus: v, kunde: { ...k, status: "aaben" } });
            } else setT({ ...t, salgsstatus: v });
          }}>
            <option value="">–</option>{SALGSSTATUS.map((s) => <option key={s.v} value={s.v}>{s.t}</option>)}
          </select>
        </label>
        <div className="form-gitter" style={{ marginTop: "1rem" }}>
          {felt("Hvordan kom kunden til os", <select value={k.kilde_id ?? ""} onChange={(e) => setK({ kilde_id: e.target.value || null })}>
            <option value="">–</option>{liste("kilde").map((v) => <option key={v.id} value={v.id}>{v.navn}</option>)}</select>)}
          {felt("Samtykke til markedsføring", <span className="row">
            <input type="checkbox" checked={k.samtykke_markedsfoering} onChange={(e) => setK({ samtykke_markedsfoering: e.target.checked })} />
            {k.samtykke_markedsfoering && orig.kunde.samtykke_dato && <span className="muted small">givet {orig.kunde.samtykke_dato}</span>}
          </span>)}
          <div className="bred">
            <span className="feltnavn">Plejer at annoncere ved</span>
            <div className="chips">{liste("anledning").map((v) => (
              <label key={v.id} className={`chip ${t.anledninger.includes(v.id) ? "valgt" : ""}`}>
                <input type="checkbox" checked={t.anledninger.includes(v.id)} onChange={() => skiftListe("anledninger", v.id)} />{v.navn}</label>
            ))}</div>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="row wrap"><h2 style={{ margin: 0 }}>Rabat</h2>
          <span className="muted small">Gælder i dag: <strong>{rabatNu.procent} %</strong>{rabatNu.kilde && ` (${rabatNu.kilde})`}</span>
          <div className="spacer" />
          <button className="btn-link" onClick={() => { setBesked(null); setT({ ...t, rabatter: [...t.rabatter, nyRabat(trin.find((x) => x.aktiv)?.id ?? null)] }); }}>+ Rabataftale</button>
          <button className="btn-link" onClick={() => { setBesked(null); setT({ ...t, rabatter: [...t.rabatter, nyRabat(null)] }); }}>+ Manuel rabat</button>
        </div>
        <p className="muted small">En manuel rabat går forud for rabataftalen. Rabatten gælder også sidepriser, men ikke online og SoMe.</p>
        {rabatStatus && (
          <p className={rabatStatus.mangler > 0 ? "notice" : "small"}>
            <strong>{rabatStatus.trin_navn}:</strong> {rabatStatus.booket} af {rabatStatus.krav} annoncer booket i perioden {rabatStatus.periode_fra} – {rabatStatus.periode_til}.
            {rabatStatus.mangler > 0 ? <> Mangler <strong>{rabatStatus.mangler}</strong>. Følg op med kunden.</> : " Aftalen er opfyldt."}
          </p>
        )}
        {t.rabatter.map((r) => (
          <div key={r.id} className={`rabat ${slet.has(r.id) ? "slettes" : r.ny ? "ny" : ""}`}>
            {r.trin_id !== null ? (
              <div className="row wrap">
                <strong>Rabataftale</strong>
                <select value={r.trin_id} aria-label="Rabattrin" onChange={(e) => setRabat(r.id, { trin_id: e.target.value })}>
                  {trin.filter((x) => x.aktiv || x.id === r.trin_id).map((x) => (
                    <option key={x.id} value={x.id}>{x.navn} · {trinProcent(x, r.gyldig_fra > idag() ? r.gyldig_fra : idag())} %{x.antal_indrykninger ? ` (inden for ${x.periode_maaneder} mdr.)` : ""}</option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="row">
                <strong>Manuel</strong>
                <input type="range" min={0} max={100} step={1} value={r.procent ?? 0} aria-label="Manuel rabat i procent" onChange={(e) => setRabat(r.id, { procent: Number(e.target.value) })} />
                <input type="number" min={0} max={100} className="procent-felt" value={r.procent ?? 0} aria-label="Procent"
                  onChange={(e) => setRabat(r.id, { procent: Math.max(0, Math.min(100, Number(e.target.value))) })} /> %
              </div>
            )}
            <div className="form-gitter">
              <label>Note<input value={r.betegnelse} placeholder="fx Aftalt med Bente" onChange={(e) => setRabat(r.id, { betegnelse: e.target.value })} /></label>
              <label>Gælder fra<input type="date" value={r.gyldig_fra} onChange={(e) => setRabat(r.id, { gyldig_fra: e.target.value })} /></label>
              <label>Til (tom = løbende)<input type="date" value={r.gyldig_til ?? ""} onChange={(e) => setRabat(r.id, { gyldig_til: e.target.value || null })} /></label>
            </div>
            <div className="row"><div className="spacer" />
              {r.ny ? <button className="btn-link small" onClick={() => setT({ ...t, rabatter: t.rabatter.filter((x) => x.id !== r.id) })}>Fjern</button>
                : <button className="btn-link small danger" onClick={() => skiftSlet(r.id, `Er du helt sikker?\n\nRabatten bliver slettet, når du trykker "Gem ændringer".`)}>{slet.has(r.id) ? "Fortryd sletning" : "Slet"}</button>}
            </div>
          </div>
        ))}
      </section>

      {!ny && <JournalBoks kundeId={k.id} journal={journal} kontakter={orig.kontakter} navne={navne} kunType="salg"
        seSalg={seSalg} migId={profil?.id ?? ""} erAdmin={erAdmin} onAendret={hentJournal} />}
    </>
  );

  const faktureringFelter = (
    <section className="panel form-gitter">
      <h2>Fakturering</h2>
      {k.status === "emne" && <p className="notice bred">Et emne faktureres ikke. Det sker først, når emnet er blevet kunde.</p>}
      {felt("Faktura-e-mail", tekst("faktura_email", "email", { placeholder: k.email || "Samme som kundens e-mail" }), true)}
      {felt("Faktureres", <select value={k.faktureringsinterval} onChange={(e) => setK({ faktureringsinterval: e.target.value as Kunde["faktureringsinterval"] })}>
        <option value="uge">Hver uge</option><option value="maaned">Hver måned</option><option value="kvartal">Hvert kvartal</option></select>)}
      {felt("Betalingsbetingelser", tekst("betalingsbetingelser", "text", { placeholder: "fx 8 dage netto" }))}
      {felt("EAN", tekst("ean", "text", { inputMode: "numeric" }))}
      {felt("e-conomic kundenr.", <input value={k.economic_kundenummer ?? ""} inputMode="numeric"
        onChange={(e) => setK({ economic_kundenummer: e.target.value ? Number(e.target.value.replace(/\D/g, "")) : null })} />)}
      <label className="bred betalingsvalg">Hvem betaler
        <select value={t.deling ? "del" : t.betaler ? "anden" : "selv"} aria-label="Hvem betaler" onChange={(e) => {
          setBesked(null);
          const v = e.target.value;
          if (v === "selv") setT({ ...t, betaler: null, deling: null });
          else if (v === "anden") setT({ ...t, deling: null, betaler: orig.betaler ?? { id: "", navn: "", adresse: "", postnr: "", by: "", faktura_email: "", cvr: "", ean: "", economic_kundenummer: null, ny: true } });
          else setT({ ...t, betaler: null, deling: orig.deling ?? nyDeling() });
        }}>
          <option value="selv">{k.navn || "Kunden"} selv</option>
          <option value="anden">En anden betaler</option>
          {(seSalg && k.status !== "emne") || t.deling ? <option value="del">Del regningen mellem flere kunder</option> : null}
        </select>
      </label>
      {t.deling && (
        <div className="bred indrykket">
          <DelEditor ejer={{ id: k.id, navn: k.navn || "Kunden", kundenummer: k.kundenummer }} vaerdi={t.deling} onChange={(d) => { setBesked(null); setT({ ...t, deling: d }); }} />
          <p className="muted small">Hver betaler får sin egen faktura med sin andel. {k.navn || "Kunden"} behøver ikke selv at betale noget (fjern rækken med ×). Rabatten er {k.navn || "kunden"}s.</p>
        </div>
      )}
      {t.betaler && (
        <div className="bred form-gitter indrykket">
          {(["navn", "adresse", "postnr", "by", "faktura_email", "cvr", "ean"] as const).map((f) => (
            <label key={f} className={f === "navn" || f === "adresse" || f === "faktura_email" ? "bred" : ""}>
              {{ navn: "Betalerens navn", adresse: "Adresse", postnr: "Postnr.", by: "By", faktura_email: "Faktura-e-mail", cvr: "CVR", ean: "EAN" }[f]}
              <input value={t.betaler![f]} onChange={(e) => { setBesked(null); setT({ ...t, betaler: { ...t.betaler!, [f]: e.target.value } }); }} />
            </label>
          ))}
        </div>
      )}
    </section>
  );
  const fakturering = (
    <>
      {faktureringFelter}
      {!ny && seSalg && <KundeFakturaer kundeId={k.id} kundenummer={k.economic_kundenummer ?? k.kundenummer ?? null} />}
    </>
  );

  const journalFane = !ny && <JournalBoks kundeId={k.id} journal={journal} kontakter={orig.kontakter} navne={navne}
    seSalg={seSalg} migId={profil?.id ?? ""} erAdmin={erAdmin} onAendret={hentJournal} />;

  const indhold: Record<Fane, ReactNode> = { overblik, stamdata, kontakter: kontaktFane, annoncer, aftaler: aftaleFane, salg, fakturering, journal: journalFane };
  const fanemaerke = (f: Fane) => {
    if (f === "kontakter") return t.kontakter.length || null;
    if (f === "journal") return journal.length || null;
    if (f === "aftaler") return aftaler.filter((x) => ["tilbud", "accepteret", "aktiv"].includes(x.status)).length || null;
    if (f === "salg" && rabatStatus && rabatStatus.mangler > 0) return "!";
    if (f === "salg" && aabnePaamindelser.some((j) => j.paamindelse! <= idag())) return "!";
    return null;
  };

  return (
    <div className="kundekort">
      <div className="row wrap" style={{ gap: "1rem", alignItems: "center", marginBottom: "0.4rem" }}>
        <Link className="kun-stor" to={k.status === "emne" ? "/backbone/salg" : "/backbone/kunder"}>← {k.status === "emne" ? "Salg" : "Kunder"}</Link>
        <div className="spacer" />
        <KundeSoeg />
      </div>
      <div className="row wrap kundehoved">
        <h1>{ny ? (k.status === "emne" ? "Nyt emne" : "Ny kunde") : orig.kunde.navn}</h1>
        {!ny && orig.kunde.kundenummer && <span className="muted">Kundenr. {orig.kunde.kundenummer}{orig.kunde.gammelt_kundenummer && ` · gl. nr. ${orig.kunde.gammelt_kundenummer}`}{orig.kunde.dublet_kundenumre && ` · dublet ${orig.kunde.dublet_kundenumre}`}</span>}
        {k.status === "emne" && <span className="maerke gul">Emne</span>}
        {k.status === "lukket" && <span className="maerke">Lukket</span>}
        {seSalg && rabatNu.procent > 0 && <span className="maerke blaa">Rabat {rabatNu.procent} %</span>}
        {!ny && orig.kunde.status === "emne" && k.status === "emne" && (
          <button className="btn-lille" onClick={() => { if (goerTilKunde()) setK({ status: "aaben" }); }}>Gør til kunde</button>
        )}
        {!ny && (orig.kunde.telefon || orig.kunde.mobil || orig.kunde.email) && (
          <span className="hurtig">
            {(orig.kunde.mobil || orig.kunde.telefon) && <a className="btn-lille" href={`tel:${(orig.kunde.mobil || orig.kunde.telefon).replace(/\s/g, "")}`}>Ring</a>}
            {orig.kunde.email && <a className="btn-lille" href={`mailto:${orig.kunde.email}`}>Skriv</a>}
          </span>
        )}
      </div>

      {!ny && seSalg && (() => {
        const g = [k.saelger_id, k.ansvarlig_id].filter((x): x is string => !!x && gamle.has(x));
        return g.length > 0 ? (
          <div className="advarsel" role="alert" data-testid="gammel-saelger">
            ⚠ {[...new Set(g)].map((x) => navne.get(x)).join(" og ")} er sælger fra det gamle annoncesystem og har ikke login. Skift sælger og ansvarlig under Salg, når kunden er aktiv igen.
          </div>
        ) : null;
      })()}
      {dubletter.length > 0 && (
        <div className="notice">
          <strong>Mulig dublet:</strong>{" "}
          {dubletter.map((d, i) => (
            <span key={d.id}>{i > 0 && ", "}<Link to={`/backbone/kunder/${d.id}`} target="_blank">{d.kundenummer ?? "Emne"} {d.navn}</Link> <span className="muted small">({d.grund.toLowerCase()})</span></span>
          ))}
        </div>
      )}

      <div className="faneside">
        <nav className="fanenav" role="tablist" aria-label="Kundekortets faner">
          {synligeFaner.map((f) => (
            <button key={f.id} role="tab" aria-selected={fane === f.id} className={fane === f.id ? "aktiv" : ""} onClick={() => visFane(f.id)}>
              {f.navn}{fanemaerke(f.id) !== null && <span className={`tal ${fanemaerke(f.id) === "!" ? "advar" : ""}`}>{fanemaerke(f.id)}</span>}
            </button>
          ))}
        </nav>
        <div className="faneindhold" role="tabpanel">
          {fane === "overblik" && !ny && id && <RubrikKunde kundeId={id} />}
          {(fane === "overblik" || fane === "aftaler") && !ny && id && orig.kunde.navn === "Dragør Nyt" && <Fyldannoncer kundeId={id} />}
          {(fane === "overblik" || fane === "aftaler") && !ny && id && seSalg && orig.kunde.status !== "lukket" && (
            <div style={{ marginBottom: "0.8rem" }}><HurtigBooking kundeId={id} kundeNavn={orig.kunde.navn} onBooket={() => { setBookNr((n) => n + 1); if (!aendringer.antal) hent(); }} /></div>
          )}
          {indhold[fane]}
          {fane === "stamdata" && !ny && erAdmin && (
            <p className="small" style={{ textAlign: "right" }}><button className="btn-link danger" onClick={sletKunde}>Slet kunden</button></p>
          )}
          {fane === "overblik" && !ny && id && <div className="kunde-overblik-2"><NaesteAnnoncer key={bookNr} kundeId={id} />{journalBoks}</div>}
          {fane === "overblik" && orig.kunde.oprettet && (
            <p className="muted small" style={{ textAlign: "right" }}>Oprettet {tidspunkt(orig.kunde.oprettet)}{orig.kunde.oprettet_af && navne.get(orig.kunde.oprettet_af) ? ` af ${navne.get(orig.kunde.oprettet_af)}` : ""}</p>
          )}
        </div>
      </div>

      <GemBar antal={aendringer.antal} gemmer={gemmer} besked={besked?.tekst ?? null} fejl={!!besked?.fejl}
        onGem={gem} onFortryd={() => { setT(orig); setSlet(new Set()); setManueltNr(""); setBesked(null); }} />
    </div>
  );
}

function JournalBoks({ kundeId, journal, kontakter, navne, seSalg, migId, erAdmin, onAendret, kunType }: {
  kundeId: string; journal: Journal[]; kontakter: Kontakt[]; navne: Map<string, string>;
  seSalg: boolean; migId: string; erAdmin: boolean; onAendret: () => void; kunType?: "salg";
}) {
  const [type, setType] = useState<"journal" | "salg">(kunType ?? "journal");
  const [tekst, setTekst] = useState("");
  const [kontakt, setKontakt] = useState("");
  const [paamindelse, setPaamindelse] = useState("");
  const [fejl, setFejl] = useState<string | null>(null);
  const [filter, setFilter] = useState<"alle" | "journal" | "salg">("alle");

  async function tilfoej() {
    if (!tekst.trim()) return;
    const { error } = await supabase.from("kunde_journal").insert({
      kunde_id: kundeId, type, tekst: tekst.trim(), kontaktperson_id: kontakt || null, paamindelse: paamindelse || null,
    });
    if (error) { setFejl("Noten kunne ikke gemmes."); return; }
    setTekst(""); setPaamindelse(""); setKontakt(""); setFejl(null);
    onAendret();
  }
  async function klaret(j: Journal) {
    await supabase.from("kunde_journal").update({ paamindelse_klaret: !j.paamindelse_klaret }).eq("id", j.id);
    onAendret();
  }
  async function sletNote(j: Journal) {
    if (!window.confirm("Er du helt sikker?\n\nNoten bliver slettet med det samme.")) return;
    await supabase.from("kunde_journal").delete().eq("id", j.id);
    onAendret();
  }

  const vist = journal.filter((j) => (kunType ? j.type === kunType : filter === "alle" || j.type === filter));
  const kontaktNavn = new Map(kontakter.map((c) => [c.id, c.navn]));

  return (
    <section className="panel">
      <div className="row"><h2>{kunType ? "Salgsnoter" : "Journal"}</h2><div className="spacer" />
        {seSalg && !kunType && <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Vis">
          <option value="alle">Alle noter</option><option value="journal">Kun journal</option><option value="salg">Kun salgsnoter</option></select>}
      </div>
      <div className="ny-note">
        <textarea rows={2} value={tekst} placeholder={kunType ? "Skriv en salgsnote …" : "Skriv en note …"} onChange={(e) => setTekst(e.target.value)} aria-label="Ny note" />
        <div className="row wrap">
          {seSalg && !kunType && <select value={type} onChange={(e) => setType(e.target.value as typeof type)} aria-label="Notetype">
            <option value="journal">Journal</option><option value="salg">Salgsnote</option></select>}
          {kontakter.length > 0 && <select value={kontakt} onChange={(e) => setKontakt(e.target.value)} aria-label="Kontaktperson">
            <option value="">Ingen kontaktperson</option>{kontakter.map((c) => <option key={c.id} value={c.id}>{c.navn}</option>)}</select>}
          <label className="inline small">Påmind mig<input type="date" value={paamindelse} onChange={(e) => setPaamindelse(e.target.value)} /></label>
          <div className="spacer" />
          <button className="btn btn-inline" onClick={tilfoej} disabled={!tekst.trim()}>Tilføj note</button>
        </div>
        {fejl && <p className="error">{fejl}</p>}
      </div>
      {vist.length === 0 && <p className="muted small">Ingen noter endnu.</p>}
      <ul className="journal">
        {vist.map((j) => (
          <li key={j.id} className={j.type === "salg" ? "salg" : ""}>
            <div className="small muted">
              {tidspunkt(j.tidspunkt)} · {j.bruger_id ? navne.get(j.bruger_id) ?? "?" : "System"}
              {j.type === "salg" && <span className="maerke blaa">Salg</span>}
              {j.kontaktperson_id && kontaktNavn.get(j.kontaktperson_id) && <> · med {kontaktNavn.get(j.kontaktperson_id)}</>}
            </div>
            <div className="journaltekst">{j.tekst}</div>
            {(j.paamindelse || j.bruger_id === migId || erAdmin) && (
              <div className="row small">
                {j.paamindelse && (
                  <label className="inline"><input type="checkbox" checked={j.paamindelse_klaret} onChange={() => klaret(j)}
                    disabled={j.bruger_id !== migId && !erAdmin} />
                    <span className={j.paamindelse_klaret ? "muted" : "paamind"}>Påmindelse {j.paamindelse}{j.paamindelse_klaret ? " (klaret)" : ""}</span></label>
                )}
                <div className="spacer" />
                {(j.bruger_id === migId || erAdmin) && <button className="btn-link small danger" onClick={() => sletNote(j)}>Slet</button>}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** De næste annoncer for kunden på tværs af aftaler */
function NaesteAnnoncer({ kundeId }: { kundeId: string }) {
  type R = { id: string; loebenummer: number; spalter: number; hoejde_mm: number; placering_id: string; side_id: string | null;
    udgaver: { udgivelsesdato: string }; aftaler: { id: string; ordrenummer: number; titel: string } };
  const [rows, setRows] = useState<R[] | null>(null);
  const [pl, setPl] = useState(new Map<string, string>());
  useEffect(() => {
    const idag = new Date().toISOString().slice(0, 10);
    Promise.all([
      supabase.from("indrykninger")
        .select("id, loebenummer, spalter, hoejde_mm, placering_id, side_id, udgaver!inner(udgivelsesdato), aftaler!inner(id, ordrenummer, titel, kunde_id, status)")
        .eq("aftaler.kunde_id", kundeId).neq("aftaler.status", "aflyst").eq("aflyst", false).gte("udgaver.udgivelsesdato", idag),
      supabase.from("placeringer").select("id, navn"),
    ]).then(([r, p]) => {
      const l = ((r.data ?? []) as unknown as R[]).sort((a, b) => a.udgaver.udgivelsesdato.localeCompare(b.udgaver.udgivelsesdato)).slice(0, 6);
      setRows(l);
      setPl(new Map(((p.data ?? []) as { id: string; navn: string }[]).map((x) => [x.id, x.navn])));
    });
  }, [kundeId]);
  if (rows === null) return null;
  return (
    <section className="panel" aria-label="Næste annoncer">
      <div className="row"><h2 style={{ margin: 0 }}>Næste annoncer</h2><div className="spacer" />
        <Link className="small" to={`/backbone/aftaler/ny?kunde=${kundeId}`}>+ Ny aftale</Link></div>
      {rows.length === 0 ? <p className="muted small">Ingen kommende annoncer.</p> : (
        <ul className="enkel naeste-annoncer">
          {rows.map((x) => (
            <li key={x.id}>
              <Link to={`/backbone/aftaler?uge=${x.udgaver.udgivelsesdato}`} className="ugelink"><UgeMaerke dato={x.udgaver.udgivelsesdato} /></Link>
              <span>{x.spalter} × {Number(x.hoejde_mm).toLocaleString("da-DK")} mm</span>
              <span className="muted">{x.side_id ? pl.get(x.side_id) : pl.get(x.placering_id)}</span>
              <Link to={`/backbone/aftaler/${x.aftaler.id}`} className="small">{x.aftaler.ordrenummer}-{String(x.loebenummer).padStart(2, "0")}{x.aftaler.titel && ` · ${x.aftaler.titel}`}</Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
