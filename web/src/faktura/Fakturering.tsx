// Backbone → Fakturering (administrator): lav kladder for en periode, se dem igennem, send til e-conomic (kun kladder).
import { Fragment, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabase";
import { api } from "../api";
import { eksporterCsv } from "../eksport";

type Kladde = { id: string; noegle: string; modtager_kunde_id: string | null; modtager_betaler_id: string | null; periode_fra: string; periode_til: string;
  fakturadato: string; status: "kladde" | "sender" | "sendt" | "fejl"; economic_nr: number | null; fejl: string; sendt: string | null; oprettet: string;
  kunder: { navn: string; kundenummer: number } | null; betalere: { navn: string } | null };
type Linje = { id: string; kladde_id: string; linjenr: number; produkttype: string; tekst: string; antal: number; stykpris: number; rabat_pct: number; beloeb: number; aftale_id: string | null };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const kr = (n: number) => Number(n).toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kort = (s: string) => new Date(s + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short", year: "numeric" });
const STATUS: Record<Kladde["status"], string> = { kladde: "Klar", sender: "Sender …", sendt: "Sendt til e-conomic", fejl: "Fejl" };

export default function Fakturering() {
  const nu = new Date();
  const forrigeMd = new Date(nu.getFullYear(), nu.getMonth() - 1, 1);
  const [fra, setFra] = useState(iso(forrigeMd));
  const [til, setTil] = useState(iso(new Date(nu.getFullYear(), nu.getMonth(), 0)));
  const [intervaller, setIntervaller] = useState<string[]>(["maaned"]);
  const [datoValg, setDatoValg] = useState<"sidste_dag" | "i_dag">("sidste_dag");
  const [kladder, setKladder] = useState<Kladde[]>([]);
  const [linjer, setLinjer] = useState<Linje[]>([]);
  const [aaben, setAaben] = useState<string | null>(null);
  const [valgt, setValgt] = useState<Set<string>>(new Set());
  const [visSendte, setVisSendte] = useState(false);
  const [arbejder, setArbejder] = useState(false);
  const [besked, setBesked] = useState<{ tekst: string; fejl?: boolean } | null>(null);

  useEffect(() => {
    supabase.from("indstillinger").select("vaerdi").eq("noegle", "economic").maybeSingle().then(({ data }) => {
      const v = (data as { vaerdi: { fakturadato?: string } } | null)?.vaerdi;
      if (v?.fakturadato === "i_dag") setDatoValg("i_dag");
    });
  }, []);
  const hent = useCallback(async () => {
    let q = supabase.from("faktura_kladder").select("*, kunder(navn, kundenummer), betalere(navn)").order("oprettet", { ascending: false }).limit(300);
    if (!visSendte) q = q.neq("status", "sendt");
    const { data } = await q;
    const k = (data ?? []) as Kladde[];
    setKladder(k);
    if (k.length) {
      const { data: l } = await supabase.from("faktura_linjer").select("*").in("kladde_id", k.map((x) => x.id)).order("linjenr");
      setLinjer((l ?? []) as Linje[]);
    } else setLinjer([]);
    setValgt(new Set());
  }, [visSendte]);
  useEffect(() => { hent(); }, [hent]);

  const sum = (id: string) => linjer.filter((l) => l.kladde_id === id).reduce((t, l) => t + Number(l.beloeb), 0);
  const navn = (k: Kladde) => k.kunder?.navn ?? k.betalere?.navn ?? "";

  async function lav() {
    setArbejder(true); setBesked(null);
    const { data, error } = await supabase.rpc("lav_fakturakladder", { p_fra: fra, p_til: til, p_intervaller: intervaller, p_fakturadato: datoValg === "i_dag" ? iso(new Date()) : til });
    setArbejder(false);
    if (error) { setBesked({ tekst: error.message, fejl: true }); return; }
    setBesked({ tekst: data ? `${data} ${data === 1 ? "kladde er lavet" : "kladder er lavet"}. Se dem igennem, og send dem til e-conomic.` : "Der var intet nyt at fakturere i perioden." });
    hent();
  }
  async function send(ids: string[]) {
    if (!ids.length) return;
    if (!window.confirm(`Send ${ids.length} ${ids.length === 1 ? "kladde" : "kladder"} til e-conomic?\n\nDer oprettes kun kladder. De skal kontrolleres og bogføres i e-conomic.`)) return;
    setArbejder(true); setBesked(null);
    try {
      const r = await api<{ resultater: { id: string; status: string; fejl?: string }[] }>("/api/economic/send", { body: { ids } });
      const ok = r.resultater.filter((x) => x.status === "sendt").length, fejl = r.resultater.length - ok;
      setBesked({ tekst: `${ok} sendt til e-conomic${fejl ? `, ${fejl} med fejl (se nedenfor)` : ""}.`, fejl: fejl > 0 });
    } catch (e) { setBesked({ tekst: (e as Error).message, fejl: true }); }
    setArbejder(false); hent();
  }
  async function slet(k: Kladde) {
    if (!window.confirm(`Slet kladden til ${navn(k)}?\n\nLinjerne kan laves igen ved næste kørsel.`)) return;
    const { error } = await supabase.from("faktura_kladder").delete().eq("id", k.id);
    if (error) setBesked({ tekst: "Kladden kunne ikke slettes.", fejl: true }); else hent();
  }
  const klar = kladder.filter((k) => k.status === "kladde" || k.status === "fejl");

  return (
    <>
      <div className="row"><h1 style={{ margin: 0 }}>Fakturering</h1><div className="spacer" /><Link to="/indstillinger/economic" className="small">Indstillinger for e-conomic</Link></div>
      <div className="panel">
        <h2>Lav fakturakladder</h2>
        <div className="row wrap" style={{ alignItems: "flex-end" }}>
          <label>Fra<input type="date" value={fra} onChange={(e) => setFra(e.target.value)} /></label>
          <label>Til<input type="date" value={til} onChange={(e) => setTil(e.target.value)} /></label>
          <label>Fakturadato<select value={datoValg} onChange={(e) => setDatoValg(e.target.value as "sidste_dag" | "i_dag")}>
            <option value="sidste_dag">Sidste dag i perioden ({kort(til)})</option><option value="i_dag">I dag</option></select></label>
        </div>
        <div className="chips" role="group" aria-label="Kunder der faktureres" style={{ marginTop: "0.6rem" }}>
          <span className="muted small" style={{ alignSelf: "center" }}>Kunder, der faktureres</span>
          {([["uge", "hver uge"], ["maaned", "hver måned"], ["kvartal", "hvert kvartal"]] as const).map(([v, t]) => (
            <button key={v} type="button" aria-pressed={intervaller.includes(v)} className={"chip" + (intervaller.includes(v) ? " valgt" : "")}
              onClick={() => setIntervaller((l) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]))}>{t}</button>
          ))}
        </div>
        <p className="muted small">Print: uger, der er udkommet i perioden. Online og SoMe: linjer, der starter i perioden. Pakkepriser følger aftalens fakturaplan. Det, der allerede er faktureret, kommer ikke med igen.</p>
        <button className="btn btn-inline" disabled={arbejder || !intervaller.length} onClick={lav}>Lav fakturakladder</button>
      </div>
      {besked && <div className={besked.fejl ? "fejl-boks" : "ok-boks"} role="status">{besked.tekst}</div>}

      <div className="row wrap" style={{ margin: "0.8rem 0 0.4rem" }}>
        <h2 style={{ margin: 0 }}>Kladder</h2>
        <label className="inline small"><input type="checkbox" checked={visSendte} onChange={(e) => setVisSendte(e.target.checked)} /> Vis også sendte</label>
        <div className="spacer" />
        <button className="btn-link" disabled={!linjer.length} onClick={() => eksporterCsv(`fakturalinjer-${iso(new Date())}.csv`, [
          { navn: "Modtager", vaerdi: (l: Linje) => { const k = kladder.find((x) => x.id === l.kladde_id); return k ? navn(k) : ""; } },
          { navn: "Fakturadato", vaerdi: (l: Linje) => kladder.find((x) => x.id === l.kladde_id)?.fakturadato },
          { navn: "Status", vaerdi: (l: Linje) => STATUS[kladder.find((x) => x.id === l.kladde_id)?.status ?? "kladde"] },
          { navn: "Tekst", vaerdi: (l: Linje) => l.tekst }, { navn: "Antal", vaerdi: (l: Linje) => String(l.antal).replace(".", ",") },
          { navn: "Stykpris", vaerdi: (l: Linje) => String(l.stykpris).replace(".", ",") }, { navn: "Rabat %", vaerdi: (l: Linje) => String(l.rabat_pct).replace(".", ",") },
          { navn: "Beløb", vaerdi: (l: Linje) => String(l.beloeb).replace(".", ",") }], linjer)}>Eksportér til Excel</button>
        <button className="btn btn-inline" disabled={arbejder || !valgt.size} onClick={() => send([...valgt])}>Send valgte ({valgt.size})</button>
        <button className="btn btn-inline" disabled={arbejder || !klar.length} onClick={() => send(klar.map((k) => k.id))}>Send alle klar ({klar.length})</button>
      </div>
      <div className="table-wrap">
        <table className="table kort">
          <thead><tr><th className="c"><input type="checkbox" aria-label="Vælg alle" checked={klar.length > 0 && valgt.size === klar.length}
            onChange={(e) => setValgt(e.target.checked ? new Set(klar.map((k) => k.id)) : new Set())} /></th>
            <th>Modtager</th><th>Periode</th><th>Fakturadato</th><th className="h">Beløb ekskl. moms</th><th>Status</th><th /></tr></thead>
          <tbody>
            {kladder.map((k) => (
              <Fragment key={k.id}>
                <tr className={k.status === "fejl" ? "raekke-roed" : ""}>
                  <td className="c">{(k.status === "kladde" || k.status === "fejl") && <input type="checkbox" aria-label={`Vælg ${navn(k)}`} checked={valgt.has(k.id)}
                    onChange={(e) => setValgt((s) => { const n = new Set(s); if (e.target.checked) n.add(k.id); else n.delete(k.id); return n; })} />}</td>
                  <td data-label="Modtager"><button className="btn-link" onClick={() => setAaben(aaben === k.id ? null : k.id)}>{aaben === k.id ? "▾" : "▸"} {navn(k)}</button>
                    <div className="muted small">{k.kunder ? `Kundenr. ${k.kunder.kundenummer}` : "Anden betaler"} · {linjer.filter((l) => l.kladde_id === k.id).length} linjer</div></td>
                  <td data-label="Periode" className="nowrap">{kort(k.periode_fra)} – {kort(k.periode_til)}</td>
                  <td data-label="Fakturadato" className="nowrap">{kort(k.fakturadato)}</td>
                  <td data-label="Beløb" className="h nowrap"><b>{kr(sum(k.id))} kr.</b></td>
                  <td data-label="Status">{STATUS[k.status]}{k.economic_nr && <div className="small muted">Kladde nr. {k.economic_nr}</div>}
                    {k.status === "fejl" && <div className="small roed">{k.fejl}</div>}</td>
                  <td>{(k.status === "kladde" || k.status === "fejl") && <button className="btn-link small" onClick={() => slet(k)}>Slet</button>}</td>
                </tr>
                {aaben === k.id && (
                  <tr className="fakturalinjer"><td colSpan={7}>
                    <table className="table">
                      <thead><tr><th>Tekst</th><th className="h">Antal</th><th className="h">Stykpris</th><th className="h">Rabat</th><th className="h">Beløb</th></tr></thead>
                      <tbody>{linjer.filter((l) => l.kladde_id === k.id).map((l) => (
                        <tr key={l.id}><td>{l.aftale_id ? <Link to={`/backbone/aftaler/${l.aftale_id}`}>{l.tekst}</Link> : l.tekst}</td>
                          <td className="h">{Number(l.antal).toLocaleString("da-DK")}</td><td className="h nowrap">{kr(l.stykpris)}</td>
                          <td className="h">{Number(l.rabat_pct) ? `${Number(l.rabat_pct).toLocaleString("da-DK")} %` : "–"}</td><td className="h nowrap">{kr(l.beloeb)}</td></tr>
                      ))}</tbody>
                    </table>
                  </td></tr>
                )}
              </Fragment>
            ))}
            {!kladder.length && <tr><td colSpan={7} className="muted">Ingen kladder{visSendte ? "" : ", der venter"}.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
