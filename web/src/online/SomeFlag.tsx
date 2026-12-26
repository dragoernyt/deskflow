// Flag til moderatorerne: gul 7 dage før til-datoen, rød på til-datoen og når en pakke er brugt. Ligger, til en moderator kvitterer.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";

type F = { produkt_id: string; type: "gul" | "roed" | "opbrugt"; til: string; kunde: string; kanal: string; tekst: string };
export default function SomeFlag({ opdater = 0, link = false }: { opdater?: number; link?: boolean }) {
  const [flag, setFlag] = useState<F[]>([]);
  const hent = useCallback(async () => { const { data } = await supabase.rpc("some_flag"); setFlag((data ?? []) as F[]); }, []);
  useEffect(() => { hent(); }, [hent, opdater]);
  if (!flag.length) return null;
  async function kvitter(f: F) {
    await supabase.rpc("kvitter_some_flag", { p_id: f.produkt_id, p_type: f.type });
    hent();
  }
  return (
    <div className="panel someflag" role="region" aria-label="SoMe-flag">
      <h2 style={{ marginTop: 0 }}>⚑ SoMe-annoncer {link && <Link to="/backbone/some-annoncer" className="small">Åbn SoMe-annoncer →</Link>}</h2>
      <ul className="enkel">
        {flag.map((f) => (
          <li key={f.produkt_id + f.type} className={`someflag-${f.type}`}>
            <span className={f.type === "gul" ? "gul" : "roed"}>{f.type === "gul" ? "●" : "⚑"}</span> <b>{f.kunde}</b> · {f.kanal}: {f.tekst}
            <button className="btn-link small" onClick={() => kvitter(f)}>Kvittér</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
