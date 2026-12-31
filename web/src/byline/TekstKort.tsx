// Tekstens kort: alle felter, billed- og rubrikberegneren og felterne til CMS'ets API.
import { useState } from "react";
import { supabase } from "../supabase";
import { isoUge, avisNr } from "../aftaler/typer";
import { tidspunkt } from "../format";
import { BILLEDFORMATER, RUBRIKSTOERRELSER, billedeCm, rubrik, underrubrik } from "./beregnere";
import { KATEGORIER, STATUSSER, brugtCm, cm, cm1, estimeret, statusNavn, tekstnr, type Tekst } from "./typer";
import type { Udgave } from "./plads";
import { Felt } from "./Felt";
import { Kommentarer, TekstLog } from "./Kommentarer";

type Person = { id: string; fulde_navn: string; initialer: string };
const tal = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));

export default function TekstKort({ tekst: t, folk, udgaver, antalSider, serie, advarsler, onGem, onAvis, onNySerie, onFjernSerie, onSlet, onLuk, onAabn, onAendret }: {
  tekst: Tekst; folk: Person[]; udgaver: Udgave[]; antalSider: (id: string | null) => number; serie: Tekst[]; advarsler: string[];
  onGem: (f: Partial<Tekst>) => void; onAvis: (til: string | null) => void; onNySerie: () => void; onFjernSerie: () => void;
  onSlet: () => void; onLuk: () => void; onAabn: (id: string) => void; onAendret?: () => void;
}) {
  const [billeder, setBilleder] = useState<{ format: string; spalter: number }[]>([]);
  const [rub, setRub] = useState({ spalter: 4, anslag: 0, pkt: 34, trompet: false, under: 0 });
  const [slet, setSlet] = useState(false);
  const [fane, setFane] = useState<"tekst" | "log">("tekst");
  const u = udgaver.find((x) => x.id === t.udgave_id);
  const billedSum = billeder.reduce((s, b) => s + billedeCm(b.format, b.spalter), 0);
  const r = rubrik(rub.anslag, rub.spalter, rub.pkt, rub.trompet);
  const ur = underrubrik(rub.under, rub.spalter);
  const beregnet = billedSum + (r?.cm ?? 0) + (ur?.cm ?? 0);

  return (
    <div className="dialog-baggrund" onClick={onLuk}>
      <div className="dialog tekstkort" role="dialog" aria-label="Tekst" onClick={(e) => e.stopPropagation()}>
        <div className="row"><h2 style={{ margin: 0 }}>{t.titel || "Ny tekst"}</h2><div className="spacer" /><button type="button" className="btn-link" onClick={onLuk}>Luk</button></div>
        <p className="muted small">
          {u ? <>{avisNr(u.udgivelsesdato)} · nr. {tekstnr(t.nummer, isoUge(u.udgivelsesdato), t.bogstav)}</> : "I tekstbanken uden avis"}
          {t.saet_op_som && <> · <span className="maerke">Sat op som {t.saet_op_som}</span></>} · ændret {tidspunkt(t.opdateret)}
        </p>
        <div className="faner small" role="tablist">
          <button type="button" role="tab" aria-selected={fane === "tekst"} className={fane === "tekst" ? "aktiv" : ""} onClick={() => setFane("tekst")}>Tekst</button>
          <button type="button" role="tab" aria-selected={fane === "log"} className={fane === "log" ? "aktiv" : ""} onClick={() => setFane("log")}>Log</button>
        </div>
        {fane === "log" ? <TekstLog key={t.opdateret} tekstId={t.id} folk={folk} udgaver={udgaver} /> : <>
        <Kommentarer tekstId={t.id} advarsler={advarsler} folk={folk} onAendret={onAendret} />
        <div className="form-gitter">
          <label className="bred">Titel<Felt vaerdi={t.titel} navn="Titel" bred onGem={(v) => onGem({ titel: v })} /></label>
          <label>Journalist
            <select value={t.journalist_id ?? ""} onChange={(e) => onGem({ journalist_id: e.target.value || null })}>
              <option value="">–</option>{folk.map((f) => <option key={f.id} value={f.id}>{f.fulde_navn || f.initialer}</option>)}
            </select></label>
          <label>Status
            <select value={t.status} onChange={(e) => onGem({ status: e.target.value as Tekst["status"] })}>
              {STATUSSER.map((s) => <option key={s.kode} value={s.kode}>{s.navn}</option>)}
            </select></label>
          <label>Kategori
            <select value={t.kategori ?? ""} onChange={(e) => onGem({ kategori: (e.target.value || null) as Tekst["kategori"] })}>
              <option value="">–</option>{KATEGORIER.map((k) => <option key={k.kode} value={k.kode}>{k.navn}</option>)}
            </select></label>
          <label>Avis
            <select value={t.udgave_id ?? ""} onChange={(e) => onAvis(e.target.value || null)}>
              <option value="">Tekstbanken (uden avis)</option>
              {udgaver.map((x) => <option key={x.id} value={x.id}>{avisNr(x.udgivelsesdato)} · {new Date(x.udgivelsesdato + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short" })}</option>)}
            </select></label>
          <label>Side
            <select value={t.sidenummer ?? ""} disabled={!t.udgave_id} onChange={(e) => onGem({ sidenummer: e.target.value ? Number(e.target.value) : null })}>
              <option value="">–</option>{Array.from({ length: antalSider(t.udgave_id) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select></label>
          {t.sidenummer != null && !t.til_side && (
            <label>Plads på siden
              <select value={t.sideplads ?? ""} onChange={(e) => onGem({ sideplads: (e.target.value || null) as Tekst["sideplads"] })} data-testid="sideplads">
                <option value="">Hele bredden</option>
                <option value="venstre">Venstre spalte{t.sidenummer === 1 ? " (forsidebillede)" : t.sidenummer === 2 ? " (leder)" : ""}</option>
                <option value="hoejre">Højre spalte{t.sidenummer === 1 ? " (forsidehistorie)" : t.sidenummer === 2 ? " (ugens pletskud)" : ""}</option>
              </select></label>
          )}
          {t.sidenummer != null && t.sidenummer % 2 === 0 && t.sidenummer + 1 <= antalSider(t.udgave_id) && (
            <div className="bred opslag-valg" data-testid="opslag">
              <label className="inline"><input type="checkbox" checked={!!t.til_side} onChange={(e) => onGem({ til_side: e.target.checked ? t.sidenummer! + 1 : null })} /> Over opslaget side {t.sidenummer}–{t.sidenummer + 1}</label>
              {t.til_side && (
                <label className="inline">Heraf på side {t.til_side} (cm)
                  <Felt tal navn="Cm på højre side" vaerdi={t.cm_til_side} onGem={(v) => onGem({ cm_til_side: tal(v) })} />
                  <span className="muted">{t.cm_til_side == null ? `tom = halvdelen (${cm(brugtCm(t) / 2)})` : `side ${t.sidenummer}: ${cm(Math.max(0, brugtCm(t) - Number(t.cm_til_side)))} cm`}</span>
                </label>
              )}
            </div>
          )}
          <label className="inline"><input type="checkbox" checked={t.vent} onChange={(e) => onGem({ vent: e.target.checked })} /> Vent (tæller ikke med, og sendes tilbage til tekstbanken, når ugen afsluttes)</label>
          <label>Brødtekst (cm)<Felt tal navn="Brødtekst cm" vaerdi={t.broedtekst_cm} onGem={(v) => onGem({ broedtekst_cm: tal(v) })} /></label>
          <label>Andet (cm)<Felt tal navn="Andet cm" vaerdi={t.andet_cm} onGem={(v) => onGem({ andet_cm: tal(v) })} /></label>
          <label>Estimeret (cm)<input value={cm(estimeret(t))} readOnly className="celle-felt tal" /></label>
          <label>Rigtig (cm)<Felt tal navn="Rigtig cm" vaerdi={t.rigtig_cm} onGem={(v) => onGem({ rigtig_cm: tal(v) })} /></label>
        </div>

        <div className="beregner small" data-testid="serie">
          <b>Serie</b>
          {serie.length > 1 ? (
            <ul className="serieliste">
              {serie.sort((a, b) => (a.bogstav ?? "A").localeCompare(b.bogstav ?? "A")).map((x) => {
                const xu = udgaver.find((y) => y.id === x.udgave_id);
                return <li key={x.id} className={x.id === t.id ? "denne" : ""}>
                  <b>{x.bogstav ?? "A"}</b> <button type="button" className="btn-link" disabled={x.id === t.id} onClick={() => onAabn(x.id)}>{x.titel || "Uden titel"}</button>
                  <span className="muted"> · {xu ? `avis ${avisNr(xu.udgivelsesdato)}` : "tekstbanken"}{x.sidenummer ? `, side ${x.sidenummer}` : ""} · {statusNavn(x.status)}</span>
                </li>;
              })}
            </ul>
          ) : <span className="muted"> Teksten er ikke en del af en serie.</span>}
          <div className="row">
            {!t.hoved_id && <button type="button" className="btn-lille" onClick={onNySerie}>+ Ny B-, C- … tekst</button>}
            {t.hoved_id && <button type="button" className="btn-lille" onClick={onFjernSerie}>Fjern fra serien</button>}
          </div>
        </div>

        <details className="beregner" open>
          <summary>Billeder og rubrik</summary>
          <div className="small">
            <b>Billeder</b>
            {billeder.length === 0 && <span className="muted small" data-testid="ingen-billeder">0 billeder</span>}
            {billeder.map((b, i) => (
              <div className="row" key={i}>
                <select value={b.format} onChange={(e) => setBilleder((l) => l.map((x, j) => (j === i ? { ...x, format: e.target.value } : x)))} aria-label="Billedformat">
                  {BILLEDFORMATER.map((f) => <option key={f.navn}>{f.navn}</option>)}
                </select>
                <select value={b.spalter} onChange={(e) => setBilleder((l) => l.map((x, j) => (j === i ? { ...x, spalter: Number(e.target.value) } : x)))} aria-label="Spalter">
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => <option key={s} value={s}>{s} sp.</option>)}
                </select>
                <span data-testid="billede-cm">{billedeCm(b.format, b.spalter)} cm</span>
                {<button type="button" className="btn-link" onClick={() => setBilleder((l) => l.filter((_, j) => j !== i))}>Fjern</button>}
              </div>
            ))}
            <button type="button" className="btn-link" onClick={() => setBilleder((l) => [...l, { format: BILLEDFORMATER[0].navn, spalter: 4 }])}>+ Billede</button>
            <div className="row wrap" style={{ marginTop: "0.6rem" }}>
              <b>Rubrik</b>
              <label className="inline">Spalter <select aria-label="Rubrikkens spalter" value={rub.spalter} onChange={(e) => setRub({ ...rub, spalter: Number(e.target.value) })}>{[1, 2, 3, 4, 5, 6, 7, 8].map((s) => <option key={s}>{s}</option>)}</select></label>
              <label className="inline">Anslag <input className="celle-felt tal" type="number" min={0} value={rub.anslag || ""} onChange={(e) => setRub({ ...rub, anslag: Number(e.target.value) })} aria-label="Anslag i rubrikken" /></label>
              <label className="inline">Størrelse <select value={rub.pkt} onChange={(e) => setRub({ ...rub, pkt: Number(e.target.value) })}>{RUBRIKSTOERRELSER.map((s) => <option key={s.pkt} value={s.pkt}>{s.navn} ({s.pkt})</option>)}</select></label>
              <label className="inline"><input type="checkbox" checked={rub.trompet} onChange={(e) => setRub({ ...rub, trompet: e.target.checked })} /> Trompet</label>
              <label className="inline">Underrubrik, anslag <input className="celle-felt tal" type="number" min={0} value={rub.under || ""} onChange={(e) => setRub({ ...rub, under: Number(e.target.value) })} aria-label="Anslag i underrubrikken" /></label>
            </div>
            {r && <div data-testid="rubrik-resultat">Rubrik: {r.linjer} linje(r) · {cm1(r.hoejde)} mm · {cm1(r.cm)} cm</div>}
            {ur && <div>Underrubrik: {ur.linjer} linje(r) · {cm1(ur.hoejde)} mm · {cm1(ur.cm)} cm</div>}
            <div className="row" style={{ marginTop: "0.5rem" }}>
              <span>I alt <b data-testid="beregnet-cm">{cm(beregnet)} cm</b></span>
              <button type="button" className="btn-lille" disabled={!beregnet} onClick={() => onGem({ andet_cm: Math.round(beregnet * 10) / 10 })}>Sæt i Andet</button>
            </div>
          </div>
        </details>

        <details className="beregner">
          <summary>CMS (udfyldes automatisk, når der er API-adgang)</summary>
          <div className="small">
            <div>Link: {t.cms_url ? <a href={t.cms_url} target="_blank" rel="noopener">{t.cms_url}</a> : <span className="muted">–</span>}</div>
            <div>CMS-nummer: {t.cms_id ?? <span className="muted">–</span>} · Status: {t.cms_status ?? <span className="muted">–</span>}</div>
            <div>Planlagt: {t.cms_planlagt ? tidspunkt(t.cms_planlagt) : <span className="muted">–</span>} · Udgivet: {t.cms_udgivet ? tidspunkt(t.cms_udgivet) : <span className="muted">–</span>} · Visninger: {t.cms_visninger ?? <span className="muted">–</span>}</div>
          </div>
        </details>

        <div className="row" style={{ marginTop: "1rem" }}>
          {!slet && !["xml", "klar"].includes(t.status) && !serie.some((x) => x.hoved_id === t.id) && (
            <button type="button" className="btn-lille" data-testid="tilbage-til-ide" onClick={async () => {
              if (!confirm(`Send "${t.titel || "teksten"}" tilbage til idébanken? Teksten slettes og bliver en idé igen.`)) return;
              const { error } = await supabase.rpc("tekst_til_ide", { p_tekst_id: t.id });
              if (error) { alert(error.message.includes("sat op") || error.message.includes("serien") ? error.message : "Teksten kunne ikke sendes tilbage."); return; }
              onAendret?.(); onLuk();
            }}>Tilbage til idébanken</button>
          )}
          <div className="spacer" />
          {!slet ? <button type="button" className="btn-lille fare" onClick={() => setSlet(true)}>Slet tekst</button>
            : <><span className="small">Er du sikker? Teksten slettes helt.</span><button type="button" className="btn-lille fare" onClick={onSlet}>Ja, slet</button><button type="button" className="btn-link" onClick={() => setSlet(false)}>Annullér</button></>}
        </div>
        </>}
      </div>
    </div>
  );
}
