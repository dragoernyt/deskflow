import Aarsskifte from "./Aarsskifte";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "../supabase";
import { SALG_ROLLER, useMe } from "../me";
import Sideoversigt from "../sider/Sideoversigt";
import { useVisning } from "../visning";
import { KundeLink } from "../kunder/KundeLink";
import Datatabel, { type Kolonne } from "../Datatabel";
import UgeMaerke, { isoUge, langDato , avisNr } from "../UgeMaerke";
import { MOENSTRE, STATUS_TEKST, TYPE_TEKST, annoncenr, kr, medUdgaveSider, sideFor, sideListe, type Placering } from "./typer";
import { useUdgaveSider } from "../udgaveSider";
import { NoteDialog, NoteIkoner, hentNoter, type Note } from "./Noter";
import MailVindue from "./MailVindue";
import { STATUSSER, deadlineTekst, materialeFlag, type Annoncetype, type Status } from "./status";
import StatusIkoner from "./StatusIkoner";

type Visning = "uge" | "aar" | "liste";
type Kontakt = { navn: string; telefon: string; email: string; hovedkontakt: boolean };
type KundeInfo = { id: string; navn: string; kundenummer: number | null; saelger_id: string | null; telefon: string; email: string; materialenoter: string; kontaktpersoner: Kontakt[] };
type AftaleInfo = { id: string; ordrenummer: number; titel: string; type: string; status: string; egenannonce: boolean; redaktionelt: boolean; fyld?: boolean; fyldannonce?: boolean; kunde_id: string; kunder: KundeInfo | null };
type Annonce = {
  id: string; loebenummer: number; spalter: number; hoejde_mm: number; afvigende: boolean; aflyst: boolean; note: string;
  placering_id: string; side_id: string | null; tillaeg_id: string | null;
  sidenummer: number | null; status: Status; annoncetype: Annoncetype;
  udgaver: { id: string; udgivelsesdato: string; antal_sider: number | null; deadline: string | null }; aftaler: AftaleInfo;
};
type AftaleRaekke = {
  fyld?: boolean; fyldannonce?: boolean;
  id: string; ordrenummer: number; titel: string; type: string; status: string; fra_dato: string; til_dato: string | null; egenannonce: boolean; redaktionelt: boolean;
  moenster: string; spalter: number; hoejde_mm: number; placering_id: string; side_id: string | null; note: string; kunder: KundeInfo | null;
  indrykninger: { aflyst: boolean; udgaver: { udgivelsesdato: string } | null }[];
};

