// Den store advarsel: dagen før avisen udkommer (normalt tirsdag) fra kl. 7 står der en rød bjælke øverst på alle sider,
// hvis tekster i avisen har flag, der ikke er løst. Modtagerne ser deres egne flag, redaktører og administrator ser alle.
import { useEffect, useState } from "react";
import { supabase } from "../supabase";
import { tidspunkt } from "../format";
import TekstVindue from "./TekstVindue";

type Linje = { id: string; tekst_id: string; titel: string; modtager: string | null; oprettet: string };

export default function TirsdagsBjaelke() {
  const [l, setL] = useState<Linje[]>([]);
  const [aaben, setAaben] = useState<string | null>(null);
  const hent = () => supabase.rpc("ignorerede_tekst_flag").then(({ data }) => setL((data ?? []) as Linje[]));
  useEffect(() => { hent(); const t = window.setInterval(hent, 5 * 60 * 1000); return () => window.clearInterval(t); }, []);
  if (!l.length && !aaben) return null;
  return (
    <>
      {l.length > 0 && (
        <div className="tirsdagsbjaelke" role="alert" data-testid="tirsdagsbjaelke">
          <div className="tirsdag-titel">⚠ Avisen udkommer i morgen, og {l.length === 1 ? "1 flag er" : `${l.length} flag er`} ikke løst</div>
          <ul>{l.map((x) => (
            <li key={x.id}><button type="button" className="btn-link" onClick={() => setAaben(x.tekst_id)}>{x.titel || "Uden titel"}</button> · til {x.modtager ?? "–"} · siden {tidspunkt(x.oprettet)}</li>
          ))}</ul>
        </div>
      )}
      {aaben && <TekstVindue id={aaben} onLuk={() => { setAaben(null); hent(); }} onAendret={hent} />}
    </>
  );
}
