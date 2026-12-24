// Indstillinger → Arbejdstid: hvornår "fra avis til avis" skærer (standard tirsdag kl. 14).
import { useEffect, useState } from "react";
import { supabase } from "../supabase";

const DAGE = ["", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag", "søndag"];
export default function AvisSkaering() {
  const [ugedag, setUgedag] = useState(2);
  const [klokken, setKlokken] = useState("14:00");
  const [besked, setBesked] = useState<string | null>(null);
  useEffect(() => {
    supabase.from("indstillinger").select("vaerdi").eq("noegle", "avis_skaering").maybeSingle().then(({ data }) => {
      const v = (data as { vaerdi: { ugedag: number; klokken: string } } | null)?.vaerdi;
      if (v) { setUgedag(v.ugedag); setKlokken(v.klokken); }
    });
  }, []);
  async function gem() {
    const { error } = await supabase.from("indstillinger").upsert({ noegle: "avis_skaering", vaerdi: { ugedag, klokken }, opdateret: new Date().toISOString() });
    setBesked(error ? "Kunne ikke gemmes." : "Gemt.");
  }
  return (
    <>
      <h1>Arbejdstid</h1>
      <div className="panel form">
        <p className="muted small">Arbejdstiden "fra avis til avis" regnes fra dette tidspunkt til samme tidspunkt ugen efter. En arbejdsperiode hen over tidspunktet deles.</p>
        <label>Ugedag
          <select value={ugedag} onChange={(e) => { setBesked(null); setUgedag(Number(e.target.value)); }}>
            {DAGE.slice(1).map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
          </select>
        </label>
        <label>Klokken<input type="time" value={klokken} onChange={(e) => { setBesked(null); setKlokken(e.target.value); }} /></label>
        <div className="row"><button className="btn btn-inline" onClick={gem}>Gem</button>{besked && <span className="small muted">{besked}</span>}</div>
      </div>
    </>
  );
}
