// Byline: tekster til avisen. Alle tekster ligger i tekstbanken. En ny tekst får næste avis.
// Teksten skrives i CMS'et. Her planlægges titel, journalist, status, størrelse og side.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "../supabase";
import { isoUge } from "../aftaler/typer";
import { tidspunkt } from "../format";
import { STATUSSER, TEKST_FELTER, brugtCm, cm, estimeret, statusFarve, tekstnr, type BylineIndstillinger, type Tekst } from "./typer";
import { hentIndstillinger, hentPub, useAvisPlads, type Pub, type Udgave } from "./plads";
import TekstKort from "./TekstKort";
import { Felt } from "./Felt";

type Person = { id: string; fulde_navn: string; initialer: string };
const kortDato = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short" });
const iso = (d: Date) => d.toISOString().slice(0, 10);
const tal = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));

export default function Byline() {
  const [sp, setSp] = useSearchParams();
  const [pub, setPub] = useState<Pub | null>(null);
  const [ind, setInd] = useState<BylineIndstillinger | null>(null);
  const [udgaver, setUdgaver] = useState<Udgave[]>([]);
  const [naesteId, setNaesteId] = useState<string | null>(null);
  const [folk, setFolk] = useState<Person[]>([]);
  const [tekster, setTekster] = useState<Tekst[] | null>(null);
  const [besked, setBesked] = useState<{ tekst: string; fejl?: boolean } | null>(null);
  const [kortId, setKortId] = useState<string | null>(null);
  const [afslut, setAfslut] = useState(false);
  const [plGen, setPlGen] = useState(0);
  const [nyId, setNyId] = useState<string | null>(null);
  const [soeg, setSoeg] = useState("");
  const [journalist, setJournalist] = useState("");
  const [status, setStatus] = useState("");

  // Visning: "naeste" (standard), en udgaves id, "bank" (uden avis) eller "alle"
  const visning = sp.get("avis") ?? "naeste";
  const valgtId = visning === "naeste" ? naesteId : visning === "bank" || visning === "alle" ? null : visning;
  const valgt = udgaver.find((u) => u.id === valgtId) ?? null;

  useEffect(() => {
    (async () => {
      const p = await hentPub(); setPub(p); setInd(await hentIndstillinger());
      if (!p) return;
      const fra = new Date(); fra.setDate(fra.getDate() - 42);
      const til = new Date(); til.setDate(til.getDate() + 7 * 52);
      const [u, n, f] = await Promise.all([
        supabase.from("udgaver").select("id, udgivelsesdato, antal_sider, byline_afsluttet").eq("publikation_id", p.id).eq("aflyst", false)
          .gte("udgivelsesdato", iso(fra)).lte("udgivelsesdato", iso(til)).order("udgivelsesdato"),
        supabase.rpc("naeste_udgave", { p_publikation_id: p.id }),
        supabase.from("profiler").select("id, fulde_navn, initialer").eq("aktiv", true).order("fulde_navn"),
      ]);
      setUdgaver((u.data ?? []) as Udgave[]); setNaesteId((n.data as string | null) ?? null); setFolk((f.data ?? []) as Person[]);
    })();
  }, []);

  const hent = useCallback(async () => {
    let q = supabase.from("tekster").select(TEKST_FELTER);
    if (visning === "bank") q = q.is("udgave_id", null);
    else if (visning !== "alle") { if (!valgtId) { setTekster([]); return; } q = q.eq("udgave_id", valgtId); }
    const { data, error } = await q.order("nummer", { ascending: true, nullsFirst: false }).order("oprettet");
    if (error) { setBesked({ tekst: "Kunne ikke hente teksterne.", fejl: true }); return; }
    setTekster((data ?? []) as Tekst[]);
  }, [visning, valgtId]);
  useEffect(() => { hent(); }, [hent]);

  const plads = useAvisPlads(valgt, plGen);
  const udgave = (id: string | null) => udgaver.find((u) => u.id === id);
  const antalSider = (id: string | null) => { const u = udgave(id); return u ? u.antal_sider ?? pub?.standard_antal_sider ?? 12 : 0; };

  async function gem(id: string, felter: Partial<Tekst>) {
    setBesked(null);
    setTekster((l) => l?.map((t) => (t.id === id ? { ...t, ...felter } : t)) ?? l);
    const { data, error } = await supabase.from("tekster").update(felter).eq("id", id).select(TEKST_FELTER).single();
    if (error) { setBesked({ tekst: "Ændringen kunne ikke gemmes. Listen er hentet igen.", fejl: true }); hent(); return; }
    const ny = data as Tekst;
    // Flyttet væk fra den viste avis: fjern fra listen
    const ude = (visning === "bank" && ny.udgave_id) || (valgtId && ny.udgave_id !== valgtId && visning !== "alle");
    setTekster((l) => (ude ? l?.filter((t) => t.id !== id) : l?.map((t) => (t.id === id ? ny : t))) ?? l);
    if ("sidenummer" in felter || "rigtig_cm" in felter || "broedtekst_cm" in felter || "andet_cm" in felter || "vent" in felter || "udgave_id" in felter) setPlGen((g) => g + 1);
    if (ude) setBesked({ tekst: ny.udgave_id ? `"${ny.titel || "Teksten"}" er flyttet til uge ${isoUge(udgave(ny.udgave_id)?.udgivelsesdato ?? "")}.` : `"${ny.titel || "Teksten"}" ligger nu i tekstbanken uden avis.` });
  }

  async function ny() {
    if (!pub) return;
    const avis = visning === "bank" ? null : valgtId ?? naesteId;
    const { data, error } = await supabase.from("tekster").insert({ publikation_id: pub.id, udgave_id: avis, status: "ide" }).select(TEKST_FELTER).single();
    if (error) { setBesked({ tekst: "Kunne ikke oprette teksten.", fejl: true }); return; }
    setTekster((l) => [...(l ?? []), data as Tekst]); setNyId((data as Tekst).id);
  }

  async function slet(id: string) {
    const { error } = await supabase.from("tekster").delete().eq("id", id);
    if (error) { setBesked({ tekst: "Kunne ikke slette teksten.", fejl: true }); return; }
    setTekster((l) => l?.filter((t) => t.id !== id) ?? l); setKortId(null); setPlGen((g) => g + 1);
  }

  async function afslutUge() {
    if (!valgt) return;
    const { data, error } = await supabase.rpc("afslut_uge", { p_udgave_id: valgt.id });
    setAfslut(false);
    if (error) { setBesked({ tekst: "Ugen kunne ikke afsluttes.", fejl: true }); return; }
    const r = data as { tilbage_i_banken: number; ikke_klar: number };
    setUdgaver((l) => l.map((u) => (u.id === valgt.id ? { ...u, byline_afsluttet: new Date().toISOString() } : u)));
    setBesked({ tekst: `Uge ${isoUge(valgt.udgivelsesdato)} er afsluttet. ${r.tilbage_i_banken} ventetekst(er) er sendt tilbage til tekstbanken.${r.ikke_klar ? ` ${r.ikke_klar} tekst(er) er ikke Klar til tryk og står som flag på forsiden.` : ""}` });
    hent(); setPlGen((g) => g + 1);
  }

  const vist = useMemo(() => (tekster ?? []).filter((t) =>
    (!soeg || `${t.titel} ${t.kommentar}`.toLowerCase().includes(soeg.toLowerCase()))
    && (!journalist || t.journalist_id === journalist) && (!status || t.status === status)), [tekster, soeg, journalist, status]);

  // Tal øverst, som i arket
  const sum = (l: Tekst[], f: (t: Tekst) => number) => l.reduce((s, t) => s + f(t), 0);
  const alle = tekster ?? [];
  const estBroed = sum(alle, (t) => Number(t.broedtekst_cm ?? 0));
  const iAlt = sum(alle, (t) => brugtCm(t));
  const udenVente = sum(alle.filter((t) => !t.vent), (t) => brugtCm(t));
  const noedvendig = plads ? plads.reduce((s, p) => s + p.plads, 0) : null;
  const tekstPaaSide = (nr: number) => sum(alle.filter((t) => !t.vent && t.sidenummer === nr), (t) => brugtCm(t));

  const valg = (
    <select value={visning} onChange={(e) => setSp((p) => { const n = new URLSearchParams(p); n.set("avis", e.target.value); return n; })} aria-label="Avis">
      <option value="naeste">Næste avis{naesteId && udgave(naesteId) ? ` (uge ${isoUge(udgave(naesteId)!.udgivelsesdato)})` : ""}</option>
      <option value="bank">Tekstbanken (uden avis)</option>
      <option value="alle">Alle tekster</option>
      <optgroup label="Aviser">
        {udgaver.map((u) => <option key={u.id} value={u.id}>Uge {isoUge(u.udgivelsesdato)} · {kortDato(u.udgivelsesdato)}{u.byline_afsluttet ? " · afsluttet" : ""}</option>)}
      </optgroup>
    </select>
  );

  const kort = tekster?.find((t) => t.id === kortId);
  return (
    <>
      <div className="row wrap">
        <h1 style={{ margin: 0 }}>Byline</h1>
        <div className="spacer" />
        {ind?.plan_url && <a className="btn-link" href={ind.plan_url} target="_blank" rel="noopener">Plan ↗</a>}
        {ind?.cms_url && <a className="btn-link" href={ind.cms_url} target="_blank" rel="noopener">CMS ↗</a>}
        <button type="button" className="btn btn-inline" onClick={ny} disabled={!pub}>+ Ny tekst</button>
      </div>
      <div className="panel filtre byline-filtre">
        {valg}
        <input type="search" className="soeg" placeholder="Søg i titel og kommentar" value={soeg} onChange={(e) => setSoeg(e.target.value)} aria-label="Søg" />
        <select value={journalist} onChange={(e) => setJournalist(e.target.value)} aria-label="Journalist">
          <option value="">Alle journalister</option>{folk.map((f) => <option key={f.id} value={f.id}>{f.fulde_navn || f.initialer}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">Alle statusser</option>{STATUSSER.map((s) => <option key={s.kode} value={s.kode}>{s.navn}</option>)}
        </select>
        {valgt && <button type="button" className="btn-link" onClick={() => setAfslut(true)}>{valgt.byline_afsluttet ? "Afslut uge igen" : "Afslut uge"}</button>}
      </div>
      {besked && <p className={besked.fejl ? "error" : "ok-boks"} role={besked.fejl ? "alert" : "status"}>{besked.tekst}</p>}

      {valgt && (
        <div className="byline-tal small" data-testid="byline-tal">
          <span><b>Uge {isoUge(valgt.udgivelsesdato)}</b> · {kortDato(valgt.udgivelsesdato)}{valgt.byline_afsluttet && <span className="maerke">Afsluttet {tidspunkt(valgt.byline_afsluttet)}</span>}</span>
          <span>Estimeret brødtekst <b>{cm(estBroed)}</b></span>
          <span>I alt <b>{cm(iAlt)}</b></span>
          <span>Uden vente <b>{cm(udenVente)}</b></span>
          {noedvendig != null && <span>Nødvendig tekst <b>{cm(noedvendig)}</b></span>}
          {noedvendig != null && <span className={udenVente < noedvendig ? "gul" : ""}>{udenVente < noedvendig ? `Mangler ${cm(noedvendig - udenVente)}` : `Overskud ${cm(udenVente - noedvendig)}`}</span>}
          <span className="muted">spalte-cm</span>
        </div>
      )}

      <div className={`byline-layout ${plads ? "med-sider" : ""}`}>
        <div className="table-wrap scroll">
          <table className="table kort byline-tabel">
            <thead><tr>
              <th>Nr.</th><th>Tekst</th><th>Journalist</th><th>Prio</th><th>Status</th><th>Avis</th><th>Side</th>
              <th className="r">Brødtekst</th><th className="r">Andet</th><th className="r">Est.</th><th className="r">Rigtig</th><th className="c">Vent</th><th>Kommentar</th><th />
            </tr></thead>
            <tbody>
              {vist.map((t) => {
                const u = udgave(t.udgave_id);
                const flyttet = t.saet_op_som && t.saet_op_udgave_id !== t.udgave_id;
                return (
                  <tr key={t.id} className={t.vent ? "vent" : ""} data-tekst={t.id}>
                    <td data-label="Nr." className="nowrap">{u ? tekstnr(t.nummer, isoUge(u.udgivelsesdato)) : ""}
                      {flyttet && <div><span className="maerke" title="Teksten er sat op i en tidligere uge og findes som InDesign-fil">Sat op som {t.saet_op_som}</span></div>}</td>
                    <td className="kort-titel"><Felt vaerdi={t.titel} placeholder="Titel" fokus={nyId === t.id} bred klasse="titel" onGem={(v) => gem(t.id, { titel: v })} /></td>
                    <td data-label="Journalist">
                      <select value={t.journalist_id ?? ""} onChange={(e) => gem(t.id, { journalist_id: e.target.value || null })} aria-label="Journalist">
                        <option value="">–</option>{folk.map((f) => <option key={f.id} value={f.id}>{f.initialer || f.fulde_navn}</option>)}
                      </select></td>
                    <td data-label="Prio">
                      <select value={t.prioritet ?? ""} onChange={(e) => gem(t.id, { prioritet: (e.target.value || null) as Tekst["prioritet"] })} aria-label="Prioritet">
                        <option value="">–</option><option>A</option><option>B</option><option>C</option>
                      </select></td>
                    <td data-label="Status">
                      <select className="tekststatus" style={{ borderLeftColor: statusFarve(t.status) }} value={t.status} onChange={(e) => gem(t.id, { status: e.target.value as Tekst["status"] })} aria-label="Status">
                        {STATUSSER.map((s) => <option key={s.kode} value={s.kode}>{s.navn}</option>)}
                      </select></td>
                    <td data-label="Avis">
                      <select value={t.udgave_id ?? ""} onChange={(e) => gem(t.id, { udgave_id: e.target.value || null })} aria-label="Avis">
                        <option value="">Tekstbanken</option>
                        {udgaver.filter((x) => x.udgivelsesdato >= iso(new Date()) || x.id === t.udgave_id).map((x) => <option key={x.id} value={x.id}>Uge {isoUge(x.udgivelsesdato)}</option>)}
                      </select></td>
                    <td data-label="Side">
                      <select value={t.sidenummer ?? ""} disabled={!t.udgave_id} onChange={(e) => gem(t.id, { sidenummer: e.target.value ? Number(e.target.value) : null })} aria-label="Side">
                        <option value="">–</option>{Array.from({ length: antalSider(t.udgave_id) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                      </select></td>
                    <td data-label="Brødtekst" className="r"><Felt tal navn="Brødtekst cm" vaerdi={t.broedtekst_cm} onGem={(v) => gem(t.id, { broedtekst_cm: tal(v) })} /></td>
                    <td data-label="Andet" className="r"><Felt tal navn="Andet cm" vaerdi={t.andet_cm} onGem={(v) => gem(t.id, { andet_cm: tal(v) })} /></td>
                    <td data-label="Estimeret" className="r muted">{cm(estimeret(t))}</td>
                    <td data-label="Rigtig" className="r"><Felt tal navn="Rigtig cm" vaerdi={t.rigtig_cm} onGem={(v) => gem(t.id, { rigtig_cm: tal(v) })} /></td>
                    <td data-label="Vent" className="c"><input type="checkbox" checked={t.vent} onChange={(e) => gem(t.id, { vent: e.target.checked })} aria-label="Vent" /></td>
                    <td data-label="Kommentar"><Felt vaerdi={t.kommentar} navn="Kommentar" bred onGem={(v) => gem(t.id, { kommentar: v })} /></td>
                    <td className="kort-handling nowrap">
                      {t.cms_url && <a className="btn-link" href={t.cms_url} target="_blank" rel="noopener" title="Åbn teksten i CMS'et">CMS ↗</a>}
                      <button type="button" className="btn-link" onClick={() => setKortId(t.id)} aria-label={`Åbn ${t.titel || "teksten"}`}>Åbn</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {tekster && vist.length === 0 && <p className="muted">{visning === "bank" ? "Ingen tekster uden avis." : "Ingen tekster her endnu. Tryk + Ny tekst."}</p>}
          {!tekster && <p className="muted">Indlæser …</p>}
        </div>

        {plads && (
          <div className="panel byline-sider" data-testid="byline-sider">
            <table className="table small">
              <thead><tr><th>Side</th><th className="r">Plads</th><th className="r">Tekst</th><th className="r">Rest</th><th className="r">%</th></tr></thead>
              <tbody>
                {plads.map((p) => {
                  const tk = tekstPaaSide(p.nr), rest = p.plads - tk;
                  return (
                    <tr key={p.nr} className={rest < -0.05 ? "raekke-roed" : ""} data-side={p.nr}>
                      <td>{p.nr}</td><td className="r">{cm(p.plads)}</td><td className="r">{cm(tk)}</td>
                      <td className={`r ${rest < -0.05 ? "roed" : ""}`}>{cm(rest)}</td>
                      <td className="r">{p.plads > 0 ? Math.round((tk / p.plads) * 100) : 0}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="muted small" style={{ marginBottom: 0 }}>Plads = siden minus annoncer, luft{ind?.avishoved_cm ? " og avishovedet på side 1" : ""}. Ventetekster tæller ikke med.</p>
          </div>
        )}
      </div>

      {kort && (
        <TekstKort tekst={kort} folk={folk} udgaver={udgaver} antalSider={antalSider} onGem={(f) => gem(kort.id, f)} onSlet={() => slet(kort.id)} onLuk={() => setKortId(null)} />
      )}
      {afslut && valgt && (
        <div className="dialog-baggrund">
          <div className="dialog" role="dialog" aria-label="Afslut uge">
            <h2>Afslut uge {isoUge(valgt.udgivelsesdato)}?</h2>
            <p>{alle.filter((t) => t.vent).length} ventetekst(er) sendes tilbage til tekstbanken uden avis.
              {alle.filter((t) => !t.vent && t.status !== "klar").length > 0 && <> {alle.filter((t) => !t.vent && t.status !== "klar").length} tekst(er) er ikke Klar til tryk. De bliver på avisen og får et flag på forsiden.</>}</p>
            <div className="row">
              <button type="button" className="btn btn-inline" onClick={afslutUge}>Afslut uge</button>
              <button type="button" className="btn-link" onClick={() => setAfslut(false)}>Annullér</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
