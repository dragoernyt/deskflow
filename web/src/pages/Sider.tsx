import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import GemBar from "../GemBar";
import IndstillingerFaner from "./IndstillingerFaner";

type Pub = { id: string; navn: string; har_print: boolean; standard_antal_sider: number };
type Placering = {
  id: string; publikation_id: string; navn: string; type: "prisklasse" | "sidenavn";
  position_type: "fast" | "fra_bagside" | "midt" | "ingen"; position: number; foelger_id: string | null;
  raekkefoelge: number; aktiv: boolean; ny?: boolean;
};
const FELTER = ["navn", "position_type", "position", "foelger_id", "aktiv", "raekkefoelge"] as const;
const aendret = (a: Placering, b: Placering) => FELTER.some((f) => a[f] !== b[f]);

/** Samme regel som databasens sidenummer() */
function sidenummer(p: Placering, antal: number) {
  if (p.position_type === "fast") return p.position;
  if (p.position_type === "fra_bagside") return antal + 1 - p.position;
  if (p.position_type === "midt") return Math.floor(antal / 2) + p.position;
  return null;
}
const sidetype = (n: number) => (n === 1 ? "forside" : n % 2 === 0 ? "venstreside" : "højreside");

export default function Sider() {
  const [pubs, setPubs] = useState<Pub[]>([]);
  const [pubId, setPubId] = useState("");
  const [orig, setOrig] = useState<Placering[]>([]);
  const [rows, setRows] = useState<Placering[]>([]);
  const [antal, setAntal] = useState(12);
  const [doedsOrig, setDoedsOrig] = useState<string | null>(null);
  const [doeds, setDoeds] = useState<string | null>(null);
  const [gemmer, setGemmer] = useState(false);
  const [besked, setBesked] = useState<{ tekst: string; fejl: boolean } | null>(null);

  useEffect(() => {
    supabase.from("publikationer").select("id, navn, har_print, standard_antal_sider").order("navn").then(({ data }) => {
      const l = ((data ?? []) as Pub[]).filter((p) => p.har_print);
      setPubs(l);
      if (l[0]) { setPubId(l[0].id); setAntal(l[0].standard_antal_sider); }
    });
  }, []);

  const hent = useCallback(async () => {
    if (!pubId) return;
    const { data, error } = await supabase.from("placeringer").select("*").eq("publikation_id", pubId).order("raekkefoelge");
    if (error) { setBesked({ tekst: "Kunne ikke hente siderne.", fejl: true }); return; }
    setOrig(data as Placering[]); setRows(data as Placering[]);
    const { data: pi } = await supabase.from("prisindstillinger").select("doedsannonce_side_id").eq("id", 1).maybeSingle();
    const d = (pi as { doedsannonce_side_id: string | null } | null)?.doedsannonce_side_id ?? null;
    setDoedsOrig(d); setDoeds(d);
  }, [pubId]);
  useEffect(() => { hent(); }, [hent]);

  const o = useMemo(() => new Map(orig.map((r) => [r.id, r])), [orig]);
  const nye = rows.filter((r) => r.ny);
  const rettede = rows.filter((r) => !r.ny && o.has(r.id) && aendret(o.get(r.id)!, r));
  const ret = (id: string, ae: Partial<Placering>) => { setBesked(null); setRows((l) => l.map((r) => (r.id === id ? { ...r, ...ae } : r))); };
  const prisklasser = rows.filter((r) => r.type === "prisklasse" && !r.ny);

  async function gem() {
    if ([...nye, ...rettede].some((r) => !r.navn.trim())) { setBesked({ tekst: "Alle sider skal have et navn.", fejl: true }); return; }
    setGemmer(true);
    let fejl: string | null = null;
    if (doeds !== doedsOrig) {
      const { error } = await supabase.from("prisindstillinger").update({ doedsannonce_side_id: doeds }).eq("id", 1);
      if (error) fejl = "Standardsiden for dødsannoncer kunne ikke gemmes.";
    }
    for (const r of fejl ? [] : rettede) {
      const { error } = await supabase.from("placeringer").update({
        navn: r.navn.trim(), position_type: r.position_type, position: r.position, foelger_id: r.foelger_id, aktiv: r.aktiv, raekkefoelge: r.raekkefoelge,
      }).eq("id", r.id);
      if (error) { fejl = error.message.includes("duplicate") ? `Navnet "${r.navn}" bruges allerede.` : "Noget kunne ikke gemmes."; break; }
    }
    if (!fejl && nye.length) {
      const { error } = await supabase.from("placeringer").insert(nye.map((r) => ({
        publikation_id: pubId, navn: r.navn.trim(), type: "sidenavn", position_type: r.position_type, position: r.position,
        foelger_id: r.foelger_id, aktiv: r.aktiv, raekkefoelge: r.raekkefoelge,
      })));
      if (error) fejl = error.message.includes("duplicate") ? "Et af navnene bruges allerede." : "Den nye side kunne ikke gemmes.";
    }
    await hent();
    setBesked(fejl ? { tekst: fejl, fejl: true } : { tekst: "Alle ændringer er gemt.", fejl: false });
    setGemmer(false);
  }

  // Forhåndsvisning: hvilken side hver placering havner på
  const visning = rows.filter((r) => r.aktiv).map((r) => ({ r, n: sidenummer(r, antal) })).filter((x) => x.n !== null)
    .sort((a, b) => a.n! - b.n!);
  const kollisioner = new Set(visning.filter((x, i) => visning.some((y, j) => j !== i && y.n === x.n)).map((x) => x.r.id));

  const raekke = (r: Placering) => {
    const n = sidenummer(r, antal);
    return (
      <tr key={r.id} className={r.ny ? "ny" : o.has(r.id) && aendret(o.get(r.id)!, r) ? "aendret" : r.aktiv ? "" : "inaktiv"}>
        <td className="kort-titel">{r.type === "sidenavn"
          ? <input value={r.navn} aria-label="Sidens navn" onChange={(e) => ret(r.id, { navn: e.target.value })} />
          : <strong>{r.navn}</strong>}</td>
        <td data-label="Placering i avisen" className="nowrap">
          {r.type === "sidenavn" || r.position_type !== "ingen" ? (
            <>
              <select value={r.position_type} aria-label="Hvordan siden findes" disabled={r.type === "prisklasse"}
                onChange={(e) => ret(r.id, { position_type: e.target.value as Placering["position_type"] })}>
                <option value="fast">Side nr.</option><option value="fra_bagside">Nr. bagfra</option><option value="midt">Midten +</option>
                {r.type === "prisklasse" && <option value="ingen">Ingen bestemt side</option>}
              </select>{" "}
              <input type="number" style={{ width: "4rem" }} value={r.position} aria-label="Nummer" disabled={r.type === "prisklasse"}
                min={r.position_type === "midt" ? -10 : 1} onChange={(e) => ret(r.id, { position: Number(e.target.value) })} />
            </>
          ) : <span className="muted">Hvor der er plads</span>}
        </td>
        <td data-label={`Ved ${antal} sider`} className="nowrap">
          {n === null ? "–" : <span className={kollisioner.has(r.id) ? "paamind" : ""}>Side {n} <span className="muted small">({sidetype(n)})</span></span>}
        </td>
        <td data-label="Koster som">
          {r.type === "sidenavn" ? (
            <select value={r.foelger_id ?? ""} aria-label="Koster som" onChange={(e) => ret(r.id, { foelger_id: e.target.value || null })}>
              <option value="">–</option>{prisklasser.map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}
            </select>
          ) : <span className="muted small">Egen pris</span>}
        </td>
        <td className="c" data-label="Vises">
          {r.type === "sidenavn" ? <input type="checkbox" checked={r.aktiv} aria-label="Vises" onChange={(e) => ret(r.id, { aktiv: e.target.checked })} /> : "✓"}
          {r.ny && <button className="btn-link small" onClick={() => setRows((l) => l.filter((x) => x.id !== r.id))}>Fjern</button>}
        </td>
      </tr>
    );
  };

  return (
    <>
      <IndstillingerFaner />
      <h1>Sider</h1>
      <p className="muted">
        Sidenavnene er ikke faste sidenumre. De tælles fra forsiden, bagfra eller fra midten, så de følger med, når avisen har flere eller færre sider.
        I den enkelte udgave kan du stadig flytte rundt. Det er navnene, man vælger mellem, når en annonce skal placeres.
      </p>
      {pubs.length > 1 && <select value={pubId} onChange={(e) => setPubId(e.target.value)} aria-label="Publikation">{pubs.map((p) => <option key={p.id} value={p.id}>{p.navn}</option>)}</select>}
      <div className="row wrap panel" style={{ alignItems: "center" }}>
        <label className="inline">Se det for en avis med
          <input type="range" min={8} max={32} step={2} value={antal} onChange={(e) => setAntal(Number(e.target.value))} aria-label="Antal sider" />
          <strong>{antal} sider</strong></label>
        {kollisioner.size > 0 && <span className="paamind small">To placeringer lander på samme side ved {antal} sider.</span>}
      </div>
      <div className="table-wrap">
        <table className="table kort">
          <thead><tr><th>Navn</th><th>Placering i avisen</th><th>Ved {antal} sider</th><th>Koster som</th><th className="c">Vises</th></tr></thead>
          <tbody>
            {rows.filter((r) => r.type === "prisklasse").map(raekke)}
            <tr className="mellemrubrik"><td colSpan={5}>Navngivne sider</td></tr>
            {rows.filter((r) => r.type === "sidenavn").map(raekke)}
          </tbody>
        </table>
      </div>
      <div className="panel">
        <label className="inline">Dødsannoncer placeres som standard på
          <select value={doeds ?? ""} onChange={(e) => { setBesked(null); setDoeds(e.target.value || null); }}>
            <option value="">Hvor der er plads</option>{rows.filter((r) => r.type === "sidenavn" && !r.ny).map((r) => <option key={r.id} value={r.id}>{r.navn}</option>)}
          </select></label>
        <p className="muted small">En fast side for en bestemt kunde (fx Kommunen på Kommunesiden) sættes på kundekortet under Annoncer.</p>
      </div>
      <p><button className="btn-link" onClick={() => {
        setBesked(null);
        setRows((l) => [...l, { id: "ny-" + crypto.randomUUID(), publikation_id: pubId, navn: "", type: "sidenavn", position_type: "fra_bagside", position: 4,
          foelger_id: prisklasser.find((p) => p.navn === "Fri placering")?.id ?? null, raekkefoelge: Math.max(0, ...l.map((x) => x.raekkefoelge)) + 1, aktiv: true, ny: true }]);
      }}>+ Tilføj sidenavn</button></p>
      <GemBar antal={nye.length + rettede.length + (doeds !== doedsOrig ? 1 : 0)} gemmer={gemmer} besked={besked?.tekst ?? null} fejl={!!besked?.fejl}
        onGem={gem} onFortryd={() => { setRows(orig); setDoeds(doedsOrig); setBesked(null); }} />
    </>
  );
}
