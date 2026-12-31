// Hastighedsmåling: kører de mest brugte opslag tre gange og viser tiden. Bruges til at finde ud af, hvad der gør Deskflow langsomt.
import { useState } from "react";
import { supabase } from "../supabase";

type Maaling = { navn: string; ms: number[]; raekker: number | null; fejl?: string };
const iso = (d: Date) => d.toISOString().slice(0, 10);

const PROEVER: { navn: string; koer: () => PromiseLike<{ data: unknown; error: unknown }> }[] = [
  { navn: "Netværk (ét lille opslag)", koer: () => supabase.from("publikationer").select("id").limit(1) },
  { navn: "Login og roller", koer: () => supabase.from("bruger_roller").select("rolle").limit(20) },
  { navn: "Kundelisten", koer: () => supabase.from("kunder").select("id, navn, kundenummer, status, saelger_id, kategori, telefon, email").limit(2000) },
  { navn: "Aftaler → Liste", koer: () => supabase.from("aftaler").select("id, ordrenummer, titel, status, fra_dato, til_dato, kunder(id, navn), indrykninger(aflyst, udgaver(udgivelsesdato))").limit(2000) },
  { navn: "Avisen (sideplan 26 uger)", koer: () => { const d = new Date(); const t = new Date(); t.setDate(t.getDate() + 182); return supabase.rpc("sideplan", { p_fra: iso(d), p_til: iso(t) }); } },
  { navn: "Byline (tekster)", koer: () => supabase.from("tekster").select("*").limit(1000) },
  { navn: "Forsiden: mine flag", koer: () => supabase.rpc("mine_tekst_flag") },
  { navn: "Forsiden: sovende kunder", koer: () => supabase.rpc("opdater_sovende") },
  { navn: "Rabatforslag (årskunder)", koer: () => supabase.rpc("aarskunder_uden_rabat") },
];

export default function Hastighed() {
  const [res, setRes] = useState<Maaling[]>([]);
  const [koerer, setKoerer] = useState(false);
  async function maal() {
    setKoerer(true); setRes([]);
    const ud: Maaling[] = [];
    for (const p of PROEVER) {
      const m: Maaling = { navn: p.navn, ms: [], raekker: null };
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now();
        const { data, error } = await p.koer();
        m.ms.push(Math.round(performance.now() - t0));
        if (error) m.fejl = (error as { message?: string }).message ?? "fejl";
        m.raekker = Array.isArray(data) ? data.length : data == null ? null : 1;
      }
      ud.push(m); setRes([...ud]);
    }
    setKoerer(false);
  }
  const midt = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];
  return (
    <>
      <h1>Hastighed</h1>
      <p className="muted">Måler, hvor lang tid de mest brugte opslag tager fra din browser. Tryk på knappen og send et skærmbillede af resultatet.</p>
      <button type="button" className="btn btn-inline" onClick={maal} disabled={koerer} data-testid="maal">{koerer ? "Måler …" : "Mål hastigheden"}</button>
      {res.length > 0 && (
        <table className="table" style={{ marginTop: "1rem" }} data-testid="maalinger">
          <thead><tr><th>Opslag</th><th>Typisk</th><th>1.</th><th>2.</th><th>3.</th><th>Rækker</th></tr></thead>
          <tbody>{res.map((m) => (
            <tr key={m.navn}><td>{m.navn}{m.fejl && <span className="maerke roed">{m.fejl}</span>}</td>
              <td><b className={midt(m.ms) > 800 ? "roed" : midt(m.ms) > 300 ? "gul" : ""}>{midt(m.ms)} ms</b></td>
              {m.ms.map((x, i) => <td key={i} className="muted">{x}</td>)}<td className="muted">{m.raekker ?? ""}</td></tr>))}</tbody>
        </table>
      )}
      <p className="muted small">Browser: {navigator.userAgent.split(") ")[0].split("(")[1] ?? ""} · Tidspunkt: {new Date().toLocaleString("da-DK")}</p>
    </>
  );
}
