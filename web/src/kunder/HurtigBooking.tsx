import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { isoUge, avisNr } from "../aftaler/typer";
import { datoKort } from "../format";
import { tjekRabat } from "../aftaler/rabatTjek";

const idag = () => new Date().toISOString().slice(0, 10);
type Pl = { id: string; navn: string; type: string; aktiv: boolean };
type Udg = { id: string; udgivelsesdato: string };
const HYPPIGHED = [["engang", "Én gang"], ["hver", "Hver uge"], ["hver2", "Hver 2. uge"], ["hver4", "Hver 4. uge"]] as const;

/** Hurtig booking på kundekortet: lav en aftale med uger uden at åbne aftalesiden. */
export default function HurtigBooking({ kundeId, kundeNavn, onBooket }: { kundeId: string; kundeNavn: string; onBooket: () => void }) {
  const [aaben, setAaben] = useState(false);
  const [pl, setPl] = useState<Pl[]>([]);
  const [udg, setUdg] = useState<Udg[]>([]);
  const [f, setF] = useState({ titel: "", spalter: 2, hoejde: 100, placering: "", fra: "", hyppighed: "engang", antal: "" });
  const [gemmer, setGemmer] = useState(false);
  const [fejl, setFejl] = useState<string | null>(null);
  const [resultat, setResultat] = useState<{ id: string; nr: number; uger: number } | null>(null);

  useEffect(() => {
    if (!aaben || pl.length) return;
    (async () => {
      const { data: p } = await supabase.from("publikationer").select("id").eq("kode", "dragoer-nyt").single();
      if (!p) return;
      const [pr, ur, sidste] = await Promise.all([
        supabase.from("placeringer").select("id, navn, type, aktiv").eq("publikation_id", p.id).order("raekkefoelge"),
        supabase.from("udgaver").select("id, udgivelsesdato").eq("publikation_id", p.id).eq("aflyst", false).gte("udgivelsesdato", idag()).order("udgivelsesdato").limit(52),
        supabase.from("aftaler").select("titel, spalter, hoejde_mm, placering_id").eq("kunde_id", kundeId).order("ordrenummer", { ascending: false }).limit(1),
      ]);
      const plac = ((pr.data ?? []) as Pl[]).filter((x) => x.aktiv && x.type === "prisklasse");
      const u = (ur.data ?? []) as Udg[];
      setPl(plac); setUdg(u);
      // Forudfyld med kundens seneste aftale
      const s = ((sidste.data ?? []) as { titel: string; spalter: number; hoejde_mm: number; placering_id: string }[])[0];
      setF((x) => ({ ...x, titel: s?.titel ?? "", spalter: s?.spalter ?? 2, hoejde: Number(s?.hoejde_mm ?? 100),
        placering: s?.placering_id ?? plac.find((q) => q.navn === "Fri placering")?.id ?? plac[0]?.id ?? "", fra: u[0]?.udgivelsesdato ?? "" }));
    })();
  }, [aaben, kundeId, pl.length]);

  async function book() {
    if (!f.placering || !f.fra || !(f.spalter >= 1 && f.spalter <= 20) || !(f.hoejde > 0)) { setFejl("Udfyld størrelse, placering og første uge."); return; }
    const antal = f.hyppighed === "engang" || f.antal === "" ? null : Number(f.antal);
    if (antal !== null && !(antal >= 1)) { setFejl("Antal annoncer skal være mindst 1 (eller tomt for løbende)."); return; }
    setGemmer(true); setFejl(null);
    const { data, error } = await supabase.rpc("hurtig_booking", { p_kunde_id: kundeId, p_titel: f.titel, p_spalter: f.spalter, p_hoejde: f.hoejde,
      p_placering_id: f.placering, p_fra: f.fra, p_hvor_tit: f.hyppighed, p_antal: antal });
    setGemmer(false);
    const r = ((data ?? []) as { aftale_id: string; ordrenummer: number; uger: number }[])[0];
    if (error || !r) { setFejl("Annoncen kunne ikke bookes."); return; }
    setResultat({ id: r.aftale_id, nr: r.ordrenummer, uger: r.uger });
    await tjekRabat(r.aftale_id, kundeId);
    onBooket();
  }

  if (!aaben) return (
    <button className="btn btn-inline" onClick={() => { setAaben(true); setResultat(null); }} data-testid="hurtig-booking">+ Hurtig booking</button>
  );
  return (
    <section className="panel hurtig-booking" data-testid="hurtig-booking-panel">
      <div className="row"><h2 style={{ margin: 0 }}>Hurtig booking</h2><div className="spacer" />
        <button className="btn-link" onClick={() => setAaben(false)}>Luk</button></div>
      {resultat ? (
        <div className="ok-boks" data-testid="booking-resultat">
          <p style={{ margin: 0 }}>Aftale <strong>{resultat.nr}</strong> til {kundeNavn} er oprettet med {resultat.uger} {resultat.uger === 1 ? "annonce" : "annoncer"}.</p>
          <p className="small" style={{ margin: "0.3rem 0 0" }}><Link to={`/backbone/aftaler/${resultat.id}`}>Åbn aftalen</Link> · <button className="btn-link small" onClick={() => setResultat(null)}>Book en mere</button></p>
        </div>
      ) : (
        <div className="form-gitter">
          <label className="bred">Titel<input value={f.titel} placeholder="Annonce" onChange={(e) => setF({ ...f, titel: e.target.value })} data-testid="hb-titel" /></label>
          <label>Spalter<input type="number" min={1} max={20} value={f.spalter} onChange={(e) => setF({ ...f, spalter: Number(e.target.value) })} data-testid="hb-spalter" /></label>
          <label>Højde (mm)<input type="number" min={1} value={f.hoejde} onChange={(e) => setF({ ...f, hoejde: Number(e.target.value) })} data-testid="hb-hoejde" /></label>
          <label>Købt placering<select value={f.placering} onChange={(e) => setF({ ...f, placering: e.target.value })} data-testid="hb-placering">
            {pl.map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}</select></label>
          <label>Første uge<select value={f.fra} onChange={(e) => setF({ ...f, fra: e.target.value })} data-testid="hb-fra">
            {udg.map((u) => <option key={u.id} value={u.udgivelsesdato}>{avisNr(u.udgivelsesdato)} · {datoKort(u.udgivelsesdato)}</option>)}</select></label>
          <label>Hvor tit<select value={f.hyppighed} onChange={(e) => setF({ ...f, hyppighed: e.target.value })} data-testid="hb-hyppighed">
            {HYPPIGHED.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
          {f.hyppighed !== "engang" && (
            <label>Antal annoncer<input type="number" min={1} value={f.antal} placeholder="Løbende" onChange={(e) => setF({ ...f, antal: e.target.value })} data-testid="hb-antal" /></label>
          )}
          {fejl && <p className="error small bred">{fejl}</p>}
          <div className="row bred">
            <button className="btn btn-inline" disabled={gemmer} onClick={book} data-testid="hb-book">Book</button>
            <span className="muted small">Tomt antal = løbende. Annoncerne kan rettes bagefter på aftalen.</span>
          </div>
        </div>
      )}
    </section>
  );
}
