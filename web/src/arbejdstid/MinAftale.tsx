// Min profil → Arbejdstid: egne arbejdsdage og kontrakttimetal (K10b: personen udfylder selv).
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { useMe } from "../me";

const DAGE = [[1, "Man"], [2, "Tir"], [3, "Ons"], [4, "Tor"], [5, "Fre"], [6, "Lør"], [7, "Søn"]] as const;

export default function MinAftale() {
  const { profil } = useMe();
  const [dage, setDage] = useState<number[]>([1, 2, 3, 4, 5]);
  const [timer, setTimer] = useState("37");
  const [findes, setFindes] = useState(false);
  const [besked, setBesked] = useState<string | null>(null);

  useEffect(() => {
    if (!profil) return;
    supabase.from("arbejdstid_aftale").select("kontrakt_timer_uge, arbejdsdage").eq("bruger_id", profil.id).maybeSingle().then(({ data }) => {
      if (!data) return;
      setFindes(true); setDage((data as { arbejdsdage: number[] }).arbejdsdage);
      setTimer(String((data as { kontrakt_timer_uge: number }).kontrakt_timer_uge).replace(".", ","));
    });
  }, [profil]);

  async function gem() {
    const t = Number(timer.replace(",", "."));
    if (!Number.isFinite(t) || t < 0 || t > 80) { setBesked("Skriv et timetal mellem 0 og 80."); return; }
    const { error } = await supabase.from("arbejdstid_aftale").upsert({ bruger_id: profil!.id, kontrakt_timer_uge: t, arbejdsdage: [...dage].sort() });
    setBesked(error ? "Kunne ikke gemmes." : "Gemt."); if (!error) setFindes(true);
  }

  return (
    <div className="panel">
      <div className="row"><h2 style={{ margin: 0 }}>Arbejdstid</h2><div className="spacer" /><Link to="/arbejdstid" className="small">Åbn min arbejdskalender →</Link></div>
      <p className="muted small">Dine faste arbejdsdage og dit kontrakttimetal. En arbejdsdag uden registrering giver et flag dagen efter.</p>
      <div className="chips" role="group" aria-label="Arbejdsdage">
        {DAGE.map(([n, t]) => (
          <button key={n} type="button" aria-pressed={dage.includes(n)} className={"chip" + (dage.includes(n) ? " valgt" : "")}
            onClick={() => { setBesked(null); setDage((d) => d.includes(n) ? d.filter((x) => x !== n) : [...d, n]); }}>{t}</button>
        ))}
      </div>
      <div className="row" style={{ marginTop: "0.6rem", alignItems: "flex-end" }}>
        <label style={{ maxWidth: "12rem" }}>Kontrakttimer pr. uge<input inputMode="decimal" value={timer} onChange={(e) => { setBesked(null); setTimer(e.target.value); }} /></label>
        <button className="btn btn-inline" onClick={gem}>{findes ? "Gem" : "Gem og start kalenderen"}</button>
        {besked && <span className="small muted">{besked}</span>}
      </div>
    </div>
  );
}