const idag = () => new Date().toISOString().slice(0, 10);
const tilDato = (d: Date) => d.toISOString().slice(0, 10);
const mandag = (dato: string) => { const d = new Date(dato + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return tilDato(d); };
const plusDage = (dato: string, n: number) => { const d = new Date(dato + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return tilDato(d); };
const hovedkontakt = (k: KundeInfo | null) => k?.kontaktpersoner.find((c) => c.hovedkontakt) ?? k?.kontaktpersoner[0];
const sp = (s: number, h: number) => `${s} × ${Number(h).toLocaleString("da-DK")} mm`;

export default function Aftaler() {
  const { profil, har } = useMe();
  const seSalg = har(...SALG_ROLLER);
  const navigate = useNavigate();
  const [visningGemt, setVisning] = useVisning<Visning>("aftaler.visning", "uge");
  const [sp0] = useSearchParams();
  const visning: Visning = sp0.get("uge") ? "uge" : visningGemt;
  useEffect(() => { if (sp0.get("uge") && visningGemt !== "uge") setVisning("uge"); }, [sp0, visningGemt, setVisning]);
  const [filtre, setFiltre] = useVisning("aftaler.filtre", { mine: false, status: "igang", fyld: false });
  const [soeg, setSoeg] = useState("");
  const [placeringer, setPlaceringer] = useState(new Map<string, string>());
  const [tillaeg, setTillaeg] = useState(new Map<string, string>());
  const [saelgere, setSaelgere] = useState(new Map<string, string>());
  const [navne, setNavne] = useState(new Map<string, string>());
  const [noter, setNoter] = useState(new Map<string, Note[]>());
  const [plFuld, setPlFuld] = useState<Placering[]>([]);
  const [stdSider, setStdSider] = useState(12);
  const [dialog, setDialog] = useState<{ aftaleId: string; titel: string; type: "flag" | "note" } | null>(null);

  useEffect(() => {
    Promise.all([
      supabase.from("placeringer").select("id, navn, type, foelger_id, raekkefoelge, aktiv, position_type, position"),
      supabase.from("publikationer").select("standard_antal_sider").eq("har_print", true).limit(1),
      supabase.from("tillaeg").select("id, navn"),
      supabase.rpc("saelgere"),
      supabase.from("profiler").select("id, fulde_navn, initialer"),
    ]).then(([p, sd, t, s, n]) => {
      setPlaceringer(new Map(((p.data ?? []) as { id: string; navn: string }[]).map((x) => [x.id, x.navn])));
      setPlFuld((p.data ?? []) as Placering[]);
      setStdSider(((sd.data ?? []) as { standard_antal_sider: number }[])[0]?.standard_antal_sider ?? 12);
      setTillaeg(new Map(((t.data ?? []) as { id: string; navn: string }[]).map((x) => [x.id, x.navn])));
      setSaelgere(new Map(((s.data ?? []) as { id: string; initialer: string; fulde_navn: string }[]).map((x) => [x.id, x.initialer || x.fulde_navn])));
      setNavne(new Map(((n.data ?? []) as { id: string; fulde_navn: string; initialer: string }[]).map((x) => [x.id, x.fulde_navn || x.initialer])));
    });
  }, []);

  const opdaterNoter = useCallback(async (ids: string[]) => setNoter(await hentNoter(ids)), []);
  const matcher = useCallback((k: KundeInfo | null, ordre: number, titel: string, fyld = false) => {
    if (fyld && !filtre.fyld) return false;
    if (filtre.mine && k?.saelger_id !== profil?.id) return false;
    const q = soeg.trim().toLowerCase();
    return !q || String(ordre).startsWith(q) || titel.toLowerCase().includes(q) || (k?.navn ?? "").toLowerCase().includes(q);
  }, [filtre.mine, filtre.fyld, soeg, profil?.id]);
  const ikoner = (a: { id: string; ordrenummer: number; kunder: KundeInfo | null }) => (
    <NoteIkoner noter={noter.get(a.id) ?? []} onAabn={(type) => setDialog({ aftaleId: a.id, titel: `Aftale ${a.ordrenummer} · ${a.kunder?.navn ?? ""}`, type })} />
  );

  return (
    <>
      <div className="row wrap" style={{ alignItems: "baseline" }}>
        <h1>Aftaler</h1>
        <div className="spacer" />
        {seSalg && <Link className="btn-link" to="/backbone/hurtig">+ Hurtig annonce</Link>}
        {seSalg && <Link className="btn btn-inline" to="/backbone/aftaler/ny">+ Ny aftale</Link>}
      </div>
      <nav className="faner" role="tablist">
        {([["uge", "Uge"], ["aar", "År"], ["liste", "Liste"]] as const).map(([v, t]) => (
          <button key={v} role="tab" aria-selected={visning === v} className={`fane-knap ${visning === v ? "active" : ""}`} onClick={() => setVisning(v)}>{t}</button>
        ))}
      </nav>
      <div className="panel filtre">
        <input type="search" className="soeg" placeholder="Søg på ordrenummer, titel eller kunde" value={soeg} onChange={(e) => setSoeg(e.target.value)} aria-label="Søg" />
        <div className="row wrap">
          <label className="inline"><input type="checkbox" checked={filtre.mine} onChange={(e) => setFiltre({ ...filtre, mine: e.target.checked })} /> Kun mine kunder</label>
          <label className="inline"><input type="checkbox" checked={!!filtre.fyld} onChange={(e) => setFiltre({ ...filtre, fyld: e.target.checked })} data-testid="vis-fyld" /> Vis fyldannoncer</label>
          {visning === "liste" && (
            <select value={filtre.status} onChange={(e) => setFiltre({ ...filtre, status: e.target.value })} aria-label="Status">
              <option value="igang">I gang (tilbud, accepteret, aktiv)</option>
              <option value="tilbud">Tilbud</option><option value="aktiv">Aktive</option><option value="afsluttet">Afsluttede</option><option value="aflyst">Aflyste</option><option value="alle">Alle</option>
            </select>
          )}
        </div>
      </div>

      {visning === "uge" && <UgeVisning {...{ seSalg, placeringer, tillaeg, saelgere, matcher, ikoner, opdaterNoter, navigate, plFuld, stdSider }} />}
      {seSalg && visning === "liste" && <Aarsskifte />}
      {visning === "aar" && <AarVisning seSalg={seSalg} {...{ placeringer, matcher, opdaterNoter, navigate }} />}
      {visning === "liste" && <ListeVisning {...{ seSalg, status: filtre.status, placeringer, saelgere, matcher, ikoner, opdaterNoter, navigate }} />}

      {dialog && (
        <NoteDialog aftaleId={dialog.aftaleId} titel={dialog.titel} noter={noter.get(dialog.aftaleId) ?? []} navne={navne} startType={dialog.type}
          migId={profil?.id ?? ""} erAdmin={har("administrator")} onLuk={() => setDialog(null)}
          onAendret={() => opdaterNoter([...new Set([...noter.keys(), dialog.aftaleId])])} />
      )}
    </>
  );
}

type Faelles = {
  placeringer: Map<string, string>;
  matcher: (k: KundeInfo | null, ordre: number, titel: string, fyld?: boolean) => boolean;
  opdaterNoter: (ids: string[]) => Promise<void>;
  navigate: (to: string) => void;
};

// ─────────────────────────────────────────────────────────────
// Uge: næste uges annoncer. Skifter onsdag (udgivelsesdagen).
// ─────────────────────────────────────────────────────────────
function UgeVisning({ seSalg, placeringer, tillaeg, saelgere, matcher, ikoner, opdaterNoter, navigate, plFuld, stdSider }: Faelles & {
  seSalg: boolean; tillaeg: Map<string, string>; saelgere: Map<string, string>; plFuld: Placering[]; stdSider: number;
  ikoner: (a: { id: string; ordrenummer: number; kunder: KundeInfo | null }) => ReactNode;
}) {
  const [start, setStart] = useState<string | null>(null);
  const [annoncer, setAnnoncer] = useState<Annonce[]>([]);
  const [udgaver, setUdgaver] = useState<{ id: string; udgivelsesdato: string; aflyst: boolean; deadline: string | null; antal_sider: number | null }[]>([]);
  const [genindlaes, setGenindlaes] = useState(0);
  const [mail, setMail] = useState<Annonce[] | null>(null);
  const { har } = useMe();
  const kanRette = har("administrator", "saelger", "redaktor", "layouter");
  const [priser, setPriser] = useState(new Map<string, number | null>());
  const [visSider, setVisSider] = useVisning("aftaler.uge.sider", false);
  const [indlaeser, setIndlaeser] = useState(true);

  // Link fra fx en aftale: /backbone/aftaler?uge=2027-01-20 åbner den uge
  const [ugeSp, setUgeSp] = useSearchParams();
  const ugeParam = ugeSp.get("uge");
  useEffect(() => {
    if (ugeParam && /^\d{4}-\d{2}-\d{2}$/.test(ugeParam)) { setStart(mandag(ugeParam)); ugeSp.delete("uge"); setUgeSp(ugeSp, { replace: true }); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ugeParam]);
  // Standard: ugen for den første udgave efter i dag (på en onsdag er det altså næste uge)
  useEffect(() => {
    if (ugeParam) return;
    supabase.from("udgaver").select("udgivelsesdato").gt("udgivelsesdato", idag()).eq("aflyst", false).order("udgivelsesdato").limit(1)
      .then(({ data }) => setStart(mandag(((data ?? []) as { udgivelsesdato: string }[])[0]?.udgivelsesdato ?? idag())));
  }, []);

  useEffect(() => {
    if (!start) return;
    const slut = plusDage(start, 6);
    setIndlaeser(true);
    (async () => {
      const [a, u, p] = await Promise.all([
        supabase.from("indrykninger")
          .select("id, loebenummer, spalter, hoejde_mm, afvigende, aflyst, note, placering_id, side_id, sidenummer, status, annoncetype, tillaeg_id, udgaver!inner(id, udgivelsesdato, antal_sider, deadline), aftaler!inner(id, ordrenummer, titel, type, status, egenannonce, redaktionelt, fyld, fyldannonce, kunde_id, kunder(id, navn, kundenummer, saelger_id, telefon, email, materialenoter, kontaktpersoner(navn, telefon, email, hovedkontakt)))")
          .gte("udgaver.udgivelsesdato", start).lte("udgaver.udgivelsesdato", slut).neq("aftaler.status", "aflyst"),
        supabase.from("udgaver").select("id, udgivelsesdato, aflyst, deadline, antal_sider").gte("udgivelsesdato", start).lte("udgivelsesdato", slut).order("udgivelsesdato"),
        seSalg ? supabase.rpc("priser_i_periode", { p_fra: start, p_til: slut }) : Promise.resolve({ data: [] }),
      ]);
      const l = ((a.data ?? []) as unknown as Annonce[]).map((x) => ({ ...x, hoejde_mm: Number(x.hoejde_mm) }));
      setAnnoncer(l);
      setUdgaver((u.data ?? []) as typeof udgaver);
      setPriser(new Map(((p.data ?? []) as { indrykning_id: string; netto: number | null }[]).map((x) => [x.indrykning_id, x.netto === null ? null : Number(x.netto)])));
      await opdaterNoter([...new Set(l.map((x) => x.aftaler.id))]);
      setIndlaeser(false);
    })();
  }, [start, seSalg, opdaterNoter, genindlaes]);

  const udgSider = useUdgaveSider();
  if (!start) return <p className="muted">Indlæser …</p>;
  const vist = annoncer.filter((x) => matcher(x.aftaler.kunder, x.aftaler.ordrenummer, x.aftaler.titel, !!(x.aftaler.fyld || x.aftaler.fyldannonce)));
  const aktive = vist.filter((x) => !x.aflyst);
  const betalte = aktive.filter((x) => !x.aftaler.redaktionelt);
  const scm = (l: Annonce[]) => (l.reduce((s, x) => s + x.spalter * x.hoejde_mm, 0) / 10).toLocaleString("da-DK", { maximumFractionDigits: 1 });
  const redaktionelle = aktive.filter((x) => x.aftaler.redaktionelt);
  const sum = aktive.reduce((s, x) => s + (priser.get(x.id) ?? 0), 0);
  // Sidenummer: ugens eget, ellers aftalens navngivne side regnet ud for avisens antal sider
  const sideNr = (x: Annonce) => {
    if (x.sidenummer) return x.sidenummer;
    const pl = x.side_id ? medUdgaveSider(plFuld, udgSider, x.udgaver.id).find((p) => p.id === x.side_id) : undefined;
    return pl ? sideFor(pl, x.udgaver.antal_sider ?? stdSider) : null;
  };
  const udgNr = (uid: string) => {
    const aktiveUdg = udgaver.filter((u) => !u.aflyst);
    const i = aktiveUdg.findIndex((u) => u.id === uid);
    return aktiveUdg.length > 1 && i >= 0 ? `${isoUge(aktiveUdg[i].udgivelsesdato)}-${i + 1}` : undefined;
  };

  // Status og type gemmes med det samme
  async function retAnnonce(x: Annonce, ae: Partial<Pick<Annonce, "status" | "annoncetype">>) {
    setAnnoncer((l) => l.map((y) => (y.id === x.id ? { ...y, ...ae } : y)));
    const { error } = await supabase.from("indrykninger").update(ae).eq("id", x.id);
    if (error) setAnnoncer((l) => l.map((y) => (y.id === x.id ? x : y)));
  }
  // Alle kundens annoncer i ugen, der mangler materiale (så én rykker dækker dem alle)
  const betalteFor = (x: Annonce) => vist.filter((y) => y.aftaler.kunde_id === x.aftaler.kunde_id && materialeFlag(y, y.udgaver.deadline, y.aftaler.egenannonce));
  const flagAntal = { roed: aktive.filter((x) => materialeFlag(x, x.udgaver.deadline, x.aftaler.egenannonce) === "roed").length,
    gul: aktive.filter((x) => materialeFlag(x, x.udgaver.deadline, x.aftaler.egenannonce) === "gul").length };

  const kolonner: Kolonne<Annonce>[] = [
    { id: "annoncenr", navn: "Annonce", titel: true, standard: true, sort: (x) => `${x.aftaler.ordrenummer}-${String(x.loebenummer).padStart(3, "0")}`,
      vis: (x) => <>{annoncenr(x.aftaler.ordrenummer, x.loebenummer)} <span className="kun-mobil-blok kundenavn"><KundeLink id={x.aftaler.kunder?.id} navn={x.aftaler.kunder?.navn} /></span>
        {x.aflyst && <span className="maerke">Aflyst</span>}{x.aftaler.status === "tilbud" && <span className="maerke gul">Tilbud</span>}</> },
    ...(udgaver.filter((u) => !u.aflyst).length > 1 ? [{ id: "udgave", navn: "Udgave", standard: true, sort: (x: Annonce) => x.udgaver.udgivelsesdato,
      vis: (x: Annonce) => <UgeMaerke dato={x.udgaver.udgivelsesdato} nr={udgNr(x.udgaver.id)} /> }] : []),
    { id: "kunde", navn: "Kunde", standard: true, klasse: "kun-stor-celle", sort: (x) => x.aftaler.kunder?.navn, eksport: (x) => x.aftaler.kunder?.navn ?? "", vis: (x) => <KundeLink id={x.aftaler.kunder?.id} navn={x.aftaler.kunder?.navn} /> },
    { id: "titel", navn: "Titel", sort: (x) => x.aftaler.titel, vis: (x) => x.aftaler.titel },
    { id: "stoerrelse", navn: "Størrelse", standard: true, sort: (x) => x.spalter * x.hoejde_mm, eksport: (x) => `${x.spalter} × ${String(x.hoejde_mm).replace(".", ",")} mm`,
      vis: (x) => <span className="nowrap">{sp(x.spalter, x.hoejde_mm)}{x.afvigende && <span className="maerke gul">Afv.</span>}</span> },
    { id: "koebt", navn: "Købt", standard: true, sort: (x) => placeringer.get(x.placering_id), vis: (x) => placeringer.get(x.placering_id) },
    { id: "side", navn: "Side", standard: true, sort: (x) => sideNr(x) ?? 999, vis: (x) => { const n = sideNr(x); const antal = x.udgaver.antal_sider ?? stdSider;
        return n ? <span className={n > antal ? "error" : ""}>{n > antal ? `Side ${n} (findes ikke)` : sideListe(medUdgaveSider(plFuld, udgSider, x.udgaver.id), antal)[n - 1]?.tekst}</span>
          : x.side_id ? placeringer.get(x.side_id) : <span className="muted">Hvor der er plads</span>; } },
    { id: "tillaeg", navn: "Tillæg", sort: (x) => (x.tillaeg_id ? tillaeg.get(x.tillaeg_id) : ""), vis: (x) => (x.tillaeg_id ? tillaeg.get(x.tillaeg_id) : "") },
    { id: "status", navn: "Aftalestatus", sort: (x) => x.aftaler.status, eksport: (x) => STATUS_TEKST[x.aftaler.status], vis: (x) => STATUS_TEKST[x.aftaler.status] },
    { id: "type", navn: "Type", sort: (x) => x.aftaler.type, eksport: (x) => TYPE_TEKST[x.aftaler.type], vis: (x) => TYPE_TEKST[x.aftaler.type] },
    { id: "kontakt", navn: "Kontaktperson", standard: true, sort: (x) => hovedkontakt(x.aftaler.kunder)?.navn, vis: (x) => hovedkontakt(x.aftaler.kunder)?.navn },
    { id: "telefon", navn: "Telefon", sort: (x) => hovedkontakt(x.aftaler.kunder)?.telefon || x.aftaler.kunder?.telefon,
      vis: (x) => { const t = hovedkontakt(x.aftaler.kunder)?.telefon || x.aftaler.kunder?.telefon; return t ? <a href={`tel:${t.replace(/\s/g, "")}`} onClick={(e) => e.stopPropagation()}>{t}</a> : ""; } },
    { id: "email", navn: "E-mail", sort: (x) => hovedkontakt(x.aftaler.kunder)?.email || x.aftaler.kunder?.email,
      vis: (x) => { const m = hovedkontakt(x.aftaler.kunder)?.email || x.aftaler.kunder?.email; return m ? <a href={`mailto:${m}`} onClick={(e) => e.stopPropagation()}>{m}</a> : ""; } },
    { id: "saelger", navn: "Sælger", standard: true, sort: (x) => saelgere.get(x.aftaler.kunder?.saelger_id ?? ""), vis: (x) => saelgere.get(x.aftaler.kunder?.saelger_id ?? "") },
    { id: "fastenoter", navn: "Faste noter", sort: (x) => x.aftaler.kunder?.materialenoter, vis: (x) => <span className="small">{x.aftaler.kunder?.materialenoter}</span> },
    { id: "ugenote", navn: "Ugens note", sort: (x) => x.note, vis: (x) => <span className="small">{x.note}</span> },
    ...(seSalg ? [{ id: "pris", navn: "Pris", standard: true, sort: (x: Annonce) => priser.get(x.id) ?? null,
      vis: (x: Annonce) => <span className="nowrap">{x.aftaler.egenannonce ? <span className="maerke">{x.aftaler.redaktionelt ? "Redaktionelt" : "Egen"}</span> : priser.get(x.id) == null ? "–" : `${kr(priser.get(x.id)!)} kr.`}</span> }] : []),
    { id: "annoncestatus", navn: "Status", standard: true, sort: (x) => STATUSSER.findIndex((t) => t.v === x.status), eksport: (x) => STATUSSER.find((t) => t.v === x.status)?.t,
      vis: (x) => {
        const f = materialeFlag(x, x.udgaver.deadline, x.aftaler.egenannonce);
        return <span className="status-celle" onClick={(e) => e.stopPropagation()}>
          <StatusIkoner type={x.annoncetype} status={x.status} laast={!kanRette} medTekst
            onType={(t, st) => retAnnonce(x, st ? { annoncetype: t, status: st } : { annoncetype: t })} onStatus={(st) => retAnnonce(x, { status: st })} />
          {f && <span className={`materialeflag ${f}`} data-tip={f === "roed" ? "Deadline er overskredet" : "Under 24 timer til deadline"} aria-label={f === "roed" ? "Rødt flag" : "Gult flag"} />}
          {f && <button className="btn-link small rykkerknap" onClick={() => setMail(betalteFor(x))}>Send rykker</button>}
        </span>;
      } },
    { id: "noter", navn: "Flag/note", standard: true, klasse: "c", vis: (x) => ikoner(x.aftaler) },
  ];

  return (
    <>
      <div className="ugebjaelke panel">
        <button className="btn-link" onClick={() => setStart(plusDage(start, -7))} aria-label="Forrige uge">‹</button>
        <span className="uge-titel">Uge <UgeMaerke dato={start} /></span>
        <span className="muted small">{udgaver.length ? udgaver.map((u) => langDato(u.udgivelsesdato) + (u.aflyst ? " (aflyst)" : "")).join(" og ") : "Ingen udgave denne uge"}</span>
        {udgaver.filter((u) => !u.aflyst && u.deadline).map((u) => <span key={u.id} className={`deadline-maerke ${new Date(u.deadline!).getTime() < Date.now() ? "overskredet" : ""}`}>Deadline {deadlineTekst(u.deadline!)}</span>)}
        <button className="btn-link" onClick={() => setStart(plusDage(start, 7))} aria-label="Næste uge">›</button>
        <div className="spacer" />
        <div className="chips" role="radiogroup" aria-label="Vis som" style={{ margin: 0 }}>
          <button role="radio" aria-checked={!visSider} className={"chip" + (!visSider ? " valgt" : "")} onClick={() => setVisSider(false)}>Tabel</button>
          <button role="radio" aria-checked={visSider} className={"chip" + (visSider ? " valgt" : "")} onClick={() => setVisSider(true)}>Sider</button>
        </div>
        <button className="btn-link small" onClick={() => supabase.from("udgaver").select("udgivelsesdato").gt("udgivelsesdato", idag()).eq("aflyst", false).order("udgivelsesdato").limit(1)
          .then(({ data }) => setStart(mandag(((data ?? []) as { udgivelsesdato: string }[])[0]?.udgivelsesdato ?? idag())))}>Næste udgave</button>
      </div>
      {!indlaeser && <p className="muted small">{betalte.length} {betalte.length === 1 ? "annonce" : "annoncer"} · {scm(betalte)} spalte-cm annoncer{redaktionelle.length > 0 && ` · ${scm(redaktionelle)} spalte-cm redaktionelt`}{seSalg && aktive.length > 0 && ` · i alt ${kr(sum)} kr.`}
        {flagAntal.roed > 0 && <span className="flagtal roed"> · {flagAntal.roed} mangler materiale efter deadline</span>}
        {flagAntal.gul > 0 && <span className="flagtal gul"> · {flagAntal.gul} med under 24 timer til deadline</span>}</p>}
      {visSider ? (
        <Sideoversigt udgaver={udgaver.filter((u) => !u.aflyst).map((u) => ({ id: u.id, udgivelsesdato: u.udgivelsesdato, antal_sider: u.antal_sider }))}
          placeringer={plFuld} onAendret={() => setGenindlaes((n) => n + 1)} />
      ) : indlaeser ? <p className="muted">Indlæser …</p> : (
        <Datatabel id="aftaler.uge" eksport="aftaler-uge" kolonner={kolonner} rows={vist} noegle={(x) => x.id}
          standardSort={{ id: "kunde", ned: false }} onKlik={(x) => navigate(`/backbone/aftaler/${x.aftaler.id}`)}
          raekkeKlasse={(x) => (x.aflyst ? "inaktiv" : x.afvigende ? "afviger" : "")}
          tom={<p className="muted">Ingen annoncer i avis {avisNr(start)}.</p>} />
      )}
      {mail && mail.length > 0 && (() => {
        const x = mail[0]; const u = x.udgaver; const k = x.aftaler.kunder;
        return <MailVindue type="rykker" kundeId={x.aftaler.kunde_id} kundeNavn={k?.navn ?? ""} kundeEmail={k?.email ?? ""} aftaleId={x.aftaler.id}
          indrykninger={mail.map((y) => y.id)} onLuk={() => setMail(null)}
          onSendt={() => setAnnoncer((l) => l.map((y) => (mail.some((m) => m.id === y.id) && y.status === "mangler_materiale" ? { ...y, status: "kunde_rykket" } : y)))}
          felter={{ uge: String(isoUge(u.udgivelsesdato)), udgivelsesdato: langDato(u.udgivelsesdato), deadline: u.deadline ? deadlineTekst(u.deadline) : "",
            annoncer: mail.map((y) => `· Annonce ${annoncenr(y.aftaler.ordrenummer, y.loebenummer)}${y.aftaler.titel ? ` (${y.aftaler.titel})` : ""}: ${sp(y.spalter, y.hoejde_mm)}`).join("\n") }} />;
      })()}
    </>
  );
}

// ─────────────────────────────────────────────────────────────
// År: én række pr. aftale, ugerne som kolonner
// ─────────────────────────────────────────────────────────────
function AarVisning({ placeringer, matcher, opdaterNoter, navigate, seSalg }: Faelles & { seSalg: boolean }) {
  const [aar, setAar] = useState(Number(idag().slice(0, 4)) + (Number(idag().slice(5, 7)) === 12 ? 1 : 0));
  const [annoncer, setAnnoncer] = useState<Annonce[]>([]);
  const [indlaeser, setIndlaeser] = useState(true);
  const [udgUger, setUdgUger] = useState<Map<number, { id: string; udgivelsesdato: string }>>(new Map());
  const [traek, setTraek] = useState<{ id: string; aftale: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [genindl, setGenindl] = useState(0);
  const [besked, setBesked] = useState<{ tekst: string; fejl?: boolean } | null>(null);
  useEffect(() => {
    supabase.from("udgaver").select("id, udgivelsesdato, publikationer!inner(har_print)").eq("publikationer.har_print", true).eq("aflyst", false)
      .gte("udgivelsesdato", `${aar}-01-01`).lte("udgivelsesdato", `${aar}-12-31`).order("udgivelsesdato").then(({ data }) => {
        const m = new Map<number, { id: string; udgivelsesdato: string }>();
        for (const u of (data ?? []) as { id: string; udgivelsesdato: string }[]) { const w = isoUge(u.udgivelsesdato); if (!m.has(w) && !(u.udgivelsesdato.slice(5, 7) === "01" && w > 50) && !(u.udgivelsesdato.slice(5, 7) === "12" && w === 1)) m.set(w, u); }
        setUdgUger(m);
      });
  }, [aar]);
  // Træk en annonce til en anden uge i samme række (kun salg). Ugen bliver afvigende, sidetallet nulstilles.
  async function flytTilUge(uge: number, aftaleId: string) {
    const t = traek; setTraek(null); setOver(null);
    if (!t || t.aftale !== aftaleId) return;
    const u = udgUger.get(uge);
    if (!u) { setBesked({ tekst: `Der er ingen udgave i uge ${uge}.`, fejl: true }); return; }
    if (u.udgivelsesdato < idag() && !window.confirm(`Advarsel: Avisen i uge ${uge} er allerede udkommet.\n\nVil du alligevel sætte annoncen ind i den?`)) return;
    if (!window.confirm(`Flyt annoncen til uge ${uge} (${langDato(u.udgivelsesdato)})?\n\nUgen bliver markeret som afvigende.`)) return;
    const { error } = await supabase.from("indrykninger").update({ udgave_id: u.id, afvigende: true, sidenummer: null }).eq("id", t.id);
    if (error) setBesked({ tekst: error.code === "23505" ? `Aftalen har allerede en annonce i uge ${uge}.` : "Annoncen kunne ikke flyttes.", fejl: true });
    else { setBesked({ tekst: `Annoncen er flyttet til uge ${uge}.` }); setGenindl((n) => n + 1); }
  }

  useEffect(() => {
    setIndlaeser(true);
    supabase.from("indrykninger")
      .select("id, loebenummer, spalter, hoejde_mm, afvigende, aflyst, note, placering_id, side_id, sidenummer, status, annoncetype, tillaeg_id, udgaver!inner(id, udgivelsesdato, antal_sider, deadline), aftaler!inner(id, ordrenummer, titel, type, status, egenannonce, redaktionelt, fyld, fyldannonce, kunde_id, kunder(id, navn, kundenummer, saelger_id, telefon, email, materialenoter, kontaktpersoner(navn, telefon, email, hovedkontakt)))")
      .gte("udgaver.udgivelsesdato", `${aar}-01-01`).lte("udgaver.udgivelsesdato", `${aar}-12-31`).neq("aftaler.status", "aflyst")
      .then(async ({ data }) => {
        const l = ((data ?? []) as unknown as Annonce[]).map((x) => ({ ...x, hoejde_mm: Number(x.hoejde_mm) }));
        setAnnoncer(l);
        await opdaterNoter([]);
        setIndlaeser(false);
      });
  }, [aar, opdaterNoter, genindl]);

  const raekker = useMemo(() => {
    const m = new Map<string, { a: AftaleInfo; uger: Map<number, Annonce[]> }>();
    for (const x of annoncer) {
      if (!matcher(x.aftaler.kunder, x.aftaler.ordrenummer, x.aftaler.titel, !!(x.aftaler.fyld || x.aftaler.fyldannonce))) continue;
      const r = m.get(x.aftaler.id) ?? { a: x.aftaler, uger: new Map() };
      const u = isoUge(x.udgaver.udgivelsesdato);
      // Uger fra årsskiftet (fx uge 53 eller uge 1 i et andet år) lægges i yderkanten
      const n = x.udgaver.udgivelsesdato.slice(5, 7) === "01" && u > 50 ? 0 : x.udgaver.udgivelsesdato.slice(5, 7) === "12" && u === 1 ? 54 : u;
      r.uger.set(n, [...(r.uger.get(n) ?? []), x]);
      m.set(x.aftaler.id, r);
    }
    return [...m.values()].sort((p, q) => (p.a.kunder?.navn ?? "").localeCompare(q.a.kunder?.navn ?? "", "da"));
  }, [annoncer, matcher]);
  const maxUge = Math.max(52, ...annoncer.map((x) => isoUge(x.udgaver.udgivelsesdato)).filter((u) => u < 54));
  const uger = Array.from({ length: maxUge }, (_, i) => i + 1);

  return (
    <>
      <div className="ugebjaelke panel">
        <button className="btn-link" onClick={() => setAar(aar - 1)} aria-label="Forrige år">‹</button>
        <span className="uge-titel">{aar}</span>
        <button className="btn-link" onClick={() => setAar(aar + 1)} aria-label="Næste år">›</button>
        <span className="muted small">{raekker.length} aftaler · {annoncer.filter((x) => !x.aflyst).length} annoncer</span>
        <div className="spacer" />
        <span className="small aarforklaring"><i className="prik" /> annonce <i className="prik afv" /> afvigende <i className="prik afl" /> aflyst</span>
      </div>
      {besked && <div className={besked.fejl ? "fejl-boks" : "ok-boks"} role="status">{besked.tekst}</div>}
      {seSalg && raekker.length > 0 && <p className="muted small">Træk en prik til en anden uge i samme række for at flytte annoncen.</p>}
      {indlaeser ? <p className="muted">Indlæser …</p> : raekker.length === 0 ? <p className="muted">Ingen annoncer i {aar}.</p> : (
        <div className="aartavle-wrap">
          <table className="aartavle">
            <thead>
              <tr><th className="fast">Aftale</th>{uger.map((u) => <th key={u}>{u}</th>)}</tr>
            </thead>
            <tbody>
              {raekker.map(({ a, uger: m }) => (
                <tr key={a.id} onClick={() => navigate(`/backbone/aftaler/${a.id}`)}>
                  <td className="fast"><strong><KundeLink id={a.kunder?.id} navn={a.kunder?.navn} /></strong><span className="muted small"> {a.ordrenummer}{a.titel && ` · ${a.titel}`}</span></td>
                  {uger.map((u) => {
                    const l = m.get(u);
                    const noegle = `${a.id}-${u}`;
                    const dropProps = traek?.aftale === a.id ? {
                      onDragOver: (e: React.DragEvent) => { if (!l) { e.preventDefault(); setOver(noegle); } },
                      onDragLeave: () => setOver((o) => (o === noegle ? null : o)),
                      onDrop: (e: React.DragEvent) => { e.preventDefault(); flytTilUge(u, a.id); },
                    } : {};
                    if (!l) return <td key={u} className={`${over === noegle ? "over" : ""} ${traek?.aftale === a.id && udgUger.has(u) ? "kan-modtage" : ""}`} data-uge={u} {...dropProps} />;
                    const x = l[0];
                    const tekst = l.map((y) => `${annoncenr(a.ordrenummer, y.loebenummer)}: ${sp(y.spalter, y.hoejde_mm)}, ${y.side_id ? placeringer.get(y.side_id) : placeringer.get(y.placering_id)}${y.aflyst ? " (aflyst)" : ""}`).join("\n");
                    return <td key={u} title={`Uge ${u} · ${langDato(x.udgaver.udgivelsesdato)}\n${tekst}`} data-uge={u}>
                      <i className={`prik ${l.every((y) => y.aflyst) ? "afl" : l.some((y) => y.afvigende) ? "afv" : ""} ${seSalg && l.length === 1 ? "traekbar" : ""}`}
                        draggable={seSalg && l.length === 1} onClick={(e) => { if (traek) e.stopPropagation(); }}
                        onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData("text/plain", x.id); e.dataTransfer.effectAllowed = "move"; setTraek({ id: x.id, aftale: a.id }); }}
                        onDragEnd={() => { setTraek(null); setOver(null); }} />{l.length > 1 && <sup>{l.length}</sup>}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ─────────────────────────────────────────────────────────────
// Liste: aftalerne med selvvalgte kolonner
// ─────────────────────────────────────────────────────────────
function ListeVisning({ seSalg, status, placeringer, saelgere, matcher, ikoner, opdaterNoter, navigate }: Faelles & {
  seSalg: boolean; status: string; saelgere: Map<string, string>;
  ikoner: (a: { id: string; ordrenummer: number; kunder: KundeInfo | null }) => ReactNode;
}) {
  const [rows, setRows] = useState<AftaleRaekke[]>([]);
  const [indlaeser, setIndlaeser] = useState(true);
  const [vaelger, setVaelger] = useState(false);
  const [valgte, setValgte] = useState<Set<string>>(new Set());
  const [resultat, setResultat] = useState<{ tekst: string; fejl?: boolean; detaljer?: string[] } | null>(null);
  const [genhent, setGenhent] = useState(0);
  async function sletValgte() {
    const valgteR = rows.filter((x) => valgte.has(x.id));
    if (!valgteR.length) return;
    const uger = valgteR.reduce((n, x) => n + x.indrykninger.length, 0);
    if (!window.confirm(`Er du helt sikker?\n\n${valgteR.length} ${valgteR.length === 1 ? "aftale" : "aftaler"} med ${uger} ${uger === 1 ? "uge" : "uger"} bliver slettet:\n${valgteR.slice(0, 10).map((x) => `• ${x.ordrenummer} ${x.kunder?.navn ?? ""}${x.titel ? ` – ${x.titel}` : ""}`).join("\n")}${valgteR.length > 10 ? "\n…" : ""}\n\nAftaler fra annoncesystem.dk forsvinder også fra omsætningen. Det kan ikke fortrydes.`)) return;
    const { data, error } = await supabase.rpc("slet_aftaler", { p_ids: valgteR.map((x) => x.id) });
    if (error) { setResultat({ tekst: "Aftalerne kunne ikke slettes.", fejl: true }); return; }
    const res = (data ?? []) as { aftale_id: string; ordrenummer: number; titel: string; slettet: boolean; grund: string | null }[];
    const ikke = res.filter((x) => !x.slettet), n = res.length - ikke.length;
    setResultat({ tekst: `${n} ${n === 1 ? "aftale" : "aftaler"} slettet.${ikke.length ? ` ${ikke.length} blev ikke slettet:` : ""}`, fejl: ikke.length > 0,
      detaljer: ikke.map((x) => `${x.ordrenummer}${x.titel ? ` ${x.titel}` : ""}: ${x.grund}`) });
    setValgte(new Set(ikke.map((x) => x.aftale_id))); setGenhent((g) => g + 1);
  }
  useEffect(() => {
    supabase.from("aftaler")
      .select("id, ordrenummer, titel, type, status, fra_dato, til_dato, egenannonce, redaktionelt, fyld, fyldannonce, moenster, spalter, hoejde_mm, placering_id, side_id, note, kunder(id, navn, kundenummer, saelger_id, telefon, email, materialenoter, kontaktpersoner(navn, telefon, email, hovedkontakt)), indrykninger(aflyst, udgaver(udgivelsesdato))")
      .order("ordrenummer", { ascending: false })
      .then(async ({ data }) => {
        const l = (data ?? []) as unknown as AftaleRaekke[];
        setRows(l); await opdaterNoter(l.map((x) => x.id)); setIndlaeser(false);
      });
  }, [opdaterNoter, genhent]);

  const vist = rows.filter((r) => {
    if (status === "igang" && !["tilbud", "accepteret", "aktiv"].includes(r.status)) return false;
    if (status !== "igang" && status !== "alle" && r.status !== status) return false;
    return matcher(r.kunder, r.ordrenummer, r.titel, !!(r.fyld || r.fyldannonce));
  });
  const naeste = (r: AftaleRaekke) => r.indrykninger.filter((i) => !i.aflyst && i.udgaver && i.udgaver.udgivelsesdato >= idag()).map((i) => i.udgaver!.udgivelsesdato).sort()[0];

  const kolonner: Kolonne<AftaleRaekke>[] = [
    { id: "ordre", navn: "Ordre", titel: true, standard: true, sort: (r) => r.ordrenummer,
      vis: (r) => <>{r.ordrenummer} <span className="kun-mobil-blok kundenavn"><KundeLink id={r.kunder?.id} navn={r.kunder?.navn} /></span></> },
    { id: "kunde", navn: "Kunde", standard: true, klasse: "kun-stor-celle", sort: (r) => r.kunder?.navn, eksport: (r) => r.kunder?.navn ?? "", vis: (r) => <KundeLink id={r.kunder?.id} navn={r.kunder?.navn} /> },
    { id: "titel", navn: "Titel", standard: true, sort: (r) => r.titel, vis: (r) => <>{r.titel}{r.egenannonce && <span className="maerke">{r.redaktionelt ? "Redaktionelt" : "Egen"}</span>}</> },
    { id: "type", navn: "Type", sort: (r) => r.type, eksport: (r) => TYPE_TEKST[r.type], vis: (r) => TYPE_TEKST[r.type] },
    { id: "status", navn: "Status", standard: true, sort: (r) => r.status, eksport: (r) => STATUS_TEKST[r.status],
      vis: (r) => <span className={`maerke ${r.status === "tilbud" ? "gul" : r.status === "aktiv" ? "blaa" : ""}`}>{STATUS_TEKST[r.status]}</span> },
    { id: "periode", navn: "Periode", standard: true, sort: (r) => r.fra_dato, eksport: (r) => `${r.fra_dato} – ${r.til_dato ?? "løbende"}`,
      vis: (r) => <span className="nowrap"><UgeMaerke dato={r.fra_dato} lille /> → {r.til_dato ? <UgeMaerke dato={r.til_dato} lille /> : "løbende"}</span> },
    { id: "naeste", navn: "Næste", standard: true, sort: (r) => naeste(r) ?? null, vis: (r) => (naeste(r) ? <UgeMaerke dato={naeste(r)!} /> : "–") },
    { id: "stoerrelse", navn: "Størrelse", standard: true, sort: (r) => r.spalter * Number(r.hoejde_mm), eksport: (r) => `${r.spalter} × ${String(r.hoejde_mm).replace(".", ",")} mm`, vis: (r) => <span className="nowrap">{sp(r.spalter, r.hoejde_mm)}</span> },
    { id: "koebt", navn: "Købt", standard: true, sort: (r) => placeringer.get(r.placering_id), vis: (r) => placeringer.get(r.placering_id) },
    { id: "side", navn: "Side", standard: true, sort: (r) => (r.side_id ? placeringer.get(r.side_id) : ""), vis: (r) => (r.side_id ? placeringer.get(r.side_id) : <span className="muted">Hvor der er plads</span>) },
    { id: "moenster", navn: "Uger", sort: (r) => r.moenster, vis: (r) => MOENSTRE.find((m) => m.v === r.moenster)?.t },
    { id: "saelger", navn: "Sælger", sort: (r) => saelgere.get(r.kunder?.saelger_id ?? ""), vis: (r) => saelgere.get(r.kunder?.saelger_id ?? "") },
    { id: "kontakt", navn: "Kontaktperson", sort: (r) => hovedkontakt(r.kunder)?.navn, vis: (r) => hovedkontakt(r.kunder)?.navn },
    { id: "telefon", navn: "Telefon", sort: (r) => hovedkontakt(r.kunder)?.telefon || r.kunder?.telefon, vis: (r) => hovedkontakt(r.kunder)?.telefon || r.kunder?.telefon },
    { id: "email", navn: "E-mail", sort: (r) => hovedkontakt(r.kunder)?.email || r.kunder?.email, vis: (r) => hovedkontakt(r.kunder)?.email || r.kunder?.email },
    { id: "antal", navn: "Annoncer", sort: (r) => r.indrykninger.filter((i) => !i.aflyst).length, vis: (r) => r.indrykninger.filter((i) => !i.aflyst).length },
    { id: "note", navn: "Note", sort: (r) => r.note, vis: (r) => <span className="small">{r.note}</span> },
    { id: "noter", navn: "Flag/note", standard: true, klasse: "c", vis: (r) => ikoner(r) },
  ];

  return indlaeser ? <p className="muted">Indlæser …</p> : (<>
    {vaelger && (
      <div className="markeringsbjaelke" data-testid="markeringsbjaelke">
        <strong>Vælg aftaler</strong><span className="muted">{valgte.size} valgt</span>
        <button className="btn-link danger" disabled={!valgte.size} onClick={sletValgte} data-testid="slet-valgte-aftaler">Slet valgte</button>
        <div className="spacer" />
        <button className="btn-link" onClick={() => { setVaelger(false); setValgte(new Set()); }}>Luk</button>
      </div>
    )}
    {resultat && (
      <div className={resultat.fejl ? "advarsel-boks" : "ok-boks"} data-testid="resultat">
        <p style={{ margin: 0 }}>{resultat.tekst}</p>
        {!!resultat.detaljer?.length && <ul className="small" style={{ margin: "0.3rem 0 0" }}>{resultat.detaljer.map((d) => <li key={d}>{d}</li>)}</ul>}
      </div>
    )}
    <Datatabel id="aftaler.liste" eksport="aftaler" kolonner={kolonner} rows={vist} noegle={(r) => r.id} standardSort={{ id: "ordre", ned: true }}
      onKlik={(r) => navigate(`/backbone/aftaler/${r.id}`)} raekkeKlasse={(r) => (["afsluttet", "aflyst"].includes(r.status) ? "inaktiv" : "")}
      markering={vaelger ? { valgte, saet: setValgte } : undefined}
      ekstra={<><span className="muted small">{vist.length} af {rows.length} aftaler</span>
        {seSalg && !vaelger && <button className="btn-link" onClick={() => { setVaelger(true); setResultat(null); }} data-testid="vaelg-aftaler">Vælg aftaler</button>}</>}
      tom={<p className="muted">Ingen aftaler.</p>} />
  </>);
}
