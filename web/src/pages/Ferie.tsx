import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabase";
import { useMe } from "../me";
import UgeMaerke from "../UgeMaerke";
import { datoKort } from "../format";

type Fravaer = { id: string; type: "ferie" | "fri"; fra: string; til: string; stedfortraeder_id: string | null; note: string };
const idag = () => new Date().toISOString().slice(0, 10);

/** Ferie og fridage med stedfortræder. I perioden går ens flag til stedfortræderen. */
export default function Ferie() {
  const { profil } = useMe();
  const [liste, setListe] = useState<Fravaer[]>([]);
  const [folk, setFolk] = useState<{ id: string; navn: string }[]>([]);
  const [ny, setNy] = useState<Omit<Fravaer, "id"> | null>(null);
  const [fejl, setFejl] = useState<string | null>(null);

  const hent = useCallback(async () => {
    if (!profil) return;
    const [f, p] = await Promise.all([
      supabase.from("fravaer").select("id, type, fra, til, stedfortraeder_id, note").eq("bruger_id", profil.id).in("type", ["ferie", "fri"]).gte("til", idag()).order("fra"),
      supabase.from("profiler").select("id, fulde_navn, initialer, aktiv").order("fulde_navn"),
    ]);
    setListe((f.data ?? []) as Fravaer[]);
    setFolk(((p.data ?? []) as { id: string; fulde_navn: string; initialer: string; aktiv: boolean }[])
      .filter((x) => x.aktiv && x.id !== profil.id).map((x) => ({ id: x.id, navn: x.fulde_navn || x.initialer })));
  }, [profil]);
  useEffect(() => { hent(); }, [hent]);

  if (!profil) return null;
  const navn = (id: string | null) => folk.find((x) => x.id === id)?.navn ?? "";
  const nu = liste.find((f) => f.fra <= idag() && f.til >= idag());

  async function gem() {
    if (!ny) return;
    if (!ny.fra || !ny.til) { setFejl("Vælg både fra og til."); return; }
    if (ny.til < ny.fra) { setFejl("Til-datoen ligger før fra-datoen."); return; }
    const { error } = await supabase.from("fravaer").insert({ ...ny, bruger_id: profil!.id });
    if (error) { setFejl("Kunne ikke gemmes."); return; }
    setNy(null); setFejl(null); hent();
  }
  async function slet(f: Fravaer) {
    if (!window.confirm("Er du helt sikker?\n\nPerioden bliver slettet med det samme.")) return;
    await supabase.from("fravaer").delete().eq("id", f.id); hent();
  }

  return (
    <section className="panel" aria-label="Ferie og fridage">
      <div className="row"><h2 style={{ margin: 0 }}>Ferie og fridage</h2><div className="spacer" />
        {!ny && <button className="btn-link" onClick={() => setNy({ type: "ferie", fra: idag(), til: idag(), stedfortraeder_id: null, note: "" })}>+ Ny periode</button>}</div>
      {nu && <p className="notice small">Du er væk nu til og med {datoKort(nu.til)}.{nu.stedfortraeder_id ? ` Dine flag går til ${navn(nu.stedfortraeder_id)}.` : ""}</p>}
      {ny && (
        <div className="form-gitter ny-ferie">
          <label>Type<select value={ny.type} onChange={(e) => setNy({ ...ny, type: e.target.value as Fravaer["type"] })}><option value="ferie">Ferie</option><option value="fri">Fridag(e)</option></select></label>
          <label>Stedfortræder<select value={ny.stedfortraeder_id ?? ""} aria-label="Stedfortræder" onChange={(e) => setNy({ ...ny, stedfortraeder_id: e.target.value || null })}>
            <option value="">Ingen (flagene venter)</option>{folk.map((x) => <option key={x.id} value={x.id}>{x.navn}</option>)}</select></label>
          <label>Fra<input type="date" value={ny.fra} aria-label="Fra" onChange={(e) => setNy({ ...ny, fra: e.target.value })} /></label>
          <label>Til og med<input type="date" value={ny.til} aria-label="Til og med" onChange={(e) => setNy({ ...ny, til: e.target.value })} /></label>
          <label className="bred">Note<input value={ny.note} placeholder="fx Sommerferie" onChange={(e) => setNy({ ...ny, note: e.target.value })} /></label>
          {fejl && <p className="error small bred">{fejl}</p>}
          <div className="row bred"><div className="spacer" /><button className="btn-link" onClick={() => { setNy(null); setFejl(null); }}>Annuller</button>
            <button className="btn btn-inline" onClick={gem}>Gem periode</button></div>
        </div>
      )}
      {liste.length === 0 && !ny ? <p className="muted small">Ingen kommende ferie eller fridage.</p> : (
        <ul className="enkel ferieliste">
          {liste.map((f) => (
            <li key={f.id} className="row">
              <UgeMaerke dato={f.fra} lille /> <span>{f.type === "ferie" ? "Ferie" : "Fri"} {datoKort(f.fra)} – {datoKort(f.til)}</span>
              <span className="muted small">{f.stedfortraeder_id ? `Flag til ${navn(f.stedfortraeder_id)}` : "Ingen stedfortræder"}{f.note && ` · ${f.note}`}</span>
              <div className="spacer" /><button className="btn-link small danger" onClick={() => slet(f)}>Slet</button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">Arbejdskalender med arbejdstider kommer senere og bygger videre på dette.</p>
    </section>
  );
}
