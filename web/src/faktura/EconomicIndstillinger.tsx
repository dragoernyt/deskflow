// Indstillinger → e-conomic: varenumre, layout, betalingsbetingelse, kundegrupper, nye kunder, fakturadato og gebyr.
import { useEffect, useState } from "react";
import { supabase } from "../supabase";
import { api } from "../api";

type Ind = { produkter: { annonce: string; online: string; some: string; gebyr: string }; layout: number; betalingsbetingelse: number; momszone: number;
  kundegruppe_erhverv: number; kundegruppe_privat: number; opret_kunder: boolean; fakturadato: "sidste_dag" | "i_dag";
  gebyr: { aktiv: boolean; navn: string; beloeb: number } };
type Test = { aftale: string; demo: boolean; layouts: { nr: number; navn: string }[]; betalingsbetingelser: { nr: number; navn: string }[];
  produkter: { nr: string; navn: string }[]; kundegrupper: { nr: number; navn: string }[] };

export default function EconomicIndstillinger() {
  const [ind, setInd] = useState<Ind | null>(null);
  const [besked, setBesked] = useState<{ tekst: string; fejl?: boolean } | null>(null);
  const [test, setTest] = useState<Test | null>(null);
  useEffect(() => { supabase.from("indstillinger").select("vaerdi").eq("noegle", "economic").maybeSingle().then(({ data }) => setInd((data as { vaerdi: Ind } | null)?.vaerdi ?? null)); }, []);
  if (!ind) return <p className="muted">Indlæser …</p>;
  const s = (ae: Partial<Ind>) => { setBesked(null); setInd({ ...ind, ...ae }); };
  const tal = (v: string) => Number(v.replace(/\D/g, "")) || 0;
  async function gem() {
    const { error } = await supabase.from("indstillinger").upsert({ noegle: "economic", vaerdi: ind, opdateret: new Date().toISOString() });
    setBesked(error ? { tekst: "Kunne ikke gemmes.", fejl: true } : { tekst: "Gemt." });
  }
  async function testForbindelse() {
    setBesked(null); setTest(null);
    try { setTest(await api<Test>("/api/economic/test", { body: {} })); }
    catch (e) { setBesked({ tekst: (e as Error).message, fejl: true }); }
  }
  return (
    <>
      <h1>e-conomic</h1>
      <div className="panel">
        <div className="row"><h2 style={{ margin: 0 }}>Forbindelse</h2><div className="spacer" /><button className="btn btn-inline" onClick={testForbindelse}>Test forbindelsen</button></div>
        <p className="muted small">Nøglerne til e-conomic ligger kun på serveren. Deskflow opretter kun kladder; de kontrolleres og bogføres i e-conomic.</p>
        {test && (
          <div className="ok-boks">Forbundet til <b>{test.aftale}</b>{test.demo && " (e-conomics demo-aftale: kun læsning, der kan ikke sendes kladder)"}.
            <div className="small">Layouts: {test.layouts.map((x) => `${x.nr} ${x.navn}`).join(", ") || "–"} · Betalingsbetingelser: {test.betalingsbetingelser.map((x) => `${x.nr} ${x.navn}`).join(", ") || "–"}</div>
            <div className="small">Varer: {test.produkter.slice(0, 12).map((x) => `${x.nr} ${x.navn}`).join(", ") || "–"} · Kundegrupper: {test.kundegrupper.map((x) => `${x.nr} ${x.navn}`).join(", ") || "–"}</div>
          </div>
        )}
      </div>
      <div className="panel form-gitter">
        <h2>Varer (varenumre i e-conomic)</h2>
        {(["annonce", "online", "some", "gebyr"] as const).map((p) => (
          <label key={p}>{{ annonce: "Annonce (print)", online: "Online", some: "SoMe", gebyr: "Gebyr" }[p]}
            <input value={ind.produkter[p]} onChange={(e) => s({ produkter: { ...ind.produkter, [p]: e.target.value.trim() } })} /></label>
        ))}
      </div>
      <div className="panel form-gitter">
        <h2>Fakturaen</h2>
        <label>Layout (nr.)<input inputMode="numeric" value={ind.layout} onChange={(e) => s({ layout: tal(e.target.value) })} /></label>
        <label>Betalingsbetingelse (nr.)<input inputMode="numeric" value={ind.betalingsbetingelse} onChange={(e) => s({ betalingsbetingelse: tal(e.target.value) })} /></label>
        <label>Momszone (nr., 1 = Danmark)<input inputMode="numeric" value={ind.momszone} onChange={(e) => s({ momszone: tal(e.target.value) })} /></label>
        <label>Standard fakturadato<select value={ind.fakturadato} onChange={(e) => s({ fakturadato: e.target.value as Ind["fakturadato"] })}>
          <option value="sidste_dag">Sidste dag i perioden</option><option value="i_dag">Den dag kladderne laves</option></select></label>
      </div>
      <div className="panel form-gitter">
        <h2>Nye kunder</h2>
        <label className="bred inline"><input type="checkbox" checked={ind.opret_kunder} onChange={(e) => s({ opret_kunder: e.target.checked })} /> Opret kunder automatisk i e-conomic med samme kundenummer, når en kladde sendes</label>
        {!ind.opret_kunder && <p className="bred muted small">Slået fra: findes kunden ikke i e-conomic, får kladden status Fejl, og du opretter kunden selv i e-conomic.</p>}
        <label>Kundegruppe for erhverv (nr.)<input inputMode="numeric" value={ind.kundegruppe_erhverv} onChange={(e) => s({ kundegruppe_erhverv: tal(e.target.value) })} /></label>
        <label>Kundegruppe for privat og dødsannoncer (nr.)<input inputMode="numeric" value={ind.kundegruppe_privat} onChange={(e) => s({ kundegruppe_privat: tal(e.target.value) })} /></label>
      </div>
      <div className="panel form-gitter">
        <h2>Gebyr</h2>
        <label className="bred inline"><input type="checkbox" checked={ind.gebyr.aktiv} onChange={(e) => s({ gebyr: { ...ind.gebyr, aktiv: e.target.checked } })} /> Læg et gebyr på hver faktura (slået fra som standard)</label>
        <label>Navn<input value={ind.gebyr.navn} disabled={!ind.gebyr.aktiv} onChange={(e) => s({ gebyr: { ...ind.gebyr, navn: e.target.value } })} /></label>
        <label>Beløb (kr. ekskl. moms)<input inputMode="decimal" value={String(ind.gebyr.beloeb).replace(".", ",")} disabled={!ind.gebyr.aktiv}
          onChange={(e) => s({ gebyr: { ...ind.gebyr, beloeb: Number(e.target.value.replace(",", ".")) || 0 } })} /></label>
      </div>
      <div className="row"><button className="btn btn-inline" onClick={gem}>Gem</button>{besked && <span className={besked.fejl ? "roed small" : "small muted"}>{besked.tekst}</span>}</div>
    </>
  );
}
