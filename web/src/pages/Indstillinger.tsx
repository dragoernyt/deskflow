import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabase";
import { UGEDAGE, datoKort, fraInput, tidspunkt, tilInput } from "../format";

type Publikation = {
  id: string; kode: string; navn: string; type: string; har_print: boolean;
  udgivelsesdag: number | null; deadline_ugedag: number | null;
  deadline_klokken: string | null; deadline_uger_foer: number;
};
type Udgave = {
  id: string; udgivelsesdato: string; deadline_afvigende: string | null;
  aflyst: boolean; note: string; deadline: string | null; uge: number;
};

const UGER_FOER = [
  { v: 0, t: "samme uge" }, { v: 1, t: "ugen før" }, { v: 2, t: "2 uger før" },
];

export default function Indstillinger() {
  const [pubs, setPubs] = useState<Publikation[]>([]);
  const [fejl, setFejl] = useState<string | null>(null);

  const hent = useCallback(async () => {
    const { data, error } = await supabase.from("publikationer").select("*").order("navn");
    if (error) setFejl("Kunne ikke hente publikationerne.");
    else setPubs(data as Publikation[]);
  }, []);
  useEffect(() => { hent(); }, [hent]);

  return (
    <>
      <h1>Indstillinger</h1>
      <p className="muted">Kun administratorer kan se og ændre indstillinger.</p>
      {fejl && <p className="error">{fejl}</p>}

      <h2>Publikationer</h2>
      {pubs.map((p) => <PublikationKort key={p.id} p={p} onGemt={hent} />)}

      <h2>Udgaver</h2>
      <Udgaver pubs={pubs.filter((p) => p.udgivelsesdag)} />
    </>
  );
}

function PublikationKort({ p, onGemt }: { p: Publikation; onGemt: () => void }) {
  const [f, setF] = useState(p);
  const [status, setStatus] = useState<string | null>(null);
  useEffect(() => setF(p), [p]);

  if (!p.har_print) {
    return (
      <div className="panel">
        <strong>{p.navn}</strong> <span className="muted">· kun web. Deadlines for online følger aftalens fra-dato.</span>
      </div>
    );
  }

  async function gem() {
    const { error } = await supabase.from("publikationer").update({
      udgivelsesdag: f.udgivelsesdag, deadline_ugedag: f.deadline_ugedag,
      deadline_klokken: f.deadline_klokken, deadline_uger_foer: f.deadline_uger_foer,
    }).eq("id", p.id);
    setStatus(error ? "Kunne ikke gemme." : "Gemt. Nye deadlines gælder alle udgaver uden afvigende deadline.");
    if (!error) onGemt();
  }

  return (
    <div className="panel">
      <strong>{p.navn}</strong>
      <div className="row wrap" style={{ marginTop: "0.8rem" }}>
        <label className="inline">Udkommer
          <select value={f.udgivelsesdag ?? ""} onChange={(e) => setF({ ...f, udgivelsesdag: +e.target.value })}>
            {UGEDAGE.slice(1).map((d, i) => <option key={i} value={i + 1}>{d}</option>)}
          </select>
        </label>
        <label className="inline">Materiale-deadline
          <select value={f.deadline_ugedag ?? ""} onChange={(e) => setF({ ...f, deadline_ugedag: +e.target.value })}>
            {UGEDAGE.slice(1).map((d, i) => <option key={i} value={i + 1}>{d}</option>)}
          </select>
        </label>
        <label className="inline">kl.
          <input type="time" value={(f.deadline_klokken ?? "").slice(0, 5)}
            onChange={(e) => setF({ ...f, deadline_klokken: e.target.value })} />
        </label>
        <select aria-label="Hvilken uge" value={f.deadline_uger_foer}
          onChange={(e) => setF({ ...f, deadline_uger_foer: +e.target.value })}>
          {UGER_FOER.map((u) => <option key={u.v} value={u.v}>{u.t}</option>)}
        </select>
        <button className="btn btn-inline" onClick={gem}>Gem</button>
      </div>
      {status && <p className="muted small">{status}</p>}
    </div>
  );
}

