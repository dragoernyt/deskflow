import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import GemBar from "../GemBar";
import IndstillingerFaner from "./IndstillingerFaner";
import { trinProcent, type Trin } from "../kunder/typer";

type Raekke = Trin & { ny?: boolean; nyProcent: string; nyFra: string };
type Kvantum = { id: string; navn: string; fra_andel: number; rabat: number; aktiv: boolean; ny?: boolean };
const kvAendret = (a: Kvantum, b: Kvantum) => a.navn !== b.navn || a.fra_andel !== b.fra_andel || a.rabat !== b.rabat || a.aktiv !== b.aktiv;
const REGLER = [
  { v: "sum", t: "Lægges sammen", eks: "25 % + 20 % = 45 % rabat" },
  { v: "efter_hinanden", t: "Efter hinanden (rabat på rabat)", eks: "først 25 %, så 20 % af resten = 40 % rabat" },
  { v: "stoerste", t: "Kun den største gælder", eks: "25 % og 20 % giver 25 % rabat" },
];
const idag = () => new Date().toISOString().slice(0, 10);
const forste = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString("sv-SE"); };
const aendret = (a: Raekke, b: Raekke) =>
  a.navn !== b.navn || a.antal_indrykninger !== b.antal_indrykninger || a.periode_maaneder !== b.periode_maaneder
  || a.aktiv !== b.aktiv || a.raekkefoelge !== b.raekkefoelge || b.nyProcent !== "";
