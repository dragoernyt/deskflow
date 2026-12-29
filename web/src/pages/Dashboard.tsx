// Forsiden: et dashboard, som hver bruger selv sætter op (bokse til og fra, rækkefølge, bred eller smal spalte).
import { useState, type ReactNode } from "react";
import { KUNDE_ROLLER, AVIS_ROLLER, SALG_ROLLER, STUDIO_ROLLER, useMe, type Rolle } from "../me";
import { useVisning } from "../visning";
import Flagboks from "./Flagboks";
import ManglerBoks from "../arbejdstid/ManglerBoks";
import SomeFlag from "../online/SomeFlag";
import VarslingsFlag from "../prisaendring/VarslingsFlag";
import SovendeFlag from "../sovende/SovendeFlag";
import { BackupBoks, BackupFlag } from "../dashboard/Backup";
import { IkkeKlarFlag, MineFlag, MineTekster, TeksterNaesteAvis } from "../byline/Bokse";
import { Genveje, MinArbejdstid, MinePaamindelser, NaesteAvis, OmsaetningBoks, OnlineSnart, UgensAnnoncer } from "../dashboard/Bokse";

type Spalte = "bred" | "smal";
type BoksDef = { id: string; navn: string; roller: Rolle[] | "alle"; standard: Spalte; indhold: () => ReactNode; egenRamme?: boolean; beskrivelse: string };
const ALLE: Rolle[] = ["administrator", "redaktor", "journalist", "layouter", "korrekturlaeser", "moderator", "ekstern_grafiker", "saelger", "chef", "loen"];

const BOKSE: BoksDef[] = [
  { id: "genveje", navn: "Genveje", roller: "alle", standard: "bred", indhold: () => <Genveje />, beskrivelse: "Ny aftale, hurtig annonce, ny kunde, Studio" },
  { id: "naeste_avis", navn: "Næste avis", roller: AVIS_ROLLER, standard: "bred", indhold: () => <NaesteAvis />, beskrivelse: "Siderne, hvor fuld avisen er, og deadline" },
  { id: "flag_materiale", navn: "Mangler materiale", roller: KUNDE_ROLLER, standard: "bred", indhold: () => <Flagboks />, egenRamme: true, beskrivelse: "Annoncer tæt på deadline uden materiale" },
  { id: "ugens_annoncer", navn: "Ugens annoncer", roller: KUNDE_ROLLER, standard: "smal", indhold: () => <UgensAnnoncer />, beskrivelse: "Antal pr. status i næste avis" },
  { id: "paamindelser", navn: "Mine påmindelser", roller: SALG_ROLLER, standard: "smal", indhold: () => <MinePaamindelser />, beskrivelse: "Fra journalen, de næste 14 dage" },
  { id: "omsaetning", navn: "Omsætning i år", roller: ["administrator", "chef", "saelger"], standard: "smal", indhold: () => <OmsaetningBoks />, beskrivelse: "I år mod sidste år" },
  { id: "arbejdstid", navn: "Min arbejdstid", roller: "alle", standard: "smal", indhold: () => <MinArbejdstid />, beskrivelse: "Denne uge og flex-saldo" },
  { id: "flag_arbejdstid", navn: "Arbejdstid mangler", roller: "alle", standard: "smal", indhold: () => <ManglerBoks />, egenRamme: true, beskrivelse: "Arbejdsdage, der ikke er udfyldt" },
  { id: "flag_sovende", navn: "Sovende kunder", roller: KUNDE_ROLLER, standard: "smal", indhold: () => <SovendeFlag />, egenRamme: true, beskrivelse: "Kunder, der er blevet sovende" },
  { id: "flag_varsling", navn: "Prisændring: mangler varsling", roller: ["administrator", "saelger", "redaktor"], standard: "smal", indhold: () => <VarslingsFlag />, egenRamme: true, beskrivelse: "Kunder, der skal varsles" },
  { id: "flag_some", navn: "SoMe-flag", roller: ["moderator", "administrator"], standard: "bred", indhold: () => <SomeFlag link />, egenRamme: true, beskrivelse: "Rettigheder, der udløber, og pakker, der er brugt" },
  { id: "mine_flag", navn: "Mine flag", roller: STUDIO_ROLLER, standard: "bred", indhold: () => <MineFlag />, beskrivelse: "Kommentarer og flag til dig på tekster" },
  { id: "tekster_naeste", navn: "Tekster i næste avis", roller: STUDIO_ROLLER, standard: "smal", indhold: () => <TeksterNaesteAvis />, beskrivelse: "Antal tekster pr. status og hvor meget tekst der mangler" },
  { id: "mine_tekster", navn: "Mine tekster", roller: STUDIO_ROLLER, standard: "smal", indhold: () => <MineTekster />, beskrivelse: "Dine tekster i Byline, der ikke er klar til tryk" },
  { id: "backup", navn: "Backup", roller: ["administrator"], standard: "smal", indhold: () => <BackupBoks />, beskrivelse: "Seneste backup og prøve-gendannelse" },
  { id: "online_snart", navn: "Onlineannoncer snart", roller: [...KUNDE_ROLLER, "ekstern_grafiker"], standard: "smal", indhold: () => <OnlineSnart />, beskrivelse: "Starter eller slutter de næste 14 dage" },
];
type Opsaetning = { bokse: { id: string; spalte: Spalte }[]; fravalgt?: string[] } | null;
// Nye bokse kommer også frem hos dem, der har tilpasset forsiden (indtil de slår dem fra)
const NYE = ["mine_flag", "tekster_naeste"];

