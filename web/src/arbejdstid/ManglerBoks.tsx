// Forsiden: arbejdsdage, der ikke er udfyldt (vises morgenen efter).
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { dato, mandag } from "./beregn";

export default function ManglerBoks() {
  const [dage, setDage] = useState<string[]>([]);
  useEffect(() => { supabase.rpc("manglende_arbejdsdage").then(({ data }) => setDage(((data ?? []) as unknown[]).map((d) => typeof d === "string" ? d : (d as Record<string, string>).manglende_arbejdsdage))); }, []);
  if (!dage.length) return null;
  return (
    <div className="panel flagboks arbejdstid-mangler" role="region" aria-label="Arbejdstid mangler">
      <h2 style={{ marginTop: 0 }}>⚑ Arbejdstid mangler</h2>
      <p className="small muted">Disse arbejdsdage er ikke udfyldt:</p>
      <ul className="small">
        {dage.slice(0, 10).map((d) => (
          <li key={d}><Link to={`/arbejdstid?uge=${mandag(d)}`}>{dato(d).toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long" })}</Link></li>
        ))}
      </ul>
      {dage.length > 10 && <p className="small muted">… og {dage.length - 10} dage mere.</p>}
    </div>
  );
}
