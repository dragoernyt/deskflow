// Studio → Log: ét parti pr. linje (Uploads) og billeder, der stadig fejler (Fejl).
// Alle interne kan se loggen. Kun administrator kan slette.
import { useCallback, useEffect, useState } from "react";
import { useMe } from "../me";
import { tidspunkt } from "../format";
import { studio } from "./studioApi";

type Parti = { batch_time: string; user_id: string; title: string; initials: string; user_email: string; antal: number; antal_fejl: number };
type Fejl = { batch_time: string; user_id: string; file_index: number; title: string; original_filename: string; user_email: string; initials: string; error_message: string; created_at: string };
type Valgt = { batch_time: string; user_id: string; file_index?: number };

export default function StudioLog() {
  const { har } = useMe();
  const admin = har("administrator");
  const [del, setDel] = useState<"uploads" | "fejl">("uploads");
  const [partier, setPartier] = useState<Parti[] | null>(null);
  const [fejl, setFejl] = useState<Fejl[] | null>(null);
  const [besked, setBesked] = useState<string | null>(null);
  const [valgte, setValgte] = useState<Set<string>>(new Set());
  const [bekraeft, setBekraeft] = useState(false);
  const [sletter, setSletter] = useState(false);

  const hent = useCallback(async () => {
    setBesked(null); setValgte(new Set());
    try {
      if (del === "uploads") setPartier((await studio<{ batches: Parti[] }>("/api/log/batches")).batches);
      else setFejl((await studio<{ errors: Fejl[] }>("/api/log/errors")).errors);
    } catch (e) { setBesked((e as Error).message); }
  }, [del]);
  useEffect(() => { hent(); }, [hent]);

  const noegle = (v: Valgt) => JSON.stringify([v.batch_time, v.user_id, v.file_index ?? ""]);
  const skift = (v: Valgt) => setValgte((s) => { const n = new Set(s); const k = noegle(v); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const raekker: Valgt[] = del === "uploads"
    ? (partier ?? []).map((p) => ({ batch_time: p.batch_time, user_id: p.user_id }))
    : (fejl ?? []).map((f) => ({ batch_time: f.batch_time, user_id: f.user_id, file_index: f.file_index }));
  const alleValgt = raekker.length > 0 && raekker.every((r) => valgte.has(noegle(r)));

  async function slet() {
    setSletter(true);
    let fejlede = 0;
    for (const k of valgte) {
      const [batch_time, user_id, file_index] = JSON.parse(k) as [string, string, number | ""];
      try { await studio("/api/log/delete", { form: { batch_time, user_id, file_index: String(file_index) } }); }
      catch { fejlede++; }
    }
    setSletter(false); setBekraeft(false);
    await hent();
    if (fejlede) setBesked(`${fejlede} række(r) kunne ikke slettes.`);
  }

  const bruger = (x: { initials?: string; user_email?: string }) => x.initials || x.user_email || "";

  return (
    <>
      <nav className="faner" role="tablist" aria-label="Loggen">
        <button role="tab" aria-selected={del === "uploads"} className={`fane-knap ${del === "uploads" ? "active" : ""}`} onClick={() => setDel("uploads")}>Uploads</button>
        <button role="tab" aria-selected={del === "fejl"} className={`fane-knap ${del === "fejl" ? "active" : ""}`} onClick={() => setDel("fejl")}>Fejl</button>
      </nav>
      {besked && <p className="error" role="alert">{besked}</p>}
      {admin && valgte.size > 0 && (
        <div className="row" style={{ marginBottom: "0.8rem" }}>
          <button type="button" className="btn btn-inline" onClick={() => setBekraeft(true)}>Slet valgte ({valgte.size})</button>
        </div>
      )}
      <div className="table-wrap">
        <table className="table kort studio-log">
          <thead>
            <tr>
              {admin && <th className="c"><input type="checkbox" aria-label="Vælg alle" checked={alleValgt}
                onChange={() => setValgte(alleValgt ? new Set() : new Set(raekker.map(noegle)))} /></th>}
              {del === "uploads"
                ? <><th>Titel</th><th>Antal billeder</th><th>Tidspunkt</th><th>Bruger</th><th>Status</th></>
                : <><th>Titel</th><th>Filnavn</th><th>Tidspunkt</th><th>Bruger</th><th>Fejl</th></>}
            </tr>
          </thead>
          <tbody>
            {del === "uploads" && partier?.map((p) => {
              const v = { batch_time: p.batch_time, user_id: p.user_id };
              return (
                <tr key={noegle(v)}>
                  {admin && <td className="c"><input type="checkbox" aria-label={`Vælg ${p.title}`} checked={valgte.has(noegle(v))} onChange={() => skift(v)} /></td>}
                  <td className="kort-titel">{p.title}</td>
                  <td data-label="Antal billeder">{p.antal}</td>
                  <td data-label="Tidspunkt">{tidspunkt(p.batch_time)}</td>
                  <td data-label="Bruger">{bruger(p)}</td>
                  <td data-label="Status">{p.antal_fejl ? <span className="roed">{p.antal_fejl} fejl</span> : "OK"}</td>
                </tr>
              );
            })}
            {del === "fejl" && fejl?.map((f) => {
              const v = { batch_time: f.batch_time, user_id: f.user_id, file_index: f.file_index };
              return (
                <tr key={noegle(v)}>
                  {admin && <td className="c"><input type="checkbox" aria-label={`Vælg ${f.original_filename}`} checked={valgte.has(noegle(v))} onChange={() => skift(v)} /></td>}
                  <td className="kort-titel">{f.title}</td>
                  <td data-label="Filnavn">{f.original_filename}</td>
                  <td data-label="Tidspunkt">{tidspunkt(f.created_at || f.batch_time)}</td>
                  <td data-label="Bruger">{bruger(f)}</td>
                  <td data-label="Fejl" className="small">{f.error_message}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {del === "uploads" && partier?.length === 0 && <p className="muted">Ingen uploads endnu.</p>}
      {del === "fejl" && fejl?.length === 0 && <p className="muted">Ingen uløste fejl lige nu.</p>}
      {(del === "uploads" ? partier : fejl) === null && !besked && <p className="muted">Indlæser …</p>}

      {bekraeft && (
        <div className="dialog-baggrund">
          <div className="dialog" role="dialog" aria-label="Slet fra loggen">
            <h2>Slet fra loggen?</h2>
            <p>{valgte.size} række(r) slettes fra loggen. Billederne i SharePoint røres ikke. Det kan ikke fortrydes.</p>
            <div className="row">
              <button type="button" className="btn btn-inline" disabled={sletter} onClick={slet}>{sletter ? "Sletter …" : "Ja, slet"}</button>
              <button type="button" className="btn-link" onClick={() => setBekraeft(false)}>Annullér</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