export default function Dashboard() {
  const { profil, roller, loading, error, har } = useMe();
  const [ops, setOps] = useVisning<Opsaetning>("forside", null);
  const [tilpas, setTilpas] = useState(false);
  const [traek, setTraek] = useState<string | null>(null);
  if (loading) return <p className="muted">Indlæser …</p>;
  const first = (profil?.fulde_navn || profil?.email || "").split(" ")[0];
  const mulige = BOKSE.filter((b) => b.roller === "alle" ? har(...ALLE) : har(...b.roller));
  // Standard for rollen: alle bokse, man har adgang til, i den faste rækkefølge
  const fravalgt = ops?.fravalgt ?? [];
  const nye = ops ? BOKSE.filter((b) => NYE.includes(b.id) && !ops.bokse.some((v) => v.id === b.id) && !fravalgt.includes(b.id)).map((b) => ({ id: b.id, spalte: b.standard })) : [];
  const valgte = (ops ? [...nye, ...ops.bokse] : mulige.map((b) => ({ id: b.id, spalte: b.standard }))).filter((v) => mulige.some((b) => b.id === v.id));
  const saet = (l: { id: string; spalte: Spalte }[], fra = fravalgt) => setOps({ bokse: l, fravalgt: fra });
  const slaa = (id: string, til: boolean) => (til ? saet([...valgte, { id, spalte: BOKSE.find((b) => b.id === id)!.standard }], fravalgt.filter((x) => x !== id))
    : saet(valgte.filter((v) => v.id !== id), [...fravalgt, id]));
  const skiftSpalte = (id: string) => saet(valgte.map((v) => (v.id === id ? { ...v, spalte: v.spalte === "bred" ? "smal" : "bred" } : v)));
  const flytOp = (id: string, ret: -1 | 1) => {
    const v = valgte.find((x) => x.id === id)!; const samme = valgte.filter((x) => x.spalte === v.spalte); const i = samme.indexOf(v), j = i + ret;
    if (j < 0 || j >= samme.length) return;
    const l = [...valgte], a = l.indexOf(samme[i]), b = l.indexOf(samme[j]); [l[a], l[b]] = [l[b], l[a]]; saet(l);
  };
  const slip = (paa: string | null, spalte: Spalte) => {
    if (!traek || traek === paa) { setTraek(null); return; }
    const flyttet = { ...valgte.find((x) => x.id === traek)!, spalte };
    const uden = valgte.filter((x) => x.id !== traek);
    const i = paa ? uden.findIndex((x) => x.id === paa) : -1;
    saet(i < 0 ? [...uden, flyttet] : [...uden.slice(0, i), flyttet, ...uden.slice(i)]);
    setTraek(null);
  };

  const Boks = ({ v }: { v: { id: string; spalte: Spalte } }) => {
    const b = BOKSE.find((x) => x.id === v.id)!;
    if (!tilpas) return b.egenRamme ? <>{b.indhold()}</> : <section className="panel boks" data-boks={b.id}><h2>{b.navn}</h2>{b.indhold()}</section>;
    return (
      <section className={`panel boks tilpas ${traek === b.id ? "traekkes" : ""}`} data-boks={b.id} draggable
        onDragStart={(e) => { e.dataTransfer.setData("text/plain", b.id); setTraek(b.id); }} onDragEnd={() => setTraek(null)}
        onDragOver={(e) => { if (traek) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); slip(b.id, v.spalte); }}>
        <div className="row"><span className="greb" aria-hidden="true">⠿</span><b>{b.navn}</b><div className="spacer" />
          <button className="btn-link small" aria-label={`Flyt ${b.navn} op`} onClick={() => flytOp(b.id, -1)}>↑</button>
          <button className="btn-link small" aria-label={`Flyt ${b.navn} ned`} onClick={() => flytOp(b.id, 1)}>↓</button>
          <button className="btn-link small" onClick={() => skiftSpalte(b.id)}>{v.spalte === "bred" ? "→ smal" : "← bred"}</button>
          <button className="btn-link small danger" onClick={() => slaa(b.id, false)}>Skjul</button></div>
        <p className="muted small" style={{ margin: "0.3rem 0 0" }}>{b.beskrivelse}</p>
      </section>
    );
  };
  const spalte = (s: Spalte) => (
    <div className={`forside-spalte ${s}`} data-spalte={s} onDragOver={(e) => { if (traek) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); slip(null, s); }}>
      {valgte.filter((v) => v.spalte === s).map((v) => <Boks key={v.id} v={v} />)}
      {tilpas && <div className="slip-her muted small">Træk en boks hertil</div>}
    </div>
  );

  return (
    <>
      <div className="row wrap"><h1 style={{ margin: 0 }}>Hej {first}</h1><div className="spacer" />
        {roller.length > 0 && <button className={tilpas ? "btn btn-inline" : "btn-link"} onClick={() => setTilpas(!tilpas)}>{tilpas ? "Færdig" : "Tilpas forsiden"}</button>}</div>
      {error && <p className="error">{error}</p>}
      {profil && !profil.aktiv && <p className="notice">Din bruger er slået fra. Kontakt en administrator.</p>}
      {har("administrator") && <BackupFlag />}
      {har(...STUDIO_ROLLER) && <IkkeKlarFlag />}
      {profil?.aktiv && roller.length === 0 && <p className="notice">Du har endnu ikke fået en rolle i Deskflow. Kontakt en administrator.</p>}
      {tilpas && (
        <div className="panel tilpasbjaelke">
          <p className="small" style={{ marginTop: 0 }}>Slå bokse til og fra. Træk dem rundt, eller brug pilene. "→ smal" og "← bred" flytter en boks mellem spalterne. Valget huskes på din bruger.</p>
          <div className="chips">{mulige.map((b) => { const til = valgte.some((v) => v.id === b.id); return (
            <button key={b.id} type="button" aria-pressed={til} className={"chip" + (til ? " valgt" : "")} onClick={() => slaa(b.id, !til)}>{til ? "✓ " : "+ "}{b.navn}</button>); })}</div>
          <button className="btn-link small" onClick={() => setOps(null)}>Tilbage til standard</button>
        </div>
      )}
      {roller.length > 0 && <div className={`forside ${tilpas ? "tilpas" : ""}`}>{spalte("bred")}{spalte("smal")}</div>}
    </>
  );
}
