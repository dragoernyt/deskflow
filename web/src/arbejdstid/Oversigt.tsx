// Chef og Løn: alles arbejdstid for en måned. Chef godkender (låser) måneden. Eksport til Excel.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { useMe } from "../me";
import { eksporterCsv } from "../eksport";
import { isoUge } from "../aftaler/typer";
import { foersteIMd, iso, mandag, plusDage, saldoTekst, sidsteIMd, sumFor, timer, dato, type Aftale, type Fravaer, type Periode, type Sum } from "./beregn";

type Raekke = { id: string; navn: string; aftale?: Aftale; sum: Sum; uger: { uge: number; sum: Sum }[]; godkendt?: { af: string; tid: string } };
const tal = (t: number) => t.toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function Oversigt() {
  const { har } = useMe();
  const chef = har("chef");
  const [md, setMd] = useState(foersteIMd(iso(new Date())));
  const [raekker, setRaekker] = useState<Raekke[]>([]);
  const [fejl, setFejl] = useState<string | null>(null);
  const slut = sidsteIMd(md);

  const hent = useCallback(async () => {
    const [p, a, per, f, g] = await Promise.all([
      supabase.rpc("arbejdstid_personer"),
      supabase.from("arbejdstid_aftale").select("bruger_id, kontrakt_timer_uge, arbejdsdage, start_dato"),
      supabase.from("arbejdsperioder").select("id, bruger_id, dato, fra, til, note").gte("dato", plusDage(md, -7)).lte("dato", plusDage(slut, 7)),
      supabase.from("fravaer").select("id, bruger_id, type, fra, til, stedfortraeder_id, note").lte("fra", plusDage(slut, 7)).gte("til", plusDage(md, -7)),
      supabase.from("arbejdstid_godkendt").select("bruger_id, godkendt, godkendt_af").eq("maaned", md),
    ]);
    const folk = (p.data ?? []) as { id: string; navn: string }[];
    const aftaler = ((a.data ?? []) as Aftale[]).map((x) => ({ ...x, kontrakt_timer_uge: Number(x.kontrakt_timer_uge) }));
    const perioder = (per.data ?? []) as Periode[];
    const fr = (f.data ?? []) as Fravaer[];
    const gk = (g.data ?? []) as { bruger_id: string; godkendt: string; godkendt_af: string }[];
    const ugestarter: string[] = [];
    for (let m = mandag(md); m <= slut; m = plusDage(m, 7)) ugestarter.push(m);
    setRaekker(folk
      .filter((x) => aftaler.some((y) => y.bruger_id === x.id) || perioder.some((y) => y.bruger_id === x.id))
      .map((x) => {
        const af = aftaler.find((y) => y.bruger_id === x.id);
        const g1 = gk.find((y) => y.bruger_id === x.id);
        return {
          id: x.id, navn: x.navn, aftale: af, sum: sumFor(x.id, md, slut, perioder, fr, af),
          uger: ugestarter.map((m) => ({ uge: isoUge(m), sum: sumFor(x.id, m, plusDage(m, 6), perioder, fr, af) })),
          godkendt: g1 ? { af: folk.find((y) => y.id === g1.godkendt_af)?.navn ?? "", tid: g1.godkendt } : undefined,
        };
      }));
  }, [md, slut]);
  useEffect(() => { hent(); }, [hent]);

  const skiftMd = (n: number) => { const d = dato(md); d.setMonth(d.getMonth() + n); setMd(foersteIMd(iso(d))); };
  async function godkend(r: Raekke) {
    const { error } = r.godkendt
      ? await supabase.from("arbejdstid_godkendt").delete().eq("bruger_id", r.id).eq("maaned", md)
      : await supabase.from("arbejdstid_godkendt").insert({ bruger_id: r.id, maaned: md });
    if (error) setFejl("Kunne ikke gemmes."); else { setFejl(null); hent(); }
  }
  const mdNavn = dato(md).toLocaleDateString("da-DK", { month: "long", year: "numeric" });
  const eksport = () => eksporterCsv(`arbejdstid-${md.slice(0, 7)}.csv`, [
    { navn: "Navn", vaerdi: (r: Raekke) => r.navn },
    { navn: "Kontrakt t/uge", vaerdi: (r: Raekke) => r.aftale ? tal(r.aftale.kontrakt_timer_uge) : "" },
    { navn: "Arbejdet", vaerdi: (r: Raekke) => tal(r.sum.arbejdet) },
    { navn: "Normtid", vaerdi: (r: Raekke) => tal(r.sum.normtid) },
    { navn: "Saldo (flex/overtid)", vaerdi: (r: Raekke) => tal(r.sum.saldo) },
    { navn: "Feriedage", vaerdi: (r: Raekke) => r.sum.dage.ferie ?? 0 },
    { navn: "Fridage", vaerdi: (r: Raekke) => r.sum.dage.fri ?? 0 },
    { navn: "Syg", vaerdi: (r: Raekke) => r.sum.dage.syg ?? 0 },
    { navn: "Barn syg", vaerdi: (r: Raekke) => r.sum.dage.barn_syg ?? 0 },
    { navn: "Afspadsering", vaerdi: (r: Raekke) => r.sum.dage.afspadsering ?? 0 },
    ...(raekker[0]?.uger ?? []).map((u, i) => ({ navn: `Uge ${u.uge}`, vaerdi: (r: Raekke) => tal(r.uger[i].sum.arbejdet) })),
    { navn: "Godkendt", vaerdi: (r: Raekke) => r.godkendt ? `${r.godkendt.af} ${r.godkendt.tid.slice(0, 10)}` : "" },
  ], raekker);

  return (
    <>
      <div className="row"><h1 style={{ margin: 0 }}>Arbejdstid for alle</h1><div className="spacer" /><Link to="/arbejdstid" className="btn-link small">Min egen</Link></div>
      <div className="ugebjaelke row" style={{ margin: "0.6rem 0" }}>
        <button className="btn-link" onClick={() => skiftMd(-1)} aria-label="Forrige måned">‹</button>
        <b>{mdNavn[0].toUpperCase() + mdNavn.slice(1)}</b>
        <button className="btn-link" onClick={() => skiftMd(1)} aria-label="Næste måned">›</button>
        <div className="spacer" />
        <button className="btn btn-inline" onClick={eksport} disabled={!raekker.length}>Eksportér til Excel</button>
      </div>
      {fejl && <div className="fejl-boks">{fejl}</div>}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Navn</th><th>Arbejdet</th><th>Normtid</th><th>Saldo</th>
            {(raekker[0]?.uger ?? []).map((u) => <th key={u.uge} className="kun-stor">Uge {u.uge}</th>)}
            <th>Fravær</th><th>Måned</th></tr></thead>
          <tbody>
            {raekker.map((r) => (
              <tr key={r.id}>
                <td><Link to={`/arbejdstid?bruger=${r.id}&uge=${mandag(md)}`}>{r.navn}</Link>{!r.aftale && <div className="muted small">mangler kontrakttimer</div>}</td>
                <td>{timer(r.sum.arbejdet)}</td><td>{timer(r.sum.normtid)}</td>
                <td className={r.sum.saldo < -0.004 ? "roed" : ""}>{saldoTekst(r.sum.saldo)}</td>
                {r.uger.map((u) => <td key={u.uge} className="kun-stor">{timer(u.sum.arbejdet)}</td>)}
                <td className="small">{Object.entries(r.sum.dage).map(([k, v]) => `${({ ferie: "Ferie", fri: "Fri", syg: "Syg", barn_syg: "Barn syg", afspadsering: "Afsp." } as Record<string, string>)[k]} ${v}`).join(" · ") || "–"}</td>
                <td>
                  {r.godkendt ? <span className="small">✓ Godkendt{r.godkendt.af && ` af ${r.godkendt.af}`}</span> : <span className="muted small">Ikke godkendt</span>}
                  {chef && <div><button className="btn-link small" onClick={() => godkend(r)}>{r.godkendt ? "Lås op" : "Godkend og lås"}</button></div>}
                </td>
              </tr>
            ))}
            {!raekker.length && <tr><td colSpan={7} className="muted">Ingen har registreret arbejdstid endnu.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="muted small">Saldo = arbejdet + ferie, fri og sygdom (tæller som normtid) − normtid. Plus er overtid/flex, minus er timer, der mangler.</p>
    </>
  );
}
