import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import { UGEDAGE, datoKort, fraInput, tidspunkt, tilInput } from "../format";
import GemBar from "../GemBar";
import IndstillingerFaner from "./IndstillingerFaner";

type Publikation = {
  id: string; kode: string; navn: string; type: string; har_print: boolean;
  udgivelsesdag: number | null; deadline_ugedag: number | null;
  deadline_klokken: string | null; deadline_uger_foer: number;
  spalter: number | null; sidehoejde_mm: number | null; standard_antal_sider: number;
};
type Udgave = {
  id: string; udgivelsesdato: string; deadline_afvigende: string | null;
  aflyst: boolean; note: string; deadline: string | null; uge: number | null; antal_sider: number | null; ny?: boolean;
};
type Tillaeg = {
  id: string; udgave_id: string; navn: string; deadline_afvigende: string | null;
  aflyst: boolean; note: string; ny?: boolean;
};

const UGER_FOER = [{ v: 0, t: "samme uge" }, { v: 1, t: "ugen før" }, { v: 2, t: "2 uger før" }];
const PUB_FELTER = ["udgivelsesdag", "deadline_ugedag", "deadline_klokken", "deadline_uger_foer", "spalter", "sidehoejde_mm", "standard_antal_sider"] as const;
const UDG_FELTER = ["udgivelsesdato", "deadline_afvigende", "aflyst", "note", "antal_sider"] as const;
const TIL_FELTER = ["navn", "deadline_afvigende", "aflyst", "note"] as const;

const klok = (t: string | null) => (t ?? "").slice(0, 5);
const pubAendret = (a: Publikation, b: Publikation) =>
  PUB_FELTER.some((k) => (k === "deadline_klokken" ? klok(a[k]) !== klok(b[k]) : a[k] !== b[k]));
const udgAendret = (a: Udgave, b: Udgave) => UDG_FELTER.some((k) => a[k] !== b[k]);
const tilAendret = (a: Tillaeg, b: Tillaeg) => TIL_FELTER.some((k) => a[k] !== b[k]);

/** Ugenummer (ISO) og standard-deadline for en dato, så nye/flyttede rækker viser rigtige tal før de gemmes. */
function isoUge(dato: string) {
  const d = new Date(dato + "T12:00:00Z");
  const dag = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dag + 3);
  const foersteTorsdag = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d.getTime() - foersteTorsdag.getTime()) / 864e5 - 3 + ((foersteTorsdag.getUTCDay() + 6) % 7)) / 7);
}
function isoAar(dato: string) {
  const d = new Date(dato + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3);
  return d.getUTCFullYear();
}
/** 45, eller 45-1 og 45-2 når der er flere ikke-aflyste udgaver i samme uge (samme regel som i databasen). */
function nummerering(rows: Udgave[]) {
  const grupper = new Map<string, Udgave[]>();
  for (const u of rows) {
    if (!u.udgivelsesdato || u.aflyst) continue;
    const k = `${isoAar(u.udgivelsesdato)}-${isoUge(u.udgivelsesdato)}`;
    grupper.set(k, [...(grupper.get(k) ?? []), u]);
  }
  const nr = new Map<string, string>();
  for (const u of rows) {
    if (!u.udgivelsesdato) continue;
    const uge = String(isoUge(u.udgivelsesdato));
    const g = u.aflyst ? [] : grupper.get(`${isoAar(u.udgivelsesdato)}-${uge}`) ?? [];
    if (g.length > 1) {
      const sorteret = [...g].sort((a, b) => a.udgivelsesdato.localeCompare(b.udgivelsesdato));
      nr.set(u.id, `${uge}-${sorteret.indexOf(u) + 1}`);
    } else nr.set(u.id, uge);
  }
  return nr;
}
function beregnDeadline(p: Publikation | undefined, dato: string) {
  if (!p || !p.deadline_ugedag || !p.deadline_klokken || !dato) return null;
  const d = new Date(dato + "T12:00:00Z");
  const isodow = ((d.getUTCDay() + 6) % 7) + 1;
  d.setUTCDate(d.getUTCDate() - (isodow - p.deadline_ugedag) - 7 * p.deadline_uger_foer);
  return fraInput(d.toISOString().slice(0, 10) + "T" + klok(p.deadline_klokken));
}

