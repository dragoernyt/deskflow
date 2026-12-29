import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Kandidat = { id: string; navn: string; kundenummer: number | null };
/** En betaler i en deling. kunde = null betyder kunden selv (som måske ikke er gemt endnu). */
export type Betaler = { kunde: Kandidat | null; procent: number };
/** Deling af regningen mellem mindst to kunder. Kunden selv kan være med, men behøver ikke. */
export type Deling = { betalere: Betaler[] };

const pct = (n: number) => `${String(Math.round(n * 100) / 100).replace(".", ",")} %`;
export const nyDeling = (): Deling => ({ betalere: [{ kunde: null, procent: 100 }] });

/** Fordel 100 % ligeligt (resten på den første). */
function ligeligt(n: number): number[] {
  const hver = Math.floor((100 / n) * 100) / 100;
  const l = Array(n).fill(hver);
  l[0] = Math.round((100 - hver * (n - 1)) * 100) / 100;
  return l;
}

/** Hvad er der galt med delingen (eller null) */
export function delingFejl(d: Deling | null): string | null {
  if (!d) return null;
  if (d.betalere.length < 2) return "Vælg mindst én kunde mere at dele regningen med.";
  const sum = Math.round(d.betalere.reduce((s, b) => s + (Number(b.procent) || 0), 0) * 100) / 100;
  if (sum !== 100) return `Procenterne skal give 100 % (nu ${pct(sum)}).`;
  if (d.betalere.some((b) => !(Number(b.procent) > 0))) return "Alle betalere skal have en andel over 0 %.";
  return null;
}

