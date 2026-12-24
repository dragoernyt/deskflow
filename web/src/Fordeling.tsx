import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

type Linje = { betaler_kunde_id: string; procent: number; navn: string; kundenummer: number | null };
type Kandidat = { id: string; navn: string; kundenummer: number | null };

const pct = (n: number) => `${String(Math.round(n * 100) / 100).replace(".", ",")} %`;

/**
 * Fordeling af regningen mellem flere betalere.
 * På kunden (kundeId) gælder den alle aftaler. På aftalen (aftaleId) går den forud for kundens.
 * To betalere: én skyder. Tre eller flere: procentfelter, der skal give 100 %.
 */
export default function Fordeling({ kundeId, aftaleId, ejer }: {
  kundeId?: string; aftaleId?: string; ejer: Kandidat;
}) {
  const [gemt, setGemt] = useState<Linje[]>([]);
  const [kundens, setKundens] = useState<Linje[]>([]);
  const [linjer, setLinjer] = useState<Linje[] | null>(null); // null = ikke i redigering
  const [soeg, setSoeg] = useState("");
  const [fund, setFund] = useState<Kandidat[]>([]);
  const [fejl, setFejl] = useState<string | null>(null);
  const [besked, setBesked] = useState<string | null>(null);
  const [gemmer, setGemmer] = useState(false);

  const hentLinjer = async (filter: { kunde_id?: string; aftale_id?: string }) => {
    const q = supabase.from("betalingsfordeling").select("betaler_kunde_id, procent, raekkefoelge, kunder!betalingsfordeling_betaler_kunde_id_fkey(navn, kundenummer)");
    const { data } = await (filter.kunde_id ? q.eq("kunde_id", filter.kunde_id) : q.eq("aftale_id", filter.aftale_id!)).order("raekkefoelge");
    return ((data ?? []) as unknown as { betaler_kunde_id: string; procent: number; kunder: { navn: string; kundenummer: number | null } }[])
      .map((r) => ({ betaler_kunde_id: r.betaler_kunde_id, procent: Number(r.procent), navn: r.kunder.navn, kundenummer: r.kunder.kundenummer }));
  };
  const hent = useCallback(async () => {
    if (kundeId) setGemt(await hentLinjer({ kunde_id: kundeId }));
    if (aftaleId) {
      setGemt(await hentLinjer({ aftale_id: aftaleId }));
      setKundens(await hentLinjer({ kunde_id: ejer.id }));
    }
  }, [kundeId, aftaleId, ejer.id]);
  useEffect(() => { hent(); }, [hent]);

  useEffect(() => {
    const q = soeg.trim();
    if (q.length < 2) { setFund([]); return; }
    const t = setTimeout(async () => {
      const tal = /^\d+$/.test(q);
      let s = supabase.from("kunder").select("id, navn, kundenummer").not("kundenummer", "is", null).neq("status", "lukket").limit(8);
      s = tal ? s.eq("kundenummer", Number(q)) : s.ilike("navn", `%${q}%`);
      const { data } = await s;
      setFund(((data ?? []) as Kandidat[]).filter((k) => !linjer?.some((l) => l.betaler_kunde_id === k.id)));
    }, 250);
    return () => clearTimeout(t);
  }, [soeg, linjer]);

  const startDeling = () => {
    setBesked(null); setFejl(null);
    const basis = gemt.length ? gemt : aftaleId && kundens.length ? kundens : [{ betaler_kunde_id: ejer.id, procent: 100, navn: ejer.navn, kundenummer: ejer.kundenummer }];
    setLinjer(basis.map((l) => ({ ...l })));
  };
  const tilfoej = (k: Kandidat) => {
    if (!linjer) return;
    let ny: Linje[];
    if (linjer.length === 1) ny = [{ ...linjer[0], procent: 50 }, { betaler_kunde_id: k.id, procent: 50, navn: k.navn, kundenummer: k.kundenummer }];
    else {
      // Den nye betaler tager fra den første, så summen stadig er 100
      const foerste = linjer[0].procent;
      const andel = Math.max(1, Math.min(foerste - 1, Math.round(100 / (linjer.length + 1))));
      ny = [{ ...linjer[0], procent: foerste - andel }, ...linjer.slice(1), { betaler_kunde_id: k.id, procent: andel, navn: k.navn, kundenummer: k.kundenummer }];
    }
    setLinjer(ny); setSoeg(""); setFund([]);
  };
  const fjern = (i: number) => {
    if (!linjer) return;
    const rest = linjer.filter((_, j) => j !== i);
    rest[0] = { ...rest[0], procent: rest[0].procent + linjer[i].procent };
    setLinjer(rest);
  };
  const sum = (linjer ?? []).reduce((s, l) => s + l.procent, 0);
  const gyldig = linjer !== null && (linjer.length === 0 || (linjer.length >= 2 && Math.abs(sum - 100) < 0.001 && linjer.every((l) => l.procent > 0)));

  async function gem(l: Linje[]) {
    setGemmer(true); setFejl(null);
    const { error } = await supabase.rpc("gem_fordeling", {
      p_kunde_id: kundeId ?? null, p_aftale_id: aftaleId ?? null,
      p_linjer: l.length < 2 ? [] : l.map((x) => ({ betaler_kunde_id: x.betaler_kunde_id, procent: x.procent })),
    });
    setGemmer(false);
    if (error) { setFejl(error.message); return; }
    setLinjer(null); setBesked("Fordelingen er gemt."); await hent();
  }

  const vis = (l: Linje[]) => (
    <ul className="enkel fordeling-vis">
      {l.map((x) => <li key={x.betaler_kunde_id}><strong>{pct(x.procent)}</strong> {x.navn} <span className="muted small">{x.kundenummer}</span></li>)}
    </ul>
  );

  return (
    <section className="panel fordeling" aria-label="Fordeling af regningen">
      <h2>Hvem betaler</h2>
      {linjer === null ? (
        <>
          {gemt.length > 0 ? <>{aftaleId && <p className="small muted">Særlig fordeling for denne aftale:</p>}{vis(gemt)}</>
            : aftaleId && kundens.length > 0 ? <><p className="small muted">Kundens faste fordeling gælder:</p>{vis(kundens)}</>
            : <p className="muted small">{ejer.navn} betaler hele regningen.</p>}
          <div className="row wrap">
            <button className="btn-link" onClick={startDeling}>{gemt.length ? "Ret fordelingen" : aftaleId && kundens.length ? "Anden fordeling for denne aftale" : "Del regningen"}</button>
            {gemt.length > 0 && <button className="btn-link small danger" disabled={gemmer} onClick={() => {
              if (window.confirm(aftaleId ? "Fjerne den særlige fordeling? Så gælder kundens faste fordeling igen." : "Fjerne fordelingen? Så betaler kunden selv hele regningen.")) gem([]);
            }}>Fjern fordeling</button>}
          </div>
          {besked && <p className="ok small">{besked}</p>}
        </>
      ) : (
        <>
          {linjer.length === 2 ? (
            <div className="skyder-boks">
              <div className="row skyder-navne"><span><strong>{pct(linjer[0].procent)}</strong> {linjer[0].navn}</span><div className="spacer" />
                <span>{linjer[1].navn} <strong>{pct(linjer[1].procent)}</strong></span></div>
              <input type="range" min={1} max={99} step={1} value={linjer[0].procent} aria-label={`Andel for ${linjer[0].navn}`}
                onChange={(e) => { const v = Number(e.target.value); setLinjer([{ ...linjer[0], procent: v }, { ...linjer[1], procent: 100 - v }]); }} />
              <div className="row small">
                {[50, 60, 70, 75, 80].map((v) => <button key={v} className="chip" onClick={() => setLinjer([{ ...linjer[0], procent: v }, { ...linjer[1], procent: 100 - v }])}>{v}/{100 - v}</button>)}
              </div>
            </div>
          ) : linjer.length > 2 ? (
            <ul className="enkel fordeling-felter">
              {linjer.map((x, i) => (
                <li key={x.betaler_kunde_id} className="row">
                  <span className="fordeling-navn">{x.navn} <span className="muted small">{x.kundenummer}</span></span>
                  <span className="row"><input inputMode="decimal" value={String(x.procent).replace(".", ",")} aria-label={`Procent for ${x.navn}`}
                    onChange={(e) => { const v = Number(e.target.value.replace(",", ".")); setLinjer(linjer.map((y, j) => (j === i ? { ...y, procent: isNaN(v) ? 0 : v } : y))); }} /> %</span>
                  {i > 0 ? <button className="btn-link small danger fjern-knap" onClick={() => fjern(i)} aria-label={`Fjern ${x.navn}`}>✕</button> : <span className="fjern-knap" />}
                </li>
              ))}
              <li className={`small ${Math.abs(sum - 100) < 0.001 ? "muted" : "error"}`}>I alt {pct(sum)}{Math.abs(sum - 100) >= 0.001 && " – skal give 100 %"}</li>
            </ul>
          ) : null}
          {linjer.length === 2 && <button className="btn-link small danger" onClick={() => fjern(1)}>Fjern {linjer[1].navn}</button>}
          <label className="fordeling-soeg">Tilføj betaler
            <input type="search" value={soeg} placeholder="Søg kunde på navn eller kundenummer" onChange={(e) => setSoeg(e.target.value)} />
          </label>
          {fund.length > 0 && <ul className="enkel valgliste-fund">{fund.map((k) => (
            <li key={k.id}><button className="btn-link" onClick={() => tilfoej(k)}>{k.navn} <span className="muted small">{k.kundenummer}</span></button></li>))}</ul>}
          {soeg.trim().length >= 2 && fund.length === 0 && <p className="muted small">Ingen kunder med kundenummer fundet. Betaleren skal oprettes som kunde først.</p>}
          {fejl && <p className="error small">{fejl}</p>}
          <div className="row">
            <button className="btn btn-inline" disabled={!gyldig || gemmer || linjer.length < 2} onClick={() => gem(linjer)}>Gem fordeling</button>
            <button className="btn-link" onClick={() => { setLinjer(null); setFejl(null); setSoeg(""); }}>Annuller</button>
          </div>
          <p className="muted small">Hver betaler får sin egen faktura med sin andel. Rabatten er {ejer.navn}s.</p>
        </>
      )}
    </section>
  );
}
