import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useVisning } from "./visning";
import { eksporterCsv } from "./eksport";

export type Kolonne<T> = {
  id: string;
  navn: string;
  vis: (r: T) => ReactNode;
  /** Værdi at sortere efter. Uden den kan kolonnen ikke sorteres. */
  sort?: (r: T) => string | number | null | undefined;
  standard?: boolean;
  /** Vises som overskrift på kortet på mobil */
  titel?: boolean;
  klasse?: string;
  /** Værdi i Excel-eksporten (ellers bruges sorteringsværdien) */
  eksport?: (r: T) => string | number | null | undefined;
};

type Opsaetning = { kolonner: string[] | null; sort: { id: string; ned: boolean } | null };

/**
 * Tabel, hvor brugeren selv vælger kolonner og sorterer ved at trykke på en overskrift.
 * Valgene huskes pr. bruger. På mobil vises rækkerne som kort.
 */
export type Markering = { valgte: Set<string>; saet: (ids: Set<string>) => void };

export default function Datatabel<T>({ id, kolonner, rows, noegle, onKlik, raekkeKlasse, standardSort, tom, ekstra, eksport, markering }: {
  id: string;
  kolonner: Kolonne<T>[];
  rows: T[];
  noegle: (r: T) => string;
  onKlik?: (r: T) => void;
  raekkeKlasse?: (r: T) => string;
  standardSort?: { id: string; ned: boolean };
  tom?: ReactNode;
  /** Ekstra knapper ved siden af "Kolonner" */
  ekstra?: ReactNode;
  /** Filnavn: viser knappen "Eksportér til Excel" (de viste kolonner, i den viste rækkefølge) */
  eksport?: string;
  /** Viser en kolonne med flueben forrest (valg af flere rækker) */
  markering?: Markering;
}) {
  const [ops, setOps] = useVisning<Opsaetning>(`tabel.${id}`, { kolonner: null, sort: standardSort ?? null });
  const [aaben, setAaben] = useState(false);
  const boks = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aaben) return;
    const luk = (e: MouseEvent) => { if (boks.current && !boks.current.contains(e.target as Node)) setAaben(false); };
    document.addEventListener("mousedown", luk);
    return () => document.removeEventListener("mousedown", luk);
  }, [aaben]);

  const valgte = ops.kolonner ?? kolonner.filter((k) => k.standard).map((k) => k.id);
  const viste = kolonner.filter((k) => valgte.includes(k.id));
  const sort = ops.sort;

  const sorteret = useMemo(() => {
    const k = kolonner.find((x) => x.id === sort?.id);
    if (!k?.sort) return rows;
    const f = k.sort;
    return [...rows].sort((a, b) => {
      const va = f(a), vb = f(b);
      if (va === null || va === undefined || va === "") return 1;
      if (vb === null || vb === undefined || vb === "") return -1;
      const c = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "da", { numeric: true });
      return sort!.ned ? -c : c;
    });
  }, [rows, kolonner, sort]);

  function skiftSort(k: Kolonne<T>) {
    if (!k.sort) return;
    setOps((o) => ({ ...o, sort: o.sort?.id === k.id ? { id: k.id, ned: !o.sort.ned } : { id: k.id, ned: false } }));
  }
  function skiftKolonne(kid: string) {
    setOps((o) => {
      const nu = o.kolonner ?? kolonner.filter((k) => k.standard).map((k) => k.id);
      const ny = nu.includes(kid) ? nu.filter((x) => x !== kid) : kolonner.map((k) => k.id).filter((x) => x === kid || nu.includes(x));
      return { ...o, kolonner: ny };
    });
  }

  return (
    <div className="datatabel">
      <div className="row tabel-vaerktoej">
        {ekstra}
        {eksport && <button className="btn-link" disabled={!sorteret.length} onClick={() => eksporterCsv(`${eksport}-${new Date().toISOString().slice(0, 10)}.csv`,
          viste.filter((k) => k.eksport || k.sort).map((k) => ({ navn: k.navn, vaerdi: (r: T) => { const v = (k.eksport ?? k.sort)!(r); return typeof v === "number" && !Number.isInteger(v) ? String(v).replace(".", ",") : v; } })),
          sorteret)}>Eksportér til Excel</button>}
        <div className="spacer" />
        <div className="kolonnevalg" ref={boks}>
          <button className="btn-link small" onClick={() => setAaben(!aaben)} aria-expanded={aaben}>Kolonner ▾</button>
          {aaben && (
            <div className="kolonnevalg-boks" role="dialog" aria-label="Vælg kolonner">
              {kolonner.map((k) => (
                <label key={k.id} className="inline small"><input type="checkbox" checked={valgte.includes(k.id)} onChange={() => skiftKolonne(k.id)} /> {k.navn}</label>
              ))}
              <button className="btn-link small" onClick={() => setOps({ kolonner: null, sort: standardSort ?? null })}>Tilbage til standard</button>
            </div>
          )}
        </div>
      </div>
      {sorteret.length === 0 ? (tom ?? <p className="muted">Ingen.</p>) : (
        <div className="table-wrap scroll">
          <table className={`table kort ${onKlik ? "klikbar" : ""}`}>
            <thead>
              <tr>
                {markering && (
                  <th className="vaelg-celle">
                    <input type="checkbox" aria-label="Vælg alle viste" checked={sorteret.length > 0 && sorteret.every((r) => markering.valgte.has(noegle(r)))}
                      onChange={(e) => { const n = new Set(markering.valgte); sorteret.forEach((r) => (e.target.checked ? n.add(noegle(r)) : n.delete(noegle(r)))); markering.saet(n); }} />
                  </th>
                )}
                {viste.map((k) => (
                  <th key={k.id} className={`${k.klasse ?? ""} ${k.sort ? "sorterbar" : ""}`} onClick={() => skiftSort(k)}
                    aria-sort={sort?.id === k.id ? (sort.ned ? "descending" : "ascending") : undefined}>
                    {k.navn}{sort?.id === k.id && <span className="sortpil">{sort.ned ? " ▼" : " ▲"}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorteret.map((r) => (
                <tr key={noegle(r)} className={`${raekkeKlasse?.(r) ?? ""} ${markering?.valgte.has(noegle(r)) ? "valgt" : ""}`} onClick={onKlik ? () => onKlik(r) : undefined}>
                  {markering && (
                    <td className="vaelg-celle" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label="Vælg" data-testid="vaelg-raekke" checked={markering.valgte.has(noegle(r))}
                        onChange={() => { const n = new Set(markering.valgte); if (n.has(noegle(r))) n.delete(noegle(r)); else n.add(noegle(r)); markering.saet(n); }} />
                    </td>
                  )}
                  {viste.map((k) => (
                    <td key={k.id} className={`${k.klasse ?? ""} ${k.titel ? "kort-titel" : ""}`} data-label={k.titel ? undefined : k.navn}>{k.vis(r)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
