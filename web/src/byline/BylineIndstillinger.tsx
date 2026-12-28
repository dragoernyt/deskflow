// Indstillinger → Byline: avishovedet på side 1 (spalte-cm) og links til Plan og CMS.
import { useEffect, useState } from "react";
import { supabase } from "../supabase";
import { hentIndstillinger } from "./plads";
import type { BylineIndstillinger as Ind } from "./typer";

export default function BylineIndstillinger() {
  const [v, setV] = useState<Ind | null>(null);
  const [besked, setBesked] = useState<string | null>(null);
  useEffect(() => { hentIndstillinger().then(setV); }, []);
  if (!v) return <p className="muted">Indlæser …</p>;
  async function gem() {
    const { error } = await supabase.from("indstillinger").upsert({ noegle: "byline", vaerdi: v, opdateret: new Date().toISOString() });
    setBesked(error ? "Kunne ikke gemmes." : "Gemt.");
  }
  const ret = (d: Partial<Ind>) => { setBesked(null); setV({ ...v, ...d }); };
  return (
    <>
      <h1>Byline</h1>
      <div className="panel form">
        <label>Avishovedet på side 1 (spalte-cm)
          <input type="number" min={0} step={0.1} value={v.avishoved_cm} onChange={(e) => ret({ avishoved_cm: Number(e.target.value) })} />
        </label>
        <p className="muted small">Trækkes fra pladsen til tekst på side 1. I ugearket var side 1 på 374,4 cm, altså 38,4 cm mindre end de andre sider.</p>
        <label>Link til Plan<input value={v.plan_url} onChange={(e) => ret({ plan_url: e.target.value })} /></label>
        <label>Link til CMS'et<input value={v.cms_url} onChange={(e) => ret({ cms_url: e.target.value })} /></label>
        <div className="row"><button className="btn btn-inline" onClick={gem}>Gem</button>{besked && <span className="small muted">{besked}</span>}</div>
      </div>
    </>
  );
}
