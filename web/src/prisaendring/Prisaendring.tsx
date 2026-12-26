// Backbone → Prisændring: nye priser fra en dato (administrator) og varslingsskemaet over faste kunder (salg).
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { useMe } from "../me";
import { eksporterCsv } from "../eksport";

type PA = { id: string; navn: string; gyldig_fra: string; varslingsfrist: number; varslingstekst: string; oprettet: string };
type PK = { prisaendring_id: string; kunde_id: string; status: "ikke_varslet" | "varslet"; varslet_dato: string | null; varslet_via: string | null;
  implementer_fra: string | null; note: string; kunder: { navn: string; kundenummer: number; saelger_id: string | null } };
type Effekt = { foer: number; efter: number; tekst: string } | null;
type Pl = { id: string; navn: string; type: string; aktiv: boolean; raekkefoelge: number };
const kort = (s: string) => new Date(s + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short", year: "numeric" });
const kr = (n: number) => n.toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const plusDage = (s: string, n: number) => { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const idag = () => new Date().toISOString().slice(0, 10);

export default function Prisaendring() {
  const { har } = useMe();
  const admin = har("administrator");
  const [liste, setListe] = useState<PA[]>([]);
  const [valgt, setValgt] = useState<string | null>(null);
  const [ny, setNy] = useState(false);
  const hent = useCallback(async () => {
    const { data } = await supabase.from("prisaendringer").select("*").order("gyldig_fra", { ascending: false });
    const l = (data ?? []) as PA[]; setListe(l);
    setValgt((v) => v ?? l[0]?.id ?? null);
  }, []);
  useEffect(() => { hent(); }, [hent]);
  const pa = liste.find((x) => x.id === valgt);
  return (
    <>
      <div className="row wrap"><h1 style={{ margin: 0 }}>Prisændring</h1><div className="spacer" />
        {admin && !ny && <button className="btn btn-inline" onClick={() => setNy(true)}>+ Ny prisændring</button>}</div>
      {ny && <NyPrisaendring onLuk={(id) => { setNy(false); if (id) { setValgt(id); hent(); } }} />}
      {liste.length > 1 && (
        <div className="chips" role="radiogroup" aria-label="Prisændringer" style={{ marginTop: "0.6rem" }}>
          {liste.map((x) => <button key={x.id} role="radio" aria-checked={x.id === valgt} className={"chip" + (x.id === valgt ? " valgt" : "")} onClick={() => setValgt(x.id)}>{x.navn} · {kort(x.gyldig_fra)}</button>)}
        </div>
      )}
      {!liste.length && !ny && <p className="muted">Der er ingen prisændringer endnu.{admin ? " Tryk \"+ Ny prisændring\" for at lægge nye priser fra en dato." : ""}</p>}
      {pa && <Skema key={pa.id} pa={pa} />}
    </>
  );
}

function NyPrisaendring({ onLuk }: { onLuk: (id?: string) => void }) {
  const [navn, setNavn] = useState(`Prisstigning ${new Date().getFullYear() + 1}`);
  const [dato, setDato] = useState(`${new Date().getFullYear() + 1}-01-01`);
  const [frist, setFrist] = useState(30);
  const [tekst, setTekst] = useState("Vi justerer vores annoncepriser pr. {dato}. Den nye prisliste kan fås ved henvendelse.");
  const [pls, setPls] = useState<Pl[]>([]);
  const [nu, setNu] = useState<Map<string, number>>(new Map());
  const [nye, setNye] = useState<Record<string, string>>({});
  const [fejl, setFejl] = useState<string | null>(null);
  useEffect(() => { supabase.from("placeringer").select("id, navn, type, aktiv, raekkefoelge").eq("aktiv", true).order("raekkefoelge").then(({ data }) => setPls((data ?? []) as Pl[])); }, []);
  useEffect(() => {
    if (!pls.length || !dato) return;
    Promise.all(pls.map((p) => supabase.rpc("mm_pris", { p_placering_id: p.id, p_dato: plusDage(dato, -1) }))).then((r) => {
      setNu(new Map(pls.map((p, i) => [p.id, Number(((r[i].data ?? []) as { mm_pris: number }[])[0]?.mm_pris ?? NaN)])));
    });
  }, [pls, dato]);
  async function gem() {
    const priser = pls.filter((p) => nye[p.id]?.trim()).map((p) => ({ placering_id: p.id, mm_pris: Number(nye[p.id].replace(",", ".")) }));
    if (!priser.length) { setFejl("Skriv mindst én ny mm-pris."); return; }
    if (priser.some((p) => !(p.mm_pris >= 0))) { setFejl("En pris er ikke et tal."); return; }
    if (!window.confirm(`Læg ${priser.length} nye priser fra ${kort(dato)}?\n\nDe gælder alle annoncer fra datoen. Faste kunder (med rabataftale) kommer på varslingsskemaet og beholder de gamle priser, til de er varslet.`)) return;
    const { data, error } = await supabase.rpc("opret_prisaendring", { p_navn: navn, p_gyldig_fra: dato, p_priser: priser, p_frist: frist, p_tekst: tekst });
    if (error) setFejl(error.message); else onLuk(data as string);
  }
  return (
    <div className="panel">
      <h2>Ny prisændring</h2>
      <div className="form-gitter">
        <label>Navn<input value={navn} onChange={(e) => setNavn(e.target.value)} /></label>
        <label>Nye priser fra<input type="date" value={dato} onChange={(e) => setDato(e.target.value)} /></label>
        <label>Varslingsfrist (dage)<input inputMode="numeric" value={frist} onChange={(e) => setFrist(Number(e.target.value.replace(/\D/g, "")) || 0)} /></label>
        <label className="bred">Varslingstekst på fakturaen <span className="muted small">({"{dato}"} bliver til datoen)</span>
          <textarea rows={2} value={tekst} onChange={(e) => setTekst(e.target.value)} /></label>
      </div>
      <table className="table kort" style={{ marginTop: "0.6rem" }}>
        <thead><tr><th>Placering</th><th className="h">mm-pris nu</th><th className="h">Ny mm-pris</th><th className="h">Ændring</th></tr></thead>
        <tbody>{pls.map((p) => {
          const f = nu.get(p.id), n = Number((nye[p.id] ?? "").replace(",", "."));
          return (
            <tr key={p.id}><td data-label="Placering">{p.navn}{p.type === "navngiven" && <span className="muted small"> (navngiven side)</span>}</td>
              <td data-label="Nu" className="h">{f !== undefined && !Number.isNaN(f) ? kr(f) : "–"}</td>
              <td data-label="Ny" className="h"><input aria-label={`Ny mm-pris ${p.navn}`} inputMode="decimal" style={{ width: "7rem", textAlign: "right" }} placeholder="uændret"
                value={nye[p.id] ?? ""} onChange={(e) => setNye({ ...nye, [p.id]: e.target.value })} /></td>
              <td data-label="Ændring" className="h">{nye[p.id]?.trim() && f && n ? `${n >= f ? "+" : ""}${(Math.round(((n - f) / f) * 1000) / 10).toLocaleString("da-DK")} %` : ""}</td></tr>
          );
        })}</tbody>
      </table>
      <p className="muted small">Placeringer, der følger en anden placering (fx Næstsidste side → Højreside), får den nye pris automatisk, hvis feltet er tomt.</p>
      {fejl && <div className="fejl-boks">{fejl}</div>}
      <div className="row"><button className="btn btn-inline" onClick={gem}>Gem prisændringen</button><button className="btn-link" onClick={() => onLuk()}>Annullér</button></div>
    </div>
  );
}

function Skema({ pa }: { pa: PA }) {
  const { har } = useMe();
  const admin = har("administrator");
  const [raekker, setRaekker] = useState<PK[]>([]);
  const [effekt, setEffekt] = useState<Map<string, Effekt>>(new Map());
  const [saelgere, setSaelgere] = useState<Map<string, string>>(new Map());
  const [fane, setFane] = useState<"mangler" | "varslet">("mangler");
  const [soeg, setSoeg] = useState(""); const [hits, setHits] = useState<{ id: string; navn: string }[]>([]);
  const frist = plusDage(pa.gyldig_fra, -pa.varslingsfrist);
  const hent = useCallback(async () => {
    const { data } = await supabase.from("prisaendring_kunder").select("*, kunder(navn, kundenummer, saelger_id)").eq("prisaendring_id", pa.id);
    const l = ((data ?? []) as PK[]).sort((a, b) => a.kunder.navn.localeCompare(b.kunder.navn, "da"));
    setRaekker(l);
    // Effekt pr. annonce: kundens seneste printaftale før og efter (med kundens rabat)
    const [{ data: af }, { data: pn }] = await Promise.all([
      supabase.from("aftaler").select("kunde_id, spalter, hoejde_mm, placering_id, fra_dato").in("kunde_id", l.map((x) => x.kunde_id)).eq("print", true).order("fra_dato", { ascending: false }),
      supabase.from("placeringer").select("id, navn"),
    ]);
    const plNavn = new Map(((pn ?? []) as { id: string; navn: string }[]).map((x) => [x.id, x.navn]));
    const seneste = new Map<string, { spalter: number; hoejde_mm: number; placering_id: string; placeringer: { navn: string } | null }>();
    for (const a of (af ?? []) as { kunde_id: string; spalter: number; hoejde_mm: number; placering_id: string }[])
      if (!seneste.has(a.kunde_id)) seneste.set(a.kunde_id, { ...a, placeringer: { navn: plNavn.get(a.placering_id) ?? "" } });
    const m = new Map<string, Effekt>();
    await Promise.all(l.map(async (x) => {
      const a = seneste.get(x.kunde_id); if (!a) { m.set(x.kunde_id, null); return; }
      const foer = await supabase.rpc("beregn_pris", { p_placering_id: a.placering_id, p_spalter: a.spalter, p_hoejde_mm: a.hoejde_mm, p_dato: plusDage(pa.gyldig_fra, -1), p_kunde_id: x.kunde_id });
      const f = ((foer.data ?? []) as { netto: number; kunde_rabat: number }[])[0];
      const efter = await supabase.rpc("beregn_pris", { p_placering_id: a.placering_id, p_spalter: a.spalter, p_hoejde_mm: a.hoejde_mm, p_dato: pa.gyldig_fra, p_kunderabat: f?.kunde_rabat ?? 0 });
      const e = ((efter.data ?? []) as { netto: number }[])[0];
      m.set(x.kunde_id, f && e ? { foer: Number(f.netto), efter: Number(e.netto), tekst: `${a.spalter} × ${String(a.hoejde_mm).replace(".", ",")} mm · ${a.placeringer?.navn ?? ""}` } : null);
    }));
    setEffekt(m);
  }, [pa]);
  useEffect(() => { hent(); supabase.rpc("saelgere").then(({ data }) => setSaelgere(new Map(((data ?? []) as { id: string; fulde_navn: string; initialer: string }[]).map((x) => [x.id, x.fulde_navn || x.initialer])))); }, [hent]);
  useEffect(() => {
    if (soeg.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase.from("kunder").select("id, navn").ilike("navn", `%${soeg.trim().replace(/[%,()]/g, "")}%`).limit(8);
      setHits(((data ?? []) as { id: string; navn: string }[]).filter((k) => !raekker.some((r) => r.kunde_id === k.id)));
    }, 250);
    return () => clearTimeout(t);
  }, [soeg, raekker]);

  const [varsler, setVarsler] = useState<{ kunde: string; dato: string } | null>(null);
  async function varslet(r: PK, d: string) {
    if (!d) return;
    await supabase.rpc("marker_varslet", { p_prisaendring: pa.id, p_kunde: r.kunde_id, p_dato: d, p_via: "manuelt" }); setVarsler(null); hent();
  }
  async function fortryd(r: PK) {
    await supabase.from("prisaendring_kunder").update({ status: "ikke_varslet", varslet_dato: null, varslet_via: null, implementer_fra: null }).eq("prisaendring_id", pa.id).eq("kunde_id", r.kunde_id); hent();
  }
  async function fjern(r: PK) {
    if (!window.confirm(`Fjern ${r.kunder.navn} fra skemaet?\n\nKunden får så de nye priser fra ${kort(pa.gyldig_fra)} uden at være varslet.`)) return;
    await supabase.from("prisaendring_kunder").delete().eq("prisaendring_id", pa.id).eq("kunde_id", r.kunde_id); hent();
  }
  async function tilfoej(id: string) { await supabase.from("prisaendring_kunder").insert({ prisaendring_id: pa.id, kunde_id: id }); setSoeg(""); hent(); }
  async function note(r: PK, v: string) { if (v !== r.note) await supabase.from("prisaendring_kunder").update({ note: v }).eq("prisaendring_id", pa.id).eq("kunde_id", r.kunde_id); }

  const mangler = raekker.filter((r) => r.status === "ikke_varslet"), varsl = raekker.filter((r) => r.status === "varslet");
  const vis = fane === "mangler" ? mangler : varsl;
  const forSent = idag() > frist;
  return (
    <>
      <div className="tidsoverblik" style={{ marginTop: "0.8rem" }}>
        <div className="panel tidskort"><div className="muted small">Nye priser fra</div><b>{kort(pa.gyldig_fra)}</b><div className="small muted">for alle nye og løse kunder</div></div>
        <div className="panel tidskort"><div className="muted small">Varsles senest</div><b className={forSent && mangler.length ? "roed" : ""}>{kort(frist)}</b><div className="small muted">frist {pa.varslingsfrist} dage</div></div>
        <div className="panel tidskort"><div className="muted small">Mangler varsling</div><b className={mangler.length ? "" : "muted"}>{mangler.length}</b><div className="small muted">beholder de gamle priser</div></div>
        <div className="panel tidskort"><div className="muted small">Varslet</div><b>{varsl.length}</b></div>
      </div>
      <div className="row wrap" style={{ margin: "0.4rem 0" }}>
        <div className="chips" role="tablist" style={{ margin: 0 }}>
          <button role="tab" aria-selected={fane === "mangler"} className={"chip" + (fane === "mangler" ? " valgt" : "")} onClick={() => setFane("mangler")}>Mangler varsling ({mangler.length})</button>
          <button role="tab" aria-selected={fane === "varslet"} className={"chip" + (fane === "varslet" ? " valgt" : "")} onClick={() => setFane("varslet")}>Varslet ({varsl.length})</button>
        </div>
        <div className="spacer" />
        <button className="btn-link" disabled={!raekker.length} onClick={() => eksporterCsv(`prisaendring-${pa.gyldig_fra}.csv`, [
          { navn: "Kunde", vaerdi: (r: PK) => r.kunder.navn }, { navn: "Kundenr.", vaerdi: (r: PK) => r.kunder.kundenummer },
          { navn: "Sælger", vaerdi: (r: PK) => saelgere.get(r.kunder.saelger_id ?? "") ?? "" },
          { navn: "Annonce", vaerdi: (r: PK) => effekt.get(r.kunde_id)?.tekst ?? "" },
          { navn: "Pris før", vaerdi: (r: PK) => { const e = effekt.get(r.kunde_id); return e ? String(e.foer).replace(".", ",") : ""; } },
          { navn: "Pris efter", vaerdi: (r: PK) => { const e = effekt.get(r.kunde_id); return e ? String(e.efter).replace(".", ",") : ""; } },
          { navn: "Status", vaerdi: (r: PK) => (r.status === "varslet" ? "Varslet" : "Mangler varsling") }, { navn: "Varslet", vaerdi: (r: PK) => r.varslet_dato ?? "" },
          { navn: "Nye priser fra", vaerdi: (r: PK) => r.implementer_fra ?? "" }, { navn: "Note", vaerdi: (r: PK) => r.note }], raekker)}>Eksportér til Excel</button>
      </div>
      <div className="table-wrap">
        <table className="table kort">
          <thead><tr><th>Kunde</th><th>Sælger</th><th>Annonce</th><th className="h">Pris før</th><th className="h">Pris efter</th><th className="h">Stigning</th>
            <th>{fane === "mangler" ? "" : "Varslet · nye priser fra"}</th><th>Note</th><th /></tr></thead>
          <tbody>
            {vis.map((r) => {
              const e = effekt.get(r.kunde_id);
              return (
                <tr key={r.kunde_id}>
                  <td data-label="Kunde"><Link to={`/backbone/kunder/${r.kunde_id}`}>{r.kunder.navn}</Link> <span className="muted small">{r.kunder.kundenummer}</span></td>
                  <td data-label="Sælger">{saelgere.get(r.kunder.saelger_id ?? "") ?? <span className="muted">–</span>}</td>
                  <td data-label="Annonce" className="small">{e === undefined ? "…" : e ? e.tekst : <span className="muted">ingen printaftale</span>}</td>
                  <td data-label="Pris før" className="h">{e ? kr(e.foer) : ""}</td><td data-label="Pris efter" className="h">{e ? kr(e.efter) : ""}</td>
                  <td data-label="Stigning" className="h nowrap">{e ? `${kr(e.efter - e.foer)} kr. · ${(e.foer ? Math.round(((e.efter - e.foer) / e.foer) * 1000) / 10 : 0).toLocaleString("da-DK")} %` : ""}</td>
                  <td data-label="Status" className="small">{r.status === "varslet" ? <>{r.varslet_dato && kort(r.varslet_dato)} ({r.varslet_via === "faktura" ? "med faktura" : "manuelt"}) · fra {r.implementer_fra && kort(r.implementer_fra)}</>
                    : <span className="muted">Varsles med næste faktura</span>}</td>
                  <td data-label="Note"><input aria-label="Note" defaultValue={r.note} onBlur={(ev) => note(r, ev.target.value)} /></td>
                  <td className="nowrap">{r.status === "ikke_varslet"
                    ? varsler?.kunde === r.kunde_id
                      ? <span className="row" style={{ gap: "0.3rem" }}><input type="date" aria-label="Varslet den" value={varsler.dato} onChange={(ev) => setVarsler({ ...varsler, dato: ev.target.value })} style={{ width: "9.5rem" }} />
                          <button className="btn-link small" onClick={() => varslet(r, varsler.dato)}>Gem</button><button className="btn-link small" onClick={() => setVarsler(null)}>Annullér</button></span>
                      : <><button className="btn-link small" onClick={() => setVarsler({ kunde: r.kunde_id, dato: idag() })}>Markér som varslet</button>{admin && <button className="btn-link small danger" onClick={() => fjern(r)}>Fjern</button>}</>
                    : <button className="btn-link small" onClick={() => fortryd(r)}>Fortryd</button>}</td>
                </tr>
              );
            })}
            {!vis.length && <tr><td colSpan={9} className="muted">{fane === "mangler" ? "Alle kunder på skemaet er varslet." : "Ingen er varslet endnu."}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="row wrap" style={{ marginTop: "0.6rem" }}>
        <input className="soeg" placeholder="Tilføj en kunde til skemaet …" value={soeg} onChange={(e) => setSoeg(e.target.value)} style={{ maxWidth: "20rem" }} aria-label="Tilføj kunde" />
        {hits.map((h) => <button key={h.id} className="btn-link small" onClick={() => tilfoej(h.id)}>+ {h.navn}</button>)}
      </div>
      <p className="muted small">Skemaet har alle faste kunder (kunder med en rabataftale). De beholder de gamle priser, til de er varslet. Varslingen kommer med på kundens næste faktura i e-conomic, og når den er sendt, er kunden varslet. De nye priser gælder så fra {kort(pa.gyldig_fra)}, men tidligst {pa.varslingsfrist} dage efter varslingen.</p>
    </>
  );
}
