import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import GemBar from "../GemBar";
import IndstillingerFaner from "./IndstillingerFaner";
import { datoKort } from "../format";

type Pub = { id: string; navn: string; har_print: boolean; spalter: number | null; sidehoejde_mm: number | null };
type Placering = { id: string; navn: string; type: "prisklasse" | "sidenavn"; foelger_id: string | null; raekkefoelge: number; aktiv: boolean };
type Pris = { id: string; placering_id: string | null; udgave_id: string | null; mm_pris: number; gyldig_fra: string };
type Udgave = { id: string; udgivelsesdato: string };
type NyUdgavepris = { id: string; udgave_id: string; placering_id: string; mm_pris: string };
type Beregning = {
  mm_pris: number; pris_kilde: string; spaltemm: number; andel_af_side: number; brutto: number;
  kvantum_navn: string | null; kvantum_rabat: number; kunde_rabat: number; samlet_rabat: number; rabat_kr: number; netto: number;
};

const START = "2000-01-01";
const idag = () => new Date().toISOString().slice(0, 10);
const forsteNaesteMaaned = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString("sv-SE"); };
const kr = (n: number) => n.toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tal = (s: string) => Number(s.replace(",", "."));
const fraTekst = (d: string) => (d <= START ? "fra start" : `fra ${datoKort(d)} ${d.slice(0, 4)}`);

