import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../supabase";
import { SALG_ROLLER, useMe } from "../me";
import { datoKort } from "../format";
import { STATUS_TEKST, TYPE_TEKST } from "./typer";

type Raekke = {
  id: string; ordrenummer: number; titel: string; type: string; status: string; fra_dato: string; til_dato: string | null; egenannonce: boolean;
  kunder: { id: string; navn: string; saelger_id: string | null } | null;
  indrykninger: { aflyst: boolean; udgaver: { udgivelsesdato: string } | null }[];
};
const idag = () => new Date().toISOString().slice(0, 10);

export default function Aftaleliste() {
  const { profil, har } = useMe();
  const seSalg = har(...SALG_ROLLER);
  const navigate = useNavigate();
  const [rows, setRows] = useState<Raekke[]>([]);
  const [indlaeser, setIndlaeser] = useState(true);
  const [soeg, setSoeg] = useState("");
  const [status, setStatus] = useState<"igang" | "alle" | string>("igang");
  const [mine, setMine] = useState(har("saelger"));

  useEffect(() => {
    supabase.from("aftaler")
      .select("id, ordrenummer, titel, type, status, fra_dato, til_dato, egenannonce, kunder(id, navn, saelger_id), indrykninger(aflyst, udgaver(udgivelsesdato))")
      .order("ordrenummer", { ascending: false })
      .then(({ data }) => { setRows((data ?? []) as unknown as Raekke[]); setIndlaeser(false); });
  }, []);

  const vist = useMemo(() => rows.filter((r) => {
    if (status === "igang" && !["tilbud", "accepteret", "aktiv"].includes(r.status)) return false;
    if (status !== "igang" && status !== "alle" && r.status !== status) return false;
    if (mine && r.kunder?.saelger_id !== profil?.id) return false;
    const q = soeg.trim().toLowerCase();
    return !q || String(r.ordrenummer).startsWith(q) || r.titel.toLowerCase().includes(q) || (r.kunder?.navn ?? "").toLowerCase().includes(q);
  }), [rows, status, mine, soeg, profil?.id]);

  const naeste = (r: Raekke) => r.indrykninger.filter((i) => !i.aflyst && i.udgaver && i.udgaver.udgivelsesdato >= idag())
    .map((i) => i.udgaver!.udgivelsesdato).sort()[0];

  return (
    <>
      <div className="row wrap" style={{ alignItems: "baseline" }}>
        <h1>Aftaler</h1><span className="muted">{vist.length} af {rows.length}</span>
        <div className="spacer" />
        {seSalg && <Link className="btn-link" to="/backbone/hurtig">+ Hurtig annonce</Link>}
        {seSalg && <Link className="btn btn-inline" to="/backbone/aftaler/ny">+ Ny aftale</Link>}
      </div>
      <div className="panel filtre">
        <input type="search" className="soeg" placeholder="Søg på ordrenummer, titel eller kunde" value={soeg} onChange={(e) => setSoeg(e.target.value)} aria-label="Søg" />
        <div className="row wrap">
          <label className="inline"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Mine kunder</label>
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="igang">I gang (tilbud, accepteret, aktiv)</option>
            <option value="tilbud">Tilbud</option><option value="aktiv">Aktive</option><option value="afsluttet">Afsluttede</option><option value="aflyst">Aflyste</option><option value="alle">Alle</option>
          </select>
        </div>
      </div>
      {indlaeser ? <p className="muted">Indlæser …</p> : vist.length === 0 ? <p className="muted">Ingen aftaler.</p> : (
        <div className="table-wrap scroll">
          <table className="table kort klikbar">
            <thead><tr><th>Ordre</th><th>Kunde</th><th>Titel</th><th>Type</th><th>Status</th><th>Periode</th><th>Næste</th><th>Annoncer</th></tr></thead>
            <tbody>
              {vist.map((r) => {
                const n = naeste(r);
                return (
                  <tr key={r.id} onClick={() => navigate(`/backbone/aftaler/${r.id}`)} className={["afsluttet", "aflyst"].includes(r.status) ? "inaktiv" : ""}>
                    <td className="kort-titel nowrap"><Link to={`/backbone/aftaler/${r.id}`} onClick={(e) => e.stopPropagation()}>{r.ordrenummer}</Link>
                      <span className="kun-mobil-blok">{r.kunder?.navn}</span></td>
                    <td className="kun-stor-celle">{r.kunder?.navn}</td>
                    <td data-label="Titel">{r.titel}{r.egenannonce && <span className="maerke">Egen</span>}</td>
                    <td data-label="Type">{TYPE_TEKST[r.type]}</td>
                    <td data-label="Status"><span className={`maerke ${r.status === "tilbud" ? "gul" : r.status === "aktiv" ? "blaa" : ""}`}>{STATUS_TEKST[r.status]}</span></td>
                    <td data-label="Periode" className="nowrap">{datoKort(r.fra_dato)} – {r.til_dato ? datoKort(r.til_dato) : "løbende"}</td>
                    <td data-label="Næste" className="nowrap">{n ? datoKort(n) : "–"}</td>
                    <td data-label="Annoncer">{r.indrykninger.filter((i) => !i.aflyst).length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
