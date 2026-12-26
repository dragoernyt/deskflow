// Forsiden: kunder, der er blevet sovende (til sælgeren, ellers administrator). Forsvinder, når man trykker Set.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";

type F = { id: string; navn: string; sovende_siden: string };
export default function SovendeFlag() {
  const [f, setF] = useState<F[]>([]);
  const hent = () => supabase.rpc("sovende_flag").then(({ data }) => setF((data ?? []) as F[]));
  useEffect(() => { supabase.rpc("opdater_sovende").then(hent); }, []);
  if (!f.length) return null;
  return (
    <div className="panel sovendeflag" role="region" aria-label="Sovende kunder">
      <h2 style={{ marginTop: 0 }}>⚑ Kunder, der er blevet sovende</h2>
      <ul className="enkel small">{f.slice(0, 10).map((x) => (
        <li key={x.id}><Link to={`/backbone/kunder/${x.id}`}>{x.navn}</Link> <span className="muted">· intet i et halvt år</span>
          <button className="btn-link small" onClick={async () => { await supabase.rpc("sovende_set", { p_kunde: x.id }); hent(); }}>Set</button></li>
      ))}</ul>
      {f.length > 10 && <p className="small muted">… og {f.length - 10} mere.</p>}
      <Link to="/backbone/sovende" className="small">Åbn sovende kunder →</Link>
    </div>
  );
}
