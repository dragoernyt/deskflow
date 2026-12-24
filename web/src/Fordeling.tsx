import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Kandidat = { id: string; navn: string; kundenummer: number | null };
/** Deling mellem kunden selv og én anden kunde. egen = kundens egen andel i procent. */
export type Deling = { anden: Kandidat | null; egen: number };

const pct = (n: number) => `${String(Math.round(n * 100) / 100).replace(".", ",")} %`;

/** Find (eller opret) den anden kunde og fordel med en skyder. Styres udefra. */
export function DelSkyder({ ejer, vaerdi, onChange, laast }: {
  ejer: Kandidat; vaerdi: Deling; onChange: (d: Deling) => void; laast?: boolean;
}) {
  const [soeg, setSoeg] = useState("");
  const [fund, setFund] = useState<Kandidat[]>([]);
  const [opret, setOpret] = useState<{ navn: string; adresse: string; postnr: string; by: string; email: string } | null>(null);
  const [fejl, setFejl] = useState<string | null>(null);
  const [gemmer, setGemmer] = useState(false);

  useEffect(() => {
    const q = soeg.trim();
    if (q.length < 2) { setFund([]); return; }
    const t = setTimeout(async () => {
      let s = supabase.from("kunder").select("id, navn, kundenummer").not("kundenummer", "is", null).neq("status", "lukket").neq("id", ejer.id).limit(8);
      s = /^\d+$/.test(q) ? s.eq("kundenummer", Number(q)) : s.ilike("navn", `%${q}%`);
      const { data } = await s;
      setFund((data ?? []) as Kandidat[]);
    }, 250);
    return () => clearTimeout(t);
  }, [soeg, ejer.id]);

  async function opretKunde() {
    if (!opret || !opret.navn.trim()) { setFejl("Skriv kundens navn."); return; }
    setGemmer(true); setFejl(null);
    const { data, error } = await supabase.from("kunder")
      .insert({ navn: opret.navn.trim(), adresse: opret.adresse.trim(), postnr: opret.postnr.trim(), by: opret.by.trim(), email: opret.email.trim() })
      .select("id, navn, kundenummer").single();
    setGemmer(false);
    if (error || !data) { setFejl("Kunden kunne ikke oprettes."); return; }
    setOpret(null); setSoeg("");
    onChange({ ...vaerdi, anden: data as Kandidat });
  }

  if (!vaerdi.anden) {
    return (
      <div className="delskyder">
        {opret ? (
          <div className="form-gitter opret-boks">
            <p className="bred small"><strong>Ny kunde</strong> – får kundenummer med det samme</p>
            <label className="bred">Navn<input value={opret.navn} onChange={(e) => setOpret({ ...opret, navn: e.target.value })} autoFocus /></label>
            <label className="bred">Adresse<input value={opret.adresse} onChange={(e) => setOpret({ ...opret, adresse: e.target.value })} /></label>
            <label>Postnr.<input value={opret.postnr} inputMode="numeric" onChange={(e) => setOpret({ ...opret, postnr: e.target.value })} /></label>
            <label>By<input value={opret.by} onChange={(e) => setOpret({ ...opret, by: e.target.value })} /></label>
            <label className="bred">E-mail<input type="email" value={opret.email} onChange={(e) => setOpret({ ...opret, email: e.target.value })} /></label>
            {fejl && <p className="error small bred">{fejl}</p>}
            <div className="row bred">
              <button className="btn btn-inline" disabled={gemmer} onClick={opretKunde}>Opret kunde</button>
              <button className="btn-link" onClick={() => { setOpret(null); setFejl(null); }}>Annuller</button>
            </div>
          </div>
        ) : (
          <>
            <label>Del med hvilken kunde?
              <input type="search" value={soeg} disabled={laast} placeholder="Søg på navn eller kundenummer" onChange={(e) => setSoeg(e.target.value)} />
            </label>
            {fund.length > 0 && <ul className="enkel valgliste-fund">{fund.map((k) => (
              <li key={k.id}><button className="btn-link" onClick={() => { onChange({ ...vaerdi, anden: k }); setSoeg(""); }}>{k.navn} <span className="muted small">{k.kundenummer}</span></button></li>))}</ul>}
            {soeg.trim().length >= 2 && (
              <p className="small">{fund.length === 0 && <span className="muted">Ingen kunde fundet. </span>}
                <button className="btn-link" onClick={() => setOpret({ navn: soeg.trim(), adresse: "", postnr: "", by: "", email: "" })}>+ Opret “{soeg.trim()}” som ny kunde</button></p>
            )}
          </>
        )}
      </div>
    );
  }

  const a = vaerdi.anden;
  return (
    <div className="delskyder skyder-boks">
      <div className="row skyder-navne">
        <span><strong>{pct(vaerdi.egen)}</strong> {ejer.navn}</span><div className="spacer" />
        <span>{a.navn} <strong>{pct(100 - vaerdi.egen)}</strong></span>
      </div>
      <input type="range" min={1} max={99} step={1} value={vaerdi.egen} disabled={laast} aria-label={`Andel for ${ejer.navn}`}
        onChange={(e) => onChange({ ...vaerdi, egen: Number(e.target.value) })} />
      {!laast && (
        <div className="row wrap small">
          {[50, 60, 70, 75, 80].map((v) => <button key={v} className={`chip ${vaerdi.egen === v ? "valgt" : ""}`} onClick={() => onChange({ ...vaerdi, egen: v })}>{v}/{100 - v}</button>)}
          <div className="spacer" />
          <button className="btn-link small" onClick={() => onChange({ ...vaerdi, anden: null })}>Skift kunde</button>
        </div>
      )}
    </div>
  );
}

