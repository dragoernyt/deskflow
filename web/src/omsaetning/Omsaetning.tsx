// Backbone → Omsætning: faktureret og booket pr. kunde, sælger, medie eller produkt, sammenlignet med samme periode sidste år.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMe } from "../me";
import { eksporterCsv } from "../eksport";
import { hentOmsaetning, kr, sum, type OLinje } from "./data";

type Opdeling = "kunde" | "saelger" | "medie" | "produkt";
const OPDELINGER: [Opdeling, string][] = [["kunde", "Kunde"], ["saelger", "Sælger"], ["medie", "Medie"], ["produkt", "Produkt"]];
const PRODUKT: Record<string, string> = { print: "Print", online: "Online", some: "SoMe", gebyr: "Gebyr" };
const MDR = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const etAarFoer = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;

export default function Omsaetning() {
  const { har } = useMe();
  const alle = har("administrator", "chef");
  const aar = new Date().getFullYear();
  const [fra, setFra] = useState(`${aar}-01-01`);
  const [til, setTil] = useState(`${aar}-12-31`);
  const [opdeling, setOpdeling] = useState<Opdeling>("kunde");
  const [nu, setNu] = useState<OLinje[]>([]);
  const [foer, setFoer] = useState<OLinje[]>([]);
  const [fejl, setFejl] = useState<string | null>(null);
  const [indl, setIndl] = useState(true);

  useEffect(() => {
    setIndl(true);
    Promise.all([hentOmsaetning(fra, til), hentOmsaetning(etAarFoer(fra), etAarFoer(til))])
      .then(([a, b]) => { setNu(a); setFoer(b); setFejl(null); })
      .catch((e) => setFejl((e as Error).message)).finally(() => setIndl(false));
  }, [fra, til]);

  const noegle = (l: OLinje) => opdeling === "kunde" ? (l.kunde ?? "Ukendt") : opdeling === "saelger" ? l.saelger : opdeling === "medie" ? l.medie : PRODUKT[l.produkt] ?? l.produkt;
  const raekker = useMemo(() => {
    const m = new Map<string, { navn: string; kunde_id: string | null; fakt: number; book: number; foer: number }>();
    const r = (l: OLinje) => { const k = noegle(l); if (!m.has(k)) m.set(k, { navn: k, kunde_id: opdeling === "kunde" ? l.kunde_id : null, fakt: 0, book: 0, foer: 0 }); return m.get(k)!; };
    for (const l of nu) { if (l.kilde === "faktureret") r(l).fakt += l.beloeb; else if (l.kilde === "booket") r(l).book += l.beloeb; }
    for (const l of foer) if (l.kilde !== "egen") r(l).foer += l.beloeb;
    return [...m.values()].sort((a, b) => b.fakt + b.book - (a.fakt + a.book) || b.foer - a.foer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nu, foer, opdeling]);

  // Måneder i perioden (højst 24) til diagrammet
  const maaneder = useMemo(() => {
    const ud: { md: string; navn: string; fakt: number; book: number; foer: number }[] = [];
    const d = new Date(fra.slice(0, 7) + "-01T12:00:00"), slut = new Date(til + "T12:00:00");
    while (d <= slut && ud.length < 24) {
      const md = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, mdF = `${d.getFullYear() - 1}-${md.slice(5)}`;
      ud.push({ md, navn: `${MDR[d.getMonth()]}${fra.slice(0, 4) !== til.slice(0, 4) ? ` ${String(d.getFullYear()).slice(2)}` : ""}`,
        fakt: sum(nu.filter((l) => l.dato.startsWith(md)), "faktureret"), book: sum(nu.filter((l) => l.dato.startsWith(md)), "booket"),
        foer: sum(foer.filter((l) => l.dato.startsWith(mdF))) });
      d.setMonth(d.getMonth() + 1);
    }
    return ud;
  }, [nu, foer, fra, til]);
  const maks = Math.max(1, ...maaneder.map((m) => Math.max(m.fakt + m.book, m.foer)));
  const iAlt = { fakt: sum(nu, "faktureret"), book: sum(nu, "booket"), foer: sum(foer), egen: sum(nu, "egen") };
  const aendring = (a: number, b: number) => (b ? `${a >= b ? "+" : "−"}${Math.abs(Math.round(((a - b) / b) * 100))} %` : a ? "ny" : "–");
  const vaelgAar = (y: number) => { setFra(`${y}-01-01`); setTil(`${y}-12-31`); };

  const eksport = () => eksporterCsv(`omsaetning-${opdeling}-${fra}-${til}.csv`, [
    { navn: OPDELINGER.find((o) => o[0] === opdeling)![1], vaerdi: (r: typeof raekker[0]) => r.navn },
    { navn: "Faktureret", vaerdi: (r: typeof raekker[0]) => r.fakt.toFixed(2).replace(".", ",") },
    { navn: "Booket", vaerdi: (r: typeof raekker[0]) => r.book.toFixed(2).replace(".", ",") },
    { navn: "I alt", vaerdi: (r: typeof raekker[0]) => (r.fakt + r.book).toFixed(2).replace(".", ",") },
    { navn: "Samme periode sidste år", vaerdi: (r: typeof raekker[0]) => r.foer.toFixed(2).replace(".", ",") },
    { navn: "Ændring kr.", vaerdi: (r: typeof raekker[0]) => (r.fakt + r.book - r.foer).toFixed(2).replace(".", ",") },
  ], raekker);

  return (
    <>
      <div className="row wrap"><h1 style={{ margin: 0 }}>Omsætning</h1>{!alle && <span className="maerke">Din egen omsætning</span>}</div>
      <div className="row wrap filterraekke" style={{ margin: "0.6rem 0" }}>
        <div className="chips" role="group" aria-label="År" style={{ margin: 0 }}>
          {[aar - 1, aar, aar + 1].map((y) => <button key={y} className={"chip" + (fra === `${y}-01-01` && til === `${y}-12-31` ? " valgt" : "")} onClick={() => vaelgAar(y)}>{y}</button>)}
        </div>
        <label className="inline small">Fra <input type="date" value={fra} onChange={(e) => e.target.value && setFra(e.target.value)} /></label>
        <label className="inline small">Til <input type="date" value={til} onChange={(e) => e.target.value && setTil(e.target.value)} /></label>
        <div className="spacer" />
        <button className="btn btn-inline" onClick={eksport} disabled={!raekker.length}>Eksportér til Excel</button>
      </div>
      {fejl && <div className="fejl-boks">{fejl}</div>}

      <div className="tidsoverblik">
        <div className="panel tidskort"><div className="muted small">Faktureret</div><b>{kr(iAlt.fakt)} kr.</b></div>
        <div className="panel tidskort"><div className="muted small">Booket (ikke faktureret)</div><b>{kr(iAlt.book)} kr.</b></div>
        <div className="panel tidskort"><div className="muted small">I alt</div><b>{kr(iAlt.fakt + iAlt.book)} kr.</b>
          <div className="small muted">sidste år {kr(iAlt.foer)} kr. · {aendring(iAlt.fakt + iAlt.book, iAlt.foer)}</div></div>
        <div className="panel tidskort"><div className="muted small">Egne annoncer, værdi</div><b className="muted">{kr(iAlt.egen)} kr.</b>
          <div className="small muted">tæller ikke med</div></div>
      </div>

      <div className="panel omsaetningsgraf">
        <div className="row wrap"><h2 style={{ margin: 0 }}>Pr. måned</h2><div className="spacer" />
          <span className="forklaring small"><i className="s1" /> Faktureret <i className="s1lys" /> Booket <i className="s2" /> Samme måned sidste år</span></div>
        <div className="graf" role="img" aria-label="Omsætning pr. måned i år og sidste år">
          {maaneder.map((m) => (
            <div key={m.md} className="graf-md" data-tip={`${m.navn}: faktureret ${kr(m.fakt)} kr., booket ${kr(m.book)} kr. · sidste år ${kr(m.foer)} kr.`}>
              <div className="graf-soejler">
                <div className="soejle stak">
                  <span className="del fuld" style={{ height: `${(m.fakt / maks) * 100}%` }} />
                  <span className="del lys" style={{ height: `${(m.book / maks) * 100}%` }} />
                </div>
                <div className="soejle"><span className="del foer" style={{ height: `${(m.foer / maks) * 100}%` }} /></div>
              </div>
              <div className="graf-navn small muted">{m.navn}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="row wrap" style={{ margin: "0.8rem 0 0.4rem" }}>
        <h2 style={{ margin: 0 }}>Opdelt på</h2>
        <div className="chips" role="radiogroup" aria-label="Opdeling" style={{ margin: 0 }}>
          {OPDELINGER.filter(([v]) => alle || v !== "saelger").map(([v, t]) => (
            <button key={v} role="radio" aria-checked={opdeling === v} className={"chip" + (opdeling === v ? " valgt" : "")} onClick={() => setOpdeling(v)}>{t}</button>))}
        </div>
      </div>
      <div className="table-wrap">
        <table className="table kort omsaetningstabel">
          <thead><tr><th>{OPDELINGER.find((o) => o[0] === opdeling)![1]}</th><th className="h">Faktureret</th><th className="h">Booket</th><th className="h">I alt</th>
            <th className="h">Sidste år</th><th className="h">Ændring</th></tr></thead>
          <tbody>
            {raekker.map((r) => (
              <tr key={r.navn}>
                <td data-label={OPDELINGER.find((o) => o[0] === opdeling)![1]}>{r.kunde_id ? <Link to={`/backbone/kunder/${r.kunde_id}`}>{r.navn}</Link> : r.navn}</td>
                <td data-label="Faktureret" className="h">{kr(r.fakt)}</td><td data-label="Booket" className="h">{kr(r.book)}</td>
                <td data-label="I alt" className="h"><b>{kr(r.fakt + r.book)}</b></td><td data-label="Sidste år" className="h">{kr(r.foer)}</td>
                <td data-label="Ændring" className={`h ${r.fakt + r.book < r.foer ? "roed" : ""}`}>{kr(r.fakt + r.book - r.foer)} <span className="muted small">{aendring(r.fakt + r.book, r.foer)}</span></td>
              </tr>
            ))}
            {!raekker.length && <tr><td colSpan={6} className="muted">{indl ? "Indlæser …" : "Ingen omsætning i perioden."}</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="muted small">Alle beløb er uden moms. Booket = aftaler, der endnu ikke er faktureret, regnet med samme regler som faktureringen. Sidste år = samme datoer et år før.</p>
    </>
  );
}
