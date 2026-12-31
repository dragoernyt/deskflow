// Rubrikannoncer: én rubrik pr. avis med købere (rigtige kunder) og antal linjer. Grafikeren sætter rubrikkens størrelse uge for uge.
// Bruges på kundekortet for kunden Rubrikannoncer og i Avisen.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { SALG_ROLLER, useMe } from "../me";
import { isoUge, avisNr } from "../aftaler/typer";
import { datoKort } from "../format";

type Annonce = { aftale_id: string; kunde_id: string; kunde: string; kundenummer: number | null; linjer: number; tekst: string;
  linjepris: number | null; pris: number | null; faktureret: boolean };
type Status = { kunde_id: string | null; pris_pr_linje: number | null; blok: { aftale_id: string; spalter: number; hoejde_mm: number; sidenummer: number | null } | null; annoncer: Annonce[] };
type Kunde = { id: string; navn: string; kundenummer: number | null };
const kr = (n: number | null) => n === null ? "" : `${Number(n).toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kr.`;

export function RubrikUge({ udgaveId, kompakt = false, onAendret }: { udgaveId: string; kompakt?: boolean; onAendret?: () => void }) {
  const { har } = useMe();
  const seSalg = har(...SALG_ROLLER);
  const kanStoerrelse = har("administrator", "saelger", "redaktor", "layouter");
  const [s, setS] = useState<Status | null>(null);
  const [str, setStr] = useState({ spalter: "", hoejde: "" });
  const [ny, setNy] = useState<{ soeg: string; kunde: Kunde | null; linjer: string; tekst: string; kategori: string } | null>(null);
  const [fund, setFund] = useState<Kunde[]>([]);
  const [ret, setRet] = useState<{ id: string; linjer: string; tekst: string } | null>(null);
  const [fejl, setFejl] = useState<string | null>(null);

  const hent = useCallback(async () => {
    const { data } = await supabase.rpc("rubrik_status", { p_udgave_id: udgaveId });
    const st = data as Status | null;
    setS(st);
    setStr({ spalter: st?.blok ? String(st.blok.spalter) : "", hoejde: st?.blok ? String(Number(st.blok.hoejde_mm)) : "" });
  }, [udgaveId]);
  useEffect(() => { hent(); }, [hent]);

  useEffect(() => {
    if (!ny || ny.kunde || ny.soeg.trim().length < 2) { setFund([]); return; }
    const t = setTimeout(async () => {
      const q = ny.soeg.trim().replace(/[%,()]/g, " ");
      const { data } = await supabase.from("kunder").select("id, navn, kundenummer").ilike("navn", `%${q}%`).neq("status", "lukket").order("navn").limit(8);
      setFund((data ?? []) as Kunde[]);
    }, 250);
    return () => clearTimeout(t);
  }, [ny]);

  const efter = async (error: { message: string } | null, besked: string) => {
    if (error) { setFejl(error.message.includes("faktureret") ? error.message : besked); return false; }
    setFejl(null); await hent(); onAendret?.(); return true;
  };
  async function gemStoerrelse(fjern = false) {
    const sp = fjern ? 0 : Number(str.spalter), h = fjern ? 0 : Number(str.hoejde.replace(",", "."));
    if (!fjern && !(sp >= 1 && h > 0)) { setFejl("Skriv spalter og højde i mm."); return; }
    const { error } = await supabase.rpc("rubrik_stoerrelse", { p_udgave_id: udgaveId, p_spalter: sp, p_hoejde_mm: h });
    efter(error, "Størrelsen kunne ikke gemmes.");
  }
  async function tilfoej() {
    if (!ny) return;
    const linjer = Number(ny.linjer);
    if (!(linjer >= 1)) { setFejl("Skriv antal linjer."); return; }
    let kunde = ny.kunde;
    if (!kunde) {
      const navn = ny.soeg.trim();
      if (!navn) { setFejl("Vælg eller skriv en kunde."); return; }
      const { data, error } = await supabase.from("kunder").insert({ navn, kategori: ny.kategori }).select("id, navn, kundenummer").single();
      if (error || !data) { setFejl("Kunden kunne ikke oprettes."); return; }
      kunde = data as Kunde;
    }
    const { error } = await supabase.rpc("rubrik_tilfoej", { p_udgave_id: udgaveId, p_kunde_id: kunde.id, p_linjer: linjer, p_tekst: ny.tekst });
    if (await efter(error, "Rubrikannoncen kunne ikke tilføjes.")) setNy(null);
  }
  async function gemRet() {
    if (!ret) return;
    const { error } = await supabase.rpc("rubrik_ret", { p_aftale_id: ret.id, p_linjer: Number(ret.linjer), p_tekst: ret.tekst });
    if (await efter(error, "Rubrikannoncen kunne ikke rettes.")) setRet(null);
  }
  async function fjern(a: Annonce) {
    if (!confirm(`Fjern ${a.kunde} fra rubrikken?`)) return;
    const { error } = await supabase.rpc("rubrik_fjern", { p_aftale_id: a.aftale_id });
    efter(error, "Rubrikannoncen kunne ikke fjernes.");
  }

  if (!s) return <p className="muted small">Indlæser …</p>;
  const linjerIAlt = s.annoncer.reduce((t, a) => t + a.linjer, 0);
  return (
    <div className={`rubrik ${kompakt ? "kompakt" : ""}`} data-testid="rubrik">
      <div className="row" style={{ alignItems: "baseline" }}>
        <b>Rubrikannoncer</b>
        <span className="muted small">{s.annoncer.length} {s.annoncer.length === 1 ? "annonce" : "annoncer"} · {linjerIAlt} linjer</span>
        <div className="spacer" />
        {s.kunde_id && kompakt && <Link className="small" to={`/backbone/kunder/${s.kunde_id}`}>Åbn</Link>}
      </div>

      {s.annoncer.length > 0 && (
        <table className="table kort rubrik-tabel">
          <tbody>{s.annoncer.map((a) => ret?.id === a.aftale_id ? (
            <tr key={a.aftale_id}>
              <td data-label="Kunde">{a.kunde}</td>
              <td data-label="Linjer"><input type="number" min={1} className="lille" value={ret.linjer} onChange={(e) => setRet({ ...ret, linjer: e.target.value })} aria-label="Antal linjer" /></td>
              <td data-label="Tekst"><input value={ret.tekst} onChange={(e) => setRet({ ...ret, tekst: e.target.value })} aria-label="Tekst" /></td>
              <td><button className="btn-lille" onClick={gemRet}>Gem</button> <button className="btn-link small" onClick={() => setRet(null)}>Annullér</button></td>
            </tr>
          ) : (
            <tr key={a.aftale_id} data-testid="rubrik-raekke">
              <td data-label="Kunde"><Link to={`/backbone/kunder/${a.kunde_id}`}>{a.kunde}</Link>{a.kundenummer && !kompakt && <span className="muted small"> {a.kundenummer}</span>}</td>
              <td data-label="Linjer" className="nowrap">{a.linjer} {a.linjer === 1 ? "linje" : "linjer"}</td>
              {!kompakt && <td data-label="Tekst" className="small">{a.tekst || <span className="muted">–</span>}</td>}
              {seSalg && <td data-label="Pris" className="nowrap">{kr(a.pris)}{a.faktureret && <span className="maerke">Faktureret</span>}</td>}
              {seSalg && <td className="nowrap">{!a.faktureret && <>
                <button className="btn-link small" onClick={() => setRet({ id: a.aftale_id, linjer: String(a.linjer), tekst: a.tekst })}>Ret</button>{" "}
                <button className="btn-link small danger" onClick={() => fjern(a)} aria-label={`Fjern ${a.kunde}`}>×</button></>}</td>}
            </tr>
          ))}</tbody>
        </table>
      )}

      {seSalg && (ny ? (
        <div className="rubrik-ny form-gitter" data-testid="rubrik-ny">
          <label className="bred">Kunde
            {ny.kunde ? <span className="valgt-kunde">{ny.kunde.navn} <button className="btn-link small" onClick={() => setNy({ ...ny, kunde: null })}>Skift</button></span> : (
              <input autoFocus value={ny.soeg} placeholder="Søg på navn" onChange={(e) => setNy({ ...ny, soeg: e.target.value })} data-testid="rubrik-soeg" />)}
          </label>
          {!ny.kunde && fund.length > 0 && (
            <div className="valgliste-fund bred">{fund.map((k) => (
              <button key={k.id} type="button" onClick={() => setNy({ ...ny, kunde: k })}>{k.navn} <span className="muted small">{k.kundenummer}</span></button>))}</div>
          )}
          {!ny.kunde && ny.soeg.trim().length >= 2 && (
            <label className="bred small">Findes kunden ikke, oprettes "{ny.soeg.trim()}" som
              <select value={ny.kategori} onChange={(e) => setNy({ ...ny, kategori: e.target.value })} data-testid="rubrik-kategori">
                <option value="privat">privatkunde</option><option value="erhverv">erhvervskunde</option></select></label>
          )}
          <label>Antal linjer<input type="number" min={1} value={ny.linjer} onChange={(e) => setNy({ ...ny, linjer: e.target.value })} data-testid="rubrik-linjer" /></label>
          <label>Tekst (valgfri)<input value={ny.tekst} onChange={(e) => setNy({ ...ny, tekst: e.target.value })} data-testid="rubrik-tekst" /></label>
          <div className="row bred">
            <button className="btn btn-inline" onClick={tilfoej} data-testid="rubrik-tilfoej">Tilføj</button>
            <button className="btn-link" onClick={() => setNy(null)}>Annullér</button>
            {s.pris_pr_linje !== null && <span className="muted small">{Number(s.pris_pr_linje) > 0 ? `${kr(s.pris_pr_linje)} pr. linje` : "Prisen pr. linje er ikke sat (Indstillinger → Priser)"}</span>}
          </div>
        </div>
      ) : (
        <p style={{ margin: "0.4rem 0" }}><button className="btn-link" onClick={() => setNy({ soeg: "", kunde: null, linjer: "3", tekst: "", kategori: "privat" })} data-testid="rubrik-plus">+ Tilføj kunde</button></p>
      ))}

      <div className="rubrik-stoerrelse row small" data-testid="rubrik-stoerrelse">
        <span>Størrelse i avisen:</span>
        {!s.blok && <span className="maerke gul">Størrelse mangler</span>}
        {kanStoerrelse ? <>
          <input type="number" min={1} max={8} className="lille" value={str.spalter} placeholder="sp." onChange={(e) => setStr({ ...str, spalter: e.target.value })} aria-label="Spalter" data-testid="rubrik-spalter" />
          ×
          <input type="number" min={1} className="lille" value={str.hoejde} placeholder="mm" onChange={(e) => setStr({ ...str, hoejde: e.target.value })} aria-label="Højde i mm" data-testid="rubrik-hoejde" /> mm
          <button className="btn-lille" onClick={() => gemStoerrelse()} data-testid="rubrik-gem-stoerrelse">Gem</button>
          {s.blok && <button className="btn-link small" onClick={() => gemStoerrelse(true)}>Fjern fra avisen</button>}
        </> : s.blok && <span>{s.blok.spalter} × {Number(s.blok.hoejde_mm).toLocaleString("da-DK")} mm</span>}
      </div>
      {fejl && <p className="fejl small" role="alert">{fejl}</p>}
    </div>
  );
}

