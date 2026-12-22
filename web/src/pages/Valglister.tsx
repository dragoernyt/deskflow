import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import GemBar from "../GemBar";
import IndstillingerFaner from "./IndstillingerFaner";
import type { Valg } from "../kunder/typer";

const LISTER: { liste: Valg["liste"]; navn: string; hjaelp: string }[] = [
  { liste: "branche", navn: "Brancher", hjaelp: "En kunde kan have flere brancher." },
  { liste: "anledning", navn: "Anledninger", hjaelp: "Hvornår kunden plejer at annoncere. Bruges senere i årshjulet." },
  { liste: "kilde", navn: "Hvordan kom kunden til os", hjaelp: "Én pr. kunde." },
];

type Raekke = Valg & { ny?: boolean };
const aendret = (a: Raekke, b: Raekke) => a.navn !== b.navn || a.aktiv !== b.aktiv || a.raekkefoelge !== b.raekkefoelge;

export default function Valglister() {
  const [orig, setOrig] = useState<Raekke[]>([]);
  const [rows, setRows] = useState<Raekke[]>([]);
  const [slet, setSlet] = useState<Set<string>>(new Set());
  const [gemmer, setGemmer] = useState(false);
  const [besked, setBesked] = useState<{ tekst: string; fejl: boolean } | null>(null);

  const hent = useCallback(async () => {
    const { data, error } = await supabase.from("valgliste").select("*").order("raekkefoelge").order("navn");
    if (error) { setBesked({ tekst: "Kunne ikke hente listerne.", fejl: true }); return; }
    setOrig(data as Raekke[]); setRows(data as Raekke[]); setSlet(new Set());
  }, []);
  useEffect(() => { hent(); }, [hent]);

  const o = useMemo(() => new Map(orig.map((r) => [r.id, r])), [orig]);
  const nye = rows.filter((r) => r.ny && !slet.has(r.id));
  const sletVis = rows.filter((r) => !r.ny && slet.has(r.id));
  const rettede = rows.filter((r) => !r.ny && !slet.has(r.id) && o.has(r.id) && aendret(o.get(r.id)!, r));
  const antal = nye.length + sletVis.length + rettede.length;

  const ret = (id: string, ae: Partial<Raekke>) => { setBesked(null); setRows((l) => l.map((r) => (r.id === id ? { ...r, ...ae } : r))); };

  function flyt(liste: Valg["liste"], id: string, retning: -1 | 1) {
    const l = rows.filter((r) => r.liste === liste).sort((a, b) => a.raekkefoelge - b.raekkefoelge);
    const i = l.findIndex((r) => r.id === id), j = i + retning;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    const nyOrden = new Map(l.map((r, n) => [r.id, n + 1]));
    setBesked(null);
    setRows((all) => all.map((r) => (nyOrden.has(r.id) ? { ...r, raekkefoelge: nyOrden.get(r.id)! } : r)));
  }

  async function gem() {
    if ([...nye, ...rettede].some((r) => !r.navn.trim())) { setBesked({ tekst: "Alle punkter skal have et navn.", fejl: true }); return; }
    setGemmer(true);
    let fejl: string | null = null;
    for (const r of sletVis) {
      const { error } = await supabase.from("valgliste").delete().eq("id", r.id);
      if (error) { fejl = error.message.includes("foreign key")
        ? `"${r.navn}" bruges på en eller flere kunder og kan ikke slettes. Fjern fluebenet i "Vises" i stedet.`
        : "Noget kunne ikke slettes."; break; }
    }
    for (const r of fejl ? [] : rettede) {
      const { error } = await supabase.from("valgliste").update({ navn: r.navn.trim(), aktiv: r.aktiv, raekkefoelge: r.raekkefoelge }).eq("id", r.id);
      if (error) { fejl = error.message.includes("duplicate") ? `Der findes allerede et punkt med navnet "${r.navn}".` : "Noget kunne ikke gemmes."; break; }
    }
    if (!fejl && nye.length) {
      const { error } = await supabase.from("valgliste").insert(nye.map((r) => ({ liste: r.liste, navn: r.navn.trim(), aktiv: r.aktiv, raekkefoelge: r.raekkefoelge })));
      if (error) fejl = error.message.includes("duplicate") ? "Et af de nye punkter findes allerede." : "Noget kunne ikke gemmes.";
    }
    await hent();
    setBesked(fejl ? { tekst: fejl, fejl: true } : { tekst: "Alle ændringer er gemt.", fejl: false });
    setGemmer(false);
  }

  return (
    <>
      <h1>Indstillinger</h1>
      <IndstillingerFaner />
      <p className="muted">Faste valg på kundekortet. Et punkt, der ikke længere skal bruges, kan skjules ved at fjerne fluebenet i "Vises". Kunder, der har det, beholder det.</p>
      {LISTER.map((L) => {
        const l = rows.filter((r) => r.liste === L.liste).sort((a, b) => a.raekkefoelge - b.raekkefoelge);
        return (
          <section key={L.liste} className="panel">
            <div className="row"><h2 style={{ margin: 0 }}>{L.navn}</h2><div className="spacer" />
              <button className="btn-link" onClick={() => {
                setBesked(null);
                setRows((all) => [...all, { id: "ny-" + crypto.randomUUID(), liste: L.liste, navn: "", aktiv: true, ny: true,
                  raekkefoelge: Math.max(0, ...all.filter((r) => r.liste === L.liste).map((r) => r.raekkefoelge)) + 1 }]);
              }}>+ Tilføj</button></div>
            <p className="muted small">{L.hjaelp}</p>
            <ul className="valgliste">
              {l.map((r, i) => (
                <li key={r.id} className={slet.has(r.id) ? "slettes" : r.ny ? "ny" : o.has(r.id) && aendret(o.get(r.id)!, r) ? "aendret" : ""}>
                  <span className="flyt">
                    <button className="btn-link" aria-label="Flyt op" disabled={i === 0} onClick={() => flyt(L.liste, r.id, -1)}>▲</button>
                    <button className="btn-link" aria-label="Flyt ned" disabled={i === l.length - 1} onClick={() => flyt(L.liste, r.id, 1)}>▼</button>
                  </span>
                  <input value={r.navn} aria-label="Navn" onChange={(e) => ret(r.id, { navn: e.target.value })} autoFocus={r.ny && !r.navn} />
                  <label className="inline small"><input type="checkbox" checked={r.aktiv} onChange={(e) => ret(r.id, { aktiv: e.target.checked })} /> Vises</label>
                  {r.ny ? <button className="btn-link small" onClick={() => setRows((all) => all.filter((x) => x.id !== r.id))}>Fjern</button>
                    : <button className="btn-link small danger" onClick={() => {
                        if (!slet.has(r.id) && !window.confirm(`Er du helt sikker?\n\n"${r.navn}" bliver slettet, når du trykker "Gem ændringer".`)) return;
                        setBesked(null);
                        setSlet((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; });
                      }}>{slet.has(r.id) ? "Fortryd" : "Slet"}</button>}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <GemBar antal={antal} gemmer={gemmer} besked={besked?.tekst ?? null} fejl={!!besked?.fejl}
        onGem={gem} onFortryd={() => { setRows(orig); setSlet(new Set()); setBesked(null); }} />
    </>
  );
}
