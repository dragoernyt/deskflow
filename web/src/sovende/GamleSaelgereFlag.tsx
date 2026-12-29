// Flag på forsiden: kunder med en sælger fra det gamle annoncesystem, som har fået en ny aftale i Deskflow.
// Kunden skal have en ny sælger og ansvarlig.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { tidspunkt } from "../format";

type Linje = { kunde_id: string; kunde: string; saelger: string; aftale: string; oprettet: string };

export default function GamleSaelgereFlag() {
  const [l, setL] = useState<Linje[]>([]);
  useEffect(() => { supabase.rpc("gamle_saelger_aktivitet").then(({ data }) => setL((data ?? []) as Linje[])); }, []);
  if (!l.length) return null;
  return (
    <div className="fejl-boks" role="alert" data-testid="gamle-saelgere-flag">
      <b>Skift sælger:</b> {l.length === 1 ? "1 kunde" : `${l.length} kunder`} med en sælger fra det gamle annoncesystem har fået en ny aftale.
      <ul style={{ margin: "0.3rem 0 0", paddingLeft: "1.2rem" }}>
        {l.map((x) => <li key={x.kunde_id}><Link to={`/backbone/kunder/${x.kunde_id}`}>{x.kunde}</Link> · {x.saelger} · "{x.aftale}" {tidspunkt(x.oprettet)}</li>)}
      </ul>
    </div>
  );
}
