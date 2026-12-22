import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import GemBar from "../GemBar";
import IndstillingerFaner from "./IndstillingerFaner";
import { trinProcent, type Trin } from "../kunder/typer";

type Raekke = Trin & { ny?: boolean; nyProcent: string; nyFra: string };
const idag = () => new Date().toISOString().slice(0, 10);
const forste = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString("sv-SE"); };
const aendret = (a: Raekke, b: Raekke) =>
  a.navn !== b.navn || a.antal_indrykninger !== b.antal_indrykninger || a.periode_maaneder !== b.periode_maaneder
  || a.aktiv !== b.aktiv || a.raekkefoelge !== b.raekkefoelge || b.nyProcent !== "";
const datoTekst = (d: string) => d <= "2000-01-01" ? "fra start" : new Date(d + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short", year: "numeric" });

export default function Rabatter() {
  const [orig, setOrig] = useState<Raekke[]>([]);
  const [rows, setRows] = useState<Raekke[]>([]);
  const [gemmer, setGemmer] = useState(false);
  const [besked, setBesked] = useState<{ tekst: string; fejl: boolean } | null>(null);

  const hent = useCallback(async () => {
    const { data, error } = await supabase.from("rabattrin").select("*, satser:rabattrin_satser(procent, gyldig_fra)").order("raekkefoelge");
    if (error) { setBesked({ tekst: "Kunne ikke hente rabattrinene.", fejl: true }); return; }
    const l = (data as Trin[]).map((t) => ({ ...t, satser: t.satser.map((s) => ({ ...s, procent: Number(s.procent) })), nyProcent: "", nyFra: forste() }));
    setOrig(l); setRows(l);
  }, []);
  useEffect(() => { hent(); }, [hent]);

  const o = useMemo(() => new Map(orig.map((r) => [r.id, r])), [orig]);
  const nye = rows.filter((r) => r.ny);
  const rettede = rows.filter((r) => !r.ny && o.has(r.id) && aendret(o.get(r.id)!, r));
  const antal = nye.length + rettede.length;
  const ret = (id: string, ae: Partial<Raekke>) => { setBesked(null); setRows((l) => l.map((r) => (r.id === id ? { ...r, ...ae } : r))); };

  async function gem() {
    for (const r of [...nye, ...rettede]) {
      if (!r.navn.trim()) { setBesked({ tekst: "Alle trin skal have et navn.", fejl: true }); return; }
      if (r.nyProcent !== "" && (isNaN(Number(r.nyProcent)) || Number(r.nyProcent) < 0 || Number(r.nyProcent) > 100)) {
        setBesked({ tekst: `Rabatten for "${r.navn}" skal være mellem 0 og 100 %.`, fejl: true }); return;
      }
      if (r.ny && r.nyProcent === "") { setBesked({ tekst: `Skriv en rabat i procent for "${r.navn}".`, fejl: true }); return; }
    }
    setGemmer(true);
    let fejl: string | null = null;
    for (const r of rettede) {
      const { error } = await supabase.from("rabattrin").update({
        navn: r.navn.trim(), antal_indrykninger: r.antal_indrykninger, periode_maaneder: r.periode_maaneder, aktiv: r.aktiv, raekkefoelge: r.raekkefoelge,
      }).eq("id", r.id);
      if (error) { fejl = "Noget kunne ikke gemmes."; break; }
      if (r.nyProcent !== "") {
        const { error: e2 } = await supabase.from("rabattrin_satser").upsert(
          { trin_id: r.id, procent: Number(r.nyProcent), gyldig_fra: r.nyFra }, { onConflict: "trin_id,gyldig_fra" });
        if (e2) { fejl = "Den nye rabat kunne ikke gemmes."; break; }
      }
    }
    for (const r of fejl ? [] : nye) {
      const { data, error } = await supabase.from("rabattrin").insert({
        navn: r.navn.trim(), antal_indrykninger: r.antal_indrykninger, periode_maaneder: r.periode_maaneder, aktiv: r.aktiv, raekkefoelge: r.raekkefoelge,
      }).select("id").single();
      if (error || !data) { fejl = "Det nye trin kunne ikke gemmes."; break; }
      const { error: e2 } = await supabase.from("rabattrin_satser").insert({ trin_id: data.id, procent: Number(r.nyProcent), gyldig_fra: "2000-01-01" });
      if (e2) { fejl = "Rabatten for det nye trin kunne ikke gemmes."; break; }
    }
    await hent();
    setBesked(fejl ? { tekst: fejl, fejl: true } : { tekst: "Alle ændringer er gemt.", fejl: false });
    setGemmer(false);
  }

  return (
    <>
      <h1>Indstillinger</h1>
      <IndstillingerFaner />
      <p className="muted">
        Rabataftaler, som sælgerne kan vælge på kundekortet. En ny rabat gælder fra den dato, du vælger. Uger før datoen og
        fakturaer, der allerede er lavet, ændres aldrig. Et trin, der ikke skal bruges mere, skjules ved at fjerne fluebenet i "Vises".
      </p>
      <div className="table-wrap scroll">
        <table className="table kort">
          <thead>
            <tr><th>Trin</th><th>Antal indrykninger</th><th>Inden for</th><th>Rabat nu</th><th>Ny rabat</th><th>Fra dato</th><th className="c">Vises</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const nu = r.ny ? null : trinProcent(r, idag());
              const kommende = r.satser.filter((s) => s.gyldig_fra > idag()).sort((a, b) => a.gyldig_fra.localeCompare(b.gyldig_fra));
              return (
                <tr key={r.id} className={r.ny ? "ny" : o.has(r.id) && aendret(o.get(r.id)!, r) ? "aendret" : r.aktiv ? "" : "inaktiv"}>
                  <td className="kort-titel"><input value={r.navn} aria-label="Navn på trin" onChange={(e) => ret(r.id, { navn: e.target.value })} /></td>
                  <td data-label="Antal indrykninger">
                    <input type="number" min={1} style={{ width: "5rem" }} value={r.antal_indrykninger ?? ""} placeholder="–" aria-label="Antal indrykninger"
                      onChange={(e) => ret(r.id, { antal_indrykninger: e.target.value ? Number(e.target.value) : null })} />
                  </td>
                  <td data-label="Inden for" className="nowrap">
                    <input type="number" min={1} max={36} style={{ width: "4rem" }} value={r.periode_maaneder} aria-label="Måneder"
                      onChange={(e) => ret(r.id, { periode_maaneder: Number(e.target.value) || 1 })} /> mdr.
                  </td>
                  <td data-label="Rabat nu" className="nowrap">
                    {nu === null ? "–" : <strong>{nu} %</strong>}
                    {kommende.map((s) => <div key={s.gyldig_fra} className="small muted">{s.procent} % fra {datoTekst(s.gyldig_fra)}</div>)}
                  </td>
                  <td data-label="Ny rabat" className="nowrap">
                    <input type="number" min={0} max={100} style={{ width: "4.5rem" }} value={r.nyProcent} placeholder={r.ny ? "%" : "uændret"}
                      aria-label="Ny rabat i procent" onChange={(e) => ret(r.id, { nyProcent: e.target.value })} /> %
                  </td>
                  <td data-label="Fra dato">
                    {r.ny ? <span className="muted small">med det samme</span>
                      : <input type="date" value={r.nyFra} aria-label="Ny rabat gælder fra" onChange={(e) => ret(r.id, { nyFra: e.target.value })} />}
                  </td>
                  <td className="c" data-label="Vises"><input type="checkbox" checked={r.aktiv} aria-label="Vises" onChange={(e) => ret(r.id, { aktiv: e.target.checked })} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p><button className="btn-link" onClick={() => {
        setBesked(null);
        setRows((l) => [...l, { id: "ny-" + crypto.randomUUID(), navn: "", antal_indrykninger: null, periode_maaneder: 12, aktiv: true, ny: true,
          raekkefoelge: Math.max(0, ...l.map((x) => x.raekkefoelge)) + 1, satser: [], nyProcent: "", nyFra: idag() }]);
      }}>+ Tilføj trin</button></p>
      <GemBar antal={antal} gemmer={gemmer} besked={besked?.tekst ?? null} fejl={!!besked?.fejl}
        onGem={gem} onFortryd={() => { setRows(orig); setBesked(null); }} />
    </>
  );
}
