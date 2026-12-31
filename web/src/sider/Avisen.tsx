// Avisen: de kommende aviser (26 uger frem) som små sideplaner. Tryk på en avis for at åbne dens sider.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "../supabase";
import { SALG_ROLLER, useMe } from "../me";
import UgeMaerke from "../UgeMaerke";
import { isoUge, type Placering, avisNr } from "../aftaler/typer";
import { useUdgaveSider } from "../udgaveSider";
import { medUdgaveSider } from "../aftaler/typer";
import Sideoversigt, { ANNONCE_TYPE, fraSideplan, layoutSide, sideNrFor, type SideAnnonce, type SideplanRaekke } from "./Sideoversigt";

type Pub = { id: string; spalter: number; sidehoejde_mm: number; standard_antal_sider: number };
type Udgave = { id: string; udgivelsesdato: string; antal_sider: number | null };
const UGER = 26;
const iso = (d: Date) => d.toISOString().slice(0, 10);

export default function Avisen() {
  const [pub, setPub] = useState<Pub | null>(null);
  const [placeringer, setPlaceringer] = useState<Placering[]>([]);
  const [sideGen, setSideGen] = useState(0);
  const udgSider = useUdgaveSider(sideGen);
  const [udgaver, setUdgaver] = useState<Udgave[]>([]);
  const [annoncer, setAnnoncer] = useState<(SideAnnonce & { udgave_id: string })[]>([]);
  const [sp, setSp] = useSearchParams();
  const { har } = useMe();
  const seSalg = har(...SALG_ROLLER);
  const [overKort, setOverKort] = useState<string | null>(null);
  const [genindlaes, setGenindlaes] = useState(0);
  const [besked, setBesked] = useState<{ tekst: string; fejl?: boolean } | null>(null);
  const valgtDato = sp.get("uge");

  const idag = iso(new Date());
  // Vinduet af aviser: som standard fra i dag og 26 uger frem. « og » henter ældre eller senere aviser, når man trykker
  const [fra, setFra] = useState(() => (valgtDato && valgtDato < idag ? valgtDato : idag));
  const slut = useMemo(() => { const d = new Date(fra + "T12:00:00"); d.setDate(d.getDate() + UGER * 7); return iso(d); }, [fra]);
  const skub = (uger: number) => { const d = new Date(fra + "T12:00:00"); d.setDate(d.getDate() + uger * 7); setFra(iso(d)); };

  const hentPlan = useCallback(async () => {
    const { data } = await supabase.rpc("sideplan", { p_fra: fra, p_til: slut });
    setAnnoncer(((data ?? []) as SideplanRaekke[]).map(fraSideplan));
  }, [fra, slut]);

  useEffect(() => {
    (async () => {
      const { data: p } = await supabase.from("publikationer").select("id, spalter, sidehoejde_mm, standard_antal_sider").eq("har_print", true).limit(1);
      const pu = ((p ?? []) as Pub[])[0] ?? null;
      setPub(pu);
      const [u, pl] = await Promise.all([
        pu ? supabase.from("udgaver").select("id, udgivelsesdato, antal_sider").eq("publikation_id", pu.id).eq("aflyst", false)
          .gte("udgivelsesdato", fra).lte("udgivelsesdato", slut).order("udgivelsesdato") : Promise.resolve({ data: [] }),
        supabase.from("placeringer").select("id, navn, type, foelger_id, raekkefoelge, aktiv, position_type, position"),
      ]);
      setUdgaver((u.data ?? []) as Udgave[]);
      setPlaceringer((pl.data ?? []) as Placering[]);
    })();
    hentPlan();
  }, [fra, slut, hentPlan]);

  const valgt = udgaver.find((u) => u.udgivelsesdato === valgtDato) ?? udgaver[0];

  // Træk en annonce op på en anden avis = flyt den til den uge (kun salg; layouteren kan ikke ændre bookingen)
  async function flytTilUge(e: React.DragEvent, u: Udgave) {
    e.preventDefault(); setOverKort(null);
    const raa = e.dataTransfer.getData(ANNONCE_TYPE);
    if (!raa || u.id === valgt?.id) return;
    const { id, navn } = JSON.parse(raa) as { id: string; navn: string };
    const uge = `avis ${avisNr(u.udgivelsesdato)}`;
    if (!seSalg) { setBesked({ tekst: `Kun sælgerne kan flytte en annonce til en anden uge. Kontakt sælgeren, hvis ${navn} skal flyttes til ${uge}.`, fejl: true }); return; }
    if (u.udgivelsesdato < idag && !window.confirm(`Advarsel: Avisen i ${uge} er allerede udkommet.\n\nVil du alligevel sætte annoncen ind i den?`)) return;
    if (!window.confirm(`Flyt ${navn} til ${uge} (${new Date(u.udgivelsesdato + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "long" })})?\n\nUgen bliver markeret som afvigende, og sidenummeret nulstilles.`)) return;
    const { error } = await supabase.from("indrykninger").update({ udgave_id: u.id, afvigende: true, sidenummer: null }).eq("id", id);
    if (error) setBesked({ tekst: error.message.includes("indrykning_en_pr_udgave") || error.code === "23505" ? `Aftalen har allerede en annonce i ${uge}.` : "Annoncen kunne ikke flyttes.", fejl: true });
    else { setBesked({ tekst: `${navn} er flyttet til ${uge}.` }); hentPlan(); setGenindlaes((n) => n + 1); }
  }
  const vaelg = (u: Udgave) => { sp.set("uge", u.udgivelsesdato); setSp(sp, { replace: true }); };

  // Hvor fuld er hver side i hver avis (til de små sideplaner)
  const oversigt = useMemo(() => {
    if (!pub) return new Map<string, { sider: number[]; annoncePct: number; antal: number }>();
    const m = new Map<string, { sider: number[]; annoncePct: number; antal: number }>();
    for (const u of udgaver) {
      const antal = u.antal_sider ?? pub.standard_antal_sider;
      const egne = annoncer.filter((a) => a.udgave_id === u.id);
      const pr = new Map<number, SideAnnonce[]>();
      const pl = medUdgaveSider(placeringer, udgSider, u.id);
      for (const a of egne) { const n = sideNrFor(a, pl, antal); if (n && n <= antal) pr.set(n, [...(pr.get(n) ?? []), a]); }
      const areal = pub.spalter * pub.sidehoejde_mm;
      const sider = Array.from({ length: antal }, (_, i) => {
        const l = layoutSide(i + 1, pr.get(i + 1) ?? [], pub.spalter, pub.sidehoejde_mm);
        return (l.blokke.reduce((t, b) => t + Math.min(b.spalter, pub.spalter) * (b.hoejde_mm + b.luft), 0) / areal) * 100;
      });
      const ann = egne.filter((a) => !a.aftaler.redaktionelt).reduce((t, a) => t + Math.min(a.spalter, pub.spalter) * a.hoejde_mm, 0);
      m.set(u.id, { sider, annoncePct: (ann / (areal * antal)) * 100, antal: egne.filter((a) => !a.aftaler.redaktionelt).length });
    }
    return m;
  }, [pub, udgaver, annoncer, placeringer, udgSider]);

  return (
    <>
      <h1>Avisen</h1>
      <div className="avisliste-ramme">
      <button type="button" className="avisliste-pil" onClick={() => skub(-12)} aria-label="Ældre aviser" title="Hent ældre aviser" data-testid="aeldre-aviser">«</button>
      <div className="avisliste" role="listbox" aria-label="Aviser">
        {udgaver.map((u) => {
          const o = oversigt.get(u.id);
          return (
            <button key={u.id} role="option" aria-selected={valgt?.id === u.id} className={`aviskort ${u.udgivelsesdato < idag ? "gammel" : ""} ${valgt?.id === u.id ? "valgt" : ""} ${overKort === u.id ? "over" : ""}`} onClick={() => vaelg(u)}
              onDragOver={(e) => { if (u.id !== valgt?.id && e.dataTransfer.types.includes(ANNONCE_TYPE)) { e.preventDefault(); setOverKort(u.id); } }}
              onDragLeave={() => setOverKort((o) => (o === u.id ? null : o))} onDrop={(e) => flytTilUge(e, u)}
              aria-label={`${avisNr(u.udgivelsesdato)}`}>
              <span className="aviskort-top"><UgeMaerke dato={u.udgivelsesdato} lille />
                <span className="muted small">{new Date(u.udgivelsesdato + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short" })}</span></span>
              <span className="minisider" aria-hidden="true">
                {(o?.sider ?? []).map((pct, i) => (
                  <span key={i} className={`miniside ${pct > 100.001 ? "overfyldt" : ""}`}><span style={{ height: `${Math.min(100, pct)}%` }} /></span>
                ))}
              </span>
              <span className={`small ${o && o.annoncePct > 50 ? "gul" : "muted"}`}>{o ? `${Math.round(o.annoncePct)} % · ${o.antal} ann.` : "…"}</span>
            </button>
          );
        })}
        {pub && udgaver.length === 0 && <p className="muted">Ingen aviser i perioden.</p>}
      </div>
      <button type="button" className="avisliste-pil" onClick={() => skub(12)} aria-label="Senere aviser" title="Hent senere aviser" data-testid="senere-aviser">»</button>
      </div>
      {fra !== idag && <p className="small" style={{ marginTop: "-0.4rem" }}><button type="button" className="btn-link" onClick={() => setFra(idag)}>Tilbage til de kommende aviser</button></p>}
      {besked && <div className={besked.fejl ? "fejl-boks" : "ok-boks"} role="status">{besked.tekst} <button className="btn-link small" onClick={() => setBesked(null)}>Luk</button></div>}
      {valgt && (
        <>
          <h2 className="avis-titel">{avisNr(valgt.udgivelsesdato)} · {new Date(valgt.udgivelsesdato + "T12:00:00").toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h2>
          <p className="muted small">Træk en annonce op på en anden avis i listen for at flytte den til den uge.</p>
          <Sideoversigt key={valgt.id} udgaver={[valgt]} placeringer={placeringer} onAendret={() => { hentPlan(); setSideGen((n) => n + 1); }} genindlaes={genindlaes} avisLayout />
        </>
      )}
    </>
  );
}
