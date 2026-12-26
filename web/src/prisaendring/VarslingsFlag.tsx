// Forsiden: kunder, der ikke er varslet om en prisændring, når fristen nærmer sig (ansvarlig sælger og administrator).
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";

type F = { prisaendring_id: string; navn: string; gyldig_fra: string; frist: string; kunde_id: string; kunde: string };
const kort = (s: string) => new Date(s + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short" });
export default function VarslingsFlag() {
  const [f, setF] = useState<F[]>([]);
  useEffect(() => { supabase.rpc("varslingsflag").then(({ data }) => setF((data ?? []) as F[])); }, []);
  if (!f.length) return null;
  const idag = new Date().toISOString().slice(0, 10);
  const grupper = [...new Set(f.map((x) => x.prisaendring_id))];
  return (
    <div className="panel varslingsflag" role="region" aria-label="Prisændring: mangler varsling">
      <h2 style={{ marginTop: 0 }}>⚑ Prisændring: mangler varsling</h2>
      {grupper.map((g) => {
        const l = f.filter((x) => x.prisaendring_id === g), forSent = idag > l[0].frist;
        return (
          <div key={g}>
            <p className="small"><b>{l[0].navn}</b> · nye priser {kort(l[0].gyldig_fra)} · <span className={forSent ? "roed" : "gul"}>varsles senest {kort(l[0].frist)}</span></p>
            <ul className="enkel small">{l.slice(0, 8).map((x) => <li key={x.kunde_id}><Link to={`/backbone/kunder/${x.kunde_id}`}>{x.kunde}</Link></li>)}</ul>
            {l.length > 8 && <p className="small muted">… og {l.length - 8} mere.</p>}
          </div>
        );
      })}
      <Link to="/backbone/prisaendring" className="small">Åbn varslingsskemaet →</Link>
    </div>
  );
}
