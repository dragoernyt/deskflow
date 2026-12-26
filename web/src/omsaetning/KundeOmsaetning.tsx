// Kundekortet → Overblik: omsætning pr. år de seneste 3 år og i år til dato, plus booket resten af året.
import { Fragment, useEffect, useState } from "react";
import { hentOmsaetning, kr, sum, type OLinje } from "./data";

export default function KundeOmsaetning({ kundeId }: { kundeId: string }) {
  const [l, setL] = useState<OLinje[] | null>(null);
  const aar = new Date().getFullYear(), idag = new Date().toISOString().slice(0, 10);
  useEffect(() => { hentOmsaetning(`${aar - 3}-01-01`, `${aar}-12-31`, kundeId).then(setL).catch(() => setL([])); }, [kundeId, aar]);
  if (!l) return null;
  const aarSum = (y: number) => sum(l.filter((x) => x.dato.startsWith(String(y))));
  const tilDato = sum(l.filter((x) => x.dato.startsWith(String(aar)) && x.dato <= idag));
  const resten = sum(l.filter((x) => x.dato.startsWith(String(aar)) && x.dato > idag));
  return (
    <section className="panel kundeomsaetning">
      <h2>Omsætning</h2>
      <dl className="kundeboks-felter">
        {[aar - 3, aar - 2, aar - 1].map((y) => <Fragment key={y}><dt>{y}</dt><dd>{kr(aarSum(y))} kr.</dd></Fragment>)}
        <dt>{aar} til i dag</dt><dd><b>{kr(tilDato)} kr.</b></dd>
        <dt>Booket resten af {aar}</dt><dd>{kr(resten)} kr.</dd>
      </dl>
      <p className="muted small" style={{ marginBottom: 0 }}>Uden moms.</p>
    </section>
  );
}