function fejltekst(msg: string) {
  if (msg.includes("foreign key"))
    return "En udgave har bookede annoncer og kan ikke slettes. Flyt eller aflys annoncerne først. Intet er slettet.";
  if (msg.includes("udgaver_publikation_id_udgivelsesdato_key") || msg.includes("duplicate key"))
    return "Der findes allerede en udgave på en af datoerne. Ret datoen, og prøv igen.";
  return "Noget kunne ikke gemmes. Siden er genindlæst, så du kan se, hvad der faktisk er gemt.";
}

export default function Indstillinger() {
  const [pubOrig, setPubOrig] = useState<Publikation[]>([]);
  const [pubs, setPubs] = useState<Publikation[]>([]);
  const [pubId, setPubId] = useState("");
  const [aar, setAar] = useState(new Date().getFullYear() + (new Date().getMonth() === 11 ? 1 : 0));
  const [udgOrig, setUdgOrig] = useState<Udgave[]>([]);
  const [udg, setUdg] = useState<Udgave[]>([]);
  const [tilOrig, setTilOrig] = useState<Tillaeg[]>([]);
  const [til, setTil] = useState<Tillaeg[]>([]);
  // Id'er på udgaver og tillæg, der er markeret til sletning (slettes først ved Gem)
  const [slet, setSlet] = useState<Set<string>>(new Set());
  const [gemmer, setGemmer] = useState(false);
  const [besked, setBesked] = useState<{ tekst: string; fejl: boolean } | null>(null);

  const hentPubs = useCallback(async () => {
    const { data, error } = await supabase.from("publikationer").select("*").order("navn");
    if (error) { setBesked({ tekst: "Kunne ikke hente publikationerne.", fejl: true }); return; }
    setPubOrig(data as Publikation[]); setPubs(data as Publikation[]);
    setPubId((cur) => cur || (data as Publikation[]).find((p) => p.udgivelsesdag)?.id || "");
  }, []);

  const hentUdg = useCallback(async () => {
    if (!pubId) return;
    const { data, error } = await supabase.from("udgaver")
      .select("id, udgivelsesdato, deadline_afvigende, aflyst, note, deadline, uge, antal_sider")
      .eq("publikation_id", pubId)
      .gte("udgivelsesdato", `${aar}-01-01`).lte("udgivelsesdato", `${aar}-12-31`)
      .order("udgivelsesdato");
    if (error) { setBesked({ tekst: "Kunne ikke hente udgaverne.", fejl: true }); return; }
    setUdgOrig(data as Udgave[]); setUdg(data as Udgave[]); setSlet(new Set());
    const ids = (data as Udgave[]).map((u) => u.id);
    const t = ids.length
      ? await supabase.from("tillaeg").select("id, udgave_id, navn, deadline_afvigende, aflyst, note").in("udgave_id", ids).order("oprettet")
      : { data: [], error: null };
    if (t.error) { setBesked({ tekst: "Kunne ikke hente tillæggene.", fejl: true }); return; }
    setTilOrig(t.data as Tillaeg[]); setTil(t.data as Tillaeg[]);
  }, [pubId, aar]);

  useEffect(() => { hentPubs(); }, [hentPubs]);
  useEffect(() => { hentUdg(); }, [hentUdg]);

  const pOrig = useMemo(() => new Map(pubOrig.map((p) => [p.id, p])), [pubOrig]);
  const uOrig = useMemo(() => new Map(udgOrig.map((u) => [u.id, u])), [udgOrig]);
  const aendredePubs = pubs.filter((p) => pOrig.has(p.id) && pubAendret(pOrig.get(p.id)!, p));
  const nyeUdg = udg.filter((u) => u.ny);
  const sletUdg = udg.filter((u) => slet.has(u.id));
  const aendredeUdg = udg.filter((u) => !u.ny && !slet.has(u.id) && uOrig.has(u.id) && udgAendret(uOrig.get(u.id)!, u));
  const tOrig = useMemo(() => new Map(tilOrig.map((t) => [t.id, t])), [tilOrig]);
  const tilSlettes = (t: Tillaeg) => slet.has(t.id) || slet.has(t.udgave_id);
  const nyeTil = til.filter((t) => t.ny && !slet.has(t.udgave_id));
  // Tillæg, der selv er markeret. Slettes udgaven, følger dens tillæg automatisk med i databasen.
  const sletTil = til.filter((t) => slet.has(t.id) && !slet.has(t.udgave_id));
  const aendredeTil = til.filter((t) => !t.ny && !tilSlettes(t) && tOrig.has(t.id) && tilAendret(tOrig.get(t.id)!, t));
  const antal = aendredePubs.length + nyeUdg.length + aendredeUdg.length + sletUdg.length
    + nyeTil.length + aendredeTil.length + sletTil.length;
  const numre = useMemo(() => nummerering(udg.filter((u) => !slet.has(u.id))), [udg, slet]);
  const aktivPub = pubs.find((p) => p.id === pubId);

  const retPub = (id: string, ae: Partial<Publikation>) => { setBesked(null); setPubs((l) => l.map((p) => (p.id === id ? { ...p, ...ae } : p))); };
  const retUdg = (id: string, ae: Partial<Udgave>) => { setBesked(null); setUdg((l) => l.map((u) => (u.id === id ? { ...u, ...ae } : u))); };

  const retTil = (id: string, ae: Partial<Tillaeg>) => { setBesked(null); setTil((l) => l.map((t) => (t.id === id ? { ...t, ...ae } : t))); };
  function tilfoejTillaeg(udgaveId: string) {
    setBesked(null);
    setTil((l) => [...l, { id: "ny-" + crypto.randomUUID(), udgave_id: udgaveId, navn: "", deadline_afvigende: null, aflyst: false, note: "", ny: true }]);
  }

  function markerUdgave(u: Udgave) {
    if (slet.has(u.id)) { setSlet((s) => { const n = new Set(s); n.delete(u.id); return n; }); return; }
    const antalTil = til.filter((t) => t.udgave_id === u.id && !t.ny).length;
    const hvad = `Udgave ${numre.get(u.id) ?? ""} (${datoKort(uOrig.get(u.id)?.udgivelsesdato ?? u.udgivelsesdato)})`
      + (antalTil ? ` og ${antalTil} tillæg` : "");
    if (!window.confirm(`Er du helt sikker?\n\n${hvad} bliver slettet, når du trykker "Gem ændringer".`)) return;
    setBesked(null);
    setSlet((s) => new Set(s).add(u.id));
  }
  function markerTillaeg(t: Tillaeg) {
    if (slet.has(t.id)) { setSlet((s) => { const n = new Set(s); n.delete(t.id); return n; }); return; }
    const navn = tOrig.get(t.id)?.navn || t.navn;
    if (!window.confirm(`Er du helt sikker?\n\nTillægget "${navn}" bliver slettet, når du trykker "Gem ændringer".`)) return;
    setBesked(null);
    setSlet((s) => new Set(s).add(t.id));
  }

  function tilfoej() {
    setBesked(null);
    setUdg((l) => [...l, {
      id: "ny-" + crypto.randomUUID(), udgivelsesdato: "", deadline_afvigende: null,
      aflyst: false, note: "", deadline: null, uge: null, antal_sider: null, ny: true,
    }]);
  }

  function skiftVisning(fn: () => void) {
    if (antal > 0 && !window.confirm("Du har ændringer, der ikke er gemt. Vil du kassere dem?")) return;
    fn();
  }

  async function gem() {
    if (nyeUdg.some((u) => !u.udgivelsesdato) || aendredeUdg.some((u) => !u.udgivelsesdato)) {
      setBesked({ tekst: "Alle udgaver skal have en udgivelsesdato.", fejl: true }); return;
    }
    if ([...nyeTil, ...aendredeTil].some((t) => !t.navn.trim())) {
      setBesked({ tekst: "Alle tillæg skal have et navn, fx Havetillæg.", fejl: true }); return;
    }
    const datoer = udg.filter((u) => !slet.has(u.id)).map((u) => u.udgivelsesdato);
    if (new Set(datoer).size !== datoer.length) {
      setBesked({ tekst: "To udgaver har samme dato. Ret den ene, og prøv igen.", fejl: true }); return;
    }
    setGemmer(true);
    let fejl: string | null = null;
    // Sletninger først, så en dato kan genbruges af en anden udgave i samme gemning
    if (sletTil.length) {
      const { error } = await supabase.from("tillaeg").delete().in("id", sletTil.map((t) => t.id));
      if (error) fejl = error.message;
    }
    if (!fejl && sletUdg.length) {
      const { error } = await supabase.from("udgaver").delete().in("id", sletUdg.map((u) => u.id));
      if (error) fejl = error.message;
    }
    for (const p of fejl ? [] : aendredePubs) {
      const { error } = await supabase.from("publikationer").update({
        udgivelsesdag: p.udgivelsesdag, deadline_ugedag: p.deadline_ugedag,
        deadline_klokken: p.deadline_klokken, deadline_uger_foer: p.deadline_uger_foer,
        spalter: p.spalter, sidehoejde_mm: p.sidehoejde_mm, standard_antal_sider: p.standard_antal_sider,
      }).eq("id", p.id);
      if (error) { fejl = error.message; break; }
    }
    for (const u of fejl ? [] : aendredeUdg) {
      const { error } = await supabase.from("udgaver").update({
        udgivelsesdato: u.udgivelsesdato, deadline_afvigende: u.deadline_afvigende, aflyst: u.aflyst, note: u.note, antal_sider: u.antal_sider,
      }).eq("id", u.id);
      if (error) { fejl = error.message; break; }
    }
    if (!fejl && nyeUdg.length) {
      const { error } = await supabase.from("udgaver").insert(nyeUdg.map((u) => ({
        publikation_id: pubId, udgivelsesdato: u.udgivelsesdato,
        deadline_afvigende: u.deadline_afvigende, aflyst: u.aflyst, note: u.note, antal_sider: u.antal_sider,
      })));
      if (error) fejl = error.message;
    }
    for (const t of fejl ? [] : aendredeTil) {
      const { error } = await supabase.from("tillaeg").update({
        navn: t.navn.trim(), deadline_afvigende: t.deadline_afvigende, aflyst: t.aflyst, note: t.note,
      }).eq("id", t.id);
      if (error) { fejl = error.message; break; }
    }
    if (!fejl && nyeTil.length) {
      const { error } = await supabase.from("tillaeg").insert(nyeTil.map((t) => ({
        udgave_id: t.udgave_id, navn: t.navn.trim(), deadline_afvigende: t.deadline_afvigende, aflyst: t.aflyst, note: t.note,
      })));
      if (error) fejl = error.message;
    }
    await hentPubs(); await hentUdg();
    setBesked(fejl ? { tekst: fejltekst(fejl), fejl: true } : { tekst: "Alle ændringer er gemt.", fejl: false });
    setGemmer(false);
  }

  async function opretAar() {
    if (antal > 0) { setBesked({ tekst: "Gem eller fortryd dine ændringer først.", fejl: true }); return; }
    const { data, error } = await supabase.rpc("opret_udgaver", { p_publikation_id: pubId, p_aar: aar });
    setBesked(error ? { tekst: "Udgaverne kunne ikke oprettes.", fejl: true }
      : { tekst: data ? `${data} udgaver oprettet for ${aar}.` : `Alle udgaver for ${aar} findes allerede.`, fejl: false });
    hentUdg();
  }

  return (
    <>
      <IndstillingerFaner />
      <h1>Publikationer og udgaver</h1>
      <p className="muted">Kun administratorer kan se og ændre indstillinger. Ændringer gemmes først, når du trykker <strong>Gem ændringer</strong>.</p>

      <h2>Publikationer</h2>
      {pubs.map((p) => p.har_print ? (
        <div key={p.id} className={`panel ${pOrig.has(p.id) && pubAendret(pOrig.get(p.id)!, p) ? "aendret" : ""}`}>
          <strong>{p.navn}</strong>
          <div className="row wrap" style={{ marginTop: "0.8rem" }}>
            <label className="inline">Udkommer
              <select value={p.udgivelsesdag ?? ""} onChange={(e) => retPub(p.id, { udgivelsesdag: +e.target.value })}>
                {UGEDAGE.slice(1).map((d, i) => <option key={i} value={i + 1}>{d}</option>)}
              </select>
            </label>
            <label className="inline">Materiale-deadline
              <select value={p.deadline_ugedag ?? ""} onChange={(e) => retPub(p.id, { deadline_ugedag: +e.target.value })}>
                {UGEDAGE.slice(1).map((d, i) => <option key={i} value={i + 1}>{d}</option>)}
              </select>
            </label>
            <label className="inline">kl.
              <input type="time" value={klok(p.deadline_klokken)} onChange={(e) => retPub(p.id, { deadline_klokken: e.target.value })} />
            </label>
            <select aria-label="Hvilken uge" value={p.deadline_uger_foer} onChange={(e) => retPub(p.id, { deadline_uger_foer: +e.target.value })}>
              {UGER_FOER.map((u) => <option key={u.v} value={u.v}>{u.t}</option>)}
            </select>
          </div>
          <div className="row wrap" style={{ marginTop: "0.6rem" }}>
            <label className="inline">Sideformat
              <input type="number" min={1} max={20} style={{ width: "4rem" }} value={p.spalter ?? ""} aria-label="Spalter"
                onChange={(e) => retPub(p.id, { spalter: e.target.value ? Number(e.target.value) : null })} /> spalter ×
              <input type="number" min={50} max={1000} style={{ width: "5rem" }} value={p.sidehoejde_mm ?? ""} aria-label="Sidehøjde i mm"
                onChange={(e) => retPub(p.id, { sidehoejde_mm: e.target.value ? Number(e.target.value) : null })} /> mm
            </label>
            <label className="inline">Normalt antal sider
              <input type="number" min={4} max={96} step={2} style={{ width: "4.5rem" }} value={p.standard_antal_sider}
                onChange={(e) => retPub(p.id, { standard_antal_sider: Number(e.target.value) || 12 })} />
            </label>
          </div>
          <p className="muted small">Deadline gælder alle udgaver uden afvigende deadline. "Udkommer" bruges, når der oprettes udgaver for et nyt år. Sideformatet bruges til at regne kvantumrabat ud (andel af en hel side).</p>
        </div>
      ) : (
        <div key={p.id} className="panel">
          <strong>{p.navn}</strong> <span className="muted">· kun web. Deadlines for online følger aftalens fra-dato.</span>
        </div>
      ))}

      <h2>Udgaver</h2>
      <div className="panel">
        <div className="row wrap">
          {pubs.filter((p) => p.udgivelsesdag).length > 1 && (
            <select value={pubId} onChange={(e) => skiftVisning(() => setPubId(e.target.value))}>
              {pubs.filter((p) => p.udgivelsesdag).map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}
            </select>
          )}
          <button className="btn-link" onClick={() => skiftVisning(() => setAar(aar - 1))}>← {aar - 1}</button>
          <strong>{aar}</strong>
          <button className="btn-link" onClick={() => skiftVisning(() => setAar(aar + 1))}>{aar + 1} →</button>
          <div className="spacer" />
          <button className="btn-link" onClick={tilfoej}>+ Tilføj udgave</button>
          <button className="btn btn-inline" onClick={opretAar}>Opret alle udgaver for {aar}</button>
        </div>
        {udg.length === 0 ? (
          <p className="muted">Ingen udgaver i {aar}.</p>
        ) : (
          <div className="table-wrap scroll">
            <table className="table kort">
              <thead>
                <tr><th>Nr.</th><th>Udkommer</th><th>Sider</th><th>Deadline</th><th>Afvigende deadline</th><th className="c">Aflyst</th><th>Note</th><th /></tr>
              </thead>
              <tbody>
                {udg.map((u) => {
                  const o = uOrig.get(u.id);
                  const aendret = !u.ny && o && udgAendret(o, u);
                  const datoFlyttet = !u.ny && o && o.udgivelsesdato !== u.udgivelsesdato;
                  const deadline = u.deadline_afvigende
                    ?? (u.ny || datoFlyttet ? beregnDeadline(aktivPub, u.udgivelsesdato) : u.deadline);
                  const tillaeg = til.filter((t) => t.udgave_id === u.id);
                  return (
                    <Fragment key={u.id}>
                    <tr className={slet.has(u.id) ? "slettes" : u.ny ? "ny" : aendret ? "aendret" : u.aflyst ? "inaktiv" : u.deadline_afvigende ? "afviger" : ""}>
                      <td className="nowrap kort-titel"><strong>{numre.get(u.id) ?? "–"}</strong></td>
                      <td data-label="Udkommer">
                        <input type="date" value={u.udgivelsesdato} aria-label="Udgivelsesdato"
                          onChange={(e) => retUdg(u.id, { udgivelsesdato: e.target.value })} />
                        {u.udgivelsesdato && <div className="small muted">{datoKort(u.udgivelsesdato)}</div>}
                      </td>
                      <td data-label="Sider">
                        <input type="number" min={4} max={96} step={2} style={{ width: "4.2rem" }} aria-label="Antal sider"
                          value={u.antal_sider ?? ""} placeholder={String(aktivPub?.standard_antal_sider ?? 12)}
                          onChange={(e) => retUdg(u.id, { antal_sider: e.target.value ? Number(e.target.value) : null })} />
                      </td>
                      <td className="nowrap" data-label="Deadline">{tidspunkt(deadline)}</td>
                      <td data-label="Afvigende deadline">
                        <input type="datetime-local" value={tilInput(u.deadline_afvigende)} aria-label="Afvigende deadline"
                          onChange={(e) => retUdg(u.id, { deadline_afvigende: fraInput(e.target.value) })} />
                        {u.deadline_afvigende && (
                          <button className="btn-link small" onClick={() => retUdg(u.id, { deadline_afvigende: null })}>Nulstil</button>
                        )}
                      </td>
                      <td className="c" data-label="Aflyst">
                        <input type="checkbox" checked={u.aflyst} aria-label="Aflyst" onChange={(e) => retUdg(u.id, { aflyst: e.target.checked })} />
                      </td>
                      <td data-label="Note">
                        <input value={u.note} placeholder="fx Påske" aria-label="Note" onChange={(e) => retUdg(u.id, { note: e.target.value })} />
                        {u.ny && <button className="btn-link small" onClick={() => setUdg((l) => l.filter((x) => x.id !== u.id))}>Fjern</button>}
                      </td>
                      <td className="nowrap kort-handling">
                        <button className="btn-link small" disabled={!!u.ny || slet.has(u.id)}
                          title={u.ny ? "Gem udgaven først" : "Tilføj et tillæg til denne udgave"}
                          onClick={() => tilfoejTillaeg(u.id)}>+ Tillæg</button>
                        {!u.ny && (
                          <button className="btn-link small danger" onClick={() => markerUdgave(u)}>
                            {slet.has(u.id) ? "Fortryd sletning" : "Slet"}
                          </button>
                        )}
                      </td>
                    </tr>
                    {tillaeg.map((t) => {
                      const tAendret = !t.ny && tOrig.has(t.id) && tilAendret(tOrig.get(t.id)!, t);
                      return (
                        <tr key={t.id} className={`tillaeg ${tilSlettes(t) ? "slettes" : t.ny ? "ny" : tAendret ? "aendret" : t.aflyst ? "inaktiv" : t.deadline_afvigende ? "afviger" : ""}`}>
                          <td className="kort-skjul" />
                          <td className="kort-titel">
                            <span className="small muted">Tillæg</span>
                            <input value={t.navn} placeholder="fx Havetillæg" aria-label="Tillæggets navn"
                              onChange={(e) => retTil(t.id, { navn: e.target.value })} />
                          </td>
                          <td className="kort-skjul" />
                          <td className="nowrap" data-label="Deadline">{tidspunkt(t.deadline_afvigende ?? deadline)}</td>
                          <td data-label="Afvigende deadline">
                            <input type="datetime-local" value={tilInput(t.deadline_afvigende)} aria-label="Tillæggets afvigende deadline"
                              onChange={(e) => retTil(t.id, { deadline_afvigende: fraInput(e.target.value) })} />
                            {t.deadline_afvigende && (
                              <button className="btn-link small" onClick={() => retTil(t.id, { deadline_afvigende: null })}>Samme som avisen</button>
                            )}
                          </td>
                          <td className="c" data-label="Aflyst">
                            <input type="checkbox" checked={t.aflyst} aria-label="Tillæg aflyst" onChange={(e) => retTil(t.id, { aflyst: e.target.checked })} />
                          </td>
                          <td data-label="Note">
                            <input value={t.note} aria-label="Note til tillæg" onChange={(e) => retTil(t.id, { note: e.target.value })} />
                          </td>
                          <td className="kort-handling">
                            {t.ny && <button className="btn-link small" onClick={() => setTil((l) => l.filter((x) => x.id !== t.id))}>Fjern</button>}
                            {!t.ny && !slet.has(t.udgave_id) && (
                              <button className="btn-link small danger" onClick={() => markerTillaeg(t)}>
                                {slet.has(t.id) ? "Fortryd sletning" : "Slet"}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <GemBar antal={antal} gemmer={gemmer} besked={besked?.tekst ?? null} fejl={!!besked?.fejl}
        onGem={gem} onFortryd={() => { setPubs(pubOrig); setUdg(udgOrig); setTil(tilOrig); setSlet(new Set()); setBesked(null); }} />
    </>
  );
}
