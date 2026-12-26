// Indstillinger → Priser for online og SoMe: faste priser (prislisten). Tom til at begynde med; så er aftalt pris det normale.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabase";
import { PERIODETYPER, type Medie, type OnlinePlacering } from "./OnlineLinjer";

type OP = { id: string; placering_id: string; periodetype: string; pris: number; gyldig_fra: string };
type SP = { id: string; medie_id: string; antal_opslag: number | null; pris: number; gyldig_fra: string };
const idag = () => new Date().toISOString().slice(0, 10);

export default function OnlinePriser() {
  const [medier, setMedier] = useState<Medie[]>([]);
  const [pl, setPl] = useState<OnlinePlacering[]>([]);
  const [op, setOp] = useState<OP[]>([]);
  const [sp, setSp] = useState<SP[]>([]);
  const [fejl, setFejl] = useState<string | null>(null);
  const hent = useCallback(async () => {
    const [m, p, o, s] = await Promise.all([supabase.from("medier").select("*").order("raekkefoelge"), supabase.from("online_placeringer").select("*").order("raekkefoelge"),
      supabase.from("online_priser").select("*").order("gyldig_fra"), supabase.from("some_priser").select("*").order("gyldig_fra")]);
    setMedier((m.data ?? []) as Medie[]); setPl((p.data ?? []) as OnlinePlacering[]); setOp((o.data ?? []) as OP[]); setSp((s.data ?? []) as SP[]);
  }, []);
  useEffect(() => { hent(); }, [hent]);
  const svar = async (q: PromiseLike<{ error: unknown }>) => { const { error } = await q; setFejl(error ? "Kunne ikke gemmes (findes prisen allerede for den dato?)." : null); hent(); };
  const tal = (v: string) => Number(v.replace(/\./g, "").replace(",", ".")) || 0;
  return (
    <>
      <h1>Priser for online og SoMe</h1>
      <p className="muted small">Faste priser er valgfrie. Uden en pris her skrives prisen på aftalen (aftalt pris). Med en pris her kan den hentes med ét tryk på aftalen. En ny pris gælder fra sin dato.</p>
      {fejl && <div className="fejl-boks">{fejl}</div>}
      {pl.map((p) => (
        <div key={p.id} className="panel">
          <h2>{medier.find((m) => m.id === p.medie_id)?.navn} · {p.navn}{p.bredde_px ? ` (${p.bredde_px} × ${p.hoejde_px} px)` : ""}</h2>
          <table className="table kort"><thead><tr><th>Pr.</th><th className="h">Pris (kr.)</th><th>Gælder fra</th><th /></tr></thead>
            <tbody>{op.filter((x) => x.placering_id === p.id).map((x) => (
              <tr key={x.id}><td data-label="Pr.">{PERIODETYPER.find((t) => t.v === x.periodetype)?.t}</td><td data-label="Pris" className="h">{Number(x.pris).toLocaleString("da-DK")}</td>
                <td data-label="Fra">{x.gyldig_fra}</td><td><button className="btn-link small danger" onClick={() => svar(supabase.from("online_priser").delete().eq("id", x.id))}>Slet</button></td></tr>
            ))}{!op.some((x) => x.placering_id === p.id) && <tr><td colSpan={4} className="muted">Ingen faste priser.</td></tr>}</tbody></table>
          <NyRaekke valg={PERIODETYPER.map((t) => [t.v, `pr. ${t.t}`])} onGem={(v, pris, fra) => svar(supabase.from("online_priser").insert({ placering_id: p.id, periodetype: v, pris: tal(pris), gyldig_fra: fra }))} />
        </div>
      ))}
      {!pl.length && <p className="muted">Der er ingen onlineplaceringer endnu. Opret dem under Indstillinger → Medier og onlineplaceringer.</p>}
      {medier.filter((m) => m.type === "some").map((m) => (
        <div key={m.id} className="panel">
          <h2>{m.navn}</h2>
          <table className="table kort"><thead><tr><th>Hvad</th><th className="h">Pris (kr.)</th><th>Gælder fra</th><th /></tr></thead>
            <tbody>{sp.filter((x) => x.medie_id === m.id).map((x) => (
              <tr key={x.id}><td data-label="Hvad">{x.antal_opslag ? `Pakke med ${x.antal_opslag} opslag` : "Pr. opslag"}</td><td data-label="Pris" className="h">{Number(x.pris).toLocaleString("da-DK")}</td>
                <td data-label="Fra">{x.gyldig_fra}</td><td><button className="btn-link small danger" onClick={() => svar(supabase.from("some_priser").delete().eq("id", x.id))}>Slet</button></td></tr>
            ))}{!sp.some((x) => x.medie_id === m.id) && <tr><td colSpan={4} className="muted">Ingen faste priser.</td></tr>}</tbody></table>
          <NyRaekke valg={[["", "pr. opslag"], ...[5, 10, 20].map((n) => [String(n), `pakke med ${n} opslag`] as [string, string])]}
            onGem={(v, pris, fra) => svar(supabase.from("some_priser").insert({ medie_id: m.id, antal_opslag: v ? Number(v) : null, pris: tal(pris), gyldig_fra: fra }))} />
        </div>
      ))}
    </>
  );
}

function NyRaekke({ valg, onGem }: { valg: [string, string][]; onGem: (v: string, pris: string, fra: string) => void }) {
  const [v, setV] = useState(valg[0][0]); const [pris, setPris] = useState(""); const [fra, setFra] = useState(idag());
  return (
    <div className="row wrap" style={{ marginTop: "0.5rem", alignItems: "flex-end" }}>
      <select aria-label="Hvad" value={v} onChange={(e) => setV(e.target.value)} style={{ width: "auto" }}>{valg.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
      <input aria-label="Pris" inputMode="decimal" placeholder="Pris" value={pris} onChange={(e) => setPris(e.target.value)} style={{ width: "7rem" }} />
      <input aria-label="Gælder fra" type="date" value={fra} onChange={(e) => setFra(e.target.value)} style={{ width: "10rem" }} />
      <button className="btn-link" disabled={!pris.trim()} onClick={() => { onGem(v, pris, fra); setPris(""); }}>+ Tilføj pris</button>
    </div>
  );
}
