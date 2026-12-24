import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { useMe } from "../me";
import UgeMaerke from "../UgeMaerke";
import { STATUS_NAVN, deadlineTekst, type Status } from "../aftaler/status";
import { annoncenr } from "../aftaler/typer";

type Flag = { indrykning_id: string; aftale_id: string; kunde_id: string; kunde_navn: string; ordrenummer: number; loebenummer: number;
  udgivelsesdato: string; deadline: string; niveau: "gul" | "roed"; status: Status; modtager_id: string | null };

/** Forsiden: annoncer, der mangler materiale tæt på eller efter deadline. Som standard kun dine. */
export default function Flagboks() {
  const { profil } = useMe();
  const [flag, setFlag] = useState<Flag[] | null>(null);
  const [alle, setAlle] = useState(false);
  useEffect(() => { supabase.rpc("materialeflag").then(({ data }) => setFlag((data ?? []) as Flag[])); }, []);
  if (!flag) return null;
  const mine = flag.filter((f) => f.modtager_id === profil?.id);
  const vist = alle ? flag : mine;
  return (
    <section className="panel flagboks" aria-label="Materialeflag">
      <div className="row"><h2 style={{ margin: 0 }}>Mangler materiale</h2>
        <span className="muted small">{mine.length} til dig · {flag.length} i alt</span><div className="spacer" />
        <label className="inline small"><input type="checkbox" checked={alle} onChange={(e) => setAlle(e.target.checked)} /> Vis alle</label></div>
      {vist.length === 0 ? <p className="muted small">{alle ? "Ingen annoncer mangler materiale lige nu." : "Ingen af dine annoncer mangler materiale lige nu."}</p> : (
        <ul className="enkel">
          {vist.map((f) => (
            <li key={f.indrykning_id}>
              <span className={`materialeflag ${f.niveau}`} aria-label={f.niveau === "roed" ? "Rødt flag" : "Gult flag"} />
              <Link to={`/backbone/aftaler?uge=${f.udgivelsesdato}`} className="ugelink"><UgeMaerke dato={f.udgivelsesdato} /></Link>
              <Link to={`/backbone/aftaler/${f.aftale_id}`}><strong>{f.kunde_navn}</strong></Link>
              <span className="muted small">{annoncenr(f.ordrenummer, f.loebenummer)} · {STATUS_NAVN[f.status]}</span>
              <span className={`small ${f.niveau === "roed" ? "error" : ""}`}>{f.niveau === "roed" ? "Deadline overskredet" : `Deadline ${deadlineTekst(f.deadline)}`}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="small" style={{ margin: "0.4rem 0 0" }}><Link to="/backbone/aftaler">Gå til ugens annoncer →</Link></p>
    </section>
  );
}
