// Backbone → Sovende kunder: kunder med historik, der ikke har haft annoncer (print, online eller SoMe) i et halvt år.
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../supabase";
import { SALG_ROLLER, useMe } from "../me";
import { eksporterCsv } from "../eksport";

type S = { id: string; navn: string; kundenummer: number; saelger_id: string | null; sovende_siden: string; sidste: string; sovende_set: boolean;
  sidste_aftale_id: string | null; sidste_annonce: string | null; omsaetning_sidste_aar: number | null };
const kort = (s: string) => new Date(s + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short", year: "numeric" });
const mdr = (s: string) => { const d = new Date(s + "T12:00:00"), n = new Date(); return (n.getFullYear() - d.getFullYear()) * 12 + n.getMonth() - d.getMonth(); };

export default function Sovende() {
  const { profil, har } = useMe();
  const seSalg = har(...SALG_ROLLER);
  const navigate = useNavigate();
  const [l, setL] = useState<S[]>([]);
  const [saelgere, setSaelgere] = useState<Map<string, string>>(new Map());
  const [mine, setMine] = useState(false);
  const [indl, setIndl] = useState(true);
  const hent = useCallback(async () => {
    await supabase.rpc("opdater_sovende");
    const [{ data }, s] = await Promise.all([supabase.rpc("sovende_kunder"), supabase.rpc("saelgere")]);
    setL(((data ?? []) as S[]).map((x) => ({ ...x, omsaetning_sidste_aar: x.omsaetning_sidste_aar === null ? null : Number(x.omsaetning_sidste_aar) })));
    setSaelgere(new Map(((s.data ?? []) as { id: string; fulde_navn: string; initialer: string }[]).map((x) => [x.id, x.fulde_navn || x.initialer])));
    setIndl(false);
  }, []);
  useEffect(() => { hent(); }, [hent]);
  const vis = l.filter((x) => !mine || x.saelger_id === profil?.id);
  const genaktiver = (x: S) => navigate(`/backbone/aftaler/ny?kunde=${x.id}${x.sidste_aftale_id ? `&kopi=${x.sidste_aftale_id}` : ""}`);
  return (
    <>
      <div className="row wrap"><h1 style={{ margin: 0 }}>Sovende kunder</h1><span className="muted small">{vis.length} kunder</span><div className="spacer" />
        <label className="inline small"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Kun mine kunder</label>
        <button className="btn-link" disabled={!vis.length} onClick={() => eksporterCsv(`sovende-kunder-${new Date().toISOString().slice(0, 10)}.csv`, [
          { navn: "Kunde", vaerdi: (x: S) => x.navn }, { navn: "Kundenr.", vaerdi: (x: S) => x.kundenummer }, { navn: "Sælger", vaerdi: (x: S) => saelgere.get(x.saelger_id ?? "") ?? "" },
          { navn: "Sidste annonce", vaerdi: (x: S) => x.sidste }, { navn: "Annonce", vaerdi: (x: S) => x.sidste_annonce ?? "" },
          ...(seSalg ? [{ navn: "Omsætning sidste år", vaerdi: (x: S) => String(x.omsaetning_sidste_aar ?? 0).replace(".", ",") }] : [])], vis)}>Eksportér til Excel</button>
      </div>
      <p className="muted small">En kunde bliver sovende, når der er gået et halvt år uden annoncer (print, online eller SoMe), og intet er booket fremover. Sovende kunder står også som emne på salgstavlen. Kunden vågner af sig selv, når der bookes igen.</p>
      <div className="table-wrap">
        <table className="table kort">
          <thead><tr><th>Kunde</th><th>Sælger</th><th>Sidste annonce</th><th>Har sovet</th>{seSalg && <th className="h">Omsætning sidste år</th>}<th /></tr></thead>
          <tbody>
            {vis.map((x) => (
              <tr key={x.id}>
                <td data-label="Kunde"><Link to={`/backbone/kunder/${x.id}`}>{x.navn}</Link> <span className="muted small">{x.kundenummer}</span></td>
                <td data-label="Sælger">{saelgere.get(x.saelger_id ?? "") ?? <span className="muted">Ingen</span>}</td>
                <td data-label="Sidste annonce">{kort(x.sidste)}{x.sidste_annonce && <div className="muted small">{x.sidste_annonce}</div>}</td>
                <td data-label="Har sovet">{Math.max(6, mdr(x.sidste))} mdr.</td>
                {seSalg && <td data-label="Omsætning" className="h">{Math.round(x.omsaetning_sidste_aar ?? 0).toLocaleString("da-DK")} kr.</td>}
                <td>{seSalg && <button className="btn btn-inline" onClick={() => genaktiver(x)}>Genaktivér</button>}</td>
              </tr>
            ))}
            {!vis.length && <tr><td colSpan={6} className="muted">{indl ? "Indlæser …" : "Ingen sovende kunder."}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
