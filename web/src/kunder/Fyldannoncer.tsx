// Fyldannoncer på kundekortet for Dragør Nyt: faste egenannoncer med mærket "Fyld" (fx kategorioverskrifter og fyld på Håndværkersiden).
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { SALG_ROLLER, useMe } from "../me";
import { isoUge, MOENSTRE, avisNr } from "../aftaler/typer";
import { datoKort } from "../format";

type Fyld = { id: string; ordrenummer: number; titel: string; spalter: number; hoejde_mm: number; moenster: string; fra_dato: string; til_dato: string | null;
  status: string; placeringer: { navn: string } | null };
type Pl = { id: string; navn: string; type: string; aktiv: boolean };
const HYPPIGHED = [["hver", "Hver uge"], ["hver2", "Hver 2. uge"], ["engang", "Én gang"]] as const;
const idag = () => new Date().toISOString().slice(0, 10);

export default function Fyldannoncer({ kundeId }: { kundeId: string }) {
  const { har } = useMe();
  const seSalg = har(...SALG_ROLLER);
  const [liste, setListe] = useState<Fyld[] | null>(null);
  const [aaben, setAaben] = useState(false);
  const [pl, setPl] = useState<Pl[]>([]);
  const [udg, setUdg] = useState<{ id: string; udgivelsesdato: string }[]>([]);
  const [f, setF] = useState({ titel: "", spalter: 1, hoejde: 30, placering: "", fra: "", hyppighed: "hver", antal: "" });
  const [fejl, setFejl] = useState<string | null>(null);

  const hent = useCallback(async () => {
    const { data } = await supabase.from("aftaler").select("id, ordrenummer, titel, spalter, hoejde_mm, moenster, fra_dato, til_dato, status, placeringer:placering_id(navn)")
      .eq("kunde_id", kundeId).eq("fyldannonce", true).not("status", "in", "(aflyst,afsluttet)").order("titel");
    setListe(((data ?? []) as unknown as Fyld[]).filter((a) => !a.til_dato || a.til_dato >= idag()));
  }, [kundeId]);
  useEffect(() => { hent(); }, [hent]);

  useEffect(() => {
    if (!aaben || pl.length) return;
    (async () => {
      const { data: p } = await supabase.from("publikationer").select("id").eq("kode", "dragoer-nyt").single();
      if (!p) return;
      const [pr, ur] = await Promise.all([
        supabase.from("placeringer").select("id, navn, type, aktiv").eq("publikation_id", p.id).order("raekkefoelge"),
        supabase.from("udgaver").select("id, udgivelsesdato").eq("publikation_id", p.id).eq("aflyst", false).gte("udgivelsesdato", idag()).order("udgivelsesdato").limit(52),
      ]);
      const plac = ((pr.data ?? []) as Pl[]).filter((x) => x.aktiv);
      const u = (ur.data ?? []) as { id: string; udgivelsesdato: string }[];
      setPl(plac); setUdg(u);
      setF((x) => ({ ...x, placering: plac.find((q) => q.navn === "Håndværkersiden")?.id ?? plac[0]?.id ?? "", fra: u[0]?.udgivelsesdato ?? "" }));
    })();
  }, [aaben, pl.length]);

  async function opret() {
    if (!f.titel.trim() || !f.placering || !f.fra || !(f.spalter >= 1 && f.spalter <= 8) || !(f.hoejde > 0)) { setFejl("Udfyld navn, størrelse, placering og første uge."); return; }
    const antal = f.hyppighed === "engang" || f.antal === "" ? null : Number(f.antal);
    const { error } = await supabase.rpc("ny_fyldannonce", { p_titel: f.titel, p_spalter: f.spalter, p_hoejde: f.hoejde, p_placering_id: f.placering,
      p_fra: f.fra, p_hvor_tit: f.hyppighed, p_antal: antal });
    if (error) { setFejl("Fyldannoncen kunne ikke oprettes."); return; }
    setFejl(null); setF({ ...f, titel: "" }); setAaben(false); hent();
  }

  const moenster = (m: string) => MOENSTRE.find((x) => x.v === m)?.t.toLowerCase() ?? m;
  return (
    <section className="panel" data-testid="fyldannoncer" style={{ marginBottom: "0.8rem" }}>
      <div className="row"><h2 style={{ margin: 0 }}>Fyldannoncer</h2><div className="spacer" />
        {seSalg && !aaben && <button className="btn-link" onClick={() => setAaben(true)} data-testid="fyld-ny">+ Ny fyldannonce</button>}</div>
      {aaben && (
        <div className="form-gitter" data-testid="fyld-form">
          <label className="bred">Navn<input value={f.titel} placeholder="Fx Kategori: VVS eller Fyld: Følg os på Facebook" onChange={(e) => setF({ ...f, titel: e.target.value })} data-testid="fyld-titel" /></label>
          <label>Spalter<input type="number" min={1} max={8} value={f.spalter} onChange={(e) => setF({ ...f, spalter: Number(e.target.value) })} data-testid="fyld-spalter" /></label>
          <label>Højde (mm)<input type="number" min={1} value={f.hoejde} onChange={(e) => setF({ ...f, hoejde: Number(e.target.value) })} data-testid="fyld-hoejde" /></label>
          <label>Placering<select value={f.placering} onChange={(e) => setF({ ...f, placering: e.target.value })} data-testid="fyld-placering">
            {pl.map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}</select></label>
          <label>Første uge<select value={f.fra} onChange={(e) => setF({ ...f, fra: e.target.value })}>
            {udg.map((u) => <option key={u.id} value={u.udgivelsesdato}>{avisNr(u.udgivelsesdato)} · {datoKort(u.udgivelsesdato)}</option>)}</select></label>
          <label>Hvor tit<select value={f.hyppighed} onChange={(e) => setF({ ...f, hyppighed: e.target.value })}>
            {HYPPIGHED.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
          {f.hyppighed !== "engang" && <label>Antal gange<input type="number" min={1} value={f.antal} placeholder="Løbende" onChange={(e) => setF({ ...f, antal: e.target.value })} /></label>}
          <div className="row bred"><button className="btn btn-inline" onClick={opret} data-testid="fyld-opret">Opret</button>
            <button className="btn-link" onClick={() => setAaben(false)}>Annullér</button></div>
        </div>
      )}
      {fejl && <p className="fejl small" role="alert">{fejl}</p>}
      {liste === null ? <p className="muted small">Indlæser …</p> : !liste.length ? <p className="muted small">Ingen fyldannoncer endnu.</p> : (
        <table className="table kort">
          <thead><tr><th>Navn</th><th>Størrelse</th><th>Placering</th><th>Hvornår</th></tr></thead>
          <tbody>{liste.map((a) => (
            <tr key={a.id} data-testid="fyld-raekke">
              <td data-label="Navn"><Link to={`/backbone/aftaler/${a.id}`}>{a.titel}</Link></td>
              <td data-label="Størrelse" className="nowrap">{a.spalter} × {Number(a.hoejde_mm).toLocaleString("da-DK")} mm</td>
              <td data-label="Placering">{a.placeringer?.navn ?? "–"}</td>
              <td data-label="Hvornår" className="small">{a.til_dato === a.fra_dato ? `${avisNr(a.fra_dato)}` : `${moenster(a.moenster)} fra avis ${avisNr(a.fra_dato)}${a.til_dato ? ` til avis ${avisNr(a.til_dato)}` : ""}`}</td>
            </tr>))}</tbody>
        </table>
      )}
      <p className="muted small">Åbn en fyldannonce for at ændre størrelse eller aflyse den i enkelte uger, fx når der kommer flere eller færre annoncer på Håndværkersiden.</p>
    </section>
  );
}
