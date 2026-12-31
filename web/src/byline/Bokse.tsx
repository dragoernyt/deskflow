// Byline på forsiden: flag for tekster, der ikke blev klar til tryk, og boksen "Mine tekster".
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { useMe } from "../me";
import { isoUge, avisNr } from "../aftaler/typer";
import { STATUSSER, brugtCm, cm, statusFarve, statusNavn } from "./typer";
import { tidspunkt } from "../format";
import { hentPub, useAvisPlads, type Udgave } from "./plads";
import { FLAG_ROLLER } from "./Kommentarer";
import TekstVindue from "./TekstVindue";

type Linje = { id: string; titel: string; status: string; udgave_id: string | null };

/** Tekster på aviser, der er afsluttet i Byline, men som ikke er Klar til tryk */
export function IkkeKlarFlag() {
  const [l, setL] = useState<(Linje & { dato: string })[] | null>(null);
  useEffect(() => {
    (async () => {
      const fra = new Date(); fra.setDate(fra.getDate() - 56);
      const { data: u } = await supabase.from("udgaver").select("id, udgivelsesdato").not("byline_afsluttet", "is", null).gte("udgivelsesdato", fra.toISOString().slice(0, 10));
      const udg = (u ?? []) as { id: string; udgivelsesdato: string }[];
      if (!udg.length) { setL([]); return; }
      const { data } = await supabase.from("tekster").select("id, titel, status, udgave_id").in("udgave_id", udg.map((x) => x.id)).neq("status", "klar").eq("vent", false);
      setL(((data ?? []) as Linje[]).map((t) => ({ ...t, dato: udg.find((x) => x.id === t.udgave_id)!.udgivelsesdato })));
    })();
  }, []);
  if (!l?.length) return null;
  return (
    <div className="fejl-boks" role="alert" data-testid="ikke-klar-flag">
      <b>Tekster, der ikke blev klar til tryk:</b>{" "}
      {l.map((t, i) => <span key={t.id}>{i > 0 && " · "}<Link to={`/byline?avis=${t.udgave_id}`}>{t.titel || "Uden titel"}</Link> (avis {avisNr(t.dato)}, {statusNavn(t.status)})</span>)}
    </div>
  );
}

/** Mine tekster: tekster, hvor jeg er journalist, og som ikke er klar til tryk */
export function MineTekster() {
  const { profil } = useMe();
  const [l, setL] = useState<(Linje & { dato: string | null })[] | null>(null);
  useEffect(() => {
    if (!profil) return;
    (async () => {
      const { data } = await supabase.from("tekster").select("id, titel, status, udgave_id, udgaver!tekster_udgave_id_fkey(udgivelsesdato)").eq("journalist_id", profil.id).neq("status", "klar").limit(30);
      const r = ((data ?? []) as unknown as (Linje & { udgaver: { udgivelsesdato: string } | null })[])
        .map((t) => ({ ...t, dato: t.udgaver?.udgivelsesdato ?? null }))
        .filter((t) => !t.dato || t.dato >= new Date().toISOString().slice(0, 10))
        .sort((a, b) => (a.dato ?? "9999").localeCompare(b.dato ?? "9999"));
      setL(r);
    })();
  }, [profil]);
  if (!l) return <p className="muted small">Indlæser …</p>;
  if (!l.length) return <p className="muted small">Du har ingen tekster, der mangler. <Link to="/byline">Gå til Byline →</Link></p>;
  return (
    <ul className="flagboks small" style={{ margin: 0, padding: 0, listStyle: "none" }}>
      {l.slice(0, 10).map((t) => (
        <li key={t.id}><Link to={t.udgave_id ? `/byline?avis=${t.udgave_id}` : "/byline?avis=bank"}>{t.titel || "Uden titel"}</Link>
          <span className="muted">{t.dato ? `avis ${avisNr(t.dato)}` : "tekstbanken"} · {statusNavn(t.status)}</span></li>
      ))}
    </ul>
  );
}

type MitFlag = { id: string; tekst_id: string; titel: string; udgave_id: string | null; udgivelsesdato: string | null; modtager_rolle: string | null; kommentar: string | null; fra: string | null; oprettet: string };