function Udgaver({ pubs }: { pubs: Publikation[] }) {
  const [pubId, setPubId] = useState<string>("");
  const [aar, setAar] = useState(new Date().getFullYear() + (new Date().getMonth() === 11 ? 1 : 0));
  const [rows, setRows] = useState<Udgave[]>([]);
  const [fejl, setFejl] = useState<string | null>(null);

  useEffect(() => { if (!pubId && pubs[0]) setPubId(pubs[0].id); }, [pubs, pubId]);

  const hent = useCallback(async () => {
    if (!pubId) return;
    const { data, error } = await supabase.from("udgaver")
      .select("id, udgivelsesdato, deadline_afvigende, aflyst, note, deadline, uge")
      .eq("publikation_id", pubId)
      .gte("udgivelsesdato", `${aar}-01-01`).lte("udgivelsesdato", `${aar}-12-31`)
      .order("udgivelsesdato");
    if (error) setFejl("Kunne ikke hente udgaverne.");
    else { setFejl(null); setRows(data as Udgave[]); }
  }, [pubId, aar]);
  useEffect(() => { hent(); }, [hent]);

  async function opdater(id: string, ændring: Partial<Udgave>) {
    const { error } = await supabase.from("udgaver").update(ændring).eq("id", id);
    if (error) setFejl("Ændringen kunne ikke gemmes.");
    hent();
  }

  async function opret() {
    const { data, error } = await supabase.rpc("opret_udgaver", { p_publikation_id: pubId, p_aar: aar });
    if (error) setFejl("Udgaverne kunne ikke oprettes.");
    else setFejl(data ? null : "Alle udgaver for året findes allerede.");
    hent();
  }

  return (
    <div className="panel">
      <div className="row wrap">
        {pubs.length > 1 && (
          <select value={pubId} onChange={(e) => setPubId(e.target.value)}>
            {pubs.map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}
          </select>
        )}
        <button className="btn-link" onClick={() => setAar(aar - 1)}>← {aar - 1}</button>
        <strong>{aar}</strong>
        <button className="btn-link" onClick={() => setAar(aar + 1)}>{aar + 1} →</button>
        <div className="spacer" />
        <button className="btn btn-inline" onClick={opret}>Opret udgaver for {aar}</button>
      </div>
      {fejl && <p className="error">{fejl}</p>}
      {rows.length === 0 ? (
        <p className="muted">Ingen udgaver i {aar}.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Uge</th><th>Udkommer</th><th>Deadline</th><th>Afvigende deadline</th><th className="c">Aflyst</th><th>Note</th></tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id} className={u.aflyst ? "inaktiv" : u.deadline_afvigende ? "afviger" : ""}>
                  <td>{u.uge}</td>
                  <td>{datoKort(u.udgivelsesdato)}</td>
                  <td>{tidspunkt(u.deadline)}</td>
                  <td>
                    <input type="datetime-local" defaultValue={tilInput(u.deadline_afvigende)}
                      key={u.deadline_afvigende ?? "x"}
                      onBlur={(e) => {
                        const v = fraInput(e.target.value);
                        if (v !== u.deadline_afvigende) opdater(u.id, { deadline_afvigende: v });
                      }} />
                    {u.deadline_afvigende && (
                      <button className="btn-link small" onClick={() => opdater(u.id, { deadline_afvigende: null })}>Nulstil</button>
                    )}
                  </td>
                  <td className="c"><input type="checkbox" checked={u.aflyst} onChange={(e) => opdater(u.id, { aflyst: e.target.checked })} /></td>
                  <td>
                    <input defaultValue={u.note} key={u.note} placeholder="fx Påske"
                      onBlur={(e) => e.target.value !== u.note && opdater(u.id, { note: e.target.value })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
