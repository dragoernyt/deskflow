// Aftaler, der stopper ved årsskiftet: kryds af, hvilke der fortsætter. "Fortsæt" gør dem løbende og giver uger i det nye år.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { avisNr, MOENSTRE } from "./typer";

type R = { aftale_id: string; ordrenummer: number; kunde_id: string; kunde: string; titel: string; moenster: string; fra_dato: string; til_dato: string;
  spalter: number; hoejde_mm: number; placering: string | null; importeret: boolean };

export default function Aarsskifte({ onAendret }: { onAendret?: () => void }) {
  const [l, setL] = useState<R[] | null>(null);
  const [valgte, setValgte] = useState<Set<string>>(new Set());
  const [besked, setBesked] = useState<{ tekst: string; fejl?: boolean } | null>(null);
  const [arbejder, setArbejder] = useState(false);
  const hent = () => supabase.rpc("aftaler_ved_aarsskifte").then(({ data }) => setL((data ?? []) as R[]));
  useEffect(() => { hent(); }, []);
  if (!l || (!l.length && !besked)) return null;
  const moenster = (m: string) => MOENSTRE.find((x) => x.v === m)?.t ?? m;
  const skift = (id: string) => setValgte((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  async function fortsaet() {
    if (!valgte.size || !confirm(`Fortsæt ${valgte.size} ${valgte.size === 1 ? "aftale" : "aftaler"} i det nye år? De bliver løbende og får uger efter mønsteret.`)) return;
    setArbejder(true);
    const { data, error } = await supabase.rpc("fortsaet_aftaler", { p_ids: [...valgte] });
    setArbejder(false);
    if (error) { setBesked({ tekst: "Aftalerne kunne ikke forlænges.", fejl: true }); return; }
    const res = (data ?? []) as { aftale_id: string; nye_uger: number }[];
    const valgteUger = res.filter((x) => l!.find((r) => r.aftale_id === x.aftale_id)?.moenster === "valgte").length;
    setBesked({ tekst: `${res.length} ${res.length === 1 ? "aftale fortsætter" : "aftaler fortsætter"} med ${res.reduce((s, x) => s + x.nye_uger, 0)} nye uger.${valgteUger ? ` ${valgteUger} med valgte uger har ikke fået uger – sæt dem på aftalen.` : ""}` });
    setValgte(new Set()); hent(); onAendret?.();
  }
  return (
    <details className="panel aarsskifte" open data-testid="aarsskifte">
      <summary><b>Aftaler, der stopper ved årsskiftet</b> <span className="muted small">{l.length}</span></summary>
      <p className="small muted">Sæt flueben ved dem, der skal fortsætte. De bliver løbende og får uger i det nye år. Resten stopper af sig selv.</p>
      {besked && <p className={besked.fejl ? "error" : "ok-boks"} role="status">{besked.tekst}</p>}
      {l.length > 0 && <>
        <div className="row small" style={{ gap: "0.8rem", marginBottom: "0.4rem" }}>
          <button type="button" className="btn-link" onClick={() => setValgte(new Set(l.filter((r) => r.moenster !== "valgte").map((r) => r.aftale_id)))}>Vælg alle med fast mønster</button>
          <button type="button" className="btn-link" onClick={() => setValgte(new Set())}>Fravælg alle</button>
        </div>
        <table className="table kort">
          <thead><tr><th></th><th>Kunde</th><th>Aftale</th><th>Mønster</th><th>Størrelse</th><th>Slutter</th></tr></thead>
          <tbody>{l.map((r) => (
            <tr key={r.aftale_id} data-testid="aarsskifte-raekke">
              <td><input type="checkbox" checked={valgte.has(r.aftale_id)} onChange={() => skift(r.aftale_id)} aria-label={`Fortsæt ${r.kunde}`} /></td>
              <td data-label="Kunde"><Link to={`/backbone/kunder/${r.kunde_id}`}>{r.kunde}</Link></td>
              <td data-label="Aftale"><Link to={`/backbone/aftaler/${r.aftale_id}`}>{r.ordrenummer} · {r.titel}</Link>{r.importeret && <span className="maerke">Annoncesystemet</span>}</td>
              <td data-label="Mønster">{moenster(r.moenster)}{r.moenster === "valgte" && <span className="muted small"> (sæt uger selv)</span>}</td>
              <td data-label="Størrelse" className="nowrap">{r.spalter} × {Number(r.hoejde_mm).toLocaleString("da-DK")} mm{r.placering ? ` · ${r.placering}` : ""}</td>
              <td data-label="Slutter" className="nowrap">{avisNr(r.til_dato)}</td>
            </tr>))}</tbody>
        </table>
        <p><button type="button" className="btn btn-inline" disabled={!valgte.size || arbejder} onClick={fortsaet} data-testid="fortsaet">Fortsæt {valgte.size || ""} valgte i det nye år</button></p>
      </>}
    </details>
  );
}