/** Mine flag: kommentarer og flag til mig (eller til en af mine roller) på tekster. Står øverst på dashboardet. */
export function MineFlag() {
  const [l, setL] = useState<MitFlag[] | null>(null);
  const [aaben, setAaben] = useState<string | null>(null);
  const [ideer, setIdeer] = useState<{ id: string; titel: string; tildelt: string; fra: string | null; bedst_foer: string | null }[]>([]);
  const hent = () => {
    supabase.rpc("mine_tekst_flag").then(({ data }) => setL((data ?? []) as MitFlag[]));
    supabase.rpc("mine_ide_flag").then(({ data }) => setIdeer((data ?? []) as never));
  };
  useEffect(() => { hent(); }, []);
  async function loes(id: string) { await supabase.rpc("loes_tekst_flag", { p_id: id }); hent(); }
  async function set(id: string) { await supabase.rpc("ide_set", { p_id: id }); hent(); }
  const antal = (l?.length ?? 0) + ideer.length;
  if (!antal && !aaben) return null;
  return (
    <>
      {antal > 0 && (
        <div className="flag-top" role="alert" data-testid="mine-flag-boks">
        <div className="flag-top-titel">⚑ {antal === 1 ? "1 flag" : `${antal} flag`} til dig</div>
        <ul className="flagboks small" data-testid="mine-flag" style={{ margin: 0, padding: 0, listStyle: "none" }}>
          {ideer.map((i) => (
            <li key={i.id} data-testid="ide-flag">
              <span><span className="flag-ikon">💡</span> Idé til dig: <Link to="/byline?vis=ideer">{i.titel || "Uden titel"}</Link>
                <span className="muted"> · fra {i.fra ?? "–"} · {tidspunkt(i.tildelt)}{i.bedst_foer ? ` · bedst før ${new Date(i.bedst_foer + "T12:00").toLocaleDateString("da-DK", { day: "numeric", month: "short" })}` : ""}</span></span>
              <button type="button" className="btn-lille" onClick={() => set(i.id)}>Set</button>
            </li>
          ))}
          {(l ?? []).map((f) => (
            <li key={f.id}>
              <span><span className="flag-ikon">⚑</span> <button type="button" className="btn-link" onClick={() => setAaben(f.tekst_id)}>{f.titel || "Uden titel"}</button>
                <span className="muted"> · {f.udgivelsesdato ? `avis ${avisNr(f.udgivelsesdato)}` : "tekstbanken"}{f.modtager_rolle ? ` · til ${FLAG_ROLLER.find((r) => r.kode === f.modtager_rolle)?.navn ?? f.modtager_rolle}` : ""} · {tidspunkt(f.oprettet)}</span>
                {f.kommentar && <div><span className="muted">{f.fra ?? "–"}:</span> {f.kommentar}</div>}</span>
              <button type="button" className="btn-lille" onClick={() => loes(f.id)}>Løst</button>
            </li>
          ))}
        </ul>
        </div>
      )}
      {aaben && <TekstVindue id={aaben} onLuk={() => { setAaben(null); hent(); }} onAendret={hent} />}
    </>
  );
}

/** Tekster i næste avis: antal pr. status og hvor meget tekst der mangler eller er i overskud */
export function TeksterNaesteAvis() {
  const [udg, setUdg] = useState<Udgave | null>(null);
  const [tekster, setTekster] = useState<{ status: string; vent: boolean; broedtekst_cm: number | null; andet_cm: number | null; rigtig_cm: number | null }[] | null>(null);
  useEffect(() => {
    (async () => {
      const p = await hentPub(); if (!p) { setTekster([]); return; }
      const { data: id } = await supabase.rpc("naeste_udgave", { p_publikation_id: p.id });
      if (!id) { setTekster([]); return; }
      const [{ data: u }, { data: t }] = await Promise.all([
        supabase.from("udgaver").select("id, udgivelsesdato, antal_sider, byline_afsluttet").eq("id", id).single(),
        supabase.from("tekster").select("status, vent, broedtekst_cm, andet_cm, rigtig_cm").eq("udgave_id", id),
      ]);
      setUdg(u as Udgave); setTekster((t ?? []) as never);
    })();
  }, []);
  const plads = useAvisPlads(udg);
  if (!tekster) return <p className="muted small">Indlæser …</p>;
  if (!udg) return <p className="muted small">Ingen næste avis.</p>;
  const udenVente = tekster.filter((t) => !t.vent).reduce((s, t) => s + brugtCm(t as never), 0);
  const noedvendig = plads ? plads.reduce((s, p) => s + p.plads, 0) : null;
  return (
    <div className="small" data-testid="tekster-naeste-avis">
      <div><Link to={`/byline?avis=${udg.id}`}><b>{avisNr(udg.udgivelsesdato)}</b></Link> · {tekster.length} tekster{tekster.some((t) => t.vent) ? ` (${tekster.filter((t) => t.vent).length} venter)` : ""}</div>
      <ul className="status-taelling">
        {STATUSSER.map((s) => { const n = tekster.filter((t) => t.status === s.kode).length; return n ? <li key={s.kode}><span className="status-prik" style={{ background: statusFarve(s.kode) }} /> {s.navn} <b>{n}</b></li> : null; })}
      </ul>
      {noedvendig != null && (
        <div className={udenVente < noedvendig ? "gul" : ""} data-testid="tekst-mangler">
          {udenVente < noedvendig ? `Mangler ${cm(noedvendig - udenVente)}` : `Overskud ${cm(udenVente - noedvendig)}`} spalte-cm <span className="muted">(tekst {cm(udenVente)} af {cm(noedvendig)})</span>
        </div>
      )}
    </div>
  );
}