export default function Priser() {
  const [pubs, setPubs] = useState<Pub[]>([]);
  const [pubId, setPubId] = useState("");
  const [placeringer, setPlaceringer] = useState<Placering[]>([]);
  const [priser, setPriser] = useState<Pris[]>([]);
  const [udgaver, setUdgaver] = useState<Udgave[]>([]);
  // Kladder
  const [nyPris, setNyPris] = useState<Record<string, { pris: string; fra: string }>>({});
  const [fjernSaerpris, setFjernSaerpris] = useState<Set<string>>(new Set());
  const [nyeUdgavepriser, setNyeUdgavepriser] = useState<NyUdgavepris[]>([]);
  const [sletPriser, setSletPriser] = useState<Set<string>>(new Set());
  const [gemmer, setGemmer] = useState(false);
  const [besked, setBesked] = useState<{ tekst: string; fejl: boolean } | null>(null);

  useEffect(() => {
    supabase.from("publikationer").select("id, navn, har_print, spalter, sidehoejde_mm").order("navn").then(({ data }) => {
      const l = ((data ?? []) as Pub[]).filter((p) => p.har_print);
      setPubs(l);
      if (l[0]) setPubId(l[0].id);
    });
  }, []);

  const hent = useCallback(async () => {
    if (!pubId) return;
    const [pl, pr, ud] = await Promise.all([
      supabase.from("placeringer").select("id, navn, type, foelger_id, raekkefoelge, aktiv").eq("publikation_id", pubId).order("raekkefoelge"),
      supabase.from("priser").select("*").order("gyldig_fra"),
      supabase.from("udgaver").select("id, udgivelsesdato").eq("publikation_id", pubId).gte("udgivelsesdato", idag()).order("udgivelsesdato").limit(120),
    ]);
    if (pl.error || pr.error) { setBesked({ tekst: "Kunne ikke hente priserne.", fejl: true }); return; }
    const pls = pl.data as Placering[];
    const ids = new Set(pls.map((p) => p.id));
    const uds = (ud.data ?? []) as Udgave[];
    const udIds = new Set(uds.map((u) => u.id));
    setPlaceringer(pls);
    // Generelle priser for publikationens placeringer, og udgavepriser for kommende udgaver
    setPriser(((pr.data ?? []) as Pris[]).map((p) => ({ ...p, mm_pris: Number(p.mm_pris) }))
      .filter((p) => p.udgave_id ? udIds.has(p.udgave_id) : ids.has(p.placering_id ?? "")));
    setUdgaver(uds);
    setNyPris({}); setFjernSaerpris(new Set()); setNyeUdgavepriser([]); setSletPriser(new Set());
  }, [pubId]);
  useEffect(() => { hent(); }, [hent]);

  const pub = pubs.find((p) => p.id === pubId);
  const helside = pub?.spalter && pub?.sidehoejde_mm ? pub.spalter * pub.sidehoejde_mm : null;
  const navn = useMemo(() => new Map(placeringer.map((p) => [p.id, p.navn])), [placeringer]);
  const udgaveDato = useMemo(() => new Map(udgaver.map((u) => [u.id, u.udgivelsesdato])), [udgaver]);

  const generelle = (plId: string) => priser.filter((p) => p.placering_id === plId && !p.udgave_id);
  const nuvaerende = (plId: string) => generelle(plId).filter((p) => p.gyldig_fra <= idag()).sort((a, b) => b.gyldig_fra.localeCompare(a.gyldig_fra))[0];
  const kommende = (plId: string) => generelle(plId).filter((p) => p.gyldig_fra > idag());
  /** Pris i dag, også for et sidenavn uden særpris (følger sin prisklasse) */
  const effektiv = (pl: Placering, dybde = 0): { pris: number; fra: string } | null => {
    const n = nuvaerende(pl.id);
    if (n && !fjernSaerpris.has(pl.id)) return { pris: n.mm_pris, fra: pl.navn };
    const f = placeringer.find((x) => x.id === pl.foelger_id);
    return f && dybde < 5 ? effektiv(f, dybde + 1) : null;
  };
  const udgavepriser = priser.filter((p) => p.udgave_id);

  const antalNye = Object.values(nyPris).filter((v) => v.pris.trim() !== "").length;
  const antal = antalNye + fjernSaerpris.size + nyeUdgavepriser.length + sletPriser.size;

  function saetNy(plId: string, felt: "pris" | "fra", v: string) {
    setBesked(null);
    setNyPris((n) => ({ ...n, [plId]: { pris: n[plId]?.pris ?? "", fra: n[plId]?.fra ?? (generelle(plId).length ? forsteNaesteMaaned() : START), [felt]: v } }));
  }

  async function gem() {
    for (const [plId, v] of Object.entries(nyPris)) {
      if (v.pris.trim() === "") continue;
      if (isNaN(tal(v.pris)) || tal(v.pris) < 0) { setBesked({ tekst: `Prisen for ${navn.get(plId)} skal være et tal.`, fejl: true }); return; }
    }
    for (const u of nyeUdgavepriser) {
      if (!u.udgave_id || u.mm_pris.trim() === "" || isNaN(tal(u.mm_pris))) { setBesked({ tekst: "Udfyld udgave og mm-pris for alle udgavepriser.", fejl: true }); return; }
    }
    setGemmer(true);
    let fejl: string | null = null;
    if (sletPriser.size) {
      const { error } = await supabase.from("priser").delete().in("id", [...sletPriser]);
      if (error) fejl = "Noget kunne ikke slettes.";
    }
    for (const plId of fejl ? [] : fjernSaerpris) {
      const { error } = await supabase.from("priser").delete().eq("placering_id", plId).is("udgave_id", null);
      if (error) { fejl = "Særprisen kunne ikke fjernes."; break; }
    }
    for (const [plId, v] of fejl ? [] : Object.entries(nyPris)) {
      if (v.pris.trim() === "") continue;
      const fra = generelle(plId).length ? v.fra : START;
      // Samme dato erstatter en eventuel pris, der allerede står på datoen
      await supabase.from("priser").delete().eq("placering_id", plId).is("udgave_id", null).eq("gyldig_fra", fra);
      const { error } = await supabase.from("priser").insert({ placering_id: plId, mm_pris: tal(v.pris), gyldig_fra: fra });
      if (error) { fejl = `Prisen for ${navn.get(plId)} kunne ikke gemmes.`; break; }
    }
    if (!fejl && nyeUdgavepriser.length) {
      const { error } = await supabase.from("priser").insert(nyeUdgavepriser.map((u) => ({
        udgave_id: u.udgave_id, placering_id: u.placering_id || null, mm_pris: tal(u.mm_pris), gyldig_fra: START,
      })));
      if (error) fejl = error.message.includes("priser_entydig") ? "Der findes allerede en pris for den placering i den udgave." : "Udgaveprisen kunne ikke gemmes.";
    }
    await hent();
    setBesked(fejl ? { tekst: fejl, fejl: true } : { tekst: "Alle ændringer er gemt.", fejl: false });
    setGemmer(false);
  }

  const rk = (pl: Placering) => {
    const n = nuvaerende(pl.id), k = kommende(pl.id), e = effektiv(pl);
    const erSidenavn = pl.type === "sidenavn";
    const harSaerpris = generelle(pl.id).length > 0 && !fjernSaerpris.has(pl.id);
    const ny = nyPris[pl.id];
    const visNyFelt = !erSidenavn || harSaerpris || ny !== undefined;
    return (
      <tr key={pl.id} className={fjernSaerpris.has(pl.id) ? "slettes" : ny?.pris ? "aendret" : pl.aktiv ? "" : "inaktiv"}>
        <td className="kort-titel"><strong>{pl.navn}</strong>
          {erSidenavn && <div className="small muted">{harSaerpris ? "Særpris" : `Følger ${navn.get(pl.foelger_id ?? "") ?? "–"}`}</div>}</td>
        <td data-label="mm-pris nu" className="nowrap">
          {e ? <>{kr(e.pris)} kr.{erSidenavn && !harSaerpris && <span className="muted small"> (som {e.fra})</span>}</> : <span className="muted">Ingen pris</span>}
          {!erSidenavn && n && n.gyldig_fra > START && <div className="small muted">{fraTekst(n.gyldig_fra)}</div>}
          {k.map((x) => <div key={x.id} className="small muted">{kr(x.mm_pris)} kr. {fraTekst(x.gyldig_fra)}
            <button className="btn-link small danger" onClick={() => { setBesked(null); setSletPriser((s) => { const z = new Set(s); if (z.has(x.id)) z.delete(x.id); else z.add(x.id); return z; }); }}>
              {sletPriser.has(x.id) ? "Fortryd" : "Slet"}</button></div>)}
        </td>
        <td data-label="Helside" className="nowrap">{e && helside ? `${kr(e.pris * helside)} kr.` : "–"}</td>
        <td data-label="Ny mm-pris" className="nowrap">
          {visNyFelt ? (
            <><input inputMode="decimal" style={{ width: "6rem" }} placeholder={n ? "uændret" : "kr. pr. mm"} aria-label={`Ny mm-pris for ${pl.navn}`}
              value={ny?.pris ?? ""} onChange={(e) => saetNy(pl.id, "pris", e.target.value)} /> kr.</>
          ) : (
            <button className="btn-link small" onClick={() => saetNy(pl.id, "pris", "")}>Giv særpris</button>
          )}
        </td>
        <td data-label="Fra dato">
          {visNyFelt && (generelle(pl.id).length
            ? <input type="date" value={ny?.fra ?? forsteNaesteMaaned()} aria-label={`Ny pris for ${pl.navn} gælder fra`} onChange={(e) => saetNy(pl.id, "fra", e.target.value)} />
            : <span className="muted small">med det samme</span>)}
          {erSidenavn && harSaerpris && (
            <button className="btn-link small danger" onClick={() => {
              if (!fjernSaerpris.has(pl.id) && !window.confirm(`Er du helt sikker?\n\nSærprisen for ${pl.navn} bliver fjernet, når du trykker "Gem ændringer". Siden koster derefter det samme som ${navn.get(pl.foelger_id ?? "")}.`)) return;
              setBesked(null);
              setFjernSaerpris((s) => { const z = new Set(s); if (z.has(pl.id)) z.delete(pl.id); else z.add(pl.id); return z; });
            }}>{fjernSaerpris.has(pl.id) ? "Fortryd" : "Fjern særpris"}</button>
          )}
        </td>
      </tr>
    );
  };

  return (
    <>
      <IndstillingerFaner />
      <h1>Priser</h1>
      <p className="muted">
        Priserne er pr. spaltemillimeter. Prisen følger den placering, kunden har købt, ikke hvor annoncen ender i avisen.
        En ny pris gælder fra den dato, du vælger. Uger før datoen og fakturaer, der allerede er lavet, ændres aldrig.
      </p>
      {pubs.length > 1 && (
        <select value={pubId} onChange={(e) => setPubId(e.target.value)} aria-label="Publikation">{pubs.map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}</select>
      )}
      {pub && !helside && <p className="notice">Sideformatet mangler. Udfyld spalter og sidehøjde under Publikationer og udgaver.</p>}

      <h2>Placeringer</h2>
      <div className="table-wrap">
        <table className="table kort">
          <thead><tr><th>Placering</th><th>mm-pris nu</th><th>Helside{helside ? ` (${pub!.spalter} × ${pub!.sidehoejde_mm} mm)` : ""}</th><th>Ny mm-pris</th><th>Fra dato</th></tr></thead>
          <tbody>{placeringer.filter((p) => p.type === "prisklasse").map(rk)}</tbody>
        </table>
      </div>

      <RubrikPris />

      <h2>Navngivne sider</h2>
      <p className="muted small">Koster som udgangspunkt det samme som den placering, de følger. Giv en særpris, hvis en side skal koste noget andet.</p>
      <div className="table-wrap">
        <table className="table kort">
          <thead><tr><th>Side</th><th>mm-pris nu</th><th>Helside</th><th>Særpris</th><th>Fra dato</th></tr></thead>
          <tbody>{placeringer.filter((p) => p.type === "sidenavn").map(rk)}</tbody>
        </table>
      </div>

      <h2>Priser for en bestemt udgave</h2>
      <p className="muted small">Fx en jule- eller jubilæumsudgave. Gælder kun den valgte udgave og går forud for de almindelige priser.</p>
      <div className="table-wrap">
        <table className="table kort">
          <thead><tr><th>Udgave</th><th>Placering</th><th>mm-pris</th><th /></tr></thead>
          <tbody>
            {udgavepriser.map((p) => (
              <tr key={p.id} className={sletPriser.has(p.id) ? "slettes" : ""}>
                <td className="kort-titel">{udgaveDato.get(p.udgave_id!) ? datoKort(udgaveDato.get(p.udgave_id!)!) : "Tidligere udgave"}</td>
                <td data-label="Placering">{p.placering_id ? navn.get(p.placering_id) : "Alle placeringer"}</td>
                <td data-label="mm-pris">{kr(p.mm_pris)} kr.</td>
                <td className="kort-handling"><button className="btn-link small danger" onClick={() => {
                  if (!sletPriser.has(p.id) && !window.confirm("Er du helt sikker?\n\nUdgaveprisen bliver slettet, når du trykker \"Gem ændringer\".")) return;
                  setBesked(null);
                  setSletPriser((s) => { const z = new Set(s); if (z.has(p.id)) z.delete(p.id); else z.add(p.id); return z; });
                }}>{sletPriser.has(p.id) ? "Fortryd" : "Slet"}</button></td>
              </tr>
            ))}
            {nyeUdgavepriser.map((u) => (
              <tr key={u.id} className="ny">
                <td className="kort-titel"><select value={u.udgave_id} aria-label="Udgave" onChange={(e) => setNyeUdgavepriser((l) => l.map((x) => x.id === u.id ? { ...x, udgave_id: e.target.value } : x))}>
                  <option value="">Vælg udgave</option>{udgaver.map((x) => <option key={x.id} value={x.id}>{datoKort(x.udgivelsesdato)} {x.udgivelsesdato.slice(0, 4)}</option>)}</select></td>
                <td data-label="Placering"><select value={u.placering_id} aria-label="Placering" onChange={(e) => setNyeUdgavepriser((l) => l.map((x) => x.id === u.id ? { ...x, placering_id: e.target.value } : x))}>
                  <option value="">Alle placeringer</option>{placeringer.map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}</select></td>
                <td data-label="mm-pris"><input inputMode="decimal" style={{ width: "6rem" }} value={u.mm_pris} aria-label="mm-pris for udgaven"
                  onChange={(e) => setNyeUdgavepriser((l) => l.map((x) => x.id === u.id ? { ...x, mm_pris: e.target.value } : x))} /> kr.</td>
                <td className="kort-handling"><button className="btn-link small" onClick={() => setNyeUdgavepriser((l) => l.filter((x) => x.id !== u.id))}>Fjern</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p><button className="btn-link" onClick={() => { setBesked(null); setNyeUdgavepriser((l) => [...l, { id: crypto.randomUUID(), udgave_id: "", placering_id: "", mm_pris: "" }]); }}>+ Pris for en udgave</button></p>

      <PrøvPris placeringer={placeringer} udgaver={udgaver} ugemt={antal > 0} />

      <GemBar antal={antal} gemmer={gemmer} besked={besked?.tekst ?? null} fejl={!!besked?.fejl}
        onGem={gem} onFortryd={() => { setNyPris({}); setFjernSaerpris(new Set()); setNyeUdgavepriser([]); setSletPriser(new Set()); setBesked(null); }} />
    </>
  );
}

function PrøvPris({ placeringer, udgaver, ugemt }: { placeringer: Placering[]; udgaver: Udgave[]; ugemt: boolean }) {
  const [pl, setPl] = useState("");
  const [spalter, setSpalter] = useState("2");
  const [hoejde, setHoejde] = useState("200");
  const [udgave, setUdgave] = useState("");
  const [rabat, setRabat] = useState("0");
  const [res, setRes] = useState<Beregning | null>(null);
  const [fejl, setFejl] = useState<string | null>(null);

  useEffect(() => { if (!pl && placeringer.length) setPl(placeringer.find((p) => p.navn === "Fri placering")?.id ?? placeringer[0].id); }, [placeringer, pl]);

  async function beregn() {
    setFejl(null); setRes(null);
    const dato = udgaver.find((u) => u.id === udgave)?.udgivelsesdato ?? idag();
    const { data, error } = await supabase.rpc("beregn_pris", {
      p_placering_id: pl, p_spalter: Number(spalter), p_hoejde_mm: tal(hoejde), p_dato: dato,
      p_udgave_id: udgave || null, p_kunderabat: tal(rabat || "0"),
    });
    if (error) setFejl(error.message.includes("ingen pris") ? "Der er ingen pris for placeringen på datoen." : error.message.includes("bredere") ? "Annoncen er bredere end siden." : "Prisen kunne ikke beregnes.");
    else setRes((data as Beregning[])[0]);
  }

  return (
    <section className="panel" style={{ marginTop: "2rem" }}>
      <h2 style={{ marginTop: 0 }}>Prøv en pris</h2>
      <p className="muted small">Regner med de gemte priser og rabatter, præcis som fakturaen senere vil gøre.{ugemt && " Gem dine ændringer først for at regne med dem."}</p>
      <div className="row wrap">
        <select value={pl} onChange={(e) => setPl(e.target.value)} aria-label="Placering">{placeringer.map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}</select>
        <label className="inline"><input type="number" min={1} style={{ width: "4rem" }} value={spalter} onChange={(e) => setSpalter(e.target.value)} aria-label="Spalter" /> spalter ×</label>
        <label className="inline"><input inputMode="decimal" style={{ width: "5rem" }} value={hoejde} onChange={(e) => setHoejde(e.target.value)} aria-label="Højde i mm" /> mm</label>
        <select value={udgave} onChange={(e) => setUdgave(e.target.value)} aria-label="Udgave"><option value="">I dag</option>
          {udgaver.slice(0, 60).map((u) => <option key={u.id} value={u.id}>{datoKort(u.udgivelsesdato)}</option>)}</select>
        <label className="inline">Kunderabat <input type="number" min={0} max={100} style={{ width: "4rem" }} value={rabat} onChange={(e) => setRabat(e.target.value)} aria-label="Kunderabat" /> %</label>
        <button className="btn btn-inline" onClick={beregn}>Beregn</button>
      </div>
      {fejl && <p className="error">{fejl}</p>}
      {res && (
        <table className="beregning">
          <tbody>
            <tr><td>{Number(res.spaltemm).toLocaleString("da-DK")} spaltemm × {kr(Number(res.mm_pris))} kr. <span className="muted small">({res.pris_kilde})</span></td><td>{kr(Number(res.brutto))} kr.</td></tr>
            <tr><td>Kvantumrabat ({res.kvantum_navn ? `${res.kvantum_navn}, ` : ""}{Number(res.andel_af_side).toLocaleString("da-DK")} % af en side)</td><td>{Number(res.kvantum_rabat)} %</td></tr>
            <tr><td>Kunderabat</td><td>{Number(res.kunde_rabat)} %</td></tr>
            <tr><td>Samlet rabat</td><td>{Number(res.samlet_rabat).toLocaleString("da-DK")} % · −{kr(Number(res.rabat_kr))} kr.</td></tr>
            <tr className="total"><td>Pris</td><td>{kr(Number(res.netto))} kr.</td></tr>
          </tbody>
        </table>
      )}
    </section>
  );
}

/** Rubrikannoncer: pris pr. linje. Gemmes med det samme. Gælder nye rubrikannoncer; de tilføjede beholder deres pris. */
function RubrikPris() {
  const [pris, setPris] = useState("");
  const [gemt, setGemt] = useState<string | null>(null);
  const [vaerdi, setVaerdi] = useState<Record<string, unknown>>({});
  useEffect(() => {
    supabase.from("indstillinger").select("vaerdi").eq("noegle", "rubrik").maybeSingle().then(({ data }) => {
      const v = ((data as { vaerdi: Record<string, unknown> } | null)?.vaerdi) ?? {};
      setVaerdi(v); setPris(String(v.pris_pr_linje ?? 0).replace(".", ","));
    });
  }, []);
  async function gem() {
    const n = Number(pris.replace(",", "."));
    if (!(n >= 0)) { setGemt("Skriv en pris i kroner."); return; }
    const ny = { ...vaerdi, pris_pr_linje: n };
    const { error } = await supabase.from("indstillinger").upsert({ noegle: "rubrik", vaerdi: ny });
    setGemt(error ? "Prisen kunne ikke gemmes." : "Gemt."); if (!error) setVaerdi(ny);
  }
  return (
    <>
      <h2>Rubrikannoncer</h2>
      <div className="row" style={{ gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }} data-testid="rubrik-pris">
        <label className="inline">Pris pr. linje <input inputMode="decimal" style={{ width: "6rem" }} value={pris} onChange={(e) => { setPris(e.target.value); setGemt(null); }} aria-label="Pris pr. linje" data-testid="rubrik-pris-felt" /> kr.</label>
        <button className="btn-lille" onClick={gem} data-testid="rubrik-pris-gem">Gem</button>
        {gemt && <span className="small muted">{gemt}</span>}
      </div>
      <p className="muted small">Uden moms og uden rabat. Gælder nye rubrikannoncer. Dem, der allerede er tilføjet, beholder deres pris.</p>
    </>
  );
}
