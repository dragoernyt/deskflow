// De bokse, man kan vælge på forsiden (ud over flagboksene, som findes i forvejen).
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { erIntern, useMe, SALG_ROLLER } from "../me";
import { hentIndstillinger } from "../byline/plads";
import { isoUge, medUdgaveSider, sideFor, type Placering, type UdgaveSide, avisNr } from "../aftaler/typer";
import { STATUSSER } from "../aftaler/status";
import { hentOmsaetning, kr, sum } from "../omsaetning/data";
import { foersteIMd, iso, mandag, plusDage, saldoTekst, sumFor, timer, type Aftale, type Fravaer, type Periode } from "../arbejdstid/beregn";
import { fraSideplan, layoutSide, sideNrFor, type SideplanRaekke } from "../sider/Sideoversigt";

const kort = (s: string) => new Date(s.slice(0, 10) + "T12:00:00").toLocaleDateString("da-DK", { weekday: "short", day: "numeric", month: "short" });
const idag = () => iso(new Date());

/** Næste avis: små sider, hvor fuld den er, og deadline */
export function NaesteAvis() {
  const [d, setD] = useState<{ dato: string; deadline: string | null; sider: number[]; pct: number; antal: number } | null>(null);
  useEffect(() => {
    (async () => {
      const { data: pub } = await supabase.from("publikationer").select("id, spalter, sidehoejde_mm, standard_antal_sider").eq("har_print", true).limit(1).maybeSingle();
      if (!pub) return;
      const p = pub as { id: string; spalter: number; sidehoejde_mm: number; standard_antal_sider: number };
      const { data: u } = await supabase.from("udgaver").select("id, udgivelsesdato, deadline, antal_sider").eq("publikation_id", p.id).eq("aflyst", false).gte("udgivelsesdato", idag()).order("udgivelsesdato").limit(1).maybeSingle();
      if (!u) return;
      const ud = u as { id: string; udgivelsesdato: string; deadline: string | null; antal_sider: number | null };
      const [{ data: plan }, { data: plRaa }, { data: us }] = await Promise.all([supabase.rpc("sideplan", { p_fra: ud.udgivelsesdato, p_til: ud.udgivelsesdato }),
        supabase.from("placeringer").select("id, navn, type, foelger_id, raekkefoelge, aktiv, position_type, position"),
        supabase.from("udgave_sider").select("udgave_id, placering_id, sidenummer").eq("udgave_id", ud.id)]);
      const pl = medUdgaveSider((plRaa ?? []) as Placering[], (us ?? []) as UdgaveSide[], ud.id);
      const ann = ((plan ?? []) as SideplanRaekke[]).filter((r) => r.udgave_id === ud.id).map(fraSideplan);
      const antal = ud.antal_sider ?? p.standard_antal_sider, areal = p.spalter * p.sidehoejde_mm;
      const pr = new Map<number, typeof ann>();
      for (const a of ann) { const n = sideNrFor(a, pl, antal); if (n && n <= antal) pr.set(n, [...(pr.get(n) ?? []), a]); }
      const sider = Array.from({ length: antal }, (_, i) => { const l = layoutSide(i + 1, pr.get(i + 1) ?? [], p.spalter, p.sidehoejde_mm);
        return (l.blokke.reduce((t, b) => t + Math.min(b.spalter, p.spalter) * (b.hoejde_mm + b.luft), 0) / areal) * 100; });
      const betalt = ann.filter((a) => !a.aftaler.redaktionelt);
      setD({ dato: ud.udgivelsesdato, deadline: ud.deadline, sider, antal: betalt.length,
        pct: (betalt.reduce((t, a) => t + Math.min(a.spalter, p.spalter) * a.hoejde_mm, 0) / (areal * antal)) * 100 });
    })();
  }, []);
  void sideFor;
  if (!d) return <p className="muted small">Ingen kommende avis.</p>;
  return (
    <Link to={`/avisen?uge=${d.dato}`} className="boks-link">
      <div className="row"><b>{avisNr(d.dato)}</b><span className="muted small">{kort(d.dato)}</span><div className="spacer" />
        <span className={`small ${d.pct > 50 ? "gul" : "muted"}`}>{Math.round(d.pct)} % annoncer · {d.antal} ann.</span></div>
      <div className="minisider stor" aria-hidden="true">{d.sider.map((p, i) => <span key={i} className={`miniside ${p > 100.001 ? "overfyldt" : ""}`}><span style={{ height: `${Math.min(100, p)}%` }} /></span>)}</div>
      {d.deadline && <div className="small muted">Deadline {new Date(d.deadline).toLocaleString("da-DK", { weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</div>}
    </Link>
  );
}

/** Ugens annoncer: antal pr. status i næste avis */
export function UgensAnnoncer() {
  const [d, setD] = useState<{ dato: string; pr: Map<string, number>; i_alt: number } | null>(null);
  useEffect(() => {
    (async () => {
      const { data: u } = await supabase.from("udgaver").select("id, udgivelsesdato, publikationer!inner(har_print)").eq("publikationer.har_print", true).eq("aflyst", false).gte("udgivelsesdato", idag()).order("udgivelsesdato").limit(1).maybeSingle();
      if (!u) return;
      const ud = u as { id: string; udgivelsesdato: string };
      const { data } = await supabase.from("indrykninger").select("status, aftaler!inner(status, egenannonce)").eq("udgave_id", ud.id).eq("aflyst", false).neq("aftaler.status", "aflyst");
      const pr = new Map<string, number>();
      for (const r of (data ?? []) as { status: string }[]) pr.set(r.status, (pr.get(r.status) ?? 0) + 1);
      setD({ dato: ud.udgivelsesdato, pr, i_alt: (data ?? []).length });
    })();
  }, []);
  if (!d) return <p className="muted small">Ingen kommende avis.</p>;
  return (
    <Link to={`/backbone/aftaler?uge=${d.dato}`} className="boks-link">
      <div className="small muted">{avisNr(d.dato)} · {d.i_alt} annoncer</div>
      <ul className="statusliste">{STATUSSER.map((s) => (
        <li key={s.v} className={(d.pr.get(s.v) ?? 0) ? "" : "muted"}><i className={`sikon s-${s.v}`} /> {s.t}<b>{d.pr.get(s.v) ?? 0}</b></li>
      ))}</ul>
    </Link>
  );
}

/** Mine påmindelser fra journalen (forfaldne og de næste 14 dage) */
export function MinePaamindelser() {
  const { profil } = useMe();
  const [l, setL] = useState<{ id: string; tekst: string; paamindelse: string; kunde_id: string; kunder: { navn: string } | null }[]>([]);
  useEffect(() => {
    if (!profil) return;
    supabase.from("kunde_journal").select("id, tekst, paamindelse, kunde_id, kunder(navn)").eq("bruger_id", profil.id).eq("paamindelse_klaret", false)
      .not("paamindelse", "is", null).lte("paamindelse", plusDage(idag(), 14)).order("paamindelse").limit(12)
      .then(({ data }) => setL((data ?? []) as never[]));
  }, [profil]);
  if (!l.length) return <p className="muted small">Ingen påmindelser de næste 14 dage.</p>;
  return <ul className="enkel small">{l.map((x) => (
    <li key={x.id}><span className={x.paamindelse <= idag() ? "roed" : "muted"}>{kort(x.paamindelse)}</span> · <Link to={`/backbone/kunder/${x.kunde_id}?fane=journal`}>{x.kunder?.navn}</Link>: {x.tekst.length > 60 ? x.tekst.slice(0, 60) + " …" : x.tekst}</li>
  ))}</ul>;
}

/** Omsætning i år mod sidste år */
export function OmsaetningBoks() {
  const [d, setD] = useState<{ nu: number; foer: number; md: { nu: number; foer: number }[] } | null>(null);
  useEffect(() => {
    const y = new Date().getFullYear();
    Promise.all([hentOmsaetning(`${y}-01-01`, `${y}-12-31`), hentOmsaetning(`${y - 1}-01-01`, `${y - 1}-12-31`)]).then(([a, b]) => {
      const md = Array.from({ length: 12 }, (_, i) => { const m = String(i + 1).padStart(2, "0");
        return { nu: sum(a.filter((x) => x.dato.slice(5, 7) === m)), foer: sum(b.filter((x) => x.dato.slice(5, 7) === m)) }; });
      setD({ nu: sum(a), foer: sum(b), md });
    }).catch(() => setD(null));
  }, []);
  if (!d) return <p className="muted small">Indlæser …</p>;
  const maks = Math.max(1, ...d.md.map((m) => Math.max(m.nu, m.foer)));
  const pct = d.foer ? Math.round(((d.nu - d.foer) / d.foer) * 100) : null;
  return (
    <Link to="/backbone/omsaetning" className="boks-link omsaetningsgraf">
      <div className="row"><b>{kr(d.nu)} kr.</b><span className="muted small">faktureret og booket i år</span></div>
      <div className="small muted">Sidste år {kr(d.foer)} kr.{pct !== null && ` · ${pct >= 0 ? "+" : "−"}${Math.abs(pct)} %`}</div>
      <div className="minigraf" aria-hidden="true">{d.md.map((m, i) => (
        <span key={i} className="minigraf-md"><span className="del foer" style={{ height: `${(m.foer / maks) * 100}%` }} /><span className="del nu" style={{ height: `${(m.nu / maks) * 100}%` }} /></span>
      ))}</div>
    </Link>
  );
}

/** Min arbejdstid denne uge og flexsaldo */
export function MinArbejdstid() {
  const { profil } = useMe();
  const [d, setD] = useState<{ uge: number; norm: number; flex: number } | null | "ingen">(null);
  useEffect(() => {
    if (!profil) return;
    (async () => {
      const { data: a } = await supabase.from("arbejdstid_aftale").select("bruger_id, kontrakt_timer_uge, arbejdsdage, start_dato").eq("bruger_id", profil.id).maybeSingle();
      if (!a) { setD("ingen"); return; }
      const af = { ...(a as Aftale), kontrakt_timer_uge: Number((a as Aftale).kontrakt_timer_uge) };
      const fra = af.start_dato < plusDage(idag(), -400) ? plusDage(idag(), -400) : af.start_dato;
      const [{ data: p }, { data: f }] = await Promise.all([
        supabase.from("arbejdsperioder").select("id, bruger_id, dato, fra, til, note").eq("bruger_id", profil.id).gte("dato", fra),
        supabase.from("fravaer").select("id, bruger_id, type, fra, til, stedfortraeder_id, note").eq("bruger_id", profil.id).gte("til", fra)]);
      const per = (p ?? []) as Periode[], fr = (f ?? []) as Fravaer[];
      const m = mandag(idag());
      const u = sumFor(profil.id, m, idag(), per, fr, af);
      const flex = sumFor(profil.id, af.start_dato, plusDage(idag(), -1), per, fr, af).saldo + sumFor(profil.id, idag(), idag(), per, fr, af).arbejdet;
      setD({ uge: u.arbejdet, norm: u.normtid, flex });
    })();
  }, [profil]);
  void foersteIMd;
  if (d === null) return <p className="muted small">Indlæser …</p>;
  if (d === "ingen") return <p className="small"><Link to="/profil#arbejdstid">Udfyld dine arbejdsdage og timer</Link> for at bruge arbejdskalenderen.</p>;
  return (
    <Link to="/arbejdstid" className="boks-link">
      <div className="row"><b>{timer(d.uge)}</b><span className="muted small">denne uge · normtid {timer(d.norm)}</span></div>
      <div className="small">Flex-saldo <b className={d.flex < -0.004 ? "roed" : ""}>{saldoTekst(d.flex)}</b></div>
    </Link>
  );
}

/** Genveje */
export function Genveje() {
  const { har, roller } = useMe();
  const salg = har(...SALG_ROLLER);
  const tekst = har("journalist", "redaktor", "administrator");
  const [cms, setCms] = useState("");
  useEffect(() => { if (tekst) hentIndstillinger().then((i) => setCms(i.cms_url)); }, [tekst]);
  return (
    <div className="genveje" data-testid="genveje">
      {tekst && <Link className="btn btn-inline" to="/byline?ny=1">+ Ny tekst</Link>}
      {tekst && <Link className="btn-link" to="/byline?avis=alle&journalist=mig">Mine tekster</Link>}
      {tekst && <Link className="btn-link" to="/byline">Næste avis i Byline</Link>}
      {salg && <Link className="btn btn-inline" to="/backbone/aftaler/ny">+ Ny aftale</Link>}
      {salg && <Link className="btn btn-inline" to="/backbone/hurtig">+ Hurtig annonce</Link>}
      {salg && <Link className="btn-link" to="/backbone/kunder/ny">+ Ny kunde</Link>}
      {salg && <Link className="btn-link" to="/backbone/kunder/ny?emne=1">+ Nyt emne</Link>}
      <Link className="btn-link" to="/arbejdstid">Registrér arbejdstid</Link>
      {erIntern(roller) && <Link className="btn-link" to="/studio">Studio (billeder)</Link>}
      {tekst && cms && <a className="btn-link" href={cms} target="_blank" rel="noopener">Til hjemmesiden ↗</a>}
    </div>
  );
}

/** Onlineannoncer, der starter eller slutter inden for 14 dage */
export function OnlineSnart() {
  const [l, setL] = useState<{ id: string; kunde: string; hjemmeside: string; placering: string | null; fra: string; til: string }[] | null>(null);
  useEffect(() => { supabase.rpc("grafikerliste", { p_alle: false }).then(({ data }) => setL((data ?? []) as never[])); }, []);
  if (!l) return <p className="muted small">Indlæser …</p>;
  const graense = plusDage(idag(), 14);
  const starter = l.filter((x) => x.fra > idag() && x.fra <= graense), slutter = l.filter((x) => x.til >= idag() && x.til <= graense);
  if (!starter.length && !slutter.length) return <p className="muted small">Ingen onlineannoncer starter eller slutter de næste 14 dage.</p>;
  return (
    <div className="small">
      {starter.length > 0 && <><div className="muted">Starter</div><ul className="enkel">{starter.map((x) => <li key={"s" + x.id}>{kort(x.fra)} · {x.kunde} · {x.hjemmeside}{x.placering && ` · ${x.placering}`}</li>)}</ul></>}
      {slutter.length > 0 && <><div className="muted">Slutter</div><ul className="enkel">{slutter.map((x) => <li key={"e" + x.id}>{kort(x.til)} · {x.kunde} · {x.hjemmeside}</li>)}</ul></>}
      <Link to="/backbone/onlineannoncer">Åbn onlineannoncer →</Link>
    </div>
  );
}
