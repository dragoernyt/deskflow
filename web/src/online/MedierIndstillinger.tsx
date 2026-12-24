// Indstillinger → Medier og onlineplaceringer: hjemmesider og SoMe-kanaler, og placeringer med mål i pixel.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabase";
import type { Medie, OnlinePlacering } from "./OnlineLinjer";

type Pub = { id: string; navn: string };
export default function MedierIndstillinger() {
  const [pubs, setPubs] = useState<Pub[]>([]);
  const [medier, setMedier] = useState<Medie[]>([]);
  const [pl, setPl] = useState<OnlinePlacering[]>([]);
  const [nyMedie, setNyMedie] = useState({ publikation_id: "", type: "some", navn: "", platform: "" });
  const [fejl, setFejl] = useState<string | null>(null);
  const hent = useCallback(async () => {
    const [p, m, o] = await Promise.all([
      supabase.from("publikationer").select("id, navn").order("navn"),
      supabase.from("medier").select("*").order("raekkefoelge"),
      supabase.from("online_placeringer").select("*").order("raekkefoelge"),
    ]);
    setPubs((p.data ?? []) as Pub[]); setMedier((m.data ?? []) as Medie[]); setPl((o.data ?? []) as OnlinePlacering[]);
  }, []);
  useEffect(() => { hent(); }, [hent]);
  const svar = async (q: PromiseLike<{ error: unknown }>) => { const { error } = await q; setFejl(error ? "Kunne ikke gemmes." : null); hent(); };

  return (
    <>
      <h1>Medier og onlineplaceringer</h1>
      {fejl && <div className="fejl-boks">{fejl}</div>}
      <div className="panel">
        <h2>Medier</h2>
        <p className="muted small">Hjemmesider og SoMe-kanaler, som man kan vælge på en aftale.</p>
        <table className="table kort">
          <thead><tr><th>Navn</th><th>Type</th><th>Avis</th><th>Aktiv</th></tr></thead>
          <tbody>{medier.map((m) => (
            <tr key={m.id}><td data-label="Navn"><input aria-label="Navn" defaultValue={m.navn} onBlur={(e) => e.target.value.trim() && e.target.value !== m.navn && svar(supabase.from("medier").update({ navn: e.target.value.trim() }).eq("id", m.id))} /></td>
              <td data-label="Type">{m.type === "online" ? "Hjemmeside" : `SoMe${m.platform ? ` (${m.platform})` : ""}`}</td>
              <td data-label="Avis">{pubs.find((p) => p.id === m.publikation_id)?.navn}</td>
              <td data-label="Aktiv"><input type="checkbox" checked={m.aktiv} aria-label="Aktiv" onChange={(e) => svar(supabase.from("medier").update({ aktiv: e.target.checked }).eq("id", m.id))} /></td></tr>
          ))}</tbody>
        </table>
        <div className="row wrap" style={{ marginTop: "0.6rem", alignItems: "flex-end" }}>
          <label>Type<select value={nyMedie.type} onChange={(e) => setNyMedie({ ...nyMedie, type: e.target.value })}><option value="some">SoMe-kanal</option><option value="online">Hjemmeside</option></select></label>
          <label>Avis<select value={nyMedie.publikation_id} onChange={(e) => setNyMedie({ ...nyMedie, publikation_id: e.target.value })}>
            <option value="">Vælg</option>{pubs.map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}</select></label>
          {nyMedie.type === "some" && <label>Platform<input placeholder="fx Instagram" value={nyMedie.platform} onChange={(e) => setNyMedie({ ...nyMedie, platform: e.target.value })} /></label>}
          <label>Navn<input placeholder={nyMedie.type === "some" ? "fx Instagram · Dragør Nyt" : "fx nyhedsbrev"} value={nyMedie.navn} onChange={(e) => setNyMedie({ ...nyMedie, navn: e.target.value })} /></label>
          <button className="btn btn-inline" disabled={!nyMedie.navn.trim() || !nyMedie.publikation_id}
            onClick={async () => { await svar(supabase.from("medier").insert({ ...nyMedie, navn: nyMedie.navn.trim(), raekkefoelge: medier.length + 1 })); setNyMedie({ ...nyMedie, navn: "", platform: "" }); }}>Tilføj medie</button>
        </div>
      </div>
      {medier.filter((m) => m.type === "online").map((m) => (
        <div key={m.id} className="panel">
          <h2>Placeringer på {m.navn}</h2>
          <table className="table kort">
            <thead><tr><th>Navn</th><th>Bredde (px)</th><th>Højde (px)</th><th>Aktiv</th></tr></thead>
            <tbody>{pl.filter((p) => p.medie_id === m.id).map((p) => (
              <tr key={p.id}>
                <td data-label="Navn"><input aria-label="Navn" defaultValue={p.navn} onBlur={(e) => e.target.value.trim() && e.target.value !== p.navn && svar(supabase.from("online_placeringer").update({ navn: e.target.value.trim() }).eq("id", p.id))} /></td>
                <td data-label="Bredde"><input aria-label="Bredde" inputMode="numeric" defaultValue={p.bredde_px ?? ""} onBlur={(e) => svar(supabase.from("online_placeringer").update({ bredde_px: Number(e.target.value) || null }).eq("id", p.id))} /></td>
                <td data-label="Højde"><input aria-label="Højde" inputMode="numeric" defaultValue={p.hoejde_px ?? ""} onBlur={(e) => svar(supabase.from("online_placeringer").update({ hoejde_px: Number(e.target.value) || null }).eq("id", p.id))} /></td>
                <td data-label="Aktiv"><input type="checkbox" aria-label="Aktiv" checked={p.aktiv} onChange={(e) => svar(supabase.from("online_placeringer").update({ aktiv: e.target.checked }).eq("id", p.id))} /></td>
              </tr>
            ))}
            {!pl.some((p) => p.medie_id === m.id) && <tr><td colSpan={4} className="muted">Ingen placeringer endnu.</td></tr>}</tbody>
          </table>
          <button className="btn-link" style={{ marginTop: "0.5rem" }} onClick={() => svar(supabase.from("online_placeringer").insert({ medie_id: m.id, navn: "Ny placering", raekkefoelge: pl.length + 1 }))}>+ Tilføj placering</button>
        </div>
      ))}
    </>
  );
}