const datoTekst = (d: string) => d <= "2000-01-01" ? "fra start" : new Date(d + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short", year: "numeric" });

export default function Rabatter() {
  const [orig, setOrig] = useState<Raekke[]>([]);
  const [rows, setRows] = useState<Raekke[]>([]);
  const [kvOrig, setKvOrig] = useState<Kvantum[]>([]);
  const [kv, setKv] = useState<Kvantum[]>([]);
  const [kvSlet, setKvSlet] = useState<Set<string>>(new Set());
  const [regelOrig, setRegelOrig] = useState("sum");
  const [regel, setRegel] = useState("sum");
  const [gemmer, setGemmer] = useState(false);
  const [besked, setBesked] = useState<{ tekst: string; fejl: boolean } | null>(null);

  const hent = useCallback(async () => {
    const { data, error } = await supabase.from("rabattrin").select("*, satser:rabattrin_satser(procent, gyldig_fra)").order("raekkefoelge");
    if (error) { setBesked({ tekst: "Kunne ikke hente rabattrinene.", fejl: true }); return; }
    const l = (data as Trin[]).map((t) => ({ ...t, satser: t.satser.map((s) => ({ ...s, procent: Number(s.procent) })), nyProcent: "", nyFra: forste() }));
    setOrig(l); setRows(l);
    const [k, pi] = await Promise.all([
      supabase.from("kvantumtrin").select("*").order("fra_andel"),
      supabase.from("prisindstillinger").select("rabat_kombination").eq("id", 1).maybeSingle(),
    ]);
    const kl = ((k.data ?? []) as Kvantum[]).map((x) => ({ ...x, fra_andel: Number(x.fra_andel), rabat: Number(x.rabat) }));
    setKvOrig(kl); setKv(kl); setKvSlet(new Set());
    const r = (pi.data as { rabat_kombination: string } | null)?.rabat_kombination ?? "sum";
    setRegelOrig(r); setRegel(r);
  }, []);
  useEffect(() => { hent(); }, [hent]);

  const o = useMemo(() => new Map(orig.map((r) => [r.id, r])), [orig]);
  const nye = rows.filter((r) => r.ny);
  const rettede = rows.filter((r) => !r.ny && o.has(r.id) && aendret(o.get(r.id)!, r));
  const kvO = useMemo(() => new Map(kvOrig.map((r) => [r.id, r])), [kvOrig]);
  const kvNye = kv.filter((r) => r.ny);
  const kvRettede = kv.filter((r) => !r.ny && !kvSlet.has(r.id) && kvO.has(r.id) && kvAendret(kvO.get(r.id)!, r));
  const antal = nye.length + rettede.length + kvNye.length + kvRettede.length + kvSlet.size + (regel !== regelOrig ? 1 : 0);
  const retKv = (id: string, ae: Partial<Kvantum>) => { setBesked(null); setKv((l) => l.map((r) => (r.id === id ? { ...r, ...ae } : r))); };
  const ret = (id: string, ae: Partial<Raekke>) => { setBesked(null); setRows((l) => l.map((r) => (r.id === id ? { ...r, ...ae } : r))); };

  async function gem() {
    for (const r of [...nye, ...rettede]) {
      if (!r.navn.trim()) { setBesked({ tekst: "Alle trin skal have et navn.", fejl: true }); return; }
      if (r.nyProcent !== "" && (isNaN(Number(r.nyProcent)) || Number(r.nyProcent) < 0 || Number(r.nyProcent) > 100)) {
        setBesked({ tekst: `Rabatten for "${r.navn}" skal være mellem 0 og 100 %.`, fejl: true }); return;
      }
      if (r.ny && r.nyProcent === "") { setBesked({ tekst: `Skriv en rabat i procent for "${r.navn}".`, fejl: true }); return; }
    }
    for (const r of [...kvNye, ...kvRettede]) {
      if (!r.navn.trim()) { setBesked({ tekst: "Alle kvantumtrin skal have et navn.", fejl: true }); return; }
      if (!(r.fra_andel > 0) || r.rabat < 0 || r.rabat > 100) { setBesked({ tekst: `Tjek tallene for "${r.navn}". Andelen skal være over 0, og rabatten mellem 0 og 100 %.`, fejl: true }); return; }
    }
    setGemmer(true);
    let fejl: string | null = null;
    if (regel !== regelOrig) {
      const { error } = await supabase.from("prisindstillinger").update({ rabat_kombination: regel, opdateret: new Date().toISOString() }).eq("id", 1);
      if (error) fejl = "Reglen for at kombinere rabatter kunne ikke gemmes.";
    }
    if (!fejl && kvSlet.size) {
      const { error } = await supabase.from("kvantumtrin").delete().in("id", [...kvSlet]);
      if (error) fejl = "Et kvantumtrin kunne ikke slettes.";
    }
    for (const r of fejl ? [] : kvRettede) {
      const { error } = await supabase.from("kvantumtrin").update({ navn: r.navn.trim(), fra_andel: r.fra_andel, rabat: r.rabat, aktiv: r.aktiv }).eq("id", r.id);
      if (error) { fejl = "Et kvantumtrin kunne ikke gemmes."; break; }
    }
    if (!fejl && kvNye.length) {
      const { error } = await supabase.from("kvantumtrin").insert(kvNye.map((r) => ({ navn: r.navn.trim(), fra_andel: r.fra_andel, rabat: r.rabat, aktiv: r.aktiv })));
      if (error) fejl = "Det nye kvantumtrin kunne ikke gemmes.";
    }
    for (const r of fejl ? [] : rettede) {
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
      <IndstillingerFaner />
      <h1>Rabatter</h1>
      <h2>Rabataftaler</h2>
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
      <h2>Kvantumrabat</h2>
      <p className="muted">Gives automatisk efter annoncens størrelse i forhold til en hel side (se sideformatet under Publikationer og udgaver). Den største trin, annoncen når, gælder. Gælder alle trykte annoncer, ikke online og SoMe.</p>
      <div className="table-wrap">
        <table className="table kort">
          <thead><tr><th>Navn</th><th>Fra andel af en side</th><th>Rabat</th><th className="c">Vises</th><th /></tr></thead>
          <tbody>
            {[...kv].sort((a, b) => a.fra_andel - b.fra_andel).map((r) => (
              <tr key={r.id} className={kvSlet.has(r.id) ? "slettes" : r.ny ? "ny" : kvO.has(r.id) && kvAendret(kvO.get(r.id)!, r) ? "aendret" : r.aktiv ? "" : "inaktiv"}>
                <td className="kort-titel"><input value={r.navn} aria-label="Navn på kvantumtrin" onChange={(e) => retKv(r.id, { navn: e.target.value })} /></td>
                <td data-label="Fra andel af en side" className="nowrap">fra <input type="number" min={1} max={1000} style={{ width: "4.5rem" }} value={r.fra_andel} aria-label="Fra procent af en side"
                  onChange={(e) => retKv(r.id, { fra_andel: Number(e.target.value) })} /> %</td>
                <td data-label="Rabat" className="nowrap"><input type="number" min={0} max={100} style={{ width: "4.5rem" }} value={r.rabat} aria-label="Kvantumrabat i procent"
                  onChange={(e) => retKv(r.id, { rabat: Number(e.target.value) })} /> %</td>
                <td className="c" data-label="Vises"><input type="checkbox" checked={r.aktiv} aria-label="Vises" onChange={(e) => retKv(r.id, { aktiv: e.target.checked })} /></td>
                <td className="kort-handling">{r.ny
                  ? <button className="btn-link small" onClick={() => setKv((l) => l.filter((x) => x.id !== r.id))}>Fjern</button>
                  : <button className="btn-link small danger" onClick={() => {
                      if (!kvSlet.has(r.id) && !window.confirm(`Er du helt sikker?\n\nKvantumtrinnet "${r.navn}" bliver slettet, når du trykker "Gem ændringer".`)) return;
                      setBesked(null); setKvSlet((s) => { const z = new Set(s); if (z.has(r.id)) z.delete(r.id); else z.add(r.id); return z; });
                    }}>{kvSlet.has(r.id) ? "Fortryd" : "Slet"}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p><button className="btn-link" onClick={() => { setBesked(null); setKv((l) => [...l, { id: "ny-" + crypto.randomUUID(), navn: "", fra_andel: 75, rabat: 20, aktiv: true, ny: true }]); }}>+ Tilføj kvantumtrin</button></p>

      <h2>Når en kunde både har rabat og får kvantumrabat</h2>
      <div className="panel">
        {REGLER.map((r) => (
          <label key={r.v} className="radio-valg">
            <input type="radio" name="kombination" checked={regel === r.v} onChange={() => { setBesked(null); setRegel(r.v); }} />
            <span><strong>{r.t}</strong><br /><span className="muted small">Eksempel: {r.eks}</span></span>
          </label>
        ))}
        <p className="muted small">Den samlede rabat bliver aldrig over 100 %. Rabataftaler og manuel rabat gælder ikke online og SoMe.</p>
      </div>

      <Aarskunder />
      <NyeRabatter />

      <GemBar antal={antal} gemmer={gemmer} besked={besked?.tekst ?? null} fejl={!!besked?.fejl}
        onGem={gem} onFortryd={() => { setRows(orig); setKv(kvOrig); setKvSlet(new Set()); setRegel(regelOrig); setBesked(null); }} />
    </>
  );
}

const MOENSTER_TEKST: Record<string, string> = { hver: "hver uge", lige: "lige uger", ulige: "ulige uger", hver2: "hver 2. uge", hver3: "hver 3. uge", hver4: "hver 4. uge", valgte: "valgte uger" };

/** Rabatter givet de seneste dage, med hvad Deskflow ville foreslå nu (til at rette rabatter givet med den gamle regel) */
function NyeRabatter() {
  const [dage, setDage] = useState(7);
  const [rows, setRows] = useState<{ rabat_id: string; kunde_id: string; kunde: string; kundenummer: number | null; betegnelse: string;
    procent: number | null; oprettet: string; moenstre: string | null; forslag: string | null; forslag_procent: number | null }[] | null>(null);
  useEffect(() => {
    const fra = new Date(Date.now() - dage * 86400000).toISOString().slice(0, 10);
    supabase.rpc("nye_rabatter", { p_siden: fra }).then(({ data }) => setRows((data ?? []) as never));
  }, [dage]);
  return (
    <>
      <h2>Rabatter givet de seneste {" "}
        <select value={dage} onChange={(e) => setDage(Number(e.target.value))} aria-label="Antal dage" data-testid="nye-rabatter-dage">
          {[1, 7, 30, 90].map((d) => <option key={d} value={d}>{d === 1 ? "døgn" : `${d} dage`}</option>)}
        </select></h2>
      <div className="panel" data-testid="nye-rabatter">
        {rows === null ? <p className="muted">Indlæser …</p> : !rows.length ? <p className="muted">Ingen nye rabatter i perioden.</p> : (
          <table className="table kort">
            <thead><tr><th>Kunde</th><th>Rabat</th><th>Givet</th><th>Annoncer</th><th>Forslag nu</th></tr></thead>
            <tbody>{rows.map((r) => {
              const afviger = r.forslag_procent !== null && r.procent !== null && Number(r.forslag_procent) !== Number(r.procent);
              return (
                <tr key={r.rabat_id} className={afviger ? "afviger" : ""}>
                  <td data-label="Kunde"><a href={`/backbone/kunder/${r.kunde_id}`}>{r.kunde}</a>{r.kundenummer && <span className="muted small"> {r.kundenummer}</span>}</td>
                  <td data-label="Rabat">{r.betegnelse}{r.procent !== null && ` (${String(Number(r.procent)).replace(".", ",")} %)`}</td>
                  <td data-label="Givet" className="nowrap">{new Date(r.oprettet).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                  <td data-label="Annoncer">{(r.moenstre ?? "").split(", ").filter(Boolean).map((m) => MOENSTER_TEKST[m] ?? m).join(", ") || "–"}</td>
                  <td data-label="Forslag nu">{r.forslag ? `${r.forslag} (${String(Number(r.forslag_procent)).replace(".", ",")} %)` : "–"}{afviger && <span className="maerke gul">Afviger</span>}</td>
                </tr>);
            })}</tbody>
          </table>
        )}
        <p className="muted small">Ret rabatten på kundekortet under Salg. "Afviger" betyder, at kunden har fået en anden rabat, end aftalerne giver i dag.</p>
      </div>
    </>
  );
}

type AarsRaekke = { kunde_id: string; kunde: string; kundenummer: number | null; aftale_id: string; titel: string;
  nuvaerende: string | null; nuvaerende_procent: number | null; trin_id: string; navn: string; procent: number; gyldig_fra: string };
const pct = (n: number | null) => String(Number(n)).replace(".", ",") + " %";

/** Kunder med en årsaftale (hver uge i mindst et år), som har en lavere rabat end Årskunde */
function Aarskunder() {
  const [rows, setRows] = useState<AarsRaekke[] | null>(null);
  const [besked, setBesked] = useState<string | null>(null);
  const [arbejder, setArbejder] = useState(false);
  const hent = useCallback(() => {
    supabase.rpc("aarskunder_uden_rabat").then(({ data }) => setRows((data ?? []) as AarsRaekke[]));
  }, []);
  useEffect(() => { hent(); }, [hent]);
  const giv = async (liste: AarsRaekke[]) => {
    setArbejder(true); setBesked(null);
    let fejl = 0;
    for (const r of liste) {
      const { error } = await supabase.rpc("opgrader_rabat", { p_kunde_id: r.kunde_id, p_trin_id: r.trin_id, p_fra: r.gyldig_fra });
      if (error) fejl++;
    }
    setArbejder(false);
    setBesked(fejl ? `${liste.length - fejl} rettet, ${fejl} fejlede.` : liste.length === 1 ? `${liste[0].kunde} har fået ${liste[0].navn}.` : `${liste.length} kunder har fået Årskunde-rabat.`);
    hent();
  };
  if (rows === null) return null;
  return (
    <>
      <h2>Årskunder uden fuld rabat</h2>
      <div className="panel" data-testid="aarskunder">
        {!rows.length ? <p className="muted">Alle kunder med årsaftale har den rabat, de skal have.</p> : (
          <>
            <table className="table kort">
              <thead><tr><th>Kunde</th><th>Aftale</th><th>Har nu</th><th>Kan få</th><th></th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.kunde_id} data-testid="aarskunde-raekke">
                  <td data-label="Kunde"><a href={`/backbone/kunder/${r.kunde_id}`}>{r.kunde}</a>{r.kundenummer && <span className="muted small"> {r.kundenummer}</span>}</td>
                  <td data-label="Aftale"><a href={`/backbone/aftaler/${r.aftale_id}`}>{r.titel}</a></td>
                  <td data-label="Har nu">{r.nuvaerende ? `${r.nuvaerende} (${pct(r.nuvaerende_procent)})` : "Ingen rabat"}</td>
                  <td data-label="Kan få">{r.navn} ({pct(r.procent)}) fra {new Date(r.gyldig_fra + "T12:00").toLocaleDateString("da-DK", { day: "numeric", month: "short", year: "numeric" })}</td>
                  <td><button className="btn-lille" disabled={arbejder} onClick={() => giv([r])} data-testid="aarskunde-giv">Giv {pct(r.procent)}</button></td>
                </tr>))}
              </tbody>
            </table>
            <p><button className="btn btn-inline" disabled={arbejder} data-testid="aarskunde-giv-alle"
              onClick={() => { if (confirm(`Giv Årskunde-rabat til alle ${rows.length} kunder på listen?`)) giv(rows); }}>Giv alle {rows.length} kunder rabatten</button></p>
          </>
        )}
        {besked && <p className="ok" data-testid="aarskunde-besked">{besked}</p>}
        <p className="muted small">En årsaftale er en annonce hver uge i mindst et år, eller løbende uden slutdato. Annoncer, der allerede er prissat fra annoncesystemet, beholder deres pris.</p>
      </div>
    </>
  );
}