/** Ret en deling: betalere med procent, tilføj kunde (søg eller opret), fordel ligeligt. Styres udefra. */
export function DelEditor({ ejer, vaerdi, onChange, laast }: {
  ejer: Kandidat; vaerdi: Deling; onChange: (d: Deling) => void; laast?: boolean;
}) {
  const [soeg, setSoeg] = useState("");
  const [fund, setFund] = useState<Kandidat[]>([]);
  const [opret, setOpret] = useState<{ navn: string; adresse: string; postnr: string; by: string; email: string } | null>(null);
  const [fejl, setFejl] = useState<string | null>(null);
  const [gemmer, setGemmer] = useState(false);
  const bs = vaerdi.betalere;
  const medSelv = bs.some((b) => b.kunde === null);
  const valgteIds = new Set(bs.map((b) => b.kunde?.id).filter(Boolean));

  useEffect(() => {
    const q = soeg.trim();
    if (q.length < 2) { setFund([]); return; }
    const t = setTimeout(async () => {
      let s = supabase.from("kunder").select("id, navn, kundenummer").not("kundenummer", "is", null).neq("status", "lukket").neq("id", ejer.id).limit(8);
      s = /^\d+$/.test(q) ? s.eq("kundenummer", Number(q)) : s.ilike("navn", `%${q}%`);
      const { data } = await s;
      setFund(((data ?? []) as Kandidat[]).filter((k) => !valgteIds.has(k.id)));
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soeg, ejer.id, bs.length]);

  function saetBetalere(l: Betaler[]) { onChange({ betalere: l }); }
  function tilfoej(k: Kandidat | null) {
    // Den nye betaler får det, der mangler op til 100 %. Mangler intet, fordeles der ligeligt.
    const sum = bs.reduce((s, b) => s + (Number(b.procent) || 0), 0);
    let l: Betaler[] = [...bs, { kunde: k, procent: Math.max(0, Math.round((100 - sum) * 100) / 100) }];
    if (l[l.length - 1].procent <= 0) { const p = ligeligt(l.length); l = l.map((b, i) => ({ ...b, procent: p[i] })); }
    saetBetalere(l); setSoeg(""); setFund([]);
  }
  async function opretKunde() {
    if (!opret || !opret.navn.trim()) { setFejl("Skriv kundens navn."); return; }
    setGemmer(true); setFejl(null);
    const { data, error } = await supabase.from("kunder")
      .insert({ navn: opret.navn.trim(), adresse: opret.adresse.trim(), postnr: opret.postnr.trim(), by: opret.by.trim(), email: opret.email.trim() })
      .select("id, navn, kundenummer").single();
    setGemmer(false);
    if (error || !data) { setFejl("Kunden kunne ikke oprettes."); return; }
    setOpret(null); tilfoej(data as Kandidat);
  }
  const sum = Math.round(bs.reduce((s, b) => s + (Number(b.procent) || 0), 0) * 100) / 100;

  return (
    <div className="deleditor" data-testid="deleditor">
      <table className="table deletabel">
        <tbody>
          {bs.map((b, i) => (
            <tr key={b.kunde?.id ?? "selv"}>
              <td>{b.kunde ? <>{b.kunde.navn} <span className="muted small">{b.kunde.kundenummer}</span></> : <>{ejer.navn} <span className="muted small">(kunden selv)</span></>}</td>
              <td className="nowrap pct-celle">
                <input type="number" min={0} max={100} step="any" value={b.procent} disabled={laast} aria-label={`Andel for ${b.kunde?.navn ?? ejer.navn}`}
                  data-testid="del-procent" onChange={(e) => saetBetalere(bs.map((x, j) => (j === i ? { ...x, procent: e.target.value === "" ? 0 : Number(e.target.value) } : x)))} /> %
              </td>
              <td className="c">{!laast && <button className="btn-link small" aria-label="Fjern" title="Fjern" onClick={() => saetBetalere(bs.filter((_, j) => j !== i))}>×</button>}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td className="muted small">I alt</td><td className={sum === 100 ? "" : "error"}><strong>{pct(sum)}</strong></td><td /></tr></tfoot>
      </table>
      {!laast && (
        <div className="row wrap small" style={{ marginBottom: "0.5rem" }}>
          {bs.length >= 2 && <button className="btn-link small" onClick={() => { const p = ligeligt(bs.length); saetBetalere(bs.map((b, i) => ({ ...b, procent: p[i] }))); }}>Fordel ligeligt</button>}
          {bs.length === 2 && [50, 60, 70, 75, 80].map((v) => (
            <button key={v} className={`chip ${bs[0].procent === v ? "valgt" : ""}`} onClick={() => saetBetalere([{ ...bs[0], procent: v }, { ...bs[1], procent: 100 - v }])}>{v}/{100 - v}</button>))}
          {!medSelv && <button className="btn-link small" onClick={() => tilfoej(null)}>+ {ejer.navn} (kunden selv)</button>}
        </div>
      )}
      {!laast && (opret ? (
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
          <label>{bs.length < 2 ? "Del med hvilken kunde?" : "Tilføj en kunde mere"}
            <input type="search" value={soeg} placeholder="Søg på navn eller kundenummer" onChange={(e) => setSoeg(e.target.value)} data-testid="del-soeg" />
          </label>
          {fund.length > 0 && <ul className="enkel valgliste-fund">{fund.map((k) => (
            <li key={k.id}><button className="btn-link" onClick={() => tilfoej(k)}>{k.navn} <span className="muted small">{k.kundenummer}</span></button></li>))}</ul>}
          {soeg.trim().length >= 2 && (
            <p className="small">{fund.length === 0 && <span className="muted">Ingen kunde fundet. </span>}
              <button className="btn-link" onClick={() => setOpret({ navn: soeg.trim(), adresse: "", postnr: "", by: "", email: "" })}>+ Opret “{soeg.trim()}” som ny kunde</button></p>
          )}
        </>
      ))}
    </div>
  );
}

/** Indlæs en gemt deling (kunde eller aftale). */
export async function hentDeling(filter: { kunde_id?: string; aftale_id?: string }, ejerId: string): Promise<Deling | null> {
  const q = supabase.from("betalingsfordeling").select("betaler_kunde_id, procent, raekkefoelge, kunder!betalingsfordeling_betaler_kunde_id_fkey(id, navn, kundenummer)");
  const { data } = await (filter.kunde_id ? q.eq("kunde_id", filter.kunde_id) : q.eq("aftale_id", filter.aftale_id!)).order("raekkefoelge");
  const l = (data ?? []) as unknown as { betaler_kunde_id: string; procent: number; kunder: Kandidat }[];
  if (l.length < 2) return null;
  return { betalere: l.map((x) => ({ kunde: x.betaler_kunde_id === ejerId ? null : x.kunder, procent: Number(x.procent) })) };
}

export function delingTilLinjer(d: Deling | null, ejerId: string) {
  if (!d || d.betalere.length < 2) return [];
  return d.betalere.map((b) => ({ betaler_kunde_id: b.kunde?.id ?? ejerId, procent: Number(b.procent) }));
}

/** Vis en deling som liste */
export function VisDeling({ d, ejer, egenTil }: { d: Deling; ejer: Kandidat; egenTil?: React.ReactNode }) {
  return (
    <ul className="enkel fordeling-vis">
      {d.betalere.map((b) => (
        <li key={b.kunde?.id ?? "selv"}><strong>{pct(b.procent)}</strong> {b.kunde ? <>{b.kunde.navn} <span className="muted small">{b.kunde.kundenummer}</span></> : <>{ejer.navn}{egenTil}</>}</li>
      ))}
      {!d.betalere.some((b) => !b.kunde) && <li className="muted small">{ejer.navn} betaler ikke selv noget.</li>}
    </ul>
  );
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
    const f = delingFejl(d);
    if (f) { setFejl(f); return; }
    setGemmer(true); setFejl(null);
    const { error } = await supabase.rpc("gem_fordeling", { p_kunde_id: null, p_aftale_id: aftaleId, p_linjer: delingTilLinjer(d, ejer.id) });
    setGemmer(false);
    if (error) { setFejl(error.message); return; }
    setRedigerer(null); setBesked(d ? "Delingen er gemt." : "Delingen er fjernet."); await hent();
  }

  const egenTil = anden ? <> <span className="muted small">(faktura til {anden}, anden betaler)</span></> : null;

  return (
    <section className="panel fordeling" aria-label="Hvem betaler">
      <h2>Hvem betaler</h2>
      {redigerer ? (
        <>
          <DelEditor ejer={ejer} vaerdi={redigerer} onChange={(d) => { setFejl(null); setRedigerer(d); }} />
          {anden && <p className="muted small">{ejer.navn}s andel faktureres til {anden} (anden betaler).</p>}
          {fejl && <p className="error small">{fejl}</p>}
          <div className="row">
            <button className="btn btn-inline" disabled={gemmer || redigerer.betalere.length < 2} onClick={() => gem(redigerer)}>Gem deling</button>
            <button className="btn-link" onClick={() => { setRedigerer(null); setFejl(null); }}>Annuller</button>
          </div>
        </>
      ) : (
        <>
          {gemt ? <><p className="small muted">Regningen for denne aftale deles:</p><VisDeling d={gemt} ejer={ejer} egenTil={egenTil} /></>
            : kundens ? <><p className="small muted">Kunden deler altid regningen:</p><VisDeling d={kundens} ejer={ejer} egenTil={egenTil} /></>
            : <p>Faktura til: <strong>{anden ?? ejer.navn}</strong>{anden && <span className="muted small"> (anden betaler for {ejer.navn})</span>}</p>}
          <div className="row wrap">
            <button className="btn-link" onClick={() => { setBesked(null); setRedigerer(gemt ?? kundens ?? nyDeling()); }}>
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
