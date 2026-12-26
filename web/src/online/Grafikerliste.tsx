// Onlineannoncer (tidligere grafikerlisten): onlinelinjerne fra aftalerne (ingen priser). Sorteres efter start eller slut.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { useMe, KUNDE_ROLLER } from "../me";
import { STATUSSER } from "../aftaler/status";
import { isoUge } from "../aftaler/typer";
import { eksporterCsv } from "../eksport";

type R = { id: string; aftale_id: string; ordrenummer: number; kunde: string; hjemmeside: string; placering: string | null; bredde_px: number | null; hoejde_px: number | null;
  fra: string; til: string; deadline: string; status: string; note: string };
const idag = () => new Date().toISOString().slice(0, 10);
const kort = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short", year: "2-digit" });

export default function Grafikerliste() {
  const { har } = useMe();
  const seAftaler = har(...KUNDE_ROLLER);
  const [raekker, setRaekker] = useState<R[]>([]);
  const [sortering, setSortering] = useState<"start" | "slut">("start");
  const [medie, setMedie] = useState("");
  const [fejl, setFejl] = useState<string | null>(null);
  const hent = useCallback(async () => {
    const { data, error } = await supabase.rpc("grafikerliste", { p_alle: false });
    if (error) setFejl("Listen kunne ikke hentes."); else setRaekker((data ?? []) as R[]);
  }, []);
  useEffect(() => { hent(); }, [hent]);

  async function status(r: R, s: string) {
    setRaekker((l) => l.map((x) => (x.id === r.id ? { ...x, status: s } : x)));
    const { error } = await supabase.rpc("saet_online_status", { p_id: r.id, p_status: s });
    if (error) { setFejl("Status kunne ikke gemmes."); hent(); }
  }
  const medier = [...new Set(raekker.map((r) => r.hjemmeside))];
  const vis = raekker.filter((r) => !medie || r.hjemmeside === medie)
    .sort((a, b) => sortering === "start" ? a.fra.localeCompare(b.fra) || a.kunde.localeCompare(b.kunde) : a.til.localeCompare(b.til) || a.kunde.localeCompare(b.kunde));

  return (
    <>
      <h1>Onlineannoncer</h1>
      <p className="muted small">Onlineannoncer fra aftalerne. Start og stop styres i hjemmesidens annoncesystem. Materiale-deadline er 3 arbejdsdage før start.</p>
      <div className="row wrap" style={{ margin: "0.5rem 0" }}>
        <div className="chips" role="radiogroup" aria-label="Sortér" style={{ margin: 0 }}>
          <button role="radio" aria-checked={sortering === "start"} className={"chip" + (sortering === "start" ? " valgt" : "")} onClick={() => setSortering("start")}>Skal være klar (start)</button>
          <button role="radio" aria-checked={sortering === "slut"} className={"chip" + (sortering === "slut" ? " valgt" : "")} onClick={() => setSortering("slut")}>Skal tages ned (slut)</button>
        </div>
        <div className="spacer" />
        <button className="btn-link" disabled={!vis.length} onClick={() => eksporterCsv(`onlineannoncer-${idag()}.csv`, [
          { navn: "Kunde", vaerdi: (r: R) => r.kunde }, { navn: "Hjemmeside", vaerdi: (r: R) => r.hjemmeside }, { navn: "Placering", vaerdi: (r: R) => r.placering ?? "" },
          { navn: "Størrelse", vaerdi: (r: R) => (r.bredde_px ? `${r.bredde_px} × ${r.hoejde_px} px` : "") }, { navn: "Deadline", vaerdi: (r: R) => r.deadline },
          { navn: "Fra", vaerdi: (r: R) => r.fra }, { navn: "Til", vaerdi: (r: R) => r.til },
          { navn: "Status", vaerdi: (r: R) => STATUSSER.find((x) => x.v === r.status)?.t ?? r.status }, { navn: "Note", vaerdi: (r: R) => r.note }], vis)}>Eksportér til Excel</button>
        <select aria-label="Hjemmeside" value={medie} onChange={(e) => setMedie(e.target.value)} style={{ width: "auto" }}>
          <option value="">Alle hjemmesider</option>{medier.map((m) => <option key={m}>{m}</option>)}
        </select>
      </div>
      {fejl && <div className="fejl-boks">{fejl}</div>}
      <div className="table-wrap">
        <table className="table kort">
          <thead><tr><th>Kunde</th><th>Hjemmeside</th><th>Placering</th><th>Størrelse</th><th>Deadline</th><th>Fra</th><th>Til</th><th>Status</th><th>Note</th></tr></thead>
          <tbody>
            {vis.map((r) => {
              const igang = r.fra <= idag();
              const forSent = !igang && r.deadline < idag() && ["mangler_materiale", "kunde_rykket"].includes(r.status);
              const nedSnart = r.til <= new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
              return (
                <tr key={r.id} className={forSent ? "raekke-roed" : ""}>
                  <td data-label="Kunde">{seAftaler ? <Link to={`/backbone/aftaler/${r.aftale_id}`}>{r.kunde}</Link> : r.kunde}</td>
                  <td data-label="Hjemmeside">{r.hjemmeside}</td>
                  <td data-label="Placering">{r.placering ?? <span className="muted">Ikke valgt</span>}</td>
                  <td data-label="Størrelse" className="nowrap">{r.bredde_px ? `${r.bredde_px} × ${r.hoejde_px} px` : "–"}</td>
                  <td data-label="Deadline" className={`nowrap ${forSent ? "roed" : ""}`}>{igang ? <span className="muted">kører</span> : kort(r.deadline)}</td>
                  <td data-label="Fra" className="nowrap">Uge {isoUge(r.fra)} · {kort(r.fra)}</td>
                  <td data-label="Til" className={`nowrap ${nedSnart ? "gul" : ""}`}>Uge {isoUge(r.til)} · {kort(r.til)}</td>
                  <td data-label="Status"><select aria-label="Status" value={r.status} onChange={(e) => status(r, e.target.value)}>
                    {STATUSSER.map((s) => <option key={s.v} value={s.v}>{s.t}</option>)}</select></td>
                  <td data-label="Note" className="small">{r.note || <span className="muted">–</span>}</td>
                </tr>
              );
            })}
            {!vis.length && <tr><td colSpan={9} className="muted">Ingen onlineannoncer lige nu.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