/** På kundekortet: vises kun for kunden Rubrikannoncer. Vælg avis og ret rubrikken. */
export function RubrikKunde({ kundeId }: { kundeId: string }) {
  const [erRubrik, setErRubrik] = useState(false);
  const [udg, setUdg] = useState<{ id: string; udgivelsesdato: string }[]>([]);
  const [valgt, setValgt] = useState("");
  useEffect(() => {
    supabase.from("indstillinger").select("vaerdi").eq("noegle", "rubrik").maybeSingle().then(async ({ data }) => {
      const id = (data as { vaerdi: { kunde_id?: string } } | null)?.vaerdi?.kunde_id;
      if (id !== kundeId) return;
      setErRubrik(true);
      const fra = new Date(Date.now() - 28 * 86400000).toISOString().slice(0, 10);
      const { data: p } = await supabase.from("publikationer").select("id").eq("kode", "dragoer-nyt").single();
      const { data: u } = await supabase.from("udgaver").select("id, udgivelsesdato").eq("publikation_id", p?.id ?? "").eq("aflyst", false)
        .gte("udgivelsesdato", fra).order("udgivelsesdato").limit(30);
      const liste = (u ?? []) as { id: string; udgivelsesdato: string }[];
      setUdg(liste);
      const idag = new Date().toISOString().slice(0, 10);
      setValgt((liste.find((x) => x.udgivelsesdato >= idag) ?? liste[0])?.id ?? "");
    });
  }, [kundeId]);
  if (!erRubrik) return null;
  return (
    <section className="panel" data-testid="rubrik-kunde" style={{ marginBottom: "0.8rem" }}>
      <div className="row"><h2 style={{ margin: 0 }}>Rubrikken</h2><div className="spacer" />
        <select value={valgt} onChange={(e) => setValgt(e.target.value)} aria-label="Avis" data-testid="rubrik-avis">
          {udg.map((u) => <option key={u.id} value={u.id}>{avisNr(u.udgivelsesdato)} · {datoKort(u.udgivelsesdato)}</option>)}
        </select></div>
      {valgt && <RubrikUge key={valgt} udgaveId={valgt} />}
      <p className="muted small">Hver køber får sin egen faktura med linjer × pris pr. linje, når avisen er udkommet. Grafikeren sætter rubrikkens størrelse for ugen, og så står den i Avisen.</p>
    </section>
  );
}
