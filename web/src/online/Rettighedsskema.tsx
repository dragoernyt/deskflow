// SoMe-annoncer (tidligere rettighedsskemaet) til moderatorerne: kunder med ret til annonceopslag på vores SoMe lige nu (ingen priser).
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabase";
import SomeFlag from "./SomeFlag";
import { eksporterCsv } from "../eksport";

type R = { id: string; kunde: string; kanal: string; fra: string; til: string; antal_opslag: number | null; lavet: number; note: string };
const kort = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short" });
const dageTil = (d: string) => Math.round((new Date(d + "T12:00:00").getTime() - new Date(new Date().toISOString().slice(0, 10) + "T12:00:00").getTime()) / 864e5);

export default function Rettighedsskema() {
  const [raekker, setRaekker] = useState<R[]>([]);
  const [fejl, setFejl] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const hent = useCallback(async () => {
    const { data, error } = await supabase.rpc("rettighedsskema");
    if (error) setFejl("Skemaet kunne ikke hentes."); else setRaekker((data ?? []) as R[]);
  }, []);
  useEffect(() => { hent(); }, [hent]);

  async function lavet(r: R) {
    const { error } = await supabase.rpc("opslag_lavet", { p_id: r.id });
    if (error) setFejl(error.message.includes("brugt") ? "Alle opslag er brugt." : "Kunne ikke registreres.");
    else { setFejl(null); await hent(); setN((x) => x + 1); }
  }

  return (
    <>
      <h1>SoMe-annoncer</h1>
      <p className="muted small">Kunder, der har betalt for annonceopslag på vores SoMe. En række forsvinder dagen efter til-datoen.</p>
      <SomeFlag opdater={n} />
      <div className="row"><div className="spacer" /><button className="btn-link" disabled={!raekker.length} onClick={() => eksporterCsv(`some-annoncer-${new Date().toISOString().slice(0, 10)}.csv`, [
        { navn: "Kunde", vaerdi: (r: R) => r.kunde }, { navn: "Kanal", vaerdi: (r: R) => r.kanal }, { navn: "Fra", vaerdi: (r: R) => r.fra }, { navn: "Til", vaerdi: (r: R) => r.til },
        { navn: "Opslag i alt", vaerdi: (r: R) => r.antal_opslag ?? "ubegrænset" }, { navn: "Lavet", vaerdi: (r: R) => r.lavet }, { navn: "Note", vaerdi: (r: R) => r.note }], raekker)}>Eksportér til Excel</button></div>
      {fejl && <div className="fejl-boks" role="alert">{fejl}</div>}
      <div className="table-wrap">
        <table className="table kort">
          <thead><tr><th>Kunde</th><th>Kanal</th><th>Fra</th><th>Til</th><th>Opslag</th><th>Status</th><th /></tr></thead>
          <tbody>
            {raekker.map((r) => {
              const d = dageTil(r.til);
              const tilbage = r.antal_opslag === null ? null : r.antal_opslag - r.lavet;
              return (
                <tr key={r.id} className={d === 0 ? "raekke-roed" : d <= 7 ? "raekke-gul" : ""}>
                  <td data-label="Kunde"><b>{r.kunde}</b>{r.note && <div className="muted small">{r.note}</div>}</td>
                  <td data-label="Kanal">{r.kanal}</td>
                  <td data-label="Fra">{kort(r.fra)}</td>
                  <td data-label="Til">{kort(r.til)}</td>
                  <td data-label="Opslag">{tilbage === null ? <>{r.lavet} lavet · <span className="muted">ubegrænset</span></> : <><b>{tilbage}</b> af {r.antal_opslag} tilbage</>}</td>
                  <td data-label="Status">{d === 0 ? <span className="roed">Udløber i dag</span> : d <= 7 ? <span className="gul">Udløber om {d} {d === 1 ? "dag" : "dage"}</span> : "Aktiv"}</td>
                  <td><button className="btn btn-inline" disabled={tilbage === 0} onClick={() => lavet(r)}>Opslag lavet</button></td>
                </tr>
              );
            })}
            {!raekker.length && <tr><td colSpan={7} className="muted">Ingen kunder har SoMe-rettigheder lige nu.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
