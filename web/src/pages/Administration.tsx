import { useCallback, useEffect, useState } from "react";
import { useMe, type Profil, type Rolle } from "../me";
import { supabase } from "../supabase";

type RolleDef = { kode: Rolle; navn: string; beskrivelse: string };
type Bruger = Profil & { roller: Rolle[] };

function fejltekst(msg: string) {
  if (msg.includes("mindst én aktiv administrator")) return "Der skal altid være mindst én aktiv administrator.";
  return "Ændringen kunne ikke gemmes. Prøv igen.";
}

export default function Administration() {
  const { profil: mig, reload: reloadMig } = useMe();
  const [roller, setRoller] = useState<RolleDef[]>([]);
  const [brugere, setBrugere] = useState<Bruger[]>([]);
  const [fejl, setFejl] = useState<string | null>(null);
  const [redigerer, setRedigerer] = useState<Bruger | null>(null);

  const hent = useCallback(async () => {
    const [r, p, br] = await Promise.all([
      supabase.from("roller").select("kode, navn, beskrivelse").order("raekkefoelge"),
      supabase.from("profiler").select("*").order("fulde_navn"),
      supabase.from("bruger_roller").select("bruger_id, rolle"),
    ]);
    if (r.error || p.error || br.error) { setFejl("Kunne ikke hente brugerne."); return; }
    setRoller(r.data as RolleDef[]);
    const map = new Map<string, Rolle[]>();
    for (const x of br.data as { bruger_id: string; rolle: Rolle }[]) {
      map.set(x.bruger_id, [...(map.get(x.bruger_id) ?? []), x.rolle]);
    }
    setBrugere((p.data as Profil[]).map((b) => ({ ...b, roller: map.get(b.id) ?? [] })));
  }, []);

  useEffect(() => { hent(); }, [hent]);

  async function skiftRolle(b: Bruger, rolle: Rolle, til: boolean) {
    setFejl(null);
    const { error } = til
      ? await supabase.from("bruger_roller").insert({ bruger_id: b.id, rolle })
      : await supabase.from("bruger_roller").delete().eq("bruger_id", b.id).eq("rolle", rolle);
    if (error) setFejl(fejltekst(error.message));
    await hent();
    if (b.id === mig?.id) reloadMig();
  }

  async function skiftAktiv(b: Bruger) {
    setFejl(null);
    const { error } = await supabase.from("profiler").update({ aktiv: !b.aktiv }).eq("id", b.id);
    if (error) setFejl(fejltekst(error.message));
    hent();
  }

  async function gemProfil(b: Bruger) {
    const { error } = await supabase.from("profiler").update({
      fulde_navn: b.fulde_navn.trim(), initialer: b.initialer.trim().toUpperCase(), signatur: b.signatur,
    }).eq("id", b.id);
    if (error) { setFejl(fejltekst(error.message)); return; }
    setRedigerer(null);
    hent();
    if (b.id === mig?.id) reloadMig();
  }

  return (
    <>
      <h1>Administration</h1>
      <p className="muted">
        Sæt flueben for at give en rolle. Nye kolleger inviteres foreløbig via Studios administration
        (eller Supabase i testprojektet) og dukker op her, når de har logget ind første gang.
      </p>
      {fejl && <p className="error" role="alert">{fejl}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Navn</th><th>Init.</th>
              {roller.map((r) => <th key={r.kode} title={r.beskrivelse} className="c">{r.navn}</th>)}
              <th className="c">Aktiv</th><th />
            </tr>
          </thead>
          <tbody>
            {brugere.map((b) => (
              <tr key={b.id} className={b.aktiv ? "" : "inaktiv"}>
                <td>{b.fulde_navn || <span className="muted">(intet navn)</span>}<div className="small muted">{b.email}</div></td>
                <td>{b.initialer}</td>
                {roller.map((r) => (
                  <td key={r.kode} className="c">
                    <input type="checkbox" aria-label={`${r.navn} for ${b.fulde_navn || b.email}`}
                      checked={b.roller.includes(r.kode)}
                      onChange={(e) => skiftRolle(b, r.kode, e.target.checked)} />
                  </td>
                ))}
                <td className="c"><input type="checkbox" checked={b.aktiv} onChange={() => skiftAktiv(b)}
                  aria-label={`Aktiv: ${b.fulde_navn || b.email}`} /></td>
                <td><button className="btn-link" onClick={() => setRedigerer({ ...b })}>Ret</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {redigerer && (
        <div className="panel form" style={{ marginTop: "1.5rem" }}>
          <h2>Ret {redigerer.fulde_navn || redigerer.email}</h2>
          <label>Navn<input value={redigerer.fulde_navn} onChange={(e) => setRedigerer({ ...redigerer, fulde_navn: e.target.value })} /></label>
          <label>Initialer<input value={redigerer.initialer} maxLength={5} onChange={(e) => setRedigerer({ ...redigerer, initialer: e.target.value })} /></label>
          <label>Signatur<textarea rows={4} value={redigerer.signatur} onChange={(e) => setRedigerer({ ...redigerer, signatur: e.target.value })} /></label>
          <div className="row">
            <button className="btn btn-inline" onClick={() => gemProfil(redigerer)}>Gem</button>
            <button className="btn-link" onClick={() => setRedigerer(null)}>Annullér</button>
          </div>
        </div>
      )}
    </>
  );
}
