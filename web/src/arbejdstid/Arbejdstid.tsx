// Arbejdskalender for én person: en uge ad gangen med arbejdsperioder (flere pr. dag) eller en dagtype,
// og overblik over ugen, måneden, avisen (skæring til skæring) og flex-saldoen.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "../supabase";
import { useMe } from "../me";
import UgeMaerke from "../UgeMaerke";
import { isoUge } from "../aftaler/typer";
import {
  DAGTYPER, TYPENAVN, avisForUge, avisTimer, foersteIMd, fravaerPaa, iso, isoDag, mandag, normtidPaa, periodeTimer, plusDage,
  saldoTekst, sidsteIMd, sumFor, timer, dato, type Aftale, type Fravaer, type FravaerType, type Periode, type Skaering,
} from "./beregn";

const DAGNAVNE = ["", "Mandag", "Tirsdag", "Onsdag", "Torsdag", "Fredag", "Lørdag", "Søndag"];
const idag = () => iso(new Date());
type Ny = { tmp: string; dato: string; fra: string; til: string };

export default function Arbejdstid() {
  const { profil, har } = useMe();
  const [sp, setSp] = useSearchParams();
  const serAlle = har("chef", "loen");
  const bruger = (serAlle && sp.get("bruger")) || profil?.id || "";
  const egen = bruger === profil?.id;
  const kanRette = egen || har("chef");
  const uge = mandag(sp.get("uge") ?? idag());

  const [navn, setNavn] = useState("");
  const [aftale, setAftale] = useState<Aftale | undefined>();
  const [perioder, setPerioder] = useState<Periode[]>([]);
  const [fravaer, setFravaer] = useState<Fravaer[]>([]);
  const [godkendt, setGodkendt] = useState<string[]>([]);
  const [sk, setSk] = useState<Skaering>({ ugedag: 2, klokken: "14:00" });
  const [nye, setNye] = useState<Ny[]>([]);
  const [fejl, setFejl] = useState<string | null>(null);
  const [indlaest, setIndlaest] = useState(false);

  // Data fra et år tilbage (flex-saldo) til to måneder frem
  const fra = plusDage(idag(), -400), til = plusDage(idag(), 60);
  const hent = useCallback(async () => {
    if (!bruger) return;
    const [a, p, f, g, s, n] = await Promise.all([
      supabase.from("arbejdstid_aftale").select("bruger_id, kontrakt_timer_uge, arbejdsdage, start_dato").eq("bruger_id", bruger).maybeSingle(),
      supabase.from("arbejdsperioder").select("id, bruger_id, dato, fra, til, note").eq("bruger_id", bruger).gte("dato", fra).lte("dato", til).order("fra"),
      supabase.from("fravaer").select("id, bruger_id, type, fra, til, stedfortraeder_id, note").eq("bruger_id", bruger).gte("til", fra).lte("fra", til),
      supabase.from("arbejdstid_godkendt").select("maaned").eq("bruger_id", bruger),
      supabase.from("indstillinger").select("vaerdi").eq("noegle", "avis_skaering").maybeSingle(),
      supabase.rpc("arbejdstid_personer"),
    ]);
    setAftale(a.data ? { ...(a.data as Aftale), kontrakt_timer_uge: Number((a.data as Aftale).kontrakt_timer_uge) } : undefined);
    setPerioder(((p.data ?? []) as Periode[]).map((x) => ({ ...x, fra: x.fra.slice(0, 5), til: x.til.slice(0, 5) })));
    setFravaer((f.data ?? []) as Fravaer[]);
    setGodkendt(((g.data ?? []) as { maaned: string }[]).map((x) => x.maaned));
    if (s.data) setSk((s.data as { vaerdi: Skaering }).vaerdi);
    setNavn(((n.data ?? []) as { id: string; navn: string }[]).find((x) => x.id === bruger)?.navn ?? "");
    setIndlaest(true);
  }, [bruger, fra, til]);
  useEffect(() => { hent(); }, [hent]);

  const gaaTil = (m: string) => { sp.set("uge", m); setSp(sp, { replace: true }); };
  const laast = (d: string) => godkendt.includes(foersteIMd(d));
  const dage = Array.from({ length: 7 }, (_, i) => plusDage(uge, i));

  async function svar(p: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await p;
    if (error) { setFejl(error.message.includes("låst") ? "Måneden er godkendt og låst." : "Kunne ikke gemmes. Tjek at til er efter fra."); return false; }
    setFejl(null); await hent(); return true;
  }
  const gemPeriode = (p: Periode, felt: "fra" | "til", v: string) => {
    if (!v || v === p[felt]) return;
    svar(supabase.from("arbejdsperioder").update({ [felt]: v }).eq("id", p.id));
  };
  const sletPeriode = (p: Periode) => svar(supabase.from("arbejdsperioder").delete().eq("id", p.id));
  const gemNy = async (n: Ny) => {
    if (!n.fra || !n.til) return;
    if (await svar(supabase.from("arbejdsperioder").insert({ bruger_id: bruger, dato: n.dato, fra: n.fra, til: n.til }))) setNye((l) => l.filter((x) => x.tmp !== n.tmp));
  };
  const plus = (d: string) => {
    const sidste = [...perioder.filter((p) => p.dato === d), ...nye.filter((x) => x.dato === d)].map((p) => p.til).sort().pop();
    setNye((l) => [...l, { tmp: crypto.randomUUID(), dato: d, fra: sidste ?? "", til: "" }]);
  };
  async function saetType(d: string, kode: string) {
    const f = fravaerPaa(fravaer, bruger, d);
    if (f && f.fra !== f.til) { setFejl("Dagen er en del af en længere periode. Ret den under Ferie og fridage på Min profil."); return; }
    if (f) { if (!(await svar(supabase.from("fravaer").delete().eq("id", f.id)))) return; }
    if (kode !== "arbejde") await svar(supabase.from("fravaer").insert({ bruger_id: bruger, type: kode as FravaerType, fra: d, til: d }));
  }

  // Normtid og saldo regnes kun til og med i dag (fremtidige dage tæller ikke endnu)
  const tilIdag = (t: string) => (t < idag() ? t : idag());
  const ugeSum = sumFor(bruger, uge, tilIdag(plusDage(uge, 6)), perioder, fravaer, aftale);
  const md = foersteIMd(plusDage(uge, 3));
  const mdSum = sumFor(bruger, md, tilIdag(sidsteIMd(md)), perioder, fravaer, aftale);
  const avis = avisForUge(uge, sk);
  const avisT = avisTimer(bruger, avis.start, avis.slut, sk, perioder);
  // Flex: saldo fra start til i går plus det, der er arbejdet i dag (dagens normtid tæller først i morgen)
  const flex = useMemo(() => aftale ? sumFor(bruger, aftale.start_dato, plusDage(idag(), -1), perioder, fravaer, aftale).saldo
    + sumFor(bruger, idag(), idag(), perioder, fravaer, aftale).arbejdet : 0, [bruger, aftale, perioder, fravaer]);
  const kortDato = (d: string) => dato(d).toLocaleDateString("da-DK", { day: "numeric", month: "short" });
  const mdNavn = dato(md).toLocaleDateString("da-DK", { month: "long", year: "numeric" });

  return (
    <>
      <div className="row">
        <h1 style={{ margin: 0 }}>Arbejdstid{!egen && navn ? `: ${navn}` : ""}</h1>
        <div className="spacer" />
        {serAlle && <Link to="/arbejdstid/oversigt" className="btn-link small">Oversigt over alle</Link>}
      </div>
      {egen && indlaest && !aftale && (
        <div className="advarsel">Udfyld dine arbejdsdage og dit kontrakttimetal under <Link to="/profil">Min profil</Link>, så normtid og flex kan regnes ud.</div>
      )}
      <div className="ugebjaelke row" style={{ margin: "0.6rem 0" }}>
        <button className="btn-link" onClick={() => gaaTil(plusDage(uge, -7))} aria-label="Forrige uge">‹</button>
        <UgeMaerke dato={uge} />
        <span className="muted small">{kortDato(uge)} – {kortDato(plusDage(uge, 6))}</span>
        <button className="btn-link" onClick={() => gaaTil(plusDage(uge, 7))} aria-label="Næste uge">›</button>
        {uge !== mandag(idag()) && <button className="btn-link small" onClick={() => gaaTil(mandag(idag()))}>Denne uge</button>}
        {laast(uge) && <span className="maerke">Godkendt</span>}
      </div>
      {fejl && <div className="fejl-boks" role="alert">{fejl}</div>}

      <div className="tidsoverblik">
        <div className="panel tidskort"><div className="muted small">Uge {isoUge(uge)}</div><b>{timer(ugeSum.arbejdet)}</b>
          <div className="small muted">normtid {timer(ugeSum.normtid)} · <span className={ugeSum.saldo < -0.004 ? "roed" : ""}>{saldoTekst(ugeSum.saldo)}</span></div></div>
        <div className="panel tidskort"><div className="muted small">{mdNavn[0].toUpperCase() + mdNavn.slice(1)}</div><b>{timer(mdSum.arbejdet)}</b>
          <div className="small muted">normtid til i dag {timer(mdSum.normtid)} · <span className={mdSum.saldo < -0.004 ? "roed" : ""}>{saldoTekst(mdSum.saldo)}</span>{laast(md) && " · godkendt"}</div></div>
        <div className="panel tidskort"><div className="muted small">Avisen uge {isoUge(plusDage(avis.slut, 1))}</div><b>{timer(avisT)}</b>
          <div className="small muted">{DAGNAVNE[sk.ugedag].toLowerCase()} {kortDato(avis.start)} kl. {sk.klokken} – {kortDato(avis.slut)} kl. {sk.klokken}</div></div>
        <div className="panel tidskort"><div className="muted small">Flex-saldo</div><b className={flex < -0.004 ? "roed" : ""}>{saldoTekst(flex)}</b>
          <div className="small muted">{flex > 0.004 ? "overtid" : "til og med i dag"}</div></div>
      </div>

      <div className="tidsuge">
        {dage.map((d) => {
          const egne = perioder.filter((p) => p.dato === d);
          const nyeHer = nye.filter((n) => n.dato === d);
          const f = fravaerPaa(fravaer, bruger, d);
          const norm = normtidPaa(aftale, d);
          const arb = egne.reduce((t, p) => t + periodeTimer(p), 0);
          const mangler = aftale && d < idag() && d >= aftale.start_dato && norm > 0 && !f && egne.length === 0;
          const l = laast(d) || !kanRette;
          return (
            <div key={d} className={`tidsdag panel ${mangler ? "mangler" : ""} ${d === idag() ? "idag" : ""} ${norm === 0 ? "fridag" : ""}`} data-dato={d}>
              <div className="tidsdag-hoved">
                <b>{DAGNAVNE[isoDag(d)]}</b> <span className="muted small">{kortDato(d)}</span>
                {mangler && <span className="materialeflag roed small">⚑ Ikke udfyldt</span>}
                <div className="spacer" />
                <select aria-label={`Dagtype ${d}`} value={f?.type ?? "arbejde"} disabled={l} onChange={(e) => saetType(d, e.target.value)}>
                  {DAGTYPER.map((t) => <option key={t.kode} value={t.kode}>{t.navn}</option>)}
                </select>
              </div>
              {f && f.type !== "afspadsering" ? (
                <p className="muted small" style={{ margin: "0.3rem 0 0" }}>{TYPENAVN[f.type]}{f.fra !== f.til ? ` (${kortDato(f.fra)} – ${kortDato(f.til)})` : ""}{norm ? ` · tæller ${timer(norm)}` : ""}</p>
              ) : (
                <div className="tidsperioder">
                  {egne.map((p) => (
                    <div key={p.id} className="tidsperiode">
                      <input type="time" aria-label="Fra" defaultValue={p.fra} disabled={l} onBlur={(e) => gemPeriode(p, "fra", e.target.value)} />
                      <span>–</span>
                      <input type="time" aria-label="Til" defaultValue={p.til} disabled={l} onBlur={(e) => gemPeriode(p, "til", e.target.value)} />
                      <span className="muted small">{timer(periodeTimer(p))}</span>
                      {!l && <button className="btn-link small" aria-label="Slet periode" onClick={() => sletPeriode(p)}>✕</button>}
                    </div>
                  ))}
                  {nyeHer.map((n) => (
                    <div key={n.tmp} className="tidsperiode ny">
                      <input type="time" aria-label="Fra" value={n.fra} onChange={(e) => setNye((x) => x.map((y) => y.tmp === n.tmp ? { ...y, fra: e.target.value } : y))} onBlur={() => gemNy(nye.find((y) => y.tmp === n.tmp)!)} />
                      <span>–</span>
                      <input type="time" aria-label="Til" value={n.til} autoFocus={!!n.fra} onChange={(e) => setNye((x) => x.map((y) => y.tmp === n.tmp ? { ...y, til: e.target.value } : y))} onBlur={() => gemNy(nye.find((y) => y.tmp === n.tmp)!)} />
                      <button className="btn-link small" aria-label="Fortryd" onClick={() => setNye((x) => x.filter((y) => y.tmp !== n.tmp))}>✕</button>
                    </div>
                  ))}
                  {!l && <button className="btn-link small tidsplus" onClick={() => plus(d)}>+ periode</button>}
                </div>
              )}
              <div className="tidsdag-fod small muted">{[arb > 0 ? `Arbejdet ${timer(arb)}` : "", norm > 0 ? `norm ${timer(norm)}` : ""].filter(Boolean).join(" · ")}</div>
            </div>
          );
        })}
      </div>
    </>
  );
}