/** Indlæs en gemt deling (kunde eller aftale) som Deling. */
export async function hentDeling(filter: { kunde_id?: string; aftale_id?: string }, ejerId: string): Promise<Deling | null> {
  const q = supabase.from("betalingsfordeling").select("betaler_kunde_id, procent, kunder!betalingsfordeling_betaler_kunde_id_fkey(id, navn, kundenummer)");
  const { data } = await (filter.kunde_id ? q.eq("kunde_id", filter.kunde_id) : q.eq("aftale_id", filter.aftale_id!));
  const l = (data ?? []) as unknown as { betaler_kunde_id: string; procent: number; kunder: Kandidat }[];
  if (l.length !== 2) return null;
  const egen = l.find((x) => x.betaler_kunde_id === ejerId), anden = l.find((x) => x.betaler_kunde_id !== ejerId);
  if (!egen || !anden) return null;
  return { egen: Number(egen.procent), anden: anden.kunder };
}

export function delingTilLinjer(d: Deling | null, ejerId: string) {
  if (!d || !d.anden) return [];
  return [{ betaler_kunde_id: ejerId, procent: d.egen }, { betaler_kunde_id: d.anden.id, procent: 100 - d.egen }];
}

/** På aftalen: hvem fakturaen går til, og mulighed for at dele regningen for netop denne aftale. */
export default function AftaleBetaling({ aftaleId, ejer }: { aftaleId: string; ejer: Kandidat }) {
  const [anden, setAnden] = useState<string | null>(null);
  const [kundens, setKundens] = useState<Deling | null>(null);
  const [gemt, setGemt] = useState<Deling | null>(null);
  const [redigerer, setRedigerer] = useState<Deling | null>(null);
  const [fejl, setFejl] = useState<string | null>(null);
  const [besked, setBesked] = useState<string | null>(null);
  const [gemmer, setGemmer] = useState(false);

  const hent = useCallback(async () => {
    const { data: k } = await supabase.from("kunder").select("anden_betaler_id, betalere:anden_betaler_id(navn)").eq("id", ejer.id).maybeSingle();
    setAnden(((k as { betalere: { navn: string } | null } | null)?.betalere?.navn) ?? null);
    setKundens(await hentDeling({ kunde_id: ejer.id }, ejer.id));
    setGemt(await hentDeling({ aftale_id: aftaleId }, ejer.id));
  }, [aftaleId, ejer.id]);
  useEffect(() => { hent(); }, [hent]);

  async function gem(d: Deling | null) {
    setGemmer(true); setFejl(null);
    const { error } = await supabase.rpc("gem_fordeling", { p_kunde_id: null, p_aftale_id: aftaleId, p_linjer: delingTilLinjer(d, ejer.id) });
    setGemmer(false);
    if (error) { setFejl(error.message); return; }
    setRedigerer(null); setBesked(d ? "Delingen er gemt." : "Delingen er fjernet."); await hent();
  }

  const egenTil = anden ? <> <span className="muted small">(faktura til {anden}, anden betaler)</span></> : null;
  const visDeling = (d: Deling) => (
    <ul className="enkel fordeling-vis">
      <li><strong>{pct(d.egen)}</strong> {ejer.navn}{egenTil}</li>
      <li><strong>{pct(100 - d.egen)}</strong> {d.anden!.navn} <span className="muted small">{d.anden!.kundenummer}</span></li>
    </ul>
  );

  return (
    <section className="panel fordeling" aria-label="Hvem betaler">
      <h2>Hvem betaler</h2>
      {redigerer ? (
        <>
          <DelSkyder ejer={ejer} vaerdi={redigerer} onChange={setRedigerer} />
          {anden && <p className="muted small">{ejer.navn}s andel faktureres til {anden} (anden betaler).</p>}
          {fejl && <p className="error small">{fejl}</p>}
          <div className="row">
            <button className="btn btn-inline" disabled={!redigerer.anden || gemmer} onClick={() => gem(redigerer)}>Gem deling</button>
            <button className="btn-link" onClick={() => { setRedigerer(null); setFejl(null); }}>Annuller</button>
          </div>
        </>
      ) : (
        <>
          {gemt ? <><p className="small muted">Regningen for denne aftale deles:</p>{visDeling(gemt)}</>
            : kundens ? <><p className="small muted">Kunden deler altid regningen:</p>{visDeling(kundens)}</>
            : <p>Faktura til: <strong>{anden ?? ejer.navn}</strong>{anden && <span className="muted small"> (anden betaler for {ejer.navn})</span>}</p>}
          <div className="row wrap">
            <button className="btn-link" onClick={() => { setBesked(null); setRedigerer(gemt ?? { anden: null, egen: 50 }); }}>
              {gemt ? "Ret delingen" : "Del regningen for denne aftale"}</button>
            {gemt && <button className="btn-link small danger" disabled={gemmer} onClick={() => {
              if (window.confirm(kundens ? "Fjerne delingen for denne aftale? Så gælder kundens faste deling." : "Fjerne delingen? Så går hele fakturaen til " + (anden ?? ejer.navn) + ".")) gem(null);
            }}>Fjern deling</button>}
          </div>
          {besked && <p className="ok small">{besked}</p>}
        </>
      )}
    </section>
  );
}
